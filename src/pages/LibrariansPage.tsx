import { useCallback, useEffect, useState, type FormEvent } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Mail,
  Phone,
  RefreshCw,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Card, CardContent, CardHeader } from '../components/ui/Card'
import {
  createInstitutionLibrarian,
  fetchInstitutionLibrarians,
  type LibrarianMember,
} from '../services/librarianService'

function formatDate(value: string | null | undefined): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}

export function LibrariansPage() {
  const [librarians, setLibrarians] = useState<LibrarianMember[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)

  const loadLibrarians = useCallback(async () => {
    try {
      setIsLoading(true)
      setLoadError(null)
      const list = await fetchInstitutionLibrarians()
      setLibrarians(list)
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load librarians.')
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadLibrarians()
  }, [loadLibrarians])

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isSubmitting) return

    setFormError(null)
    setSuccessMessage(null)

    const trimmedName = fullName.trim()
    const trimmedEmail = email.trim()
    const trimmedPhone = phone.trim()

    if (trimmedName.length < 2 || trimmedName.length > 120) {
      setFormError('Full name must be between 2 and 120 characters.')
      return
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setFormError('Please enter a valid email address.')
      return
    }

    if (trimmedPhone && (trimmedPhone.length < 7 || trimmedPhone.length > 30)) {
      setFormError('Phone number must be between 7 and 30 characters.')
      return
    }

    try {
      setIsSubmitting(true)
      const created = await createInstitutionLibrarian({
        fullName: trimmedName,
        email: trimmedEmail,
        phone: trimmedPhone || undefined,
      })
      setLibrarians((prev) => [created, ...prev])
      setFullName('')
      setEmail('')
      setPhone('')
      setSuccessMessage(
        `Invitation sent to ${created.email}. They will set their password via the activation link in their email.`
      )
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to invite librarian.')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2">
            <Badge variant="primary" size="sm">
              Staff Management
            </Badge>
            <span className="text-xs text-slate-400">•</span>
            <span className="text-xs font-medium text-slate-500">Institution Librarians</span>
          </div>
          <h2 className="mt-1 text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            Librarians
          </h2>
          <p className="mt-1 text-xs text-slate-500 sm:text-sm">
            Invite and view librarians assigned to your institution.
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          size="md"
          icon={<RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} />}
          onClick={() => void loadLibrarians()}
          disabled={isLoading}
        >
          Refresh
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Add / Invite Librarian Form */}
        <Card className="lg:col-span-5">
          <CardHeader
            title="Invite Librarian"
            subtitle="Sends a secure password-setup email link to the new librarian"
          />
          <CardContent>
            <form className="space-y-4" onSubmit={handleSubmit} noValidate>
              <label className="block text-sm font-medium text-slate-700">
                Full Name *
                <span className="relative mt-1.5 block">
                  <UserCheck className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    required
                    disabled={isSubmitting}
                    placeholder="e.g. Priya Deshmukh"
                    className="w-full rounded-lg border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-900 outline-hidden transition-colors placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
                  />
                </span>
              </label>

              <label className="block text-sm font-medium text-slate-700">
                Email Address *
                <span className="relative mt-1.5 block">
                  <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    disabled={isSubmitting}
                    placeholder="librarian@institution.edu"
                    className="w-full rounded-lg border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-900 outline-hidden transition-colors placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
                  />
                </span>
              </label>

              <label className="block text-sm font-medium text-slate-700">
                Phone Number (Optional)
                <span className="relative mt-1.5 block">
                  <Phone className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    disabled={isSubmitting}
                    placeholder="+91 98765 43210"
                    className="w-full rounded-lg border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-900 outline-hidden transition-colors placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
                  />
                </span>
              </label>

              {formError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              {successMessage && (
                <div
                  role="status"
                  className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800"
                >
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  <span>{successMessage}</span>
                </div>
              )}

              <Button
                type="submit"
                size="md"
                className="w-full"
                disabled={isSubmitting}
                icon={
                  isSubmitting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <UserPlus className="h-4 w-4" />
                  )
                }
              >
                {isSubmitting ? 'Sending Invitation...' : 'Send Librarian Invitation'}
              </Button>
            </form>
          </CardContent>
        </Card>

        {/* Institution Librarians List */}
        <Card className="lg:col-span-7">
          <CardHeader
            title="Institution Librarians"
            subtitle="Only librarians belonging to your institution are shown"
          />
          <CardContent>
            {loadError ? (
              <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{loadError}</span>
              </div>
            ) : isLoading ? (
              <div className="flex items-center justify-center gap-2 py-12 text-sm text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
                Loading librarians...
              </div>
            ) : librarians.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 text-center">
                <div className="flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-slate-400">
                  <Users className="h-5 w-5" />
                </div>
                <p className="mt-3 text-sm font-semibold text-slate-800">
                  No librarians added yet
                </p>
                <p className="mt-1 max-w-xs text-xs text-slate-500">
                  Use the invitation form to add a librarian to your institution.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {librarians.map((lib) => (
                  <div
                    key={lib.id}
                    className="flex flex-col justify-between gap-2 py-3.5 sm:flex-row sm:items-center"
                  >
                    <div>
                      <p className="text-sm font-semibold text-slate-900">
                        {lib.full_name || 'Librarian'}
                      </p>
                      <p className="text-xs text-slate-500">
                        {lib.email || 'Email unavailable'}
                        {lib.phone ? ` · ${lib.phone}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant={lib.last_sign_in_at ? 'success' : 'primary'} size="sm">
                        {lib.last_sign_in_at ? 'Active' : 'Invited'}
                      </Badge>
                      <span className="text-[11px] text-slate-400">
                        Added {formatDate(lib.created_at)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
