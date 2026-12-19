-- ==============================================================================
-- LibSync: Test Environment Base Schema & Synthetic Seed (libsync-smart-library-test)
-- ==============================================================================
-- PURPOSE:
--   Initializes a blank Supabase test project with the pre-SaaS base tables,
--   is_staff() helper, baseline policies, 48 synthetic seats, and synthetic
--   student records (zero real student PII).
--
-- EXECUTION ORDER ON A BLANK TEST PROJECT:
--   1. supabase/test_bootstrap.sql      (this file)
--   2. supabase/security_hardening.sql
--   3. supabase/student_linking.sql
--   4. supabase/library_sessions_rls.sql
--   5. supabase/seat_reservations.sql
--   6. (Optional) Create test auth users in Supabase Auth + profiles for admin/librarian
--   7. Verify baseline LibSync works, then run supabase/multi_tenant_saas.sql
--
-- NOTE ON ASSUMPTIONS:
--   Column names and types are derived from src/types/index.ts, src/services/*,
--   and supabase/*.sql. Run the read-only production schema verification queries
--   first if you want to confirm exact defaults/constraints against production.
-- ==============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ------------------------------------------------------------------------------
-- 1. Base Tables
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'student' CHECK (role IN ('admin', 'librarian', 'student')),
  full_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.students (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id text NOT NULL UNIQUE,
  full_name text NOT NULL,
  department text NOT NULL,
  year integer NOT NULL CHECK (year BETWEEN 1 AND 6),
  division text,
  email text,
  qr_token text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('inside', 'active', 'inactive')),
  college_barcode text UNIQUE,
  profile_id uuid UNIQUE REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.seats (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seat_number text NOT NULL UNIQUE,
  section text NOT NULL CHECK (section IN ('A', 'B', 'C', 'D')),
  status text NOT NULL DEFAULT 'free' CHECK (status IN ('free', 'occupied', 'maintenance', 'reserved')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.library_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE RESTRICT,
  seat_id uuid NOT NULL REFERENCES public.seats(id) ON DELETE RESTRICT,
  entry_time timestamptz NOT NULL DEFAULT now(),
  exit_time timestamptz,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.library_reservations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE RESTRICT,
  seat_id uuid NOT NULL REFERENCES public.seats(id) ON DELETE RESTRICT,
  reserved_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  status text NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved', 'fulfilled', 'expired', 'cancelled')),
  fulfilled_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ------------------------------------------------------------------------------
-- 2. Base Helper Function: public.is_staff()
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_staff()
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
      AND role IN ('admin', 'librarian')
  );
$$;

REVOKE ALL ON FUNCTION public.is_staff() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_staff() TO authenticated;

-- ------------------------------------------------------------------------------
-- 3. Baseline Grants & Policies (Complemented by existing supabase/*.sql scripts)
-- ------------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE ON public.profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.students TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.seats TO authenticated;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seats ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.library_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.library_reservations ENABLE ROW LEVEL SECURITY;

-- Baseline students write policies for staff (SELECT is configured by student_linking.sql)
DROP POLICY IF EXISTS "Staff can insert students" ON public.students;
CREATE POLICY "Staff can insert students"
ON public.students FOR INSERT TO authenticated
WITH CHECK (is_staff());

DROP POLICY IF EXISTS "Staff can update students" ON public.students;
CREATE POLICY "Staff can update students"
ON public.students FOR UPDATE TO authenticated
USING (is_staff())
WITH CHECK (is_staff());

DROP POLICY IF EXISTS "Staff can delete students" ON public.students;
CREATE POLICY "Staff can delete students"
ON public.students FOR DELETE TO authenticated
USING (is_staff());

-- Baseline seats read & staff write policies (UPDATE is configured by seat_reservations.sql)
DROP POLICY IF EXISTS "Authenticated users can view seats" ON public.seats;
CREATE POLICY "Authenticated users can view seats"
ON public.seats FOR SELECT TO authenticated
USING (true);

DROP POLICY IF EXISTS "Staff can insert seats" ON public.seats;
CREATE POLICY "Staff can insert seats"
ON public.seats FOR INSERT TO authenticated
WITH CHECK (is_staff());

DROP POLICY IF EXISTS "Staff can delete seats" ON public.seats;
CREATE POLICY "Staff can delete seats"
ON public.seats FOR DELETE TO authenticated
USING (is_staff());

-- ------------------------------------------------------------------------------
-- 4. Synthetic Seed Data: 48 Seats (Sections A-D, 12 seats each)
-- ------------------------------------------------------------------------------
INSERT INTO public.seats (seat_number, section, status)
SELECT
  sec || '-' || num::text AS seat_number,
  sec AS section,
  'free' AS status
FROM unnest(ARRAY['A', 'B', 'C', 'D']) AS sec
CROSS JOIN generate_series(1, 12) AS num
ON CONFLICT (seat_number) DO NOTHING;

-- ------------------------------------------------------------------------------
-- 5. Synthetic Seed Data: Test Students (Zero Real PII)
-- ------------------------------------------------------------------------------
INSERT INTO public.students (
  student_id,
  full_name,
  department,
  year,
  division,
  email,
  qr_token,
  status,
  college_barcode
)
VALUES
  ('TEST-2026-001', 'Test Student One',   'Computer Science',   2, 'A', 'test.student1@example.edu', 'QR-TEST-001', 'active', 'BAR-TEST-001'),
  ('TEST-2026-002', 'Test Student Two',   'Information Tech',   3, 'B', 'test.student2@example.edu', 'QR-TEST-002', 'active', 'BAR-TEST-002'),
  ('TEST-2026-003', 'Test Student Three', 'Electronics',        1, 'A', 'test.student3@example.edu', 'QR-TEST-003', 'active', 'BAR-TEST-003'),
  ('TEST-2026-004', 'Test Student Four',  'Mechanical',         4, 'C', 'test.student4@example.edu', 'QR-TEST-004', 'active', 'BAR-TEST-004'),
  ('TEST-2026-005', 'Test Student Five',  'Civil Engineering',  2, 'B', 'test.student5@example.edu', 'QR-TEST-005', 'inactive', 'BAR-TEST-005')
ON CONFLICT (student_id) DO NOTHING;

COMMIT;
