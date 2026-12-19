import type { Session } from '@supabase/supabase-js'
import { supabase } from './supabase'
import { formatIstMonthYear } from '../utils/dateUtils'
import type { Student, StudentRow, StudentStatus } from '../types'

const NUMBER_TO_YEAR_LABEL: Record<number, string> = {
  1: '1st Year',
  2: '2nd Year',
  3: '3rd Year',
  4: '4th Year',
}

/**
 * Formats an integer year from public.students (1-4) into a user-friendly label.
 */
export function formatYearFromNumber(year: number | string | null | undefined): string {
  if (typeof year === 'number' && NUMBER_TO_YEAR_LABEL[year]) {
    return NUMBER_TO_YEAR_LABEL[year]
  }
  if (typeof year === 'string') {
    const parsed = parseInt(year, 10)
    if (!isNaN(parsed) && NUMBER_TO_YEAR_LABEL[parsed]) {
      return NUMBER_TO_YEAR_LABEL[parsed]
    }
    if (year.trim()) return year.trim()
  }
  return '1st Year'
}

/**
 * Maps a raw database row from public.students to the frontend Student interface.
 */
export function mapRowToStudent(row: StudentRow): Student {
  return {
    id: row.id,
    student_id: row.student_id,
    studentId: row.student_id,
    fullName: row.full_name,
    full_name: row.full_name,
    email: row.email ?? '',
    phone: row.phone ?? null,
    department: row.department,
    year: formatYearFromNumber(row.year),
    division: row.division ?? 'Div A',
    status: (row.status as StudentStatus) || 'active',
    currentSeat: null,
    qrToken: row.qr_token,
    qr_token: row.qr_token,
    college_barcode: row.college_barcode ?? null,
    profile_id: row.profile_id ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at,
    joinedDate: formatIstMonthYear(row.created_at, 'Recently'),
    lastVisit: undefined,
  }
}

/**
 * Verifies that a valid, real Supabase authenticated session exists.
 * Rejects mock sessions or unauthenticated access before database calls.
 */
async function getAuthenticatedSession(): Promise<Session> {
  const {
    data: { session },
    error,
  } = await supabase.auth.getSession()

  if (
    error ||
    !session ||
    !session.access_token ||
    session.access_token === 'mock-token' ||
    session.user?.id?.startsWith('mock-')
  ) {
    throw new Error('Authentication required. Please sign in with an authenticated library account.')
  }

  return session
}

/**
 * Formats Supabase database errors into user-friendly messages.
 */
function handleDatabaseError(
  error: { code?: string; message?: string; details?: string | null; hint?: string | null },
  defaultMessage: string
): Error {
  if (error.code === '42501') {
    return new Error(
      'Access denied. You do not have permission to perform this library action. Ensure you are signed in with an authorized library role.'
    )
  }
  if (error.code === '23505') {
    const details = error.details || error.message || ''
    if (details.includes('student_id')) {
      return new Error('A student with this Student ID already exists in the system.')
    }
    if (details.includes('college_barcode')) {
      return new Error('A student with this College Barcode already exists in the system.')
    }
    if (details.includes('email')) {
      return new Error('A student with this email address already exists.')
    }
    return new Error('A student with these unique credentials already exists.')
  }
  return new Error(error.message || defaultMessage)
}

export interface CreateStudentInput {
  student_id?: string
  full_name: string
  department?: string
  year?: number
  division?: string | null
  email?: string | null
  phone?: string | null
  college_barcode?: string | null
}

export interface UpdateStudentInput {
  full_name: string
  department?: string
  year?: number
  division?: string | null
  email?: string | null
  phone?: string | null
  college_barcode?: string | null
}

/**
 * Fetch all students from public.students using the authenticated session.
 */
export async function fetchStudents(): Promise<Student[]> {
  const session = await getAuthenticatedSession()

  const { data, error } = await supabase
    .from('students')
    .select('*')
    .setHeader('Authorization', `Bearer ${session.access_token}`)
    .order('created_at', { ascending: false })

  if (error) {
    throw handleDatabaseError(error, 'Failed to load students from the library database.')
  }

  return ((data ?? []) as StudentRow[]).map(mapRowToStudent)
}

function generateUniqueIdentifier(prefix: string): string {
  const randomSuffix =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()
      : `${Date.now().toString(36).toUpperCase()}${Math.random().toString(36).slice(2, 6).toUpperCase()}`
  return `${prefix}-${new Date().getFullYear()}-${randomSuffix}`
}

/**
 * Register a new student/member in public.students using the authenticated session.
 * Auto-generates unique qr_token, student_id (if blank), and barcode (if blank).
 */
