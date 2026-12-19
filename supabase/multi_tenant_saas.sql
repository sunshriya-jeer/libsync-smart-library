-- ==============================================================================
-- LibSync: Phase 1 - Multi-Tenant SaaS Schema, Backfill, and RLS Migration
-- ==============================================================================
-- Safety:
--   - Additive migration; does not overwrite or drop existing data.
--   - Wrapped in a transaction so any error rolls back cleanly.
--   - Preserves existing 30-minute reservation RPCs, FOR UPDATE seat locking,
--     and Admin/Librarian/Student workflows under a default institution.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. Institutions Table & Default Institution Seed
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.institutions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  code text NOT NULL UNIQUE,
  owner_profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  library_settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Seed deterministic default institution for existing single-tenant data
INSERT INTO public.institutions (id, name, slug, code, status)
VALUES (
  '00000000-0000-0000-0000-000000000001'::uuid,
  'LibSync Default Institution',
  'libsync-default',
  'LIBSYNC',
  'active'
)
ON CONFLICT (id) DO NOTHING;

-- Attach an existing admin profile as owner of the default institution if present
UPDATE public.institutions
SET owner_profile_id = (
  SELECT id FROM public.profiles WHERE role = 'admin' ORDER BY id LIMIT 1
)
WHERE id = '00000000-0000-0000-0000-000000000001'::uuid
  AND owner_profile_id IS NULL;

-- ------------------------------------------------------------------------------
-- 2. Subscription Plans & Institution Subscriptions
-- ------------------------------------------------------------------------------
-- NOTE: In Phase 1, max_students, max_seats, max_staff, and features are
-- configuration/metadata only and are NOT enforced by database triggers or RLS.
-- Plan limit & feature enforcement will be implemented in Phase 3.
CREATE TABLE IF NOT EXISTS public.subscription_plans (
  id text PRIMARY KEY CHECK (id IN ('free', 'pro', 'enterprise')),
  name text NOT NULL,
  description text,
  max_students integer,
  max_seats integer,
  max_staff integer,
  trial_days integer NOT NULL DEFAULT 0,
  features jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.subscription_plans (id, name, description, max_students, max_seats, max_staff, trial_days, features)
VALUES
  (
    'free',
    'Free',
    'QR attendance, seat management, 30-minute reservations, and basic reports.',
    100,
    30,
    2,
    0,
    '{"qr_attendance": true, "seat_management": true, "reservations": true, "basic_reports": true}'::jsonb
  ),
  (
    'pro',
    'Pro',
    'Smart library suite with QR attendance, seat management, 30-minute reservations, and reports.',
    2000,
    300,
    15,
    3,
    '{"qr_attendance": true, "seat_management": true, "reservations": true, "basic_reports": true}'::jsonb
  ),
  (
    'enterprise',
    'Enterprise',
    'Campus-scale capacity with QR attendance, seat management, 30-minute reservations, and reports.',
    NULL,
    NULL,
    NULL,
    0,
    '{"qr_attendance": true, "seat_management": true, "reservations": true, "basic_reports": true}'::jsonb
  )
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.institution_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL UNIQUE REFERENCES public.institutions(id) ON DELETE RESTRICT,
  plan_id text NOT NULL REFERENCES public.subscription_plans(id),
  status text NOT NULL CHECK (status IN ('trialing', 'active', 'expired', 'cancelled', 'past_due')),
  trial_starts_at timestamptz,
  trial_ends_at timestamptz,
  current_period_starts_at timestamptz,
  current_period_ends_at timestamptz,
  cancelled_at timestamptz,
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT institution_subscriptions_trial_dates_check CHECK (
    status <> 'trialing'
    OR (trial_starts_at IS NOT NULL AND trial_ends_at IS NOT NULL AND trial_ends_at > trial_starts_at)
  )
);

-- Seed active Pro subscription for the default institution so existing features remain uninterrupted
INSERT INTO public.institution_subscriptions (
  institution_id,
  plan_id,
  status,
  current_period_starts_at
)
VALUES (
  '00000000-0000-0000-0000-000000000001'::uuid,
  'pro',
  'active',
  now()
)
ON CONFLICT (institution_id) DO NOTHING;

-- ------------------------------------------------------------------------------
-- 3. Add institution_id Columns & Backfill Existing Records
-- ------------------------------------------------------------------------------
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS institution_id uuid REFERENCES public.institutions(id) ON DELETE RESTRICT;

ALTER TABLE public.students
  ADD COLUMN IF NOT EXISTS institution_id uuid REFERENCES public.institutions(id) ON DELETE RESTRICT;

ALTER TABLE public.seats
  ADD COLUMN IF NOT EXISTS institution_id uuid REFERENCES public.institutions(id) ON DELETE RESTRICT;

ALTER TABLE public.library_sessions
  ADD COLUMN IF NOT EXISTS institution_id uuid REFERENCES public.institutions(id) ON DELETE RESTRICT;

ALTER TABLE public.library_reservations
  ADD COLUMN IF NOT EXISTS institution_id uuid REFERENCES public.institutions(id) ON DELETE RESTRICT;

-- Ensure ON DELETE RESTRICT institution_id foreign keys exist on all 5 operational tables without duplication
DO $$
DECLARE
  v_tbl text;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY['profiles', 'students', 'seats', 'library_sessions', 'library_reservations']
  LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_constraint c
      JOIN pg_class t ON c.conrelid = t.oid
      JOIN pg_namespace n ON t.relnamespace = n.oid
      JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = c.conkey[1]
      WHERE n.nspname = 'public'
        AND t.relname = v_tbl
        AND c.contype = 'f'
        AND array_length(c.conkey, 1) = 1
        AND a.attname = 'institution_id'
        AND c.confrelid = 'public.institutions'::regclass
    ) THEN
      EXECUTE format(
        'ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (institution_id) REFERENCES public.institutions(id) ON DELETE RESTRICT',
        v_tbl,
        'fk_' || v_tbl || '_institution_id'
      );
    END IF;
  END LOOP;
END $$;

-- Backfill existing rows to the default institution
UPDATE public.profiles
SET institution_id = '00000000-0000-0000-0000-000000000001'::uuid
WHERE institution_id IS NULL
  AND role IS DISTINCT FROM 'super_admin';

UPDATE public.students
SET institution_id = '00000000-0000-0000-0000-000000000001'::uuid
WHERE institution_id IS NULL;

UPDATE public.seats
SET institution_id = '00000000-0000-0000-0000-000000000001'::uuid
WHERE institution_id IS NULL;

UPDATE public.library_sessions ls
SET institution_id = COALESCE(
  (SELECT s.institution_id FROM public.students s WHERE s.id = ls.student_id),
  '00000000-0000-0000-0000-000000000001'::uuid
)
WHERE ls.institution_id IS NULL;

