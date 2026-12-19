-- ==============================================================================
-- LibSync: Book a Demo Enquiry System
-- ==============================================================================
-- Additive migration, independent of existing library tenant tables.
-- Allows public visitors (anon/authenticated) to submit demo enquiries while
-- restricting all read/update/delete access exclusively to platform super_admin.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. Table Definition: public.demo_enquiries
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.demo_enquiries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_name text NOT NULL,
  contact_person text NOT NULL,
  phone text NOT NULL,
  email text NOT NULL,
  preferred_demo_date date NOT NULL,
  preferred_demo_time text NOT NULL,
  message text,
  status text NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'contacted', 'demo_scheduled', 'completed', 'converted', 'rejected')),
  admin_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT demo_enquiries_institution_name_check CHECK (
    char_length(TRIM(institution_name)) BETWEEN 2 AND 200
  ),
  CONSTRAINT demo_enquiries_contact_person_check CHECK (
    char_length(TRIM(contact_person)) BETWEEN 2 AND 120
  ),
  CONSTRAINT demo_enquiries_phone_check CHECK (
    char_length(TRIM(phone)) BETWEEN 7 AND 30
  ),
  CONSTRAINT demo_enquiries_email_check CHECK (
    char_length(TRIM(email)) BETWEEN 5 AND 254
    AND TRIM(email) ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'
  ),
  CONSTRAINT demo_enquiries_preferred_demo_time_check CHECK (
    char_length(TRIM(preferred_demo_time)) BETWEEN 2 AND 50
  ),
  CONSTRAINT demo_enquiries_message_check CHECK (
    message IS NULL OR char_length(message) <= 2000
  ),
  CONSTRAINT demo_enquiries_admin_notes_check CHECK (
    admin_notes IS NULL OR char_length(admin_notes) <= 4000
  )
);

-- ------------------------------------------------------------------------------
-- 2. Indexes
-- ------------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_demo_enquiries_status_created_at
  ON public.demo_enquiries (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_demo_enquiries_created_at
  ON public.demo_enquiries (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_demo_enquiries_preferred_demo_date
  ON public.demo_enquiries (preferred_demo_date);

-- ------------------------------------------------------------------------------
-- 3. updated_at Trigger
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_demo_enquiries_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.set_demo_enquiries_updated_at() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS tr_demo_enquiries_updated_at ON public.demo_enquiries;
CREATE TRIGGER tr_demo_enquiries_updated_at
BEFORE UPDATE ON public.demo_enquiries
FOR EACH ROW
EXECUTE FUNCTION public.set_demo_enquiries_updated_at();

-- ------------------------------------------------------------------------------
-- 4. Grants & Row Level Security
-- ------------------------------------------------------------------------------
REVOKE ALL ON public.demo_enquiries FROM PUBLIC, anon, authenticated;
GRANT INSERT ON public.demo_enquiries TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.demo_enquiries TO authenticated;

ALTER TABLE public.demo_enquiries ENABLE ROW LEVEL SECURITY;

-- Public visitors (unauthenticated or signed-in) can only submit new enquiries
-- with status = 'new' and admin_notes = NULL.
DROP POLICY IF EXISTS "Public can submit demo enquiries" ON public.demo_enquiries;
CREATE POLICY "Public can submit demo enquiries"
ON public.demo_enquiries
FOR INSERT
TO anon, authenticated
WITH CHECK (
  status = 'new'
  AND admin_notes IS NULL
);

-- Only platform super_admin can view, update, or delete demo enquiries.
DROP POLICY IF EXISTS "Super admin can view demo enquiries" ON public.demo_enquiries;
CREATE POLICY "Super admin can view demo enquiries"
ON public.demo_enquiries
FOR SELECT
TO authenticated
USING (is_super_admin());

DROP POLICY IF EXISTS "Super admin can update demo enquiries" ON public.demo_enquiries;
CREATE POLICY "Super admin can update demo enquiries"
ON public.demo_enquiries
FOR UPDATE
TO authenticated
USING (is_super_admin())
WITH CHECK (is_super_admin());

DROP POLICY IF EXISTS "Super admin can delete demo enquiries" ON public.demo_enquiries;
CREATE POLICY "Super admin can delete demo enquiries"
ON public.demo_enquiries
FOR DELETE
TO authenticated
USING (is_super_admin());

COMMIT;
