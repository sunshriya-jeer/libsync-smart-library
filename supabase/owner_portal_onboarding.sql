-- ==============================================================================
-- LibSync: Owner-Controlled, Demo-First Onboarding & Audit Schema
-- ==============================================================================
-- Additive migration for TEST Supabase (fzrifsmirvhxboryavlk).
-- Preserves all existing tables, functions (including provision_approved_institution),
-- RLS policies, triggers, and the default institution ('00000000-0000-0000-0000-000000000001').
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. Extend public.demo_enquiries with Manual Payment & Approval Tracking
-- ------------------------------------------------------------------------------
ALTER TABLE public.demo_enquiries
  ADD COLUMN IF NOT EXISTS payment_status text NOT NULL DEFAULT 'pending'
    CHECK (payment_status IN ('pending', 'received')),
  ADD COLUMN IF NOT EXISTS payment_amount numeric(12, 2),
  ADD COLUMN IF NOT EXISTS payment_date date,
  ADD COLUMN IF NOT EXISTS payment_method text,
  ADD COLUMN IF NOT EXISTS payment_reference text,
  ADD COLUMN IF NOT EXISTS payment_notes text,
  ADD COLUMN IF NOT EXISTS payment_updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS payment_updated_at timestamptz,
  ADD COLUMN IF NOT EXISTS approval_status text NOT NULL DEFAULT 'pending'
    CHECK (approval_status IN ('pending', 'approved', 'rejected')),
  ADD COLUMN IF NOT EXISTS approved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS approval_exception_reason text,
  ADD COLUMN IF NOT EXISTS rejection_reason text,
  ADD COLUMN IF NOT EXISTS institution_id uuid REFERENCES public.institutions(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_demo_enquiries_approval_payment
  ON public.demo_enquiries (approval_status, payment_status, created_at DESC);

-- Idempotent CHECK constraints enforcing approval & rejection business rules
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_class t ON c.conrelid = t.oid
    JOIN pg_namespace n ON t.relnamespace = n.oid
    WHERE n.nspname = 'public'
      AND t.relname = 'demo_enquiries'
      AND c.conname = 'demo_enquiries_approval_payment_or_exception_check'
  ) THEN
    ALTER TABLE public.demo_enquiries
      ADD CONSTRAINT demo_enquiries_approval_payment_or_exception_check
      CHECK (
        approval_status <> 'approved'
        OR payment_status = 'received'
        OR NULLIF(TRIM(COALESCE(approval_exception_reason, '')), '') IS NOT NULL
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_class t ON c.conrelid = t.oid
    JOIN pg_namespace n ON t.relnamespace = n.oid
    WHERE n.nspname = 'public'
      AND t.relname = 'demo_enquiries'
      AND c.conname = 'demo_enquiries_rejection_reason_check'
  ) THEN
    ALTER TABLE public.demo_enquiries
      ADD CONSTRAINT demo_enquiries_rejection_reason_check
      CHECK (
        approval_status <> 'rejected'
        OR NULLIF(TRIM(COALESCE(rejection_reason, '')), '') IS NOT NULL
      );
  END IF;
END $$;

-- Force safe defaults on public/non-super_admin demo_enquiries inserts so anon
-- callers cannot spoof payment_status, approval_status, or institution_id.
CREATE OR REPLACE FUNCTION public.enforce_demo_enquiry_insert_defaults()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND is_super_admin() THEN
    RETURN NEW;
  END IF;

  NEW.status := 'new';
  NEW.admin_notes := NULL;
  NEW.payment_status := 'pending';
  NEW.payment_amount := NULL;
  NEW.payment_date := NULL;
  NEW.payment_method := NULL;
  NEW.payment_reference := NULL;
  NEW.payment_notes := NULL;
  NEW.payment_updated_by := NULL;
  NEW.payment_updated_at := NULL;
  NEW.approval_status := 'pending';
  NEW.approved_by := NULL;
  NEW.approved_at := NULL;
  NEW.approval_exception_reason := NULL;
  NEW.rejection_reason := NULL;
  NEW.institution_id := NULL;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_demo_enquiry_insert_defaults() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS tr_enforce_demo_enquiry_insert_defaults ON public.demo_enquiries;
CREATE TRIGGER tr_enforce_demo_enquiry_insert_defaults
BEFORE INSERT ON public.demo_enquiries
FOR EACH ROW
EXECUTE FUNCTION public.enforce_demo_enquiry_insert_defaults();

-- ------------------------------------------------------------------------------
-- 2. Owner Action Audit Trail: public.demo_enquiry_audit_logs
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.demo_enquiry_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  demo_enquiry_id uuid NOT NULL REFERENCES public.demo_enquiries(id) ON DELETE CASCADE,
  action text NOT NULL CHECK (
    action IN (
      'status_updated',
      'payment_updated',
      'approved',
      'rejected',
      'invitation_issued',
      'invitation_revoked',
      'institution_activated'
    )
  ),
  actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_demo_enquiry_audit_logs_enquiry_created
  ON public.demo_enquiry_audit_logs (demo_enquiry_id, created_at DESC);

REVOKE ALL ON public.demo_enquiry_audit_logs FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.demo_enquiry_audit_logs TO authenticated;

ALTER TABLE public.demo_enquiry_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Super admin manage demo enquiry audit logs" ON public.demo_enquiry_audit_logs;
CREATE POLICY "Super admin manage demo enquiry audit logs"
ON public.demo_enquiry_audit_logs
FOR ALL
TO authenticated
USING (is_super_admin())
WITH CHECK (is_super_admin());

-- ------------------------------------------------------------------------------
-- 3. Single-Use, Expiring Institution Invitations (Hashed Tokens Only)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.institution_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  demo_enquiry_id uuid NOT NULL REFERENCES public.demo_enquiries(id) ON DELETE CASCADE,
  institution_name text NOT NULL,
  institution_code text NOT NULL,
  institution_slug text NOT NULL,
  contact_name text NOT NULL,
  contact_email text NOT NULL,
  token_hash text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processing', 'accepted', 'expired', 'revoked')),
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  accepted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  institution_id uuid REFERENCES public.institutions(id) ON DELETE SET NULL,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Prevent duplicate active (pending or processing) invitations for the same enquiry
CREATE UNIQUE INDEX IF NOT EXISTS idx_institution_invitations_one_pending_per_enquiry
  ON public.institution_invitations (demo_enquiry_id)
  WHERE status IN ('pending', 'processing');

CREATE INDEX IF NOT EXISTS idx_institution_invitations_status_expires
  ON public.institution_invitations (status, expires_at);

REVOKE ALL ON public.institution_invitations FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.institution_invitations TO authenticated;

ALTER TABLE public.institution_invitations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Super admin manage institution invitations" ON public.institution_invitations;
CREATE POLICY "Super admin manage institution invitations"
ON public.institution_invitations
FOR ALL
TO authenticated
USING (is_super_admin())
WITH CHECK (is_super_admin());

COMMIT;