UPDATE public.library_reservations lr
SET institution_id = COALESCE(
  (SELECT s.institution_id FROM public.students s WHERE s.id = lr.student_id),
  '00000000-0000-0000-0000-000000000001'::uuid
)
WHERE lr.institution_id IS NULL;

-- Pre-constraint data integrity validation (aborts cleanly if manual cleanup is needed)
DO $$
DECLARE
  v_bad_count bigint;
  v_sample_id text;
BEGIN
  -- 1. Profiles with invalid or NULL role
  SELECT COUNT(*), MIN(id::text) INTO v_bad_count, v_sample_id
  FROM public.profiles
  WHERE role IS NULL OR role NOT IN ('super_admin', 'admin', 'librarian', 'student');
  IF v_bad_count > 0 THEN
    RAISE EXCEPTION 'Data integrity check failed: % profile(s) have NULL or invalid role (sample id: %).', v_bad_count, v_sample_id;
  END IF;

  -- 2. Non-super_admin profiles missing institution_id, or super_admin with non-NULL institution_id
  SELECT COUNT(*), MIN(id::text) INTO v_bad_count, v_sample_id
  FROM public.profiles
  WHERE (role <> 'super_admin' AND institution_id IS NULL)
     OR (role = 'super_admin' AND institution_id IS NOT NULL);
  IF v_bad_count > 0 THEN
    RAISE EXCEPTION 'Data integrity check failed: % profile(s) violate role/institution_id rules (sample id: %).', v_bad_count, v_sample_id;
  END IF;

  -- 3. Students or seats missing institution_id
  SELECT COUNT(*), MIN(id::text) INTO v_bad_count, v_sample_id
  FROM public.students WHERE institution_id IS NULL;
  IF v_bad_count > 0 THEN
    RAISE EXCEPTION 'Data integrity check failed: % student(s) have NULL institution_id (sample id: %).', v_bad_count, v_sample_id;
  END IF;

  SELECT COUNT(*), MIN(id::text) INTO v_bad_count, v_sample_id
  FROM public.seats WHERE institution_id IS NULL;
  IF v_bad_count > 0 THEN
    RAISE EXCEPTION 'Data integrity check failed: % seat(s) have NULL institution_id (sample id: %).', v_bad_count, v_sample_id;
  END IF;

  -- 4. Library sessions with missing/invalid student or seat, or cross-institution mismatch
  SELECT COUNT(*), MIN(ls.id::text) INTO v_bad_count, v_sample_id
  FROM public.library_sessions ls
  LEFT JOIN public.students st ON st.id = ls.student_id
  LEFT JOIN public.seats se ON se.id = ls.seat_id
  WHERE ls.institution_id IS NULL
     OR st.id IS NULL
     OR se.id IS NULL
     OR st.institution_id IS DISTINCT FROM se.institution_id
     OR ls.institution_id IS DISTINCT FROM st.institution_id;
  IF v_bad_count > 0 THEN
    RAISE EXCEPTION 'Data integrity check failed: % library_session(s) have missing student/seat references or cross-institution mismatches (sample id: %).', v_bad_count, v_sample_id;
  END IF;

  -- 5. Library reservations with missing/invalid student or seat, or cross-institution mismatch
  SELECT COUNT(*), MIN(lr.id::text) INTO v_bad_count, v_sample_id
  FROM public.library_reservations lr
  LEFT JOIN public.students st ON st.id = lr.student_id
  LEFT JOIN public.seats se ON se.id = lr.seat_id
  WHERE lr.institution_id IS NULL
     OR st.id IS NULL
     OR se.id IS NULL
     OR st.institution_id IS DISTINCT FROM se.institution_id
     OR lr.institution_id IS DISTINCT FROM st.institution_id;
  IF v_bad_count > 0 THEN
    RAISE EXCEPTION 'Data integrity check failed: % library_reservation(s) have missing student/seat references or cross-institution mismatches (sample id: %).', v_bad_count, v_sample_id;
  END IF;
  -- 6. Duplicate linked profile_id in students (must be 1:1)
  SELECT COUNT(*), MIN(profile_id::text) INTO v_bad_count, v_sample_id
  FROM (
    SELECT profile_id
    FROM public.students
    WHERE profile_id IS NOT NULL
    GROUP BY profile_id
    HAVING COUNT(*) > 1
  ) dup;
  IF v_bad_count > 0 THEN
    RAISE EXCEPTION 'Data integrity check failed: % profile_id(s) are linked to multiple student records (sample profile_id: %).', v_bad_count, v_sample_id;
  END IF;
END $$;

-- Enforce NOT NULL after backfill and integrity validation on tenant-owned operational tables
ALTER TABLE public.students ALTER COLUMN institution_id SET NOT NULL;
ALTER TABLE public.seats ALTER COLUMN institution_id SET NOT NULL;
ALTER TABLE public.library_sessions ALTER COLUMN institution_id SET NOT NULL;
ALTER TABLE public.library_reservations ALTER COLUMN institution_id SET NOT NULL;

-- Expand profiles.role to support super_admin without dropping multi-column CHECK constraints
DO $$
DECLARE
  v_role_attnum int2;
  v_con record;
BEGIN
  SELECT attnum INTO v_role_attnum
  FROM pg_attribute
  WHERE attrelid = 'public.profiles'::regclass
    AND attname = 'role'
    AND NOT attisdropped;

  FOR v_con IN
    SELECT c.conname, c.conkey, pg_get_constraintdef(c.oid) AS def
    FROM pg_constraint c
    WHERE c.conrelid = 'public.profiles'::regclass
      AND c.contype = 'c'
      AND v_role_attnum = ANY (c.conkey)
  LOOP
    IF array_length(v_con.conkey, 1) = 1 THEN
      EXECUTE format('ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS %I', v_con.conname);
    ELSE
      RAISE EXCEPTION 'Combined CHECK constraint % on public.profiles references role alongside other columns (%). Manual inspection required before altering.',
        v_con.conname, v_con.def;
    END IF;
  END LOOP;
END $$;
  ADD CONSTRAINT profiles_role_check
  CHECK (role IN ('super_admin', 'admin', 'librarian', 'student'));

ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_institution_required_for_tenant_roles;

ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_institution_required_for_tenant_roles
  CHECK (
    (role = 'super_admin' AND institution_id IS NULL)
    OR (role IN ('admin', 'librarian', 'student') AND institution_id IS NOT NULL)
  );

-- ------------------------------------------------------------------------------
-- 4. Indexes & Institution-Scoped Unique Constraints
-- ------------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_profiles_institution_id ON public.profiles (institution_id);
CREATE INDEX IF NOT EXISTS idx_students_institution_id ON public.students (institution_id);
CREATE INDEX IF NOT EXISTS idx_seats_institution_id ON public.seats (institution_id);
CREATE INDEX IF NOT EXISTS idx_library_sessions_institution_id ON public.library_sessions (institution_id);
CREATE INDEX IF NOT EXISTS idx_library_sessions_inst_status ON public.library_sessions (institution_id, status);
CREATE INDEX IF NOT EXISTS idx_library_reservations_institution_id ON public.library_reservations (institution_id);
CREATE INDEX IF NOT EXISTS idx_library_reservations_inst_status ON public.library_reservations (institution_id, status);
CREATE INDEX IF NOT EXISTS idx_institution_subscriptions_status ON public.institution_subscriptions (status, trial_ends_at);