export async function createStudent(input: CreateStudentInput): Promise<Student> {
  const session = await getAuthenticatedSession()

  const tempQrToken =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? `qr-${crypto.randomUUID()}`
      : `qr-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`

  const studentId = input.student_id?.trim() || generateUniqueIdentifier('MEM')
  const collegeBarcode = input.college_barcode?.trim() || generateUniqueIdentifier('LIB')
  const email = input.email?.trim() || null
  const phone = input.phone?.trim() || null
  const division = input.division?.trim() || null
  const department = input.department?.trim() || 'General'
  const year = input.year && input.year >= 1 && input.year <= 6 ? input.year : 1

  const insertPayload: Record<string, unknown> = {
    student_id: studentId,
    full_name: input.full_name.trim(),
    department,
    year,
    division,
    email,
    qr_token: tempQrToken,
    college_barcode: collegeBarcode,
    status: 'active',
  }

  if (phone !== null) {
    insertPayload.phone = phone
  }

  const { data, error } = await supabase
    .from('students')
    .insert(insertPayload)
    .setHeader('Authorization', `Bearer ${session.access_token}`)
    .select()
    .single()

  if (error) {
    throw handleDatabaseError(error, 'Failed to register student.')
  }

  return mapRowToStudent(data as StudentRow)
}

/**
 * Update an existing student/member in public.students using the authenticated session.
 * student_id is preserved and not updated.
 */
export async function updateStudent(id: string, input: UpdateStudentInput): Promise<Student> {
  const session = await getAuthenticatedSession()

  const collegeBarcode = input.college_barcode?.trim() || null
  const email = input.email?.trim() || null
  const phone = input.phone?.trim() || null

  const updatePayload: Record<string, unknown> = {
    full_name: input.full_name.trim(),
    email,
    college_barcode: collegeBarcode,
    updated_at: new Date().toISOString(),
  }

  if (input.department !== undefined) {
    updatePayload.department = input.department.trim() || 'General'
  }
  if (input.year !== undefined) {
    updatePayload.year = input.year >= 1 && input.year <= 6 ? input.year : 1
  }
  if (input.division !== undefined) {
    updatePayload.division = input.division?.trim() || null
  }
  if (input.phone !== undefined) {
    updatePayload.phone = phone
  }

  const { data, error } = await supabase
    .from('students')
    .update(updatePayload)
    .setHeader('Authorization', `Bearer ${session.access_token}`)
    .eq('id', id)
    .select()
    .single()

  if (error) {
    throw handleDatabaseError(error, 'Failed to update student record.')
  }

  return mapRowToStudent(data as StudentRow)
}

/**
 * Update a student's status ('active' | 'inactive') in public.students using the authenticated session.
 */
export async function updateStudentStatus(id: string, status: StudentStatus): Promise<Student> {
  const session = await getAuthenticatedSession()

  const { data, error } = await supabase
    .from('students')
    .update({
      status,
      updated_at: new Date().toISOString(),
    })
    .setHeader('Authorization', `Bearer ${session.access_token}`)
    .eq('id', id)
    .select()
    .single()

  if (error) {
    throw handleDatabaseError(error, 'Failed to update student access status.')
  }

  return mapRowToStudent(data as StudentRow)
}

export interface LinkStudentResult {
  success: boolean
  student_id?: string
  full_name?: string
  code?: string
  error?: string
}

/**
 * Fetches the currently authenticated student's linked record from public.students
 * using the Supabase Auth user ID (matching profile_id).
 */
export async function fetchCurrentStudent(): Promise<Student | null> {
  const session = await getAuthenticatedSession()

  const { data, error } = await supabase
    .from('students')
    .select('*')
    .setHeader('Authorization', `Bearer ${session.access_token}`)
    .eq('profile_id', session.user.id)
    .maybeSingle()

  if (error) {
    throw handleDatabaseError(error, 'Failed to retrieve your student library record.')
  }

  if (!data) {
    return null
  }

  return mapRowToStudent(data as StudentRow)
}

/**
 * Invokes the secure database RPC link_student_account to link the authenticated
 * user's profile to their pre-registered record in public.students.
 */
export async function linkStudentAccount(
  studentId: string,
  collegeBarcode: string,
  fullName?: string
): Promise<LinkStudentResult> {
  await getAuthenticatedSession()

  const { data, error } = await supabase.rpc('link_student_account', {
    p_student_id: studentId.trim(),
    p_college_barcode: collegeBarcode.trim(),
    p_full_name: fullName?.trim() || null,
  })

  if (error) {
    return {
      success: false,
      error: error.message || 'Unable to connect to the library database to link your account.',
    }
  }

  const result = data as {
    success: boolean
    code?: string
    error?: string
    student_id?: string
    full_name?: string
  }

  return {
    success: Boolean(result?.success),
    student_id: result?.student_id,
    full_name: result?.full_name,
    code: result?.code,
    error: result?.error,
  }
}
