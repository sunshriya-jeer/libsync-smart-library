-- ==============================================================================
-- LibSync: Step 3 - Secure Self-Service Institution Registration RPC
-- ==============================================================================
-- Additive migration for TEST/target Supabase project.
-- Does NOT modify existing SQL migration files, RLS policies, triggers, or
-- the default institution ('00000000-0000-0000-0000-000000000001').
--
-- Purpose:
--   Allows a newly authenticated user (with no existing profile or student link)
--   to atomically register their own institution, receive the 'admin' profile
--   for that institution, and start on either:
--     - 'free': active, non-expiring Free plan
--     - 'pro' : exactly 3-day Pro trial (subscription_plans.trial_days = 3)
--   Enterprise remains Book a Demo / trusted Super Admin provisioning only.
-- ==============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.register_self_service_institution(
  p_institution_name text,
  p_institution_code text,
  p_plan_id text DEFAULT 'pro',
  p_institution_slug text DEFAULT NULL,
  p_owner_full_name text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_plan_id text;
  v_plan public.subscription_plans%ROWTYPE;
  v_name text;
  v_code text;
  v_slug text;
  v_owner_name text;
  v_institution public.institutions%ROWTYPE;
  v_subscription public.institution_subscriptions%ROWTYPE;
  v_updated_count integer := 0;
  v_constraint_name text;
BEGIN
  -- 1. Require an authenticated Supabase user and derive owner exclusively from auth.uid()
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'UNAUTHENTICATED',
      'error', 'Authentication is required to register an institution.'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = v_user_id) THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'USER_NOT_FOUND',
      'error', 'Authenticated user record was not found.'
    );
  END IF;

  -- 2. Serialize concurrent registration attempts for the same authenticated user
  PERFORM pg_advisory_xact_lock(
    hashtext('register_self_service_institution:' || v_user_id::text)
  );

  -- 3. Prevent existing users (admins, librarians, students, super_admins) from
  --    creating unauthorized institutions or overwriting existing memberships
  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = v_user_id)
     OR EXISTS (SELECT 1 FROM public.students WHERE profile_id = v_user_id) THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'PROFILE_ALREADY_EXISTS',
      'error', 'This account is already associated with an existing library profile or institution.'
    );
  END IF;

  -- 4. Allow only active 'free' or 'pro' plans; enforce exact 3-day Pro trial rule
  v_plan_id := LOWER(TRIM(COALESCE(p_plan_id, 'pro')));
  IF v_plan_id NOT IN ('free', 'pro') THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'INVALID_PLAN',
      'error', 'Self-service registration supports only Free or Pro plans. Please book a demo for Enterprise.'
    );
  END IF;

  SELECT * INTO v_plan
  FROM public.subscription_plans
  WHERE id = v_plan_id
    AND is_active = true
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'PLAN_UNAVAILABLE',
      'error', 'The selected subscription plan is currently unavailable.'
    );
  END IF;

  IF v_plan_id = 'pro' AND v_plan.trial_days IS DISTINCT FROM 3 THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'INVALID_TRIAL_CONFIGURATION',
      'error', 'Active Pro plan must be configured with exactly a 3-day trial.'
    );
  END IF;

  -- 5. Validate institution name, code, and normalized slug
  v_name := NULLIF(TRIM(COALESCE(p_institution_name, '')), '');
  IF v_name IS NULL OR char_length(v_name) < 2 OR char_length(v_name) > 150 THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'INVALID_INSTITUTION_NAME',
      'error', 'Institution name must be between 2 and 150 characters.'
    );
  END IF;

  v_code := UPPER(TRIM(COALESCE(p_institution_code, '')));
  IF v_code = '' OR v_code !~ '^[A-Z0-9][A-Z0-9_-]{1,31}$' THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'INVALID_INSTITUTION_CODE',
      'error', 'Institution code must be 2-32 characters (letters, numbers, hyphens, or underscores).'
    );
  END IF;

  IF p_institution_slug IS NOT NULL AND TRIM(p_institution_slug) <> '' THEN
    v_slug := LOWER(REGEXP_REPLACE(TRIM(p_institution_slug), '[^a-zA-Z0-9]+', '-', 'g'));
  ELSE
    v_slug := LOWER(REGEXP_REPLACE(v_name, '[^a-zA-Z0-9]+', '-', 'g'));
  END IF;
  v_slug := TRIM(BOTH '-' FROM v_slug);

  IF v_slug IS NULL
     OR char_length(v_slug) < 2
     OR char_length(v_slug) > 80
     OR v_slug !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'INVALID_INSTITUTION_SLUG',
      'error', 'Institution slug must be 2-80 characters using lowercase letters, numbers, and hyphens.'
    );
  END IF;

  v_owner_name := NULLIF(TRIM(COALESCE(p_owner_full_name, '')), '');

  IF EXISTS (SELECT 1 FROM public.institutions WHERE UPPER(TRIM(code)) = v_code) THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'INSTITUTION_CODE_TAKEN',
      'error', 'This institution code is already in use. Please choose another.'
    );
  END IF;

  IF EXISTS (SELECT 1 FROM public.institutions WHERE LOWER(TRIM(slug)) = v_slug) THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'INSTITUTION_SLUG_TAKEN',
      'error', 'This institution slug is already in use. Please choose another.'
    );
  END IF;

  -- 6. Insert institution (fires tr_create_default_pro_trial_subscription -> 3-day Pro trial)
  BEGIN
    INSERT INTO public.institutions (name, slug, code, owner_profile_id, status)
    VALUES (v_name, v_slug, v_code, NULL, 'active')
    RETURNING * INTO v_institution;
  EXCEPTION WHEN unique_violation THEN
    GET STACKED DIAGNOSTICS v_constraint_name = CONSTRAINT_NAME;

    IF v_constraint_name = 'institutions_code_key'
       OR EXISTS (SELECT 1 FROM public.institutions WHERE UPPER(TRIM(code)) = v_code) THEN
      RETURN jsonb_build_object(
        'success', false,
        'code', 'INSTITUTION_CODE_TAKEN',
        'error', 'This institution code is already in use. Please choose another.'
      );
    ELSIF v_constraint_name = 'institutions_slug_key'
       OR EXISTS (SELECT 1 FROM public.institutions WHERE LOWER(TRIM(slug)) = v_slug) THEN
      RETURN jsonb_build_object(
        'success', false,
        'code', 'INSTITUTION_SLUG_TAKEN',
        'error', 'This institution slug is already in use. Please choose another.'
      );
    ELSE
      RETURN jsonb_build_object(
        'success', false,
        'code', 'INSTITUTION_CONFLICT',
        'error', 'Institution details conflict with an existing record. Please review and try again.'
      );
    END IF;
  END;

  -- 7. Explicitly verify that the automatic Pro trial subscription row was created
  SELECT * INTO v_subscription
  FROM public.institution_subscriptions
  WHERE institution_id = v_institution.id
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Automatic Pro trial subscription row was not created for institution %.', v_institution.id;
  END IF;

  -- 8. Create the first admin profile with hardcoded 'admin' role and new institution_id
  --    (inserted before any institution_subscriptions.updated_by reference)
  INSERT INTO public.profiles (id, role, full_name, institution_id)
  VALUES (v_user_id, 'admin', v_owner_name, v_institution.id);

  -- 9. If caller selected Free, update the subscription atomically after profile insert
  --    and verify exactly 1 row was updated
  IF v_plan_id = 'free' THEN
    UPDATE public.institution_subscriptions
    SET
      plan_id = 'free',
      status = 'active',
      trial_starts_at = NULL,
      trial_ends_at = NULL,
      current_period_starts_at = now(),
      current_period_ends_at = NULL,
      cancelled_at = NULL,
      updated_by = v_user_id,
      updated_at = now()
    WHERE institution_id = v_institution.id;

    GET DIAGNOSTICS v_updated_count = ROW_COUNT;
    IF v_updated_count <> 1 THEN
      RAISE EXCEPTION 'Expected exactly 1 subscription row to be updated for Free plan, updated %.', v_updated_count;
    END IF;
  END IF;

  -- 10. Assign owner_profile_id via the existing internal bypass expected by
  --     protect_institution_restricted_fields()
  BEGIN
    PERFORM set_config('app.internal_institution_update', 'on', true);

    UPDATE public.institutions
    SET
      owner_profile_id = v_user_id,
      updated_at = now()
    WHERE id = v_institution.id
    RETURNING * INTO v_institution;

    IF NOT FOUND OR v_institution.owner_profile_id IS DISTINCT FROM v_user_id THEN
      RAISE EXCEPTION 'Failed to assign owner_profile_id for institution %.', v_institution.id;
    END IF;

    PERFORM set_config('app.internal_institution_update', 'off', true);
  EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('app.internal_institution_update', 'off', true);
    RAISE;
  END;

  SELECT * INTO v_subscription
  FROM public.institution_subscriptions
  WHERE institution_id = v_institution.id
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Final subscription record was not found for institution %.', v_institution.id;
  END IF;

  IF v_plan_id = 'pro' THEN
    IF v_subscription.plan_id IS DISTINCT FROM 'pro'
       OR v_subscription.status IS DISTINCT FROM 'trialing'
       OR v_subscription.trial_starts_at IS NULL
       OR v_subscription.trial_ends_at IS NULL
       OR (v_subscription.trial_ends_at - v_subscription.trial_starts_at) IS DISTINCT FROM interval '3 days' THEN
      RAISE EXCEPTION 'Pro trial subscription verification failed for institution %.', v_institution.id;
    END IF;
  ELSIF v_plan_id = 'free' THEN
    IF v_subscription.plan_id IS DISTINCT FROM 'free'
       OR v_subscription.status IS DISTINCT FROM 'active'
       OR v_subscription.trial_starts_at IS NOT NULL
       OR v_subscription.trial_ends_at IS NOT NULL
       OR v_subscription.current_period_ends_at IS NOT NULL THEN
      RAISE EXCEPTION 'Free subscription verification failed for institution %.', v_institution.id;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'institution', jsonb_build_object(
      'id', v_institution.id,
      'name', v_institution.name,
      'slug', v_institution.slug,
      'code', v_institution.code,
      'status', v_institution.status,
      'owner_profile_id', v_institution.owner_profile_id
    ),
    'profile', jsonb_build_object(
      'id', v_user_id,
      'role', 'admin',
      'full_name', v_owner_name,
      'institution_id', v_institution.id
    ),
    'subscription', jsonb_build_object(
      'plan_id', v_subscription.plan_id,
      'status', v_subscription.status,
      'trial_starts_at', v_subscription.trial_starts_at,
      'trial_ends_at', v_subscription.trial_ends_at,
      'current_period_starts_at', v_subscription.current_period_starts_at,
      'current_period_ends_at', v_subscription.current_period_ends_at
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.register_self_service_institution(text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_self_service_institution(text, text, text, text, text) TO authenticated;

COMMIT;