-- Drop ONLY legacy single-column global unique constraints/indexes on
-- students(student_id | college_barcode | qr_token) and seats(seat_number).
-- Composite constraints/indexes and unrelated columns (e.g. email, profile_id) are preserved.
DO $$
DECLARE
  v_obj record;
BEGIN
  -- 1. Single-column UNIQUE constraints on students & seats
  FOR v_obj IN
    SELECT c.conname AS name, t.relname AS tbl
    FROM pg_constraint c
    JOIN pg_class t ON c.conrelid = t.oid
    JOIN pg_namespace n ON t.relnamespace = n.oid
    JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = c.conkey[1]
    WHERE n.nspname = 'public'
      AND c.contype = 'u'
      AND array_length(c.conkey, 1) = 1
      AND (
        (t.relname = 'students' AND a.attname IN ('student_id', 'college_barcode', 'qr_token'))
        OR
        (t.relname = 'seats' AND a.attname = 'seat_number')
      )
  LOOP
    EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT IF EXISTS %I', v_obj.tbl, v_obj.name);
  END LOOP;

  -- 2. Standalone single-column or single-column-expression UNIQUE indexes on students & seats
  FOR v_obj IN
    SELECT idx.relname AS index_name
    FROM pg_index i
    JOIN pg_class idx ON idx.oid = i.indexrelid
    JOIN pg_class t ON t.oid = i.indrelid
    JOIN pg_namespace n ON t.relnamespace = n.oid
    WHERE n.nspname = 'public'
      AND i.indisunique = true
      AND NOT i.indisprimary
      AND NOT EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conindid = i.indexrelid)
      AND i.indnatts = 1
      AND NOT (pg_get_indexdef(i.indexrelid) ~* '\yinstitution_id\y')
      AND (
        (
          t.relname = 'students'
          AND (
            -- Either a plain column key on student_id/college_barcode/qr_token
            EXISTS (
              SELECT 1 FROM pg_attribute a
              WHERE a.attrelid = t.oid
                AND a.attnum = (i.indkey::int2[])[1]
                AND a.attname IN ('student_id', 'college_barcode', 'qr_token')
            )
            -- Or an expression index (indkey[1] = 0) referencing only one of those columns
            OR (
              (i.indkey::int2[])[1] = 0
              AND pg_get_indexdef(i.indexrelid) ~* '\y(student_id|college_barcode|qr_token)\y'
              AND NOT (pg_get_indexdef(i.indexrelid) ~* '\y(email|profile_id|id)\y')
            )
          )
        )
        OR
        (
          t.relname = 'seats'
          AND (
            EXISTS (
              SELECT 1 FROM pg_attribute a
              WHERE a.attrelid = t.oid
                AND a.attnum = (i.indkey::int2[])[1]
                AND a.attname = 'seat_number'
            )
            OR (
              (i.indkey::int2[])[1] = 0
              AND pg_get_indexdef(i.indexrelid) ~* '\yseat_number\y'
            )
          )
        )
      )
  LOOP
    EXECUTE format('DROP INDEX IF EXISTS public.%I', v_obj.index_name);
  END LOOP;
END $$;

-- Recreate uniqueness scoped by institution_id
CREATE UNIQUE INDEX IF NOT EXISTS uq_students_institution_student_id
  ON public.students (institution_id, LOWER(TRIM(student_id)));

CREATE UNIQUE INDEX IF NOT EXISTS uq_students_institution_college_barcode
  ON public.students (institution_id, TRIM(college_barcode))
  WHERE college_barcode IS NOT NULL AND TRIM(college_barcode) <> '';

CREATE UNIQUE INDEX IF NOT EXISTS uq_students_institution_qr_token
  ON public.students (institution_id, qr_token);

CREATE UNIQUE INDEX IF NOT EXISTS uq_seats_institution_seat_number
  ON public.seats (institution_id, seat_number);

CREATE UNIQUE INDEX IF NOT EXISTS uq_students_profile_id
  ON public.students (profile_id)
  WHERE profile_id IS NOT NULL;

-- ------------------------------------------------------------------------------
-- 5. Tenant-Aware Security Helper Functions (Non-Recursive SECURITY DEFINER)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.current_institution_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT institution_id
  FROM public.profiles
  WHERE id = auth.uid()
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role
  FROM public.profiles
  WHERE id = auth.uid()
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND role = 'super_admin'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_institution_active(p_institution_id uuid DEFAULT NULL)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.institutions i
    WHERE i.id = COALESCE(p_institution_id, public.current_institution_id())
      AND i.status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_institution_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    JOIN public.institutions i ON i.id = p.institution_id
    WHERE p.id = auth.uid()
      AND p.role = 'admin'
      AND p.institution_id IS NOT NULL
      AND i.status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_staff()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    JOIN public.institutions i ON i.id = p.institution_id
    WHERE p.id = auth.uid()
      AND p.role IN ('admin', 'librarian')
      AND p.institution_id IS NOT NULL
      AND i.status = 'active'
  );
$$;

REVOKE ALL ON FUNCTION public.current_institution_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_institution_id() TO authenticated;

REVOKE ALL ON FUNCTION public.current_user_role() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_user_role() TO authenticated;

REVOKE ALL ON FUNCTION public.is_super_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_super_admin() TO authenticated;

