import { INITIAL_MOCK_SEATS } from '../components/seats/mockSeats'
import { INITIAL_MOCK_SESSIONS } from '../components/sessions/mockSessions'
import { INITIAL_MOCK_STUDENTS } from '../components/students/mockStudents'
import type {
  LibraryReservation,
  LibrarySeat,
  LibrarySession,
  SeatStatus,
  Student,
  StudentStatus,
} from '../types'
import { formatIstDateTime } from '../utils/dateUtils'

// In-memory evaluation dataset (non-sensitive mock data only; never touches Supabase)
const evalStudents: Student[] = INITIAL_MOCK_STUDENTS.map((s) => ({
  ...s,
  student_id: s.student_id ?? s.id,
  college_barcode: s.college_barcode ?? `BC-${(s.student_id ?? s.id).replace('STU-', '')}`,
}))

const evalSeats: LibrarySeat[] = INITIAL_MOCK_SEATS.map((seat) => ({ ...seat }))

const evalSessions: LibrarySession[] = INITIAL_MOCK_SESSIONS.map((ses) => {
  const matchedSeat = evalSeats.find((seat) => seat.seatNumber === ses.seatNumber)
  return {
    ...ses,
    seatId: matchedSeat?.id,
    seat_id: matchedSeat?.id,
  }
})

let evalReservations: LibraryReservation[] = []

function findEvalStudent(studentIdOrDbId: string): Student | undefined {
  const key = studentIdOrDbId.trim().toLowerCase()
  return evalStudents.find(
    (s) => s.id.toLowerCase() === key || (s.student_id ?? s.id).toLowerCase() === key
  )
}

function getDemoStudent(): Student {
  return evalStudents[0]
}

