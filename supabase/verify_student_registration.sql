-- ==============================================================================
-- LibSync: Pre-Signup Student Registration Credential Verification RPC
-- ==============================================================================
-- Additive migration for TEST Supabase (fzrifsmirvhxboryavlk).
-- Validates Member ID + Library Barcode BEFORE supabase.auth.signUp() is called,
-- preventing orphaned auth.users accounts on typos or invalid/already-linked IDs.
-- Returns ONLY { valid: boolean, code?: text, error?: text } with zero PII.
-- ==============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.verify_student_registration_credentials(
  p_student_id text,
  p_college_barcode text,
  p_institution_code text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_institution public.institutions%ROWTYPE;
  v_student public.students%ROWTYPE;
  v_match_count integer := 0;
BEGIN
  IF p_student_id IS NULL OR TRIM(p_student_id) = '' THEN
    RETURN jsonb_build_object(
      'valid', false,
      'code', 'INVALID_STUDENT_ID',
      'error', 'Student / Member ID is required.'
    );
  END IF;

  IF p_college_barcode IS NULL OR TRIM(p_college_barcode) = '' THEN
    RETURN jsonb_build_object(
      'valid', false,
      'code', 'INVALID_BARCODE',
      'error', 'Library Barcode / Pass Code is required.'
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
        'valid', false,
        'code', 'INSTITUTION_NOT_FOUND',
        'error', 'No active institution found matching the provided institution code.'
      );
    END IF;

    SELECT * INTO v_student
    FROM public.students
    WHERE institution_id = v_institution.id
      AND LOWER(TRIM(student_id)) = LOWER(TRIM(p_student_id))
    LIMIT 1;

    IF v_student.id IS NULL THEN
      RETURN jsonb_build_object(
        'valid', false,
        'code', 'STUDENT_NOT_FOUND',
        'error', 'No library record found matching that Member ID. Please verify with the library desk.'
      );
    END IF;

    IF v_student.college_barcode IS NULL
       OR TRIM(v_student.college_barcode) = ''
       OR TRIM(v_student.college_barcode) <> TRIM(p_college_barcode) THEN
      RETURN jsonb_build_object(
        'valid', false,
        'code', 'BARCODE_MISMATCH',
        'error', 'The Library Barcode / Pass Code does not match the record on file for this Member ID.'
      );
    END IF;
  ELSE
    SELECT COUNT(*) INTO v_match_count
    FROM public.students
    WHERE LOWER(TRIM(student_id)) = LOWER(TRIM(p_student_id))
      AND college_barcode IS NOT NULL
      AND TRIM(college_barcode) <> ''
      AND TRIM(college_barcode) = TRIM(p_college_barcode);

    IF v_match_count > 1 THEN
      RETURN jsonb_build_object(
        'valid', false,
        'code', 'INSTITUTION_CODE_REQUIRED',
        'error', 'Multiple institutions match these credentials. Please contact your library.'
      );
    END IF;

    SELECT * INTO v_student
    FROM public.students
    WHERE LOWER(TRIM(student_id)) = LOWER(TRIM(p_student_id))
      AND college_barcode IS NOT NULL
      AND TRIM(college_barcode) <> ''
      AND TRIM(college_barcode) = TRIM(p_college_barcode)
    LIMIT 1;

    IF v_student.id IS NULL THEN
      RETURN jsonb_build_object(
        'valid', false,
        'code', 'STUDENT_NOT_FOUND',
        'error', 'No matching Member ID and Library Barcode record was found. Please verify with the library desk.'
      );
    END IF;
  END IF;

  IF NOT public.is_institution_active(v_student.institution_id) THEN
    RETURN jsonb_build_object(
      'valid', false,
      'code', 'INSTITUTION_INACTIVE',
      'error', 'Your institution is currently inactive. Please contact your library administrator.'
    );
  END IF;

  IF v_student.status = 'inactive' THEN
    RETURN jsonb_build_object(
      'valid', false,
      'code', 'STUDENT_INACTIVE',
      'error', 'This member record is currently marked inactive. Please visit the library desk.'
    );
  END IF;

  IF v_student.profile_id IS NOT NULL THEN
    RETURN jsonb_build_object(
      'valid', false,
      'code', 'STUDENT_ALREADY_LINKED',
      'error', 'This member record is already linked to an existing account. Please sign in instead.'
    );
  END IF;

  RETURN jsonb_build_object('valid', true);
END;
$$;

REVOKE ALL ON FUNCTION public.verify_student_registration_credentials(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_student_registration_credentials(text, text, text) TO anon, authenticated;

COMMIT;