REVOKE ALL ON FUNCTION public.is_institution_active(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_institution_active(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.is_institution_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_institution_admin() TO authenticated;

REVOKE ALL ON FUNCTION public.is_staff() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_staff() TO authenticated;

-- Default institution_id on insert for unmodified tenant-scoped frontend callers
-- (RLS WITH CHECK still enforces institution_id = current_institution_id())
ALTER TABLE public.students
  ALTER COLUMN institution_id SET DEFAULT public.current_institution_id();

ALTER TABLE public.seats
  ALTER COLUMN institution_id SET DEFAULT public.current_institution_id();

ALTER TABLE public.library_sessions
  ALTER COLUMN institution_id SET DEFAULT public.current_institution_id();

ALTER TABLE public.library_reservations
  ALTER COLUMN institution_id SET DEFAULT public.current_institution_id();

-- ------------------------------------------------------------------------------
-- 6. Privilege Escalation & Cross-Tenant Integrity Triggers
-- ------------------------------------------------------------------------------
-- Safely derive institution_id for unprofiled linked student fallback inserts
-- (never trusts frontend input; never applies to super_admin or staff roles)
CREATE OR REPLACE FUNCTION public.assign_linked_student_institution_on_profile_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_linked_inst uuid;
BEGIN
  IF NEW.role = 'student'
     AND NEW.institution_id IS NULL
     AND auth.uid() IS NOT NULL
     AND NEW.id = auth.uid()
     AND NOT is_super_admin() THEN
    SELECT s.institution_id INTO v_linked_inst
    FROM public.students s
    WHERE s.profile_id = auth.uid()
    LIMIT 1;

    IF v_linked_inst IS NOT NULL THEN
      NEW.institution_id := v_linked_inst;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tr_assign_linked_student_institution_on_profile_insert ON public.profiles;
CREATE TRIGGER tr_assign_linked_student_institution_on_profile_insert
BEFORE INSERT ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.assign_linked_student_institution_on_profile_insert();

CREATE OR REPLACE FUNCTION public.prevent_profile_role_escalation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_internal_bypass boolean := current_setting('app.internal_profile_update', true) = 'on';
BEGIN
  IF v_internal_bypass OR is_super_admin() THEN
    RETURN NEW;
  END IF;

  -- Prevent any non-super-admin from changing institution_id
  IF NEW.institution_id IS DISTINCT FROM OLD.institution_id THEN
    RAISE EXCEPTION 'Unauthorized: You are not permitted to change your institution.';
  END IF;

  -- Prevent unauthorized role changes
  IF NEW.role IS DISTINCT FROM OLD.role THEN
    IF NOT is_institution_admin() THEN
      RAISE EXCEPTION 'Unauthorized: You are not permitted to change your account role.';
    END IF;

    IF NEW.role = 'super_admin' OR OLD.role = 'super_admin' THEN
      RAISE EXCEPTION 'Unauthorized: Only a platform Super Admin can assign or modify the super_admin role.';
    END IF;

    IF OLD.role = 'admin' AND OLD.id <> auth.uid() THEN
      RAISE EXCEPTION 'Unauthorized: Institution admins cannot modify another admin''s role.';
    END IF;

    IF OLD.institution_id IS DISTINCT FROM current_institution_id() THEN
      RAISE EXCEPTION 'Unauthorized: You cannot modify roles outside your institution.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tr_prevent_profile_role_escalation ON public.profiles;
CREATE TRIGGER tr_prevent_profile_role_escalation
BEFORE UPDATE ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.prevent_profile_role_escalation();

-- Protect restricted institution fields from non-super-admin updates
CREATE OR REPLACE FUNCTION public.protect_institution_restricted_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF is_super_admin() THEN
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

DROP TRIGGER IF EXISTS tr_protect_institution_restricted_fields ON public.institutions;
CREATE TRIGGER tr_protect_institution_restricted_fields
BEFORE UPDATE ON public.institutions
FOR EACH ROW
EXECUTE FUNCTION public.protect_institution_restricted_fields();

-- Enforce cross-table institution consistency on library_sessions
CREATE OR REPLACE FUNCTION public.enforce_session_institution_consistency()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_student_inst uuid;
  v_seat_inst uuid;
BEGIN
  SELECT institution_id INTO v_student_inst FROM public.students WHERE id = NEW.student_id;
  SELECT institution_id INTO v_seat_inst FROM public.seats WHERE id = NEW.seat_id;

  IF v_student_inst IS NULL OR v_seat_inst IS NULL THEN
    RAISE EXCEPTION 'Invalid student_id or seat_id reference.';
  END IF;

  IF NEW.institution_id IS DISTINCT FROM v_student_inst OR NEW.institution_id IS DISTINCT FROM v_seat_inst THEN
    RAISE EXCEPTION 'Cross-institution reference denied: student, seat, and session must belong to the same institution.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tr_enforce_session_institution_consistency ON public.library_sessions;
CREATE TRIGGER tr_enforce_session_institution_consistency
BEFORE INSERT OR UPDATE ON public.library_sessions
FOR EACH ROW
EXECUTE FUNCTION public.enforce_session_institution_consistency();

-- Enforce cross-table institution consistency on library_reservations
CREATE OR REPLACE FUNCTION public.enforce_reservation_institution_consistency()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_student_inst uuid;
  v_seat_inst uuid;
BEGIN
  SELECT institution_id INTO v_student_inst FROM public.students WHERE id = NEW.student_id;
  SELECT institution_id INTO v_seat_inst FROM public.seats WHERE id = NEW.seat_id;

  IF v_student_inst IS NULL OR v_seat_inst IS NULL THEN
    RAISE EXCEPTION 'Invalid student_id or seat_id reference.';
  END IF;

  IF NEW.institution_id IS DISTINCT FROM v_student_inst OR NEW.institution_id IS DISTINCT FROM v_seat_inst THEN
    RAISE EXCEPTION 'Cross-institution reference denied: student, seat, and reservation must belong to the same institution.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tr_enforce_reservation_institution_consistency ON public.library_reservations;
CREATE TRIGGER tr_enforce_reservation_institution_consistency
BEFORE INSERT OR UPDATE ON public.library_reservations
FOR EACH ROW
EXECUTE FUNCTION public.enforce_reservation_institution_consistency();

-- Prevent early reservation expiry and immutable-field tampering across all update paths
CREATE OR REPLACE FUNCTION public.protect_reservation_early_expiry()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  -- Block ordinary students from tampering with immutable reservation fields
  IF (
    NEW.expires_at IS DISTINCT FROM OLD.expires_at
    OR NEW.reserved_at IS DISTINCT FROM OLD.reserved_at
    OR NEW.student_id IS DISTINCT FROM OLD.student_id
    OR NEW.seat_id IS DISTINCT FROM OLD.seat_id
  ) THEN
    IF auth.uid() IS NOT NULL AND NOT public.is_staff() THEN
      RAISE EXCEPTION 'Unauthorized: Only library staff can modify reservation timing or assignment fields.';
    END IF;
  END IF;

  -- Enforce 30-minute hold before a reservation can transition to expired
  IF OLD.status = 'reserved'
     AND NEW.status = 'expired'
     AND (OLD.expires_at IS NULL OR OLD.expires_at > now()) THEN
    RAISE EXCEPTION 'Reservation has not expired yet (RESERVATION_NOT_EXPIRED).';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_reservation_early_expiry() FROM PUBLIC;

DROP TRIGGER IF EXISTS tr_protect_reservation_early_expiry ON public.library_reservations;
CREATE TRIGGER tr_protect_reservation_early_expiry
BEFORE UPDATE ON public.library_reservations
FOR EACH ROW
EXECUTE FUNCTION public.protect_reservation_early_expiry();

-- ------------------------------------------------------------------------------
-- 7. Row Level Security Policies (Tenant-Isolated)
-- ------------------------------------------------------------------------------

-- 7a. public.institutions (no DELETE granted; use status = 'suspended' | 'archived')
REVOKE ALL ON public.institutions FROM PUBLIC, anon;
REVOKE DELETE ON public.institutions FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON public.institutions TO authenticated;
ALTER TABLE public.institutions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Institutions read access" ON public.institutions;
CREATE POLICY "Institutions read access"
ON public.institutions
FOR SELECT
TO authenticated
USING (
  is_super_admin() OR id = current_institution_id()
);

DROP POLICY IF EXISTS "Institutions update access" ON public.institutions;
CREATE POLICY "Institutions update access"
ON public.institutions
FOR UPDATE
TO authenticated
USING (
  is_super_admin() OR (id = current_institution_id() AND is_institution_admin())
)
WITH CHECK (
  is_super_admin() OR (id = current_institution_id() AND is_institution_admin())
);

DROP POLICY IF EXISTS "Super admin insert institutions" ON public.institutions;
CREATE POLICY "Super admin insert institutions"
ON public.institutions
FOR INSERT
TO authenticated
WITH CHECK (is_super_admin());

DROP POLICY IF EXISTS "Super admin delete institutions" ON public.institutions;

-- 7b. public.subscription_plans
REVOKE ALL ON public.subscription_plans FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.subscription_plans TO authenticated;
ALTER TABLE public.subscription_plans ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated read active plans" ON public.subscription_plans;
CREATE POLICY "Authenticated read active plans"
ON public.subscription_plans
FOR SELECT
TO authenticated
USING (is_active = true OR is_super_admin());

DROP POLICY IF EXISTS "Super admin manage plans" ON public.subscription_plans;
CREATE POLICY "Super admin manage plans"
ON public.subscription_plans
FOR ALL
TO authenticated
USING (is_super_admin())
WITH CHECK (is_super_admin());

-- 7c. public.institution_subscriptions
REVOKE ALL ON public.institution_subscriptions FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.institution_subscriptions TO authenticated;
ALTER TABLE public.institution_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Tenant read own subscription" ON public.institution_subscriptions;
CREATE POLICY "Tenant read own subscription"
ON public.institution_subscriptions
FOR SELECT
TO authenticated
USING (
  is_super_admin() OR institution_id = current_institution_id()
);

DROP POLICY IF EXISTS "Super admin manage subscriptions" ON public.institution_subscriptions;
CREATE POLICY "Super admin manage subscriptions"
ON public.institution_subscriptions
FOR ALL
TO authenticated
USING (is_super_admin())
WITH CHECK (is_super_admin());

-- Drop ALL pre-existing permissive/restrictive RLS policies on the 5 tenant operational tables
-- so no legacy policy can combine via OR to leak cross-institution data.
DO $$
DECLARE
  v_pol record;
BEGIN
  FOR v_pol IN
    SELECT schemaname, tablename, policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN ('profiles', 'students', 'seats', 'library_sessions', 'library_reservations')
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I', v_pol.policyname, v_pol.schemaname, v_pol.tablename);
  END LOOP;
END $$;

-- 7d. public.profiles
REVOKE ALL ON public.profiles FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE ON public.profiles TO authenticated;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own profile" ON public.profiles;
CREATE POLICY "Users can view own profile"
ON public.profiles
FOR SELECT
TO authenticated
USING (
  is_super_admin()
  OR auth.uid() = id
  OR (is_staff() AND institution_id = current_institution_id())
);

DROP POLICY IF EXISTS "Users can insert own profile" ON public.profiles;
CREATE POLICY "Users can insert own profile"
ON public.profiles
FOR INSERT
TO authenticated
WITH CHECK (
  is_super_admin()
  OR (
    auth.uid() = id
    AND role = 'student'
    AND institution_id = (
      SELECT s.institution_id
      FROM public.students s
      WHERE s.profile_id = auth.uid()
      LIMIT 1
    )
  )
);

DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;
CREATE POLICY "Users can update own profile"
ON public.profiles
FOR UPDATE
TO authenticated
USING (
  is_super_admin()
  OR auth.uid() = id
  OR (is_institution_admin() AND institution_id = current_institution_id())
)
WITH CHECK (
  is_super_admin()
  OR (
    auth.uid() = id
    AND institution_id = current_institution_id()
    AND role = current_user_role()
  )
  OR (
    is_institution_admin()
    AND institution_id = current_institution_id()
    AND role IN ('admin', 'librarian', 'student')
  )
);

-- 7e. public.students
REVOKE ALL ON public.students FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.students TO authenticated;
ALTER TABLE public.students ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow staff and linked students read access" ON public.students;
CREATE POLICY "Allow staff and linked students read access"
ON public.students
FOR SELECT
TO authenticated
USING (
  (is_staff() AND institution_id = current_institution_id() AND is_institution_active(institution_id))
  OR (
    profile_id = auth.uid()
    AND (
      (current_institution_id() IS NULL AND is_institution_active(institution_id))
      OR (institution_id = current_institution_id() AND is_institution_active(institution_id))
    )
  )
);

DROP POLICY IF EXISTS "Staff can insert institution students" ON public.students;
CREATE POLICY "Staff can insert institution students"
ON public.students
FOR INSERT
TO authenticated
WITH CHECK (
  is_staff() AND institution_id = current_institution_id() AND is_institution_active(institution_id)
);

DROP POLICY IF EXISTS "Staff can update institution students" ON public.students;
CREATE POLICY "Staff can update institution students"
ON public.students
FOR UPDATE
TO authenticated
USING (
  is_staff() AND institution_id = current_institution_id() AND is_institution_active(institution_id)
)
WITH CHECK (
  is_staff() AND institution_id = current_institution_id() AND is_institution_active(institution_id)
);

DROP POLICY IF EXISTS "Staff can delete institution students" ON public.students;
CREATE POLICY "Staff can delete institution students"
ON public.students
FOR DELETE
TO authenticated
USING (
  is_staff() AND institution_id = current_institution_id() AND is_institution_active(institution_id)
);

-- 7f. public.seats
REVOKE ALL ON public.seats FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.seats TO authenticated;
ALTER TABLE public.seats ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Institution members can view seats" ON public.seats;
CREATE POLICY "Institution members can view seats"
ON public.seats
FOR SELECT
TO authenticated
USING (
  institution_id = current_institution_id() AND is_institution_active(institution_id)
);

DROP POLICY IF EXISTS "Staff can insert institution seats" ON public.seats;
CREATE POLICY "Staff can insert institution seats"
ON public.seats
FOR INSERT
TO authenticated
WITH CHECK (
  is_staff() AND institution_id = current_institution_id() AND is_institution_active(institution_id)
);

DROP POLICY IF EXISTS "Allow staff and reserving student to update seat status" ON public.seats;
CREATE POLICY "Allow staff and reserving student to update seat status"
ON public.seats
FOR UPDATE
TO authenticated
USING (
  is_staff()
  AND institution_id = current_institution_id()
  AND is_institution_active(institution_id)
)
WITH CHECK (
  is_staff()
  AND institution_id = current_institution_id()
  AND is_institution_active(institution_id)
  AND status IN ('free', 'occupied', 'reserved', 'maintenance')
);

DROP POLICY IF EXISTS "Staff can delete institution seats" ON public.seats;
CREATE POLICY "Staff can delete institution seats"
ON public.seats
FOR DELETE
TO authenticated
USING (
  is_staff() AND institution_id = current_institution_id() AND is_institution_active(institution_id)
);

-- 7g. public.library_sessions
REVOKE ALL ON public.library_sessions FROM PUBLIC, anon;
REVOKE DELETE ON public.library_sessions FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON public.library_sessions TO authenticated;
ALTER TABLE public.library_sessions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow staff and session owner read access" ON public.library_sessions;
CREATE POLICY "Allow staff and session owner read access"
ON public.library_sessions
FOR SELECT
TO authenticated
USING (
  institution_id = current_institution_id()
  AND is_institution_active(institution_id)
  AND (
    is_staff()
    OR student_id IN (
      SELECT id FROM public.students
      WHERE profile_id = auth.uid() AND institution_id = current_institution_id()
    )
  )
);

DROP POLICY IF EXISTS "Allow staff and session owner insert access" ON public.library_sessions;
CREATE POLICY "Allow staff and session owner insert access"
ON public.library_sessions
FOR INSERT
TO authenticated
WITH CHECK (
  is_staff()
  AND institution_id = current_institution_id()
  AND is_institution_active(institution_id)
);

DROP POLICY IF EXISTS "Allow staff and session owner update access" ON public.library_sessions;
CREATE POLICY "Allow staff and session owner update access"
ON public.library_sessions
FOR UPDATE
TO authenticated
USING (
  is_staff()
  AND institution_id = current_institution_id()
  AND is_institution_active(institution_id)
)
WITH CHECK (
  is_staff()
  AND institution_id = current_institution_id()
  AND is_institution_active(institution_id)
);

-- 7h. public.library_reservations
REVOKE ALL ON public.library_reservations FROM PUBLIC, anon;
REVOKE DELETE ON public.library_reservations FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON public.library_reservations TO authenticated;
ALTER TABLE public.library_reservations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow staff and reservation owner read access" ON public.library_reservations;
CREATE POLICY "Allow staff and reservation owner read access"
ON public.library_reservations
FOR SELECT
TO authenticated
USING (
  institution_id = current_institution_id()
  AND is_institution_active(institution_id)
  AND (
    is_staff()
    OR student_id IN (
      SELECT id FROM public.students
      WHERE profile_id = auth.uid() AND institution_id = current_institution_id()
    )
  )
);

DROP POLICY IF EXISTS "Allow students and staff to insert reservation" ON public.library_reservations;
CREATE POLICY "Allow students and staff to insert reservation"
ON public.library_reservations
FOR INSERT
TO authenticated
WITH CHECK (
  is_staff()
  AND institution_id = current_institution_id()
  AND is_institution_active(institution_id)
);

DROP POLICY IF EXISTS "Allow students and staff to update reservation" ON public.library_reservations;
CREATE POLICY "Allow students and staff to update reservation"
ON public.library_reservations
FOR UPDATE
TO authenticated
USING (
  is_staff()
  AND institution_id = current_institution_id()
  AND is_institution_active(institution_id)
)
WITH CHECK (
  is_staff()
  AND institution_id = current_institution_id()
  AND is_institution_active(institution_id)
);

-- ------------------------------------------------------------------------------
-- 8. Tenant-Aware RPC Functions (Preserving Existing Contracts & 30-Min Window)
-- ------------------------------------------------------------------------------

-- 8a. link_student_account (backwards-compatible optional p_institution_code)
DROP FUNCTION IF EXISTS public.link_student_account(text, text, text);
CREATE OR REPLACE FUNCTION public.link_student_account(
  p_student_id text,
  p_college_barcode text,
  p_full_name text DEFAULT NULL,
  p_institution_code text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_existing_profile public.profiles%ROWTYPE;
  v_institution public.institutions%ROWTYPE;
  v_student public.students%ROWTYPE;
  v_match_count integer;
BEGIN
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'UNAUTHENTICATED',
      'error', 'Authentication required. Please sign in.'
    );
  END IF;

  -- Serialize concurrent linking attempts by the same authenticated user across different student rows
  PERFORM pg_advisory_xact_lock(hashtext('link_student_account:' || v_user_id::text));

  IF p_student_id IS NULL OR TRIM(p_student_id) = '' THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'INVALID_STUDENT_ID',
      'error', 'Student ID is required.'
    );
  END IF;

  IF p_college_barcode IS NULL OR TRIM(p_college_barcode) = '' THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'INVALID_BARCODE',
      'error', 'College barcode is required.'
    );
  END IF;

  SELECT * INTO v_existing_profile
  FROM public.profiles
  WHERE id = v_user_id;

  IF FOUND THEN
    IF v_existing_profile.role IN ('super_admin', 'admin', 'librarian') THEN
      RETURN jsonb_build_object(
        'success', false,
        'code', 'FORBIDDEN',
        'error', 'Staff or Super Admin accounts cannot be linked to a student record.'
      );
    END IF;

    IF v_existing_profile.role IS DISTINCT FROM 'student' THEN
      RETURN jsonb_build_object(
        'success', false,
        'code', 'FORBIDDEN',
        'error', 'Existing account role cannot be reassigned to student.'
      );
    END IF;
  END IF;

  IF EXISTS (SELECT 1 FROM public.students WHERE profile_id = v_user_id) THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'ACCOUNT_ALREADY_LINKED',
      'error', 'This account is already linked to another student record.'
    );
  END IF;

  IF p_institution_code IS NOT NULL AND TRIM(p_institution_code) <> '' THEN
    SELECT * INTO v_institution
    FROM public.institutions
    WHERE UPPER(TRIM(code)) = UPPER(TRIM(p_institution_code))
      AND status = 'active'
    LIMIT 1;

    IF NOT FOUND THEN
      RETURN jsonb_build_object(
        'success', false,
        'code', 'INSTITUTION_NOT_FOUND',
        'error', 'No active institution found matching the provided institution code.'
      );
    END IF;

    SELECT * INTO v_student
    FROM public.students
    WHERE institution_id = v_institution.id
      AND LOWER(TRIM(student_id)) = LOWER(TRIM(p_student_id))
    LIMIT 1
    FOR UPDATE;
  ELSE
    SELECT COUNT(*) INTO v_match_count
    FROM public.students
    WHERE LOWER(TRIM(student_id)) = LOWER(TRIM(p_student_id))
      AND college_barcode IS NOT NULL
      AND TRIM(college_barcode) <> ''
      AND TRIM(college_barcode) = TRIM(p_college_barcode);

    IF v_match_count > 1 THEN
      RETURN jsonb_build_object(
        'success', false,
        'code', 'INSTITUTION_CODE_REQUIRED',
        'error', 'Multiple institutions match these student credentials. Please provide your Institution Code.'
      );
    END IF;

    SELECT * INTO v_student
    FROM public.students
    WHERE LOWER(TRIM(student_id)) = LOWER(TRIM(p_student_id))
      AND college_barcode IS NOT NULL
      AND TRIM(college_barcode) <> ''
      AND TRIM(college_barcode) = TRIM(p_college_barcode)
    LIMIT 1
    FOR UPDATE;
  END IF;

  IF v_student.id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'STUDENT_NOT_FOUND',
      'error', 'No library record found matching Student ID ' || quote_literal(p_student_id) || '. Please verify with the library desk.'
    );
  END IF;

  IF NOT public.is_institution_active(v_student.institution_id) THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'INSTITUTION_INACTIVE',
      'error', 'This institution is currently inactive. Please contact your library administrator.'
    );
  END IF;

  IF v_student.college_barcode IS NULL
     OR TRIM(v_student.college_barcode) = ''
     OR TRIM(v_student.college_barcode) IS DISTINCT FROM TRIM(p_college_barcode) THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'BARCODE_MISMATCH',
      'error', 'The college barcode provided does not match the library record on file for this Student ID.'
    );
  END IF;

  IF v_existing_profile.id IS NOT NULL
     AND v_existing_profile.institution_id IS NOT NULL
     AND v_existing_profile.institution_id IS DISTINCT FROM v_student.institution_id THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'INSTITUTION_MISMATCH',
      'error', 'This account belongs to a different institution and cannot be reassigned.'
    );
  END IF;

  IF v_student.status IS DISTINCT FROM 'active' THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'STUDENT_INACTIVE',
      'error', 'This student record is currently marked inactive. Please visit the library circulation desk.'
    );
  END IF;

  IF v_student.profile_id IS NOT NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'STUDENT_ALREADY_LINKED',
      'error', 'This student record is already linked to an existing account.'
    );
  END IF;

  -- Internal trusted update to profiles.role and profiles.institution_id
  BEGIN
    PERFORM set_config('app.internal_profile_update', 'on', true);

    INSERT INTO public.profiles (id, role, full_name, institution_id)
    VALUES (
      v_user_id,
      'student',
      COALESCE(NULLIF(TRIM(p_full_name), ''), v_student.full_name),
      v_student.institution_id
    )
    ON CONFLICT (id) DO UPDATE
    SET
      role = 'student',
      institution_id = COALESCE(public.profiles.institution_id, v_student.institution_id),
      full_name = COALESCE(NULLIF(TRIM(p_full_name), ''), public.profiles.full_name, v_student.full_name);

    PERFORM set_config('app.internal_profile_update', 'off', true);
  EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('app.internal_profile_update', 'off', true);
    RAISE;
  END;

  UPDATE public.students
  SET
    profile_id = v_user_id,
    updated_at = now()
  WHERE id = v_student.id;

  RETURN jsonb_build_object(
    'success', true,
    'student_id', v_student.student_id,
    'full_name', v_student.full_name,
    'institution_id', v_student.institution_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.link_student_account(text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.link_student_account(text, text, text, text) TO authenticated;

-- 8b. create_student_seat_reservation (preserves exact 30-min window & FOR UPDATE lock)
CREATE OR REPLACE FUNCTION public.create_student_seat_reservation(
  p_student_id uuid,
  p_seat_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_student public.students%ROWTYPE;
  v_seat public.seats%ROWTYPE;
  v_existing_res public.library_reservations%ROWTYPE;
  v_existing_session public.library_sessions%ROWTYPE;
  v_new_res public.library_reservations%ROWTYPE;
  v_caller_id uuid := auth.uid();
  v_caller_inst uuid := current_institution_id();
  v_is_authorized boolean := false;
BEGIN
  IF v_caller_id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'UNAUTHENTICATED',
      'error', 'Authentication required. Please sign in.'
    );
  END IF;

  SELECT * INTO v_student
  FROM public.students
  WHERE id = p_student_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'STUDENT_NOT_FOUND',
      'error', 'Student record not found.'
    );
  END IF;

  IF v_caller_inst IS NULL OR v_student.institution_id IS DISTINCT FROM v_caller_inst THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'FORBIDDEN',
      'error', 'Cross-institution access denied.'
    );
  END IF;

  IF NOT public.is_institution_active(v_caller_inst) THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'INSTITUTION_INACTIVE',
      'error', 'This institution is currently inactive.'
    );
  END IF;

  IF is_staff() THEN
    v_is_authorized := true;
  ELSIF v_student.profile_id = v_caller_id THEN
    v_is_authorized := true;
  END IF;

  IF NOT v_is_authorized THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'FORBIDDEN',
      'error', 'You are not authorized to create a reservation for this student.'
    );
  END IF;

  IF v_student.status = 'inactive' THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'STUDENT_INACTIVE',
      'error', 'This student record is currently inactive and cannot reserve a seat.'
    );
  END IF;

  SELECT * INTO v_existing_session
  FROM public.library_sessions
  WHERE student_id = p_student_id
    AND institution_id = v_caller_inst
    AND status = 'active'
  LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'ALREADY_INSIDE',
      'error', 'You currently have an active study session inside the library. Reservations are only for students outside.'
    );
  END IF;

  IF v_student.status IS DISTINCT FROM 'active' THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'STUDENT_INACTIVE',
      'error', 'Only active students outside the library can reserve a seat.'
    );
  END IF;

  -- Auto-expire any stale expired reservations for this student and release their seats
  FOR v_existing_res IN
    SELECT *
    FROM public.library_reservations
    WHERE student_id = p_student_id
      AND institution_id = v_caller_inst
      AND status = 'reserved'
      AND expires_at IS NOT NULL
      AND expires_at <= now()
    FOR UPDATE
  LOOP
    UPDATE public.library_reservations
    SET status = 'expired'
    WHERE id = v_existing_res.id;

    UPDATE public.seats
    SET
      status = 'free',
      updated_at = now()
    WHERE id = v_existing_res.seat_id
      AND institution_id = v_caller_inst
      AND status = 'reserved';
  END LOOP;

  SELECT * INTO v_existing_res
  FROM public.library_reservations
  WHERE student_id = p_student_id
    AND institution_id = v_caller_inst
    AND status = 'reserved'
    AND (expires_at IS NULL OR expires_at > now())
  LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'ALREADY_HAS_RESERVATION',
      'error', 'You already have an active seat reservation. Please use or cancel your existing reservation before creating a new one.'
    );
  END IF;

  -- Lock seat row exclusively to prevent race conditions
  SELECT * INTO v_seat
  FROM public.seats
  WHERE id = p_seat_id
    AND institution_id = v_caller_inst
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'SEAT_NOT_FOUND',
      'error', 'The requested seat could not be found in your institution.'
    );
  END IF;

  -- If the target seat is marked 'reserved' only by an already-expired reservation, expire it and free the seat
  IF v_seat.status = 'reserved' THEN
    SELECT * INTO v_existing_res
    FROM public.library_reservations
    WHERE seat_id = p_seat_id
      AND institution_id = v_caller_inst
      AND status = 'reserved'
      AND expires_at IS NOT NULL
      AND expires_at <= now()
    ORDER BY created_at DESC
    LIMIT 1
    FOR UPDATE;

    IF FOUND AND NOT EXISTS (
      SELECT 1 FROM public.library_reservations
      WHERE seat_id = p_seat_id
        AND institution_id = v_caller_inst
        AND status = 'reserved'
        AND (expires_at IS NULL OR expires_at > now())
    ) THEN
      UPDATE public.library_reservations
      SET status = 'expired'
      WHERE id = v_existing_res.id;

      UPDATE public.seats
      SET
        status = 'free',
        updated_at = now()
      WHERE id = p_seat_id
        AND institution_id = v_caller_inst;

      v_seat.status := 'free';
    END IF;
  END IF;

  IF v_seat.status <> 'free' THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'SEAT_NOT_AVAILABLE',
      'error', 'Seat ' || v_seat.seat_number || ' is no longer available (status: ' || v_seat.status || '). Please choose another seat.'
    );
  END IF;

  INSERT INTO public.library_reservations (
    institution_id,
    student_id,
    seat_id,
    reserved_at,
    expires_at,
    status
  ) VALUES (
    v_caller_inst,
    p_student_id,
    p_seat_id,
    now(),
    now() + interval '30 minutes',
    'reserved'
  ) RETURNING * INTO v_new_res;

  UPDATE public.seats
  SET
    status = 'reserved',
    updated_at = now()
  WHERE id = p_seat_id
    AND institution_id = v_caller_inst;

  RETURN jsonb_build_object(
    'success', true,
    'reservation', jsonb_build_object(
      'id', v_new_res.id,
      'institution_id', v_new_res.institution_id,
      'student_id', v_new_res.student_id,
      'seat_id', v_new_res.seat_id,
      'reserved_at', v_new_res.reserved_at,
      'expires_at', v_new_res.expires_at,
      'status', v_new_res.status,
      'created_at', v_new_res.created_at
    ),
    'seat', jsonb_build_object(
      'id', v_seat.id,
      'seat_number', v_seat.seat_number,
      'section', v_seat.section,
      'status', 'reserved'
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_student_seat_reservation(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_student_seat_reservation(uuid, uuid) TO authenticated;

-- 8c. cancel_student_seat_reservation
CREATE OR REPLACE FUNCTION public.cancel_student_seat_reservation(
  p_reservation_id uuid,
  p_student_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_res public.library_reservations%ROWTYPE;
  v_caller_id uuid := auth.uid();
  v_caller_inst uuid := current_institution_id();
BEGIN
  IF v_caller_id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'UNAUTHENTICATED',
      'error', 'Authentication required.'
    );
  END IF;

  IF NOT public.is_institution_active(v_caller_inst) THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'INSTITUTION_INACTIVE',
      'error', 'This institution is currently inactive.'
    );
  END IF;

  SELECT * INTO v_res
  FROM public.library_reservations
  WHERE id = p_reservation_id
    AND institution_id = v_caller_inst
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'NOT_FOUND',
      'error', 'Reservation not found.'
    );
  END IF;

  IF NOT (
    is_staff()
    OR (
      v_res.student_id = p_student_id
      AND EXISTS (
        SELECT 1 FROM public.students
        WHERE id = p_student_id
          AND profile_id = v_caller_id
          AND institution_id = v_caller_inst
      )
    )
  ) THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'FORBIDDEN',
      'error', 'You are not authorized to cancel this reservation.'
    );
  END IF;

  IF v_res.status = 'reserved' THEN
    UPDATE public.library_reservations
    SET
      status = 'cancelled',
      cancelled_at = now()
    WHERE id = p_reservation_id;

    UPDATE public.seats
    SET
      status = 'free',
      updated_at = now()
    WHERE id = v_res.seat_id
      AND institution_id = v_caller_inst
      AND status = 'reserved';
  END IF;

  RETURN jsonb_build_object('success', true);
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_student_seat_reservation(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cancel_student_seat_reservation(uuid, uuid) TO authenticated;

-- 8d. expire_student_seat_reservation
CREATE OR REPLACE FUNCTION public.expire_student_seat_reservation(
  p_reservation_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_res public.library_reservations%ROWTYPE;
  v_caller_id uuid := auth.uid();
  v_caller_inst uuid := current_institution_id();
BEGIN
  IF v_caller_id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'UNAUTHENTICATED',
      'error', 'Authentication required.'
    );
  END IF;

  IF NOT public.is_institution_active(v_caller_inst) THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'INSTITUTION_INACTIVE',
      'error', 'This institution is currently inactive.'
    );
  END IF;

  SELECT * INTO v_res
  FROM public.library_reservations
  WHERE id = p_reservation_id
    AND institution_id = v_caller_inst
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'NOT_FOUND',
      'error', 'Reservation not found.'
    );
  END IF;

  IF NOT (
    is_staff()
    OR EXISTS (
      SELECT 1 FROM public.students
      WHERE id = v_res.student_id
        AND profile_id = v_caller_id
        AND institution_id = v_caller_inst
    )
  ) THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'FORBIDDEN',
      'error', 'You are not authorized to expire this reservation.'
    );
  END IF;

  IF v_res.status = 'reserved' THEN
    IF v_res.expires_at IS NULL OR v_res.expires_at > now() THEN
      RETURN jsonb_build_object(
        'success', false,
        'code', 'RESERVATION_NOT_EXPIRED',
        'error', 'This reservation has not expired yet and cannot be released early.'
      );
    END IF;

    UPDATE public.library_reservations
    SET status = 'expired'
    WHERE id = p_reservation_id;

    UPDATE public.seats
    SET
      status = 'free',
      updated_at = now()
    WHERE id = v_res.seat_id
      AND institution_id = v_caller_inst
      AND status = 'reserved';
  END IF;

  RETURN jsonb_build_object('success', true);
END;
$$;

REVOKE ALL ON FUNCTION public.expire_student_seat_reservation(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.expire_student_seat_reservation(uuid) TO authenticated;

-- ------------------------------------------------------------------------------
-- 9. Initial Super Admin Provisioning (Manual / Service Role Only)
-- ------------------------------------------------------------------------------
-- Run manually in Supabase SQL Editor (postgres / service_role) for an existing
-- auth.users account. Never expose this to authenticated clients:
--
-- INSERT INTO public.profiles (id, role, full_name, institution_id)
-- VALUES ('<auth_user_uuid>'::uuid, 'super_admin', 'Platform Super Admin', NULL)
-- ON CONFLICT (id) DO UPDATE
-- SET role = 'super_admin', institution_id = NULL;

COMMIT;
