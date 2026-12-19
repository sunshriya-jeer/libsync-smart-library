import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  CreditCard,
  ExternalLink,
  KeyRound,
  LayoutDashboard,
  Loader2,
  Mail,
  MessageSquare,
  Phone,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  XCircle,
} from 'lucide-react'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Card, CardContent, CardHeader } from '../components/ui/Card'
import {
  approveOrRejectDemoEnquiry,
  fetchAllInstitutions,
  fetchDemoEnquiryAuditLogs,
  fetchInstitutionInvitations,
  fetchOwnerEnquiries,
  issueInstitutionInvitation,
  reconcileProcessingInvitation,
  revokeInstitutionInvitation,
  updateDemoEnquiryFollowUp,
  updateDemoEnquiryPayment,
  type DemoEnquiryAuditLog,
  type DemoEnquiryRecord,
  type DemoEnquiryStatus,
  type InstitutionInvitationRecord,
  type OwnerInstitutionRecord,
  type PaymentStatus,
} from '../services/ownerPortalService'

export type OwnerSection =
  | 'overview'
  | 'requests'
  | 'payments'
  | 'approvals'
  | 'onboarding'
  | 'institutions'

const SECTIONS: Array<{
  id: OwnerSection
  label: string
  icon: typeof LayoutDashboard
}> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'requests', label: 'Demo Requests', icon: MessageSquare },
  { id: 'payments', label: 'Payment Tracking', icon: CreditCard },
  { id: 'approvals', label: 'Approvals', icon: ClipboardCheck },
  { id: 'onboarding', label: 'Institution Onboarding', icon: KeyRound },
  { id: 'institutions', label: 'Institutions', icon: Building2 },
]

function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function buildWhatsAppLink(phone: string, institutionName: string): string | null {
  const digits = phone.replace(/\D/g, '')
  if (digits.length < 7) return null
  const text = encodeURIComponent(
    `Hello! Following up from LibSync regarding your demo request for ${institutionName}.`
  )
  return `https://wa.me/${digits}?text=${text}`
}

function deriveDefaultCode(name: string): string {
  const cleaned = name
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 16)
  return cleaned.length >= 2 ? cleaned : 'LIB-INST'
}

