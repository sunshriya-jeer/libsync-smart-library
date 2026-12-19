-- ==============================================================================
-- LibSync: Fix Cross-Institution Student ID Enumeration in link_student_account
-- ==============================================================================
-- Additive migration for databases where multi_tenant_saas.sql was already run.
-- Requires both student_id and college_barcode to match before identifying a
-- student or returning INSTITUTION_CODE_REQUIRED when p_institution_code is omitted.
-- ==============================================================================

BEGIN;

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
    IF p_institution_code IS NOT NULL AND TRIM(p_institution_code) <> '' THEN
      RETURN jsonb_build_object(
        'success', false,
        'code', 'STUDENT_NOT_FOUND',
        'error', 'No library record found matching Student ID ' || quote_literal(p_student_id) || '. Please verify with the library desk.'
      );
    END IF;

    RETURN jsonb_build_object(
      'success', false,
      'code', 'STUDENT_NOT_FOUND',
      'error', 'No matching library record was found for the provided Student ID and College Barcode. Please verify with the library desk.'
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

REVOKE ALL ON FUNCTION public.link_student_account(text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.link_student_account(text, text, text, text) TO authenticated;

COMMIT;