export const evaluationStore = {
  // Students
  fetchStudents(): Student[] {
    return evalStudents.map((s) => ({ ...s }))
  },

  fetchCurrentStudent(): Student {
    return { ...getDemoStudent() }
  },

  createStudent(input: {
    student_id: string
    full_name: string
    department: string
    year: number
    division?: string | null
    email?: string | null
    college_barcode?: string | null
  }): Student {
    const newStudent: Student = {
      id: input.student_id,
      student_id: input.student_id,
      qrToken: `eval-qr-${input.student_id.toLowerCase()}`,
      fullName: input.full_name,
      full_name: input.full_name,
      email: input.email ?? `${input.student_id.toLowerCase()}@campus.edu`,
      department: input.department,
      year: `${input.year}${input.year === 1 ? 'st' : input.year === 2 ? 'nd' : input.year === 3 ? 'rd' : 'th'} Year`,
      division: input.division ?? 'Div A',
      status: 'active',
      joinedDate: 'Dec 2026',
      college_barcode: input.college_barcode ?? `BC-${Date.now()}`,
    }
    evalStudents.unshift(newStudent)
    return { ...newStudent }
  },

  updateStudent(
    id: string,
    input: {
      full_name: string
      department: string
      year: number
      division?: string | null
      email?: string | null
      college_barcode?: string | null
    }
  ): Student {
    const target = findEvalStudent(id)
    if (!target) {
      throw new Error('Student record not found.')
    }
    target.fullName = input.full_name
    target.full_name = input.full_name
    target.department = input.department
    target.year = `${input.year}${input.year === 1 ? 'st' : input.year === 2 ? 'nd' : input.year === 3 ? 'rd' : 'th'} Year`
    target.division = input.division ?? target.division
    if (input.email !== undefined) {
      target.email = input.email ?? ''
    }
    if (input.college_barcode !== undefined) {
      target.college_barcode = input.college_barcode
    }
    return { ...target }
  },

  updateStudentStatus(id: string, status: StudentStatus): Student {
    const target = findEvalStudent(id)
    if (!target) {
      throw new Error('Student record not found.')
    }
    target.status = status
    return { ...target }
  },

  // Seats
  fetchSeats(): LibrarySeat[] {
    return evalSeats.map((s) => ({ ...s }))
  },

  fetchFreeSeats(): LibrarySeat[] {
    return evalSeats.filter((s) => s.status === 'free').map((s) => ({ ...s }))
  },

  updateSeatStatus(
    seatId: string,
    status: SeatStatus,
    extra?: { studentId?: string; studentName?: string; entryTime?: string }
  ): LibrarySeat {
    const seat = evalSeats.find((s) => s.id === seatId)
    if (!seat) {
      throw new Error('Seat not found.')
    }
    seat.status = status
    if (status === 'occupied') {
      seat.studentId = extra?.studentId
      seat.studentName = extra?.studentName
      seat.entryTime = extra?.entryTime ?? new Date().toISOString()
    } else {
      seat.studentId = undefined
      seat.studentName = undefined
      seat.entryTime = undefined
    }
    return { ...seat }
  },

  // Sessions
  fetchLibrarySessions(): LibrarySession[] {
    return evalSessions.map((s) => ({ ...s }))
  },

  findStudentByCollegeBarcode(barcode: string): Student | null {
    const normalized = barcode.trim().toLowerCase()
    const match = evalStudents.find(
      (s) =>
        s.college_barcode?.trim().toLowerCase() === normalized ||
        (s.student_id ?? s.id).trim().toLowerCase() === normalized ||
        (s.qrToken ?? '').trim().toLowerCase() === normalized
    )
    return match ? { ...match } : null
  },

  getActiveSessionForStudent(
    studentId: string
  ): { session: LibrarySession; seat: LibrarySeat | null } | null {
    const student = findEvalStudent(studentId)
    const active = evalSessions.find(
      (s) =>
        s.status === 'active' &&
        (s.studentId === studentId ||
          s.student_id === studentId ||
          (student && s.studentId === student.student_id))
    )
    if (!active) return null
    const seat = evalSeats.find((st) => st.seatNumber === active.seatNumber || st.id === active.seatId) ?? null
    return { session: { ...active }, seat: seat ? { ...seat } : null }
  },

  createLibraryEntrySession(
    studentId: string,
    seatId: string
  ): { session: LibrarySession; seat: LibrarySeat } {
    const student = findEvalStudent(studentId)
    const seat = evalSeats.find((s) => s.id === seatId)
    if (!student || !seat) {
      throw new Error('Student or seat not found.')
    }
    if (seat.status !== 'free' && seat.status !== 'reserved') {
      throw new Error(`Seat ${seat.seatNumber} is currently unavailable.`)
    }

    const now = new Date().toISOString()
    seat.status = 'occupied'
    seat.studentId = student.student_id
    seat.studentName = student.fullName
    seat.entryTime = now

    student.status = 'inside'
    student.currentSeat = seat.seatNumber
    student.lastVisit = formatIstDateTime(now)

    const newSession: LibrarySession = {
      id: `SES-EVAL-${Date.now()}`,
      studentId: student.student_id ?? student.id,
      student_id: student.id,
      studentName: student.fullName,
      department: student.department,
      seatId: seat.id,
      seat_id: seat.id,
      seatNumber: seat.seatNumber,
      section: seat.section,
      entryTime: now,
      status: 'active',
    }
    evalSessions.unshift(newSession)
    return { session: { ...newSession }, seat: { ...seat } }
  },

  completeLibraryExitSession(
    sessionId: string,
    seatId?: string
  ): { session: LibrarySession; seat: LibrarySeat; durationMinutes: number } {
    const targetSession = evalSessions.find((s) => s.id === sessionId)
    if (!targetSession) {
      throw new Error('Library session not found.')
    }
    const exitTime = new Date().toISOString()
    const durationMinutes = Math.max(
      1,
      Math.round((new Date(exitTime).getTime() - new Date(targetSession.entryTime).getTime()) / 60000)
    )
    targetSession.exitTime = exitTime
    targetSession.durationMinutes = durationMinutes
    targetSession.status = 'completed'

    const targetSeat = evalSeats.find(
      (s) => s.id === (seatId || targetSession.seatId) || s.seatNumber === targetSession.seatNumber
    )
    if (targetSeat) {
      targetSeat.status = 'free'
      targetSeat.studentId = undefined
      targetSeat.studentName = undefined
      targetSeat.entryTime = undefined
    }

    const student = findEvalStudent(targetSession.studentId)
    if (student) {
      student.status = 'active'
      student.currentSeat = undefined
    }

    return {
      session: { ...targetSession },
      seat: targetSeat ? { ...targetSeat } : { id: 'seat-unknown', seatNumber: targetSession.seatNumber, section: targetSession.section, status: 'free' },
      durationMinutes,
    }
  },

  fetchRecentScans(limit = 10) {
    return evalSessions.slice(0, limit).map((s) => {
      const student = findEvalStudent(s.studentId)
      const isExit = s.status === 'completed' && Boolean(s.exitTime)
      const activityTime = isExit && s.exitTime ? s.exitTime : s.entryTime
      return {
        id: `${s.id}-${isExit ? 'exit' : 'entry'}`,
        sessionId: s.id,
        studentName: s.studentName,
        studentId: s.studentId,
        collegeBarcode: student?.college_barcode ?? null,
        seatNumber: s.seatNumber,
        action: (isExit ? 'exit' : 'entry') as 'entry' | 'exit',
        activityTime,
        formattedTime: formatIstDateTime(activityTime),
      }
    })
  },

  fetchStudentSessions(studentId: string, limit = 30): LibrarySession[] {
    const student = findEvalStudent(studentId)
    return evalSessions
      .filter(
        (s) =>
          s.studentId === studentId ||
          s.student_id === studentId ||
          (student && s.studentId === student.student_id)
      )
      .slice(0, limit)
      .map((s) => ({ ...s }))
  },

  fetchActiveSessions() {
    const active = evalSessions.filter((s) => s.status === 'active')
    const uniqueIds = Array.from(new Set(active.map((s) => s.studentId)))
    return {
      count: active.length,
      uniqueStudentCount: uniqueIds.length,
      studentIds: uniqueIds,
      sessions: active.map((s) => ({
        id: s.id,
        studentId: s.studentId,
        seatId: s.seatId ?? '',
        entryTime: s.entryTime,
      })),
    }
  },

  // Reservations
  fetchActiveStudentReservation(studentId: string): LibraryReservation | null {
    const now = Date.now()
    evalReservations = evalReservations.filter(
      (r) => r.status !== 'reserved' || new Date(r.expiresAt).getTime() > now
    )
    const active = evalReservations.find(
      (r) => r.studentId === studentId && r.status === 'reserved'
    )
    return active ? { ...active } : null
  },

  createStudentReservation(studentId: string, seatId: string): LibraryReservation {
    const seat = evalSeats.find((s) => s.id === seatId)
    if (!seat || seat.status !== 'free') {
      throw new Error('Selected seat is no longer available.')
    }
    const existing = this.fetchActiveStudentReservation(studentId)
    if (existing) {
      throw new Error('You already have an active seat reservation.')
    }
    const now = new Date()
    const expires = new Date(now.getTime() + 30 * 60 * 1000)
    seat.status = 'reserved'
    const reservation: LibraryReservation = {
      id: `RES-EVAL-${Date.now()}`,
      studentId,
      seatId: seat.id,
      seatNumber: seat.seatNumber,
      section: seat.section,
      reservedAt: now.toISOString(),
      expiresAt: expires.toISOString(),
      status: 'reserved',
      createdAt: now.toISOString(),
    }
    evalReservations.unshift(reservation)
    return { ...reservation }
  },

  cancelStudentReservation(reservationId: string): LibraryReservation {
    const target = evalReservations.find((r) => r.id === reservationId)
    if (!target) {
      throw new Error('Reservation not found.')
    }
    target.status = 'cancelled'
    const seat = evalSeats.find((s) => s.id === target.seatId)
    if (seat && seat.status === 'reserved') {
      seat.status = 'free'
    }
    return { ...target }
  },

  expireReservation(reservationId: string): void {
    const target = evalReservations.find((r) => r.id === reservationId)
    if (target && target.status === 'reserved') {
      target.status = 'expired'
      const seat = evalSeats.find((s) => s.id === target.seatId)
      if (seat && seat.status === 'reserved') {
        seat.status = 'free'
      }
    }
  },

  fulfillStudentReservation(reservationId: string): void {
    const target = evalReservations.find((r) => r.id === reservationId)
    if (target && target.status === 'reserved') {
      target.status = 'fulfilled'
    }
  },
}