export function OwnerPortalPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const rawSection = (searchParams.get('section') ?? 'overview') as OwnerSection
  const activeSection: OwnerSection = SECTIONS.some((s) => s.id === rawSection)
    ? rawSection
    : 'overview'

  const setActiveSection = (section: OwnerSection) => {
    setSearchParams({ section })
  }

  const [enquiries, setEnquiries] = useState<DemoEnquiryRecord[]>([])
  const [invitations, setInvitations] = useState<InstitutionInvitationRecord[]>([])
  const [institutions, setInstitutions] = useState<OwnerInstitutionRecord[]>([])
  const [auditLogs, setAuditLogs] = useState<DemoEnquiryAuditLog[]>([])

  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)

  // Demo Requests filters & detail selection
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<string>('all')
  const [selectedEnquiryId, setSelectedEnquiryId] = useState<string>('')

  // Follow-up form state
  const [followUpStatus, setFollowUpStatus] = useState<DemoEnquiryStatus>('new')
  const [followUpNotes, setFollowUpNotes] = useState('')

  // Payment form state
  const [paymentTargetId, setPaymentTargetId] = useState<string>('')
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>('pending')
  const [paymentAmount, setPaymentAmount] = useState<string>('')
  const [paymentDate, setPaymentDate] = useState<string>('')
  const [paymentMethod, setPaymentMethod] = useState<string>('')
  const [paymentReference, setPaymentReference] = useState<string>('')
  const [paymentNotes, setPaymentNotes] = useState<string>('')

  // Approval form state
  const [approvalTargetId, setApprovalTargetId] = useState<string>('')
  const [usePaymentException, setUsePaymentException] = useState(false)
  const [exceptionReason, setExceptionReason] = useState('')
  const [rejectionReason, setRejectionReason] = useState('')

  // Onboarding invitation form state
  const [onboardingTargetId, setOnboardingTargetId] = useState<string>('')
  const [inviteCode, setInviteCode] = useState('')
  const [inviteExpiryHours, setInviteExpiryHours] = useState(72)
  const [latestInviteUrl, setLatestInviteUrl] = useState<string | null>(null)

  const loadAll = useCallback(async () => {
    try {
      setIsLoading(true)
      setError(null)
      const [enqData, invData, instData, auditData] = await Promise.all([
        fetchOwnerEnquiries(),
        fetchInstitutionInvitations(),
        fetchAllInstitutions(),
        fetchDemoEnquiryAuditLogs(40),
      ])
      setEnquiries(enqData)
      setInvitations(invData)
      setInstitutions(instData)
      setAuditLogs(auditData)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Owner Portal data.')
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  const selectedEnquiry = useMemo(
    () => enquiries.find((e) => e.id === selectedEnquiryId) ?? enquiries[0] ?? null,
    [enquiries, selectedEnquiryId]
  )

  useEffect(() => {
    if (selectedEnquiry) {
      setFollowUpStatus(selectedEnquiry.status)
      setFollowUpNotes(selectedEnquiry.admin_notes ?? '')
    }
  }, [selectedEnquiry])

  const paymentTarget = useMemo(
    () => enquiries.find((e) => e.id === paymentTargetId) ?? enquiries[0] ?? null,
    [enquiries, paymentTargetId]
  )

  useEffect(() => {
    if (paymentTarget) {
      setPaymentStatus(paymentTarget.payment_status)
      setPaymentAmount(
        paymentTarget.payment_amount !== null && paymentTarget.payment_amount !== undefined
          ? String(paymentTarget.payment_amount)
          : ''
      )
      setPaymentDate(paymentTarget.payment_date ?? '')
      setPaymentMethod(paymentTarget.payment_method ?? '')
      setPaymentReference(paymentTarget.payment_reference ?? '')
      setPaymentNotes(paymentTarget.payment_notes ?? '')
    }
  }, [paymentTarget])

  const approvalTarget = useMemo(
    () => enquiries.find((e) => e.id === approvalTargetId) ?? enquiries[0] ?? null,
    [enquiries, approvalTargetId]
  )

  const approvedEnquiries = useMemo(
    () => enquiries.filter((e) => e.approval_status === 'approved'),
    [enquiries]
  )

  const onboardingTarget = useMemo(
    () =>
      approvedEnquiries.find((e) => e.id === onboardingTargetId) ??
      approvedEnquiries[0] ??
      null,
    [approvedEnquiries, onboardingTargetId]
  )

  useEffect(() => {
    if (onboardingTarget) {
      setInviteCode(deriveDefaultCode(onboardingTarget.institution_name))
    }
  }, [onboardingTarget])

  const filteredEnquiries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return enquiries.filter((item) => {
      const matchesStatus = statusFilter === 'all' || item.status === statusFilter
      const matchesQuery =
        !q ||
        item.institution_name.toLowerCase().includes(q) ||
        item.contact_person.toLowerCase().includes(q) ||
        item.email.toLowerCase().includes(q) ||
        item.phone.toLowerCase().includes(q)
      return matchesStatus && matchesQuery
    })
  }, [enquiries, searchQuery, statusFilter])

  const metrics = useMemo(() => {
    return {
      totalEnquiries: enquiries.length,
      newRequests: enquiries.filter((e) => e.status === 'new').length,
      demosScheduledOrDone: enquiries.filter(
        (e) => e.status === 'demo_scheduled' || e.status === 'completed'
      ).length,
      awaitingPayment: enquiries.filter(
        (e) => e.payment_status === 'pending' && e.approval_status !== 'rejected'
      ).length,
      paymentReceived: enquiries.filter((e) => e.payment_status === 'received').length,
      approvedInstitutions: enquiries.filter((e) => e.approval_status === 'approved').length,
      activeInstitutions: institutions.filter((i) => i.status === 'active').length,
    }
  }, [enquiries, institutions])

  const handleSaveFollowUp = async () => {
    if (!selectedEnquiry) return
    try {
      setIsSaving(true)
      setError(null)
      setFeedback(null)
      const verified = await updateDemoEnquiryFollowUp(selectedEnquiry.id, {
        status: followUpStatus,
        admin_notes: followUpNotes,
      })
      setSelectedEnquiryId(verified.id)
      setEnquiries((prev) => prev.map((item) => (item.id === verified.id ? verified : item)))
      setFollowUpStatus(verified.status)
      setFollowUpNotes(verified.admin_notes ?? '')
      setFeedback(
        `Saved status "${verified.status}" for ${verified.institution_name} (verified in database).`
      )
      void loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save follow-up.')
    } finally {
      setIsSaving(false)
    }
  }

  const handleSavePayment = async () => {
    if (!paymentTarget) return
    const parsedAmount = paymentAmount.trim() ? Number(paymentAmount.trim()) : null
    if (parsedAmount !== null && (Number.isNaN(parsedAmount) || parsedAmount < 0)) {
      setError('Payment amount must be a valid non-negative number.')
      return
    }

    try {
      setIsSaving(true)
      setError(null)
      setFeedback(null)
      await updateDemoEnquiryPayment(paymentTarget.id, {
        payment_status: paymentStatus,
        payment_amount: parsedAmount,
        payment_date: paymentDate || null,
        payment_method: paymentMethod || null,
        payment_reference: paymentReference || null,
        payment_notes: paymentNotes || null,
      })
      await loadAll()
      setFeedback(`Saved payment record for ${paymentTarget.institution_name}.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update payment tracking.')
    } finally {
      setIsSaving(false)
    }
  }

  const handleApprovalDecision = async (decision: 'approved' | 'rejected') => {
    if (!approvalTarget) return
    try {
      setIsSaving(true)
      setError(null)
      setFeedback(null)
      await approveOrRejectDemoEnquiry(approvalTarget, {
        decision,
        exceptionReason: usePaymentException ? exceptionReason : undefined,
        rejectionReason,
      })
      setUsePaymentException(false)
      setExceptionReason('')
      setRejectionReason('')
      await loadAll()
      setFeedback(
        decision === 'approved'
          ? `Approved ${approvalTarget.institution_name} for onboarding.`
          : `Rejected application for ${approvalTarget.institution_name}.`
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to process decision.')
    } finally {
      setIsSaving(false)
    }
  }

  const handleIssueInvitation = async () => {
    if (!onboardingTarget) return
    try {
      setIsSaving(true)
      setError(null)
      setFeedback(null)
      setLatestInviteUrl(null)
      const res = await issueInstitutionInvitation({
        demoEnquiryId: onboardingTarget.id,
        institutionName: onboardingTarget.institution_name,
        institutionCode: inviteCode.trim().toUpperCase(),
        contactName: onboardingTarget.contact_person,
        contactEmail: onboardingTarget.email,
        expiresInHours: inviteExpiryHours,
      })
      setLatestInviteUrl(res.inviteUrl)
      await loadAll()
      setFeedback(
        res.emailSent
          ? `Invitation issued and emailed to ${onboardingTarget.email}.`
          : res.emailWarning || `Invitation issued for ${onboardingTarget.institution_name}.`
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to issue onboarding invitation.')
    } finally {
      setIsSaving(false)
    }
  }

  const handleRevokeInvitation = async (inv: InstitutionInvitationRecord) => {
    try {
      setIsSaving(true)
      setError(null)
      setFeedback(null)
      await revokeInstitutionInvitation(inv.id, inv.demo_enquiry_id)
      await loadAll()
      setFeedback(`Revoked invitation for ${inv.institution_name}.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke invitation.')
    } finally {
      setIsSaving(false)
    }
  }

  const handleReconcileInvitation = async (inv: InstitutionInvitationRecord) => {
    try {
      setIsSaving(true)
      setError(null)
      setFeedback(null)
      const res = await reconcileProcessingInvitation(inv.id)
      await loadAll()
      if (res.requiresManualIntervention) {
        setError(res.message)
      } else {
        setFeedback(res.message)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reconcile invitation.')
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2">
            <Badge variant="primary" size="sm">
              Owner Portal
            </Badge>
            <span className="text-xs text-slate-400">•</span>
            <span className="text-xs font-medium text-slate-500">
              Demo-First Onboarding &amp; Platform Governance
            </span>
          </div>
          <h1 className="mt-1 text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            LibSync Platform Owner Console
          </h1>
          <p className="mt-1 text-xs text-slate-500 sm:text-sm">
            Review demo enquiries, record manual payments, approve libraries, and issue secure
            onboarding invitations.
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          size="md"
          icon={<RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} />}
          onClick={() => void loadAll()}
          disabled={isLoading}
        >
          Refresh
        </Button>
      </div>

      {/* Section Navigation */}
      <nav
        aria-label="Owner Portal sections"
        className="flex flex-wrap gap-2 rounded-xl border border-slate-200 bg-white p-2"
      >
        {SECTIONS.map((sec) => {
          const Icon = sec.icon
          const active = sec.id === activeSection
          return (
            <button
              key={sec.id}
              type="button"
              onClick={() => setActiveSection(sec.id)}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
                active
                  ? 'bg-indigo-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Icon className="h-4 w-4" />
              {sec.label}
            </button>
          )
        })}
      </nav>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {feedback && (
        <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-sm text-emerald-800">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {isLoading && enquiries.length === 0 ? (
        <div className="flex items-center justify-center gap-2 py-16 text-sm text-slate-500">
          <Loader2 className="h-5 w-5 animate-spin text-indigo-600" />
          Loading Owner Portal...
        </div>
      ) : (
        <>
          {/* 1. OVERVIEW */}
          {activeSection === 'overview' && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
                <MetricCard label="Total Enquiries" value={metrics.totalEnquiries} />
                <MetricCard label="New Requests" value={metrics.newRequests} tone="indigo" />
                <MetricCard
                  label="Demos Scheduled / Done"
                  value={metrics.demosScheduledOrDone}
                />
                <MetricCard
                  label="Awaiting Payment"
                  value={metrics.awaitingPayment}
                  tone="amber"
                />
                <MetricCard
                  label="Payment Received"
                  value={metrics.paymentReceived}
                  tone="emerald"
                />
                <MetricCard
                  label="Approved Applications"
                  value={metrics.approvedInstitutions}
                  tone="indigo"
                />
                <MetricCard
                  label="Active Institutions"
                  value={metrics.activeInstitutions}
                  tone="emerald"
                />
              </div>

              <Card>
                <CardHeader
                  title="Recent Demo Enquiries"
                  subtitle="Latest library enquiries awaiting review or onboarding"
                />
                <CardContent>
                  {enquiries.length === 0 ? (
                    <p className="text-sm text-slate-500">No demo enquiries recorded yet.</p>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {enquiries.slice(0, 6).map((item) => (
                        <div
                          key={item.id}
                          className="flex flex-col justify-between gap-2 py-3 sm:flex-row sm:items-center"
                        >
                          <div>
                            <p className="text-sm font-semibold text-slate-900">
                              {item.institution_name}
                            </p>
                            <p className="text-xs text-slate-500">
                              {item.contact_person} · {item.email} · {item.phone}
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge variant="default" size="sm">
                              Demo: {item.status}
                            </Badge>
                            <Badge
                              variant={item.payment_status === 'received' ? 'success' : 'warning'}
                              size="sm"
                            >
                              Payment: {item.payment_status}
                            </Badge>
                            <Badge
                              variant={
                                item.approval_status === 'approved'
                                  ? 'primary'
                                  : item.approval_status === 'rejected'
                                    ? 'danger'
                                    : 'default'
                              }
                              size="sm"
                            >
                              {item.approval_status}
                            </Badge>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          )}

          {/* 2. DEMO REQUESTS */}
          {activeSection === 'requests' && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <Card className="lg:col-span-7">
                <CardHeader
                  title="Demo Requests"
                  subtitle="Search, filter, and select a library enquiry"
                />
                <CardContent className="space-y-4">
                  <div className="flex flex-col gap-3 sm:flex-row">
                    <div className="relative flex-1">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search library, contact, email, phone..."
                        className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 focus:border-indigo-500 focus:outline-hidden"
                      />
                    </div>
                    <select
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value)}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"
                    >
                      <option value="all">All Statuses</option>
                      <option value="new">New</option>
                      <option value="contacted">Contacted</option>
                      <option value="demo_scheduled">Demo Scheduled</option>
                      <option value="completed">Completed</option>
                      <option value="converted">Converted</option>
                      <option value="rejected">Rejected</option>
                    </select>
                  </div>

                  <div className="divide-y divide-slate-100">
                    {filteredEnquiries.length === 0 ? (
                      <p className="py-6 text-center text-sm text-slate-500">
                        No matching demo requests.
                      </p>
                    ) : (
                      filteredEnquiries.map((item) => {
                        const isSelected = selectedEnquiry?.id === item.id
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => setSelectedEnquiryId(item.id)}
                            className={`flex w-full flex-col gap-1.5 px-3 py-3 text-left transition-colors ${
                              isSelected ? 'rounded-lg bg-indigo-50/70' : 'hover:bg-slate-50'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-sm font-semibold text-slate-900">
                                {item.institution_name}
                              </span>
                              <Badge variant="default" size="sm">
                                {item.status}
                              </Badge>
                            </div>
                            <span className="text-xs text-slate-500">
                              {item.contact_person} · {item.email} · Preferred:{' '}
                              {item.preferred_demo_date} ({item.preferred_demo_time})
                            </span>
                          </button>
                        )
                      })
                    )}
                  </div>
                </CardContent>
              </Card>

              <Card className="lg:col-span-5">
                <CardHeader
                  title="Request Details & Follow-Up"
                  subtitle={
                    selectedEnquiry
                      ? selectedEnquiry.institution_name
                      : 'Select a request to inspect'
                  }
                />
                <CardContent>
                  {!selectedEnquiry ? (
                    <p className="text-sm text-slate-500">No demo request selected.</p>
                  ) : (
                    <div className="space-y-4 text-sm">
                      <div className="space-y-1.5 rounded-xl border border-slate-100 bg-slate-50 p-3.5 text-xs">
                        <p>
                          <span className="font-semibold text-slate-700">Contact:</span>{' '}
                          {selectedEnquiry.contact_person}
                        </p>
                        <p>
                          <span className="font-semibold text-slate-700">Email:</span>{' '}
                          {selectedEnquiry.email}
                        </p>
                        <p>
                          <span className="font-semibold text-slate-700">Phone:</span>{' '}
                          {selectedEnquiry.phone}
                        </p>
                        <p>
                          <span className="font-semibold text-slate-700">Preferred Slot:</span>{' '}
                          {selectedEnquiry.preferred_demo_date} at{' '}
                          {selectedEnquiry.preferred_demo_time}
                        </p>
                        <p>
                          <span className="font-semibold text-slate-700">Submitted:</span>{' '}
                          {formatDateTime(selectedEnquiry.created_at)}
                        </p>
                      </div>

                      {selectedEnquiry.message && (
                        <div className="rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-700 whitespace-pre-wrap">
                          {selectedEnquiry.message}
                        </div>
                      )}

                      <div className="flex flex-wrap gap-2">
                        <a
                          href={`mailto:${selectedEnquiry.email}?subject=${encodeURIComponent(
                            `LibSync Demo: ${selectedEnquiry.institution_name}`
                          )}`}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <Mail className="h-3.5 w-3.5" />
                          Email
                        </a>
                        <a
                          href={`tel:${selectedEnquiry.phone}`}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <Phone className="h-3.5 w-3.5" />
                          Call
                        </a>
                        {buildWhatsAppLink(
                          selectedEnquiry.phone,
                          selectedEnquiry.institution_name
                        ) && (
                          <a
                            href={
                              buildWhatsAppLink(
                                selectedEnquiry.phone,
                                selectedEnquiry.institution_name
                              )!
                            }
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                            WhatsApp
                          </a>
                        )}
                      </div>

                      <div className="space-y-3 border-t border-slate-100 pt-3">
                        <label className="block text-xs font-semibold text-slate-700">
                          Demo Status
                          <select
                            value={followUpStatus}
                            onChange={(e) =>
                              setFollowUpStatus(e.target.value as DemoEnquiryStatus)
                            }
                            className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-normal text-slate-900"
                          >
                            <option value="new">New</option>
                            <option value="contacted">Contacted</option>
                            <option value="demo_scheduled">Demo Scheduled</option>
                            <option value="completed">Completed</option>
                            <option value="converted">Converted</option>
                            <option value="rejected">Rejected</option>
                          </select>
                        </label>

                        <label className="block text-xs font-semibold text-slate-700">
                          Follow-Up Notes
                          <textarea
                            rows={3}
                            value={followUpNotes}
                            onChange={(e) => setFollowUpNotes(e.target.value)}
                            placeholder="Record demo notes, requirements, or follow-up dates..."
                            className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-normal text-slate-900"
                          />
                        </label>

                        <Button
                          type="button"
                          size="md"
                          className="w-full"
                          disabled={isSaving}
                          onClick={() => void handleSaveFollowUp()}
                        >
                          {isSaving ? 'Saving...' : 'Save Follow-Up'}
                        </Button>
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          )}

          {/* 3. PAYMENT TRACKING */}
          {activeSection === 'payments' && (
            <Card>
              <CardHeader
                title="Manual Payment Tracking"
                subtitle="Record offline or bank-transfer payments verified by the platform owner (no online gateway)"
              />
              <CardContent className="space-y-5">
                {enquiries.length === 0 ? (
                  <p className="text-sm text-slate-500">No enquiries available.</p>
                ) : (
                  <>
                    <label className="block text-xs font-semibold text-slate-700">
                      Select Library Application
                      <select
                        value={paymentTarget?.id ?? ''}
                        onChange={(e) => setPaymentTargetId(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-normal text-slate-900"
                      >
                        {enquiries.map((e) => (
                          <option key={e.id} value={e.id}>
                            {e.institution_name} ({e.contact_person}) — Payment:{' '}
                            {e.payment_status.toUpperCase()}
                          </option>
                        ))}
                      </select>
                    </label>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                      <label className="block text-xs font-semibold text-slate-700">
                        Payment Status
                        <select
                          value={paymentStatus}
                          onChange={(e) => setPaymentStatus(e.target.value as PaymentStatus)}
                          className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-normal text-slate-900"
                        >
                          <option value="pending">Pending</option>
                          <option value="received">Received</option>
                        </select>
                      </label>

                      <label className="block text-xs font-semibold text-slate-700">
                        Amount
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={paymentAmount}
                          onChange={(e) => setPaymentAmount(e.target.value)}
                          placeholder="e.g. 25000"
                          className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-normal text-slate-900"
                        />
                      </label>

                      <label className="block text-xs font-semibold text-slate-700">
                        Payment Date
                        <input
                          type="date"
                          value={paymentDate}
                          onChange={(e) => setPaymentDate(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-normal text-slate-900"
                        />
                      </label>

                      <label className="block text-xs font-semibold text-slate-700">
                        Payment Method
                        <input
                          type="text"
                          value={paymentMethod}
                          onChange={(e) => setPaymentMethod(e.target.value)}
                          placeholder="NEFT / RTGS / UPI / Cheque"
                          className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-normal text-slate-900"
                        />
                      </label>

                      <label className="block text-xs font-semibold text-slate-700 sm:col-span-2">
                        Transaction / Reference Number
                        <input
                          type="text"
                          value={paymentReference}
                          onChange={(e) => setPaymentReference(e.target.value)}
                          placeholder="UTR / Reference ID"
                          className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-normal text-slate-900"
                        />
                      </label>
                    </div>

                    <label className="block text-xs font-semibold text-slate-700">
                      Internal Payment Notes
                      <textarea
                        rows={2}
                        value={paymentNotes}
                        onChange={(e) => setPaymentNotes(e.target.value)}
                        placeholder="Invoice number, billing terms, or verification notes..."
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-normal text-slate-900"
                      />
                    </label>

                    <div className="flex justify-end">
                      <Button
                        type="button"
                        disabled={isSaving}
                        onClick={() => void handleSavePayment()}
                      >
                        {isSaving ? 'Saving...' : 'Record Payment Update'}
                      </Button>
                    </div>
                  </>
                )}
              </CardContent>
            </Card>
          )}

          {/* 4. APPROVALS */}
          {activeSection === 'approvals' && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <Card className="lg:col-span-7">
                <CardHeader
                  title="Owner Approvals"
                  subtitle="Payment must be received before approval unless an authorized exception is recorded"
                />
                <CardContent className="space-y-4">
                  {!approvalTarget ? (
                    <p className="text-sm text-slate-500">No applications available.</p>
                  ) : (
                    <>
                      <label className="block text-xs font-semibold text-slate-700">
                        Select Application
                        <select
                          value={approvalTarget.id}
                          onChange={(e) => setApprovalTargetId(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-normal text-slate-900"
                        >
                          {enquiries.map((e) => (
                            <option key={e.id} value={e.id}>
                              {e.institution_name} — Payment: {e.payment_status} · Approval:{' '}
                              {e.approval_status}
                            </option>
                          ))}
                        </select>
                      </label>

                      <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs space-y-1.5">
                        <p>
                          <span className="font-semibold">Institution:</span>{' '}
                          {approvalTarget.institution_name}
                        </p>
                        <p>
                          <span className="font-semibold">Contact:</span>{' '}
                          {approvalTarget.contact_person} ({approvalTarget.email})
                        </p>
                        <p>
                          <span className="font-semibold">Payment Status:</span>{' '}
                          <span
                            className={
                              approvalTarget.payment_status === 'received'
                                ? 'font-semibold text-emerald-700'
                                : 'font-semibold text-amber-700'
                            }
                          >
                            {approvalTarget.payment_status.toUpperCase()}
                          </span>
                          {approvalTarget.payment_reference
                            ? ` (Ref: ${approvalTarget.payment_reference})`
                            : ''}
                        </p>
                        <p>
                          <span className="font-semibold">Current Approval:</span>{' '}
                          {approvalTarget.approval_status.toUpperCase()}
                        </p>
                      </div>

                      {approvalTarget.payment_status !== 'received' && (
                        <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
                          <label className="flex items-center gap-2 font-semibold">
                            <input
                              type="checkbox"
                              checked={usePaymentException}
                              onChange={(e) => setUsePaymentException(e.target.checked)}
                            />
                            Use authorized owner exception (approve without payment received)
                          </label>
                          {usePaymentException && (
                            <input
                              type="text"
                              value={exceptionReason}
                              onChange={(e) => setExceptionReason(e.target.value)}
                              placeholder="Required: Authorized exception reason (e.g., PO approved / Pilot)..."
                              className="w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs text-slate-900"
                            />
                          )}
                        </div>
                      )}

                      <label className="block text-xs font-semibold text-slate-700">
                        Rejection Reason (required only if rejecting)
                        <input
                          type="text"
                          value={rejectionReason}
                          onChange={(e) => setRejectionReason(e.target.value)}
                          placeholder="Reason if rejecting this application..."
                          className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-normal text-slate-900"
                        />
                      </label>

                      <div className="flex flex-wrap gap-3">
                        <Button
                          type="button"
                          variant="primary"
                          icon={<ShieldCheck className="h-4 w-4" />}
                          disabled={
                            isSaving ||
                            (approvalTarget.payment_status !== 'received' &&
                              (!usePaymentException || !exceptionReason.trim()))
                          }
                          onClick={() => void handleApprovalDecision('approved')}
                        >
                          Approve Application
                        </Button>
                        <Button
                          type="button"
                          variant="danger"
                          icon={<XCircle className="h-4 w-4" />}
                          disabled={isSaving || !rejectionReason.trim()}
                          onClick={() => void handleApprovalDecision('rejected')}
                        >
                          Reject Application
                        </Button>
                      </div>
                    </>
                  )}
                </CardContent>
              </Card>

              <Card className="lg:col-span-5">
                <CardHeader
                  title="Approval & Owner Audit Trail"
                  subtitle="Immutable log of owner actions"
                />
                <CardContent>
                  {auditLogs.length === 0 ? (
                    <p className="text-xs text-slate-500">No audit entries recorded yet.</p>
                  ) : (
                    <div className="max-h-96 space-y-2.5 overflow-y-auto pr-1">
                      {auditLogs.map((log) => (
                        <div
                          key={log.id}
                          className="rounded-lg border border-slate-100 bg-slate-50 p-2.5 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-slate-800">{log.action}</span>
                            <span className="text-[11px] text-slate-400">
                              {formatDateTime(log.created_at)}
                            </span>
                          </div>
                          <p className="mt-1 text-[11px] text-slate-500">
                            {JSON.stringify(log.details)}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          )}

          {/* 5. INSTITUTION ONBOARDING */}
          {activeSection === 'onboarding' && (
            <div className="space-y-6">
              <Card>
                <CardHeader
                  title="Issue Secure Onboarding Invitation"
                  subtitle="Generate a single-use, expiring hashed token for an approved library contact"
                />
                <CardContent className="space-y-4">
                  {approvedEnquiries.length === 0 ? (
                    <p className="text-sm text-slate-500">
                      No approved applications yet. Approve an application in the Approvals tab
                      first.
                    </p>
                  ) : (
                    <>
                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                        <label className="block text-xs font-semibold text-slate-700 sm:col-span-1">
                          Approved Application
                          <select
                            value={onboardingTarget?.id ?? ''}
                            onChange={(e) => setOnboardingTargetId(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-normal text-slate-900"
                          >
                            {approvedEnquiries.map((e) => (
                              <option key={e.id} value={e.id}>
                                {e.institution_name} ({e.email})
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="block text-xs font-semibold text-slate-700">
                          Institution Code
                          <input
                            type="text"
                            value={inviteCode}
                            onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                            placeholder="LIB-CODE"
                            className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-normal uppercase text-slate-900"
                          />
                        </label>

                        <label className="block text-xs font-semibold text-slate-700">
                          Expiration (Hours)
                          <input
                            type="number"
                            min={1}
                            max={168}
                            value={inviteExpiryHours}
                            onChange={(e) =>
                              setInviteExpiryHours(Math.min(168, Math.max(1, Number(e.target.value) || 72)))
                            }
                            className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-normal text-slate-900"
                          />
                        </label>
                      </div>

                      {onboardingTarget?.institution_id ? (
                        <p className="text-xs font-medium text-emerald-700">
                          This application has already been activated as an institution.
                        </p>
                      ) : (
                        <Button
                          type="button"
                          icon={<Send className="h-4 w-4" />}
                          disabled={isSaving || !inviteCode.trim()}
                          onClick={() => void handleIssueInvitation()}
                        >
                          {isSaving ? 'Issuing Invitation...' : 'Generate & Send Invitation'}
                        </Button>
                      )}

                      {latestInviteUrl && (
                        <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-3.5 text-xs text-indigo-950">
                          <p className="font-semibold">
                            Single-Use Invitation Link (shown once — token is stored hashed in DB):
                          </p>
                          <div className="mt-2 flex items-center gap-2">
                            <code className="flex-1 overflow-x-auto rounded bg-white px-2.5 py-1.5 text-[11px] text-slate-800">
                              {latestInviteUrl}
                            </code>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              icon={<Copy className="h-3.5 w-3.5" />}
                              onClick={() => {
                                void navigator.clipboard?.writeText(latestInviteUrl)
                                setFeedback('Copied invitation link to clipboard.')
                              }}
                            >
                              Copy
                            </Button>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader
                  title="Invitation Tracking"
                  subtitle="Status and completion of issued onboarding invitations"
                />
                <CardContent>
                  {invitations.length === 0 ? (
                    <p className="text-sm text-slate-500">No invitations issued yet.</p>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {invitations.map((inv) => (
                        <div
                          key={inv.id}
                          className="flex flex-col justify-between gap-3 py-3 sm:flex-row sm:items-center"
                        >
                          <div>
                            <p className="text-sm font-semibold text-slate-900">
                              {inv.institution_name}{' '}
                              <span className="text-xs font-normal text-slate-500">
                                ({inv.institution_code})
                              </span>
                            </p>
                            <p className="text-xs text-slate-500">
                              {inv.contact_name} · {inv.contact_email} · Expires:{' '}
                              {formatDateTime(inv.expires_at)}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <Badge
                              variant={
                                inv.status === 'accepted'
                                  ? 'success'
                                  : inv.status === 'pending'
                                    ? 'primary'
                                    : 'warning'
                              }
                              size="sm"
                            >
                              {inv.status === 'processing'
                                ? 'processing (needs recovery)'
                                : inv.status}
                            </Badge>
                            {inv.status === 'processing' && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={isSaving}
                                onClick={() => void handleReconcileInvitation(inv)}
                              >
                                Recover / Reconcile
                              </Button>
                            )}
                            {inv.status === 'pending' && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={isSaving}
                                onClick={() => void handleRevokeInvitation(inv)}
                              >
                                Revoke
                              </Button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          )}

          {/* 6. INSTITUTIONS */}
          {activeSection === 'institutions' && (
            <Card>
              <CardHeader
                title="Active & Provisioned Institutions"
                subtitle="Existing library tenants and onboarded institutions"
              />
              <CardContent>
                {institutions.length === 0 ? (
                  <p className="text-sm text-slate-500">No institutions found.</p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {institutions.map((inst) => (
                      <div
                        key={inst.id}
                        className="flex flex-col justify-between gap-2 py-3 sm:flex-row sm:items-center"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <p className="text-sm font-semibold text-slate-900">{inst.name}</p>
                            <Badge variant="default" size="sm">
                              {inst.code}
                            </Badge>
                          </div>
                          <p className="text-xs text-slate-500">
                            Slug: {inst.slug} · Created: {formatDateTime(inst.created_at)}
                          </p>
                        </div>
                        <Badge
                          variant={inst.status === 'active' ? 'success' : 'warning'}
                          size="sm"
                          dot
                        >
                          {inst.status}
                        </Badge>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  )
}

function MetricCard({
  label,
  value,
  tone = 'slate',
}: {
  label: string
  value: number
  tone?: 'slate' | 'indigo' | 'amber' | 'emerald'
}) {
  const accent =
    tone === 'indigo'
      ? 'text-indigo-700'
      : tone === 'amber'
        ? 'text-amber-700'
        : tone === 'emerald'
          ? 'text-emerald-700'
          : 'text-slate-900'

  return (
    <div className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-2xs">
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p className={`mt-1.5 text-2xl font-bold ${accent}`}>{value}</p>
    </div>
  )
}
