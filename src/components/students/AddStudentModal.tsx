import { useState, useEffect } from 'react'
import { X, UserPlus, AlertCircle, Loader2 } from 'lucide-react'
import type { Student } from '../../types'
import { Button } from '../ui/Button'

export interface SaveStudentData {
  id?: string
  student_id?: string
  full_name: string
  email: string | null
  phone: string | null
  college_barcode: string | null
}

interface AddStudentModalProps {
  isOpen: boolean
  onClose: () => void
  onSaveStudent: (data: SaveStudentData) => Promise<void> | void
  student?: Student | null
  existingStudentIds: string[]
}

export function AddStudentModal({
  isOpen,
  onClose,
  onSaveStudent,
  student,
  existingStudentIds,
}: AddStudentModalProps) {
  const [studentId, setStudentId] = useState(student?.student_id || student?.id || '')
  const [fullName, setFullName] = useState(student?.fullName || student?.full_name || '')
  const [email, setEmail] = useState(student?.email || '')
  const [phone, setPhone] = useState(student?.phone || '')
  const [collegeBarcode, setCollegeBarcode] = useState<string>(student?.college_barcode || '')
  const [error, setError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  // ESC key listener
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen && !isSubmitting) {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, onClose, isSubmitting])

  if (!isOpen) return null

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    const trimmedId = studentId.trim()
    const trimmedName = fullName.trim()
    const trimmedEmail = email.trim()
    const trimmedPhone = phone.trim()
    const trimmedBarcode = collegeBarcode.trim()

    if (!trimmedName || trimmedName.length < 2) {
      setError('Full Name is required (at least 2 characters).')
      return
    }
    if (!student && trimmedId && existingStudentIds.includes(trimmedId)) {
      setError('That Student / Member ID is already registered.')
      return
    }
    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('Please provide a valid email address.')
      return
    }
    if (trimmedPhone && (trimmedPhone.length < 7 || trimmedPhone.length > 20)) {
      setError('Mobile Number must be between 7 and 20 characters.')
      return
    }

    try {
      setIsSubmitting(true)
      setError(null)
      await onSaveStudent({
        id: student?.id,
        student_id: trimmedId || undefined,
        full_name: trimmedName,
        email: trimmedEmail || null,
        phone: trimmedPhone || null,
        college_barcode: trimmedBarcode || null,
      })
      onClose()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save student record.')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-slate-900/40 backdrop-blur-2xs transition-opacity duration-200"
        onClick={() => {
          if (!isSubmitting) onClose()
        }}
        aria-hidden="true"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-student-title"
        className="relative z-10 w-full max-w-lg max-h-[90vh] overflow-y-auto bg-white rounded-2xl shadow-xl border border-slate-200/90 animate-in fade-in-95 zoom-in-95 duration-150"
      >
        <div className="flex items-center justify-between p-5 sm:p-6 border-b border-slate-100 bg-slate-50/50">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 border border-indigo-100 flex items-center justify-center shrink-0">
              <UserPlus className="w-5 h-5" />
            </div>
            <div>
              <h3
                id="add-student-title"
                className="text-base sm:text-lg font-bold text-slate-900 tracking-tight"
              >
                {student ? 'Edit Member / Student' : 'Add Member / Student'}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {student
                  ? 'Update member library access details'
                  : 'Add a student or library member to your directory'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
            aria-label="Close dialog"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 sm:p-6 space-y-4">
          {error && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Full Name & Student / Member ID */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="full-name"
                className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5"
              >
                Full Name <span className="text-rose-500">*</span>
              </label>
              <input
                id="full-name"
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g. Aarav Sharma"
                className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                required
              />
            </div>

            <div>
              <label
                htmlFor="student-id"
                className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5"
              >
                Student / Member ID
              </label>
              <input
                id="student-id"
                type="text"
                value={studentId}
                onChange={(e) => setStudentId(e.target.value)}
                placeholder="Leave blank to auto-generate"
                disabled={Boolean(student)}
                className={`w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs font-mono font-medium text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 ${
                  student ? 'opacity-70 cursor-not-allowed bg-slate-100' : ''
                }`}
              />
              <p className="mt-1 text-[11px] text-slate-400">
                {student
                  ? 'Member ID cannot be changed once created.'
                  : 'Optional — auto-generated if left blank.'}
              </p>
            </div>
          </div>

          {/* Email & Mobile Number */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="student-email"
                className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5"
              >
                Email
              </label>
              <input
                id="student-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="e.g. member@example.com"
                className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
              />
            </div>

            <div>
              <label
                htmlFor="student-phone"
                className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5"
              >
                Mobile Number
              </label>
              <input
                id="student-phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="e.g. +91 98765 43210"
                className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
              />
            </div>
          </div>

          {/* Library Barcode / Pass Code */}
          <div>
            <label
              htmlFor="college-barcode"
              className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5"
            >
              Library Barcode / Pass Code
            </label>
            <input
              id="college-barcode"
              type="text"
              value={collegeBarcode}
              onChange={(e) => setCollegeBarcode(e.target.value)}
              placeholder="Leave blank to auto-generate a unique barcode"
              className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 placeholder:text-slate-400 placeholder:font-sans focus:outline-hidden focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
            />
            <p className="mt-1 text-[11px] text-slate-400">
              A unique QR token is always generated automatically. Enter an existing ID card barcode
              or leave blank to auto-generate one.
            </p>
          </div>

          <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100">
            <Button
              type="button"
              variant="outline"
              size="md"
              onClick={onClose}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="md"
              disabled={isSubmitting}
              icon={isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />}
            >
              {isSubmitting ? 'Saving...' : student ? 'Save Changes' : 'Add Member'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  )
}
