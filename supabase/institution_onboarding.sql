-- ==============================================================================
-- LibSync: Institution Onboarding, Automatic 3-Day Pro Trial & Free Downgrade
-- ==============================================================================
-- Additive migration. Does NOT modify multi_tenant_saas.sql or existing data.
-- Preserves the default institution ('00000000-0000-0000-0000-000000000001')
-- and its existing active Pro subscription.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. Allow Trusted Internal Ownership Assignment on public.institutions
-- ------------------------------------------------------------------------------
-- Mirrors app.internal_profile_update in prevent_profile_role_escalation() so
-- onboard_institution() can set owner_profile_id after inserting the owner's
-- profile without loosening protect_institution_restricted_fields() for clients.
CREATE OR REPLACE FUNCTION public.protect_institution_restricted_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_internal_bypass boolean := current_setting('app.internal_institution_update', true) = 'on';
BEGIN
  IF is_super_admin() THEN
    RETURN NEW;
  END IF;

  IF v_internal_bypass
     AND OLD.owner_profile_id IS NULL
     AND NEW.owner_profile_id IS NOT NULL
     AND EXISTS (
       SELECT 1
       FROM public.profiles p
       WHERE p.id = NEW.owner_profile_id
         AND p.institution_id = OLD.id
         AND p.role = 'admin'
     )
     AND NEW.id IS NOT DISTINCT FROM OLD.id
     AND NEW.status IS NOT DISTINCT FROM OLD.status
     AND NEW.slug IS NOT DISTINCT FROM OLD.slug
     AND NEW.code IS NOT DISTINCT FROM OLD.code
     AND NEW.created_at IS NOT DISTINCT FROM OLD.created_at
  THEN
    RETURN NEW;
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
    OR NEW.status IS DISTINCT FROM OLD.status
    OR NEW.slug IS DISTINCT FROM OLD.slug
    OR NEW.code IS DISTINCT FROM OLD.code
    OR NEW.owner_profile_id IS DISTINCT FROM OLD.owner_profile_id
    OR NEW.created_at IS DISTINCT FROM OLD.created_at
  THEN
    RAISE EXCEPTION 'Unauthorized: Only a platform Super Admin can modify institution status, slug, code, or ownership.';
  END IF;

  RETURN NEW;
END;
$$;

-- ------------------------------------------------------------------------------
-- 2. Automatic 3-Day Pro Trial Trigger on Institution Creation
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_default_pro_trial_subscription()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_trial_days integer;
  v_now timestamptz := now();
BEGIN
  SELECT trial_days INTO v_trial_days
  FROM public.subscription_plans
  WHERE id = 'pro'
    AND is_active = true
  LIMIT 1;

  IF v_trial_days IS NULL OR v_trial_days <= 0 THEN
    RAISE EXCEPTION 'Active Pro subscription plan with trial_days > 0 is required for automatic trial provisioning.';
  END IF;

  INSERT INTO public.institution_subscriptions (
    institution_id,
    plan_id,
    status,
    trial_starts_at,
    trial_ends_at
  )
  VALUES (
    NEW.id,
    'pro',
    'trialing',
    v_now,
    v_now + make_interval(days => v_trial_days)
  )
  ON CONFLICT (institution_id) DO NOTHING;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.create_default_pro_trial_subscription() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS tr_create_default_pro_trial_subscription ON public.institutions;
CREATE TRIGGER tr_create_default_pro_trial_subscription
AFTER INSERT ON public.institutions
FOR EACH ROW
EXECUTE FUNCTION public.create_default_pro_trial_subscription();

-- ------------------------------------------------------------------------------
-- 3. Idempotent Expired Pro Trial -> Free Plan Downgrade Function
-- ------------------------------------------------------------------------------
-- Note: pg_cron is NOT configured by existing migrations. See scheduling notes
-- at the bottom of this file for pg_cron prerequisites and fallback options.
CREATE OR REPLACE FUNCTION public.downgrade_expired_pro_trials()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_free_plan_active boolean;
  v_downgraded_count integer := 0;
BEGIN
  SELECT EXISTS (
    SELECT 1
    FROM public.subscription_plans
    WHERE id = 'free'
      AND is_active = true
  ) INTO v_free_plan_active;

  IF NOT v_free_plan_active THEN
    RAISE EXCEPTION 'Active Free subscription plan is required before downgrading expired trials.';
  END IF;

  UPDATE public.institution_subscriptions
  SET
    plan_id = 'free',
    status = 'active',
    trial_starts_at = NULL,
    trial_ends_at = NULL,
    current_period_starts_at = now(),
    current_period_ends_at = NULL,
    updated_at = now()
  WHERE status = 'trialing'
    AND plan_id = 'pro'
    AND trial_ends_at IS NOT NULL
    AND trial_ends_at <= now();

  GET DIAGNOSTICS v_downgraded_count = ROW_COUNT;
  RETURN v_downgraded_count;
END;
$$;

REVOKE ALL ON FUNCTION public.downgrade_expired_pro_trials() FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------------------------
-- 4. Trusted Internal Institution Provisioning (No Public Self-Onboarding)
-- ------------------------------------------------------------------------------
-- Remove any self-service onboarding RPC; institutions are provisioned only
-- after demo approval via a trusted internal / super_admin process.
DROP FUNCTION IF EXISTS public.onboard_institution(text, text, text, text);

