import { useEffect, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  AlertCircle,
  ArrowRight,
  BookOpenCheck,
  Building2,
  CheckCircle2,
  Hash,
  LoaderCircle,
  LockKeyhole,
  Mail,
  User,
} from 'lucide-react'
import { Button } from '../components/ui/Button'
import {
  acceptInvitationToken,
  verifyInvitationToken,
  type VerifiedInvitationInfo,
} from '../services/ownerPortalService'

export function AcceptInvitationPage() {
  const [searchParams] = useSearchParams()
  const token = (searchParams.get('token') ?? '').trim()

  const [isVerifying, setIsVerifying] = useState(true)
  const [verifyError, setVerifyError] = useState<string | null>(null)
  const [invitation, setInvitation] = useState<VerifiedInvitationInfo | null>(null)

  const [fullName, setFullName] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [activatedInstitution, setActivatedInstitution] = useState<{
    institutionName: string
    institutionCode: string
    email: string
  } | null>(null)

  useEffect(() => {
    let isMounted = true

    const verify = async () => {
      if (!token) {
        if (isMounted) {
          setVerifyError('Missing onboarding invitation token.')
          setIsVerifying(false)
        }
        return
      }

      try {
        setIsVerifying(true)
        setVerifyError(null)
        const info = await verifyInvitationToken(token)
        if (isMounted) {
          setInvitation(info)
          setFullName(info.contactName || '')
        }
      } catch (err) {
        if (isMounted) {
          setVerifyError(
            err instanceof Error
              ? err.message
              : 'This onboarding invitation is invalid or has expired.'
          )
        }
      } finally {
        if (isMounted) {
          setIsVerifying(false)
        }
      }
    }

    void verify()
    return () => {
      isMounted = false
    }
  }, [token])

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isSubmitting || !invitation) return

    setFormError(null)
    const trimmedName = fullName.trim()

    if (trimmedName.length < 2 || trimmedName.length > 120) {
      setFormError('Full Name must be between 2 and 120 characters.')
      return
    }

    if (password.length < 8 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
      setFormError('Password must be at least 8 characters and include a letter and a number.')
      return
    }

    if (password !== confirmPassword) {
      setFormError('Passwords do not match.')
      return
    }

    try {
      setIsSubmitting(true)
      const result = await acceptInvitationToken({
        token,
        fullName: trimmedName,
        password,
      })
      setActivatedInstitution(result)
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Unable to activate your institution account.'
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-10 text-slate-900 sm:px-6">
      <div className="mx-auto flex min-h-[calc(100vh-5rem)] max-w-lg items-center justify-center">
        <section className="w-full rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm sm:p-8">
          <div className="mb-6 flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#0a1628] text-white shadow-xs">
              <BookOpenCheck className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-slate-900">
                LibSync Onboarding
              </h1>
              <p className="text-xs font-medium text-slate-400">
                Approved Institution Administrator Setup
              </p>
            </div>
          </div>

          {isVerifying ? (
            <div className="flex items-center justify-center gap-2 py-12 text-sm text-slate-500">
              <LoaderCircle className="h-5 w-5 animate-spin text-indigo-600" />
              Verifying your invitation...
            </div>
          ) : verifyError ? (
            <div className="space-y-4">
              <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
                <div>
                  <p className="font-semibold">Invitation Unavailable</p>
                  <p className="mt-1 text-xs">{verifyError}</p>
                </div>
              </div>
              <Link
                to="/book-demo"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:text-indigo-700"
              >
                Request a Demo / Contact LibSync
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          ) : activatedInstitution ? (
            <div className="space-y-5">
              <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                <div>
                  <p className="font-semibold">Institution Activated</p>
                  <p className="mt-1 text-xs leading-relaxed text-emerald-800">
                    <strong>{activatedInstitution.institutionName}</strong> (
                    {activatedInstitution.institutionCode}) is now active. Sign in with{' '}
                    <strong>{activatedInstitution.email}</strong> to open your Library Admin Portal.
                  </p>
                </div>
              </div>

              <Link
                to="/login"
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-indigo-700"
              >
                Sign In to Admin Portal
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          ) : invitation ? (
            <form className="space-y-4" onSubmit={handleSubmit} noValidate>
              <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs">
                <p className="flex items-center gap-2 text-slate-800">
                  <Building2 className="h-4 w-4 text-indigo-600" />
                  <span className="font-semibold">{invitation.institutionName}</span>
                </p>
                <p className="flex items-center gap-2 text-slate-600">
                  <Hash className="h-4 w-4 text-slate-400" />
                  Code: <span className="font-semibold">{invitation.institutionCode}</span>
                </p>
                <p className="flex items-center gap-2 text-slate-600">
                  <Mail className="h-4 w-4 text-slate-400" />
                  Admin Email: <span className="font-semibold">{invitation.contactEmail}</span>
                </p>
              </div>

              <label className="block text-sm font-medium text-slate-700">
                Administrator Full Name *
                <span className="relative mt-1.5 block">
                  <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    required
                    disabled={isSubmitting}
                    className="w-full rounded-lg border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
                  />
                </span>
              </label>

              <label className="block text-sm font-medium text-slate-700">
                Create Password *
                <span className="relative mt-1.5 block">
                  <LockKeyhole className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="new-password"
                    required
                    disabled={isSubmitting}
                    placeholder="Min 8 chars, letters & numbers"
                    className="w-full rounded-lg border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
                  />
                </span>
              </label>

              <label className="block text-sm font-medium text-slate-700">
                Confirm Password *
                <span className="relative mt-1.5 block">
                  <LockKeyhole className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    autoComplete="new-password"
                    required
                    disabled={isSubmitting}
                    placeholder="Re-enter password"
                    className="w-full rounded-lg border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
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

              <Button
                type="submit"
                size="lg"
                className="w-full"
                disabled={isSubmitting}
                icon={isSubmitting ? <LoaderCircle className="h-4 w-4 animate-spin" /> : undefined}
              >
                {isSubmitting ? 'Activating Institution...' : 'Activate Institution & Create Admin'}
              </Button>
            </form>
          ) : null}
        </section>
      </div>
    </main>
  )
}
