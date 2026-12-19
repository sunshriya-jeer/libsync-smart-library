-- ==============================================================================
-- LibSync: Universal Student / Member Fields (Additive Migration)
-- ==============================================================================
-- Preserves all existing columns (department, year, division, college_barcode,
-- qr_token, student_id) and existing student records.
-- Adds optional mobile/phone number support for universal libraries.
-- ==============================================================================

BEGIN;

ALTER TABLE public.students
  ADD COLUMN IF NOT EXISTS phone text;

COMMIT;