CREATE OR REPLACE FUNCTION public.provision_approved_institution(
  p_owner_user_id uuid,
  p_institution_name text,
  p_institution_code text,
  p_institution_slug text DEFAULT NULL,
  p_owner_full_name text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_name text;
  v_code text;
  v_slug text;
  v_owner_name text;
  v_institution public.institutions%ROWTYPE;
  v_subscription public.institution_subscriptions%ROWTYPE;
BEGIN
  -- Defense-in-depth: block non-super-admin authenticated callers even if granted later
  IF auth.uid() IS NOT NULL AND NOT is_super_admin() THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'FORBIDDEN',
      'error', 'Institution provisioning is restricted to platform administrators.'
    );
  END IF;

  IF p_owner_user_id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'INVALID_OWNER_USER_ID',
      'error', 'Approved owner auth user ID is required.'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = p_owner_user_id) THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'OWNER_USER_NOT_FOUND',
      'error', 'Owner auth user does not exist in auth.users.'
    );
  END IF;

  -- Prevent concurrent provisioning attempts for the same owner user
  PERFORM pg_advisory_xact_lock(hashtext('provision_approved_institution:' || p_owner_user_id::text));

  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = p_owner_user_id)
     OR EXISTS (SELECT 1 FROM public.students WHERE profile_id = p_owner_user_id) THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'PROFILE_ALREADY_EXISTS',
      'error', 'This user account is already associated with an existing library profile.'
    );
  END IF;

  v_name := NULLIF(TRIM(COALESCE(p_institution_name, '')), '');
  IF v_name IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'INVALID_INSTITUTION_NAME',
      'error', 'Institution name is required.'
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

  IF v_slug IS NULL OR v_slug = '' THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'INVALID_INSTITUTION_SLUG',
      'error', 'A valid institution slug could not be derived. Please provide alphanumeric characters.'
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

  -- Step 1: Insert institution with owner_profile_id = NULL
  -- (Fires tr_create_default_pro_trial_subscription to create the 3-day Pro trial)
  BEGIN
    INSERT INTO public.institutions (name, slug, code, owner_profile_id, status)
    VALUES (v_name, v_slug, v_code, NULL, 'active')
    RETURNING * INTO v_institution;
  EXCEPTION WHEN unique_violation THEN
    IF EXISTS (SELECT 1 FROM public.institutions WHERE UPPER(TRIM(code)) = v_code) THEN
      RETURN jsonb_build_object(
        'success', false,
        'code', 'INSTITUTION_CODE_TAKEN',
        'error', 'This institution code is already in use. Please choose another.'
      );
    END IF;
    RETURN jsonb_build_object(
      'success', false,
      'code', 'INSTITUTION_SLUG_TAKEN',
      'error', 'This institution slug is already in use. Please choose another.'
    );
  END;

  -- Step 2: Insert owner profile with hardcoded 'admin' role and new institution_id
  INSERT INTO public.profiles (id, role, full_name, institution_id)
  VALUES (p_owner_user_id, 'admin', v_owner_name, v_institution.id);

  -- Step 3: Set institutions.owner_profile_id to p_owner_user_id
  BEGIN
    PERFORM set_config('app.internal_institution_update', 'on', true);

    UPDATE public.institutions
    SET
      owner_profile_id = p_owner_user_id,
      updated_at = now()
    WHERE id = v_institution.id
    RETURNING * INTO v_institution;

    PERFORM set_config('app.internal_institution_update', 'off', true);
  EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('app.internal_institution_update', 'off', true);
    RAISE;
  END;

  SELECT * INTO v_subscription
  FROM public.institution_subscriptions
  WHERE institution_id = v_institution.id
  LIMIT 1;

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
      'id', p_owner_user_id,
      'role', 'admin',
      'full_name', v_owner_name,
      'institution_id', v_institution.id
    ),
    'subscription', jsonb_build_object(
      'plan_id', v_subscription.plan_id,
      'status', v_subscription.status,
      'trial_starts_at', v_subscription.trial_starts_at,
      'trial_ends_at', v_subscription.trial_ends_at
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.provision_approved_institution(uuid, text, text, text, text) FROM PUBLIC, anon, authenticated;

COMMIT;

-- ==============================================================================
-- Scheduling Prerequisite & Fallback Strategy for downgrade_expired_pro_trials()
-- ==============================================================================
-- 1. pg_cron (Recommended in Supabase):
--    Enable the `pg_cron` extension in Supabase Dashboard -> Database -> Extensions
--    (or run `CREATE EXTENSION IF NOT EXISTS pg_cron;`), then schedule hourly:
--
--      SELECT cron.schedule(
--        'libsync-downgrade-expired-pro-trials',
--        '0 * * * *',
--        $$SELECT public.downgrade_expired_pro_trials();$$
--      );
--
-- 2. Fallback if pg_cron is not enabled:
--    Invoke `SELECT public.downgrade_expired_pro_trials();` periodically from a
--    trusted scheduled Supabase Edge Function / external cron using service_role.
-- ==============================================================================
