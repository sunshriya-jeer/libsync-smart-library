import type { Session } from '@supabase/supabase-js'
import { supabase } from './supabase'

export type DemoEnquiryStatus =
  | 'new'
  | 'contacted'
  | 'demo_scheduled'
  | 'completed'
  | 'converted'
  | 'rejected'

export type PaymentStatus = 'pending' | 'received'
export type ApprovalStatus = 'pending' | 'approved' | 'rejected'
export type InvitationStatus = 'pending' | 'processing' | 'accepted' | 'expired' | 'revoked'

export interface DemoEnquiryRecord {
  id: string
  institution_name: string
  contact_person: string
  phone: string
  email: string
  preferred_demo_date: string
  preferred_demo_time: string
  message: string | null
  status: DemoEnquiryStatus
  admin_notes: string | null
  payment_status: PaymentStatus
  payment_amount: number | null
  payment_date: string | null
  payment_method: string | null
  payment_reference: string | null
  payment_notes: string | null
  payment_updated_by: string | null
  payment_updated_at: string | null
  approval_status: ApprovalStatus
  approved_by: string | null
  approved_at: string | null
  approval_exception_reason: string | null
  rejection_reason: string | null
  institution_id: string | null
  created_at: string
  updated_at: string
}

export interface DemoEnquiryAuditLog {
  id: string
  demo_enquiry_id: string
  action: string
  actor_id: string | null
  details: Record<string, unknown>
  created_at: string
}

export interface InstitutionInvitationRecord {
  id: string
  demo_enquiry_id: string
  institution_name: string
  institution_code: string
  institution_slug: string
  contact_name: string
  contact_email: string
  status: InvitationStatus
  expires_at: string
  accepted_at: string | null
  accepted_by: string | null
  institution_id: string | null
  created_by: string | null
  created_at: string
  updated_at: string
}

export interface OwnerInstitutionRecord {
  id: string
  name: string
  slug: string
  code: string
  owner_profile_id: string | null
  status: 'active' | 'suspended' | 'archived'
  created_at: string
  updated_at: string
}

async function getOwnerSession(): Promise<Session> {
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
    throw new Error('Authentication required. Please sign in as the platform owner.')
  }

  return session
}

function handleOwnerError(error: { code?: string; message?: string }, fallback: string): Error {
  if (error.code === '42501') {
    return new Error('Forbidden: Only the platform owner (Super Admin) can perform this action.')
  }
  return new Error(error.message || fallback)
}

export async function fetchOwnerEnquiries(): Promise<DemoEnquiryRecord[]> {
  const session = await getOwnerSession()

  const { data, error } = await supabase
    .from('demo_enquiries')
    .select('*')
    .setHeader('Authorization', `Bearer ${session.access_token}`)
    .order('created_at', { ascending: false })

  if (error) {
    throw handleOwnerError(error, 'Failed to load demo requests.')
  }

  return (data ?? []) as DemoEnquiryRecord[]
}

export async function updateDemoEnquiryFollowUp(
  id: string,
  input: { status: DemoEnquiryStatus; admin_notes: string | null }
): Promise<DemoEnquiryRecord> {
  const session = await getOwnerSession()

  const { data, error } = await supabase
    .from('demo_enquiries')
    .update({
      status: input.status,
      admin_notes: input.admin_notes?.trim() || null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .setHeader('Authorization', `Bearer ${session.access_token}`)
    .select('*')
    .maybeSingle()

  if (error) {
    throw handleOwnerError(error, 'Failed to update demo enquiry status.')
  }

  if (!data) {
    throw new Error(
      'Demo enquiry update did not affect any rows. Ensure you are signed in as Super Admin and the enquiry still exists.'
    )
  }

  // Re-read the record from Supabase to confirm persistence
  const { data: verified, error: verifyError } = await supabase
    .from('demo_enquiries')
    .select('*')
    .eq('id', id)
    .setHeader('Authorization', `Bearer ${session.access_token}`)
    .maybeSingle()

  if (verifyError || !verified) {
    throw handleOwnerError(
      verifyError ?? { message: 'Unable to verify persisted demo enquiry update.' },
      'Unable to verify persisted demo enquiry update.'
    )
  }

  if (verified.status !== input.status) {
    throw new Error(
      `Status update did not persist (expected "${input.status}", got "${verified.status}").`
    )
  }

  const { error: auditError } = await supabase
    .from('demo_enquiry_audit_logs')
    .insert({
      demo_enquiry_id: id,
      action: 'status_updated',
      actor_id: session.user.id,
      details: { status: input.status },
    })
    .setHeader('Authorization', `Bearer ${session.access_token}`)

  if (auditError) {
    console.warn('[ownerPortalService] Failed to log status_updated audit entry:', auditError.message)
  }

  return verified as DemoEnquiryRecord
}

export async function updateDemoEnquiryPayment(
  id: string,
  input: {
    payment_status: PaymentStatus
    payment_amount: number | null
    payment_date: string | null
    payment_method: string | null
    payment_reference: string | null
    payment_notes: string | null
  }
): Promise<DemoEnquiryRecord> {
  const session = await getOwnerSession()
  const nowIso = new Date().toISOString()

  const { data, error } = await supabase
    .from('demo_enquiries')
    .update({
      payment_status: input.payment_status,
      payment_amount: input.payment_amount,
      payment_date: input.payment_date || null,
      payment_method: input.payment_method?.trim() || null,
      payment_reference: input.payment_reference?.trim() || null,
      payment_notes: input.payment_notes?.trim() || null,
      payment_updated_by: session.user.id,
      payment_updated_at: nowIso,
    })
    .eq('id', id)
    .setHeader('Authorization', `Bearer ${session.access_token}`)
    .select('*')
    .single()

  if (error) {
    throw handleOwnerError(error, 'Failed to update payment tracking.')
  }

  await supabase
    .from('demo_enquiry_audit_logs')
    .insert({
      demo_enquiry_id: id,
      action: 'payment_updated',
      actor_id: session.user.id,
      details: {
        payment_status: input.payment_status,
        payment_amount: input.payment_amount,
        payment_method: input.payment_method?.trim() || null,
        payment_reference: input.payment_reference?.trim() || null,
      },
    })
    .setHeader('Authorization', `Bearer ${session.access_token}`)

  return data as DemoEnquiryRecord
}

export async function approveOrRejectDemoEnquiry(
  enquiry: DemoEnquiryRecord,
  input: {
    decision: 'approved' | 'rejected'
    exceptionReason?: string
    rejectionReason?: string
  }
): Promise<DemoEnquiryRecord> {
  const session = await getOwnerSession()
  const nowIso = new Date().toISOString()

  if (input.decision === 'approved') {
    const trimmedException = input.exceptionReason?.trim() || ''
    if (enquiry.payment_status !== 'received' && !trimmedException) {
      throw new Error(
        'Payment must be marked as Received before approval, unless you provide an explicit authorized exception reason.'
      )
    }

    const { data, error } = await supabase
      .from('demo_enquiries')
      .update({
        approval_status: 'approved',
        approved_by: session.user.id,
        approved_at: nowIso,
        approval_exception_reason:
          enquiry.payment_status === 'received' ? null : trimmedException,
        rejection_reason: null,
      })
      .eq('id', enquiry.id)
      .setHeader('Authorization', `Bearer ${session.access_token}`)
      .select('*')
      .single()

    if (error) {
      throw handleOwnerError(error, 'Failed to approve application.')
    }

    await supabase
      .from('demo_enquiry_audit_logs')
      .insert({
        demo_enquiry_id: enquiry.id,
        action: 'approved',
        actor_id: session.user.id,
        details: {
          payment_status: enquiry.payment_status,
          used_exception: enquiry.payment_status !== 'received',
          exception_reason:
            enquiry.payment_status === 'received' ? null : trimmedException,
        },
      })
      .setHeader('Authorization', `Bearer ${session.access_token}`)

    return data as DemoEnquiryRecord
  }

  const trimmedRejection = input.rejectionReason?.trim() || ''
  if (!trimmedRejection) {
    throw new Error('Please provide a reason when rejecting an application.')
  }

  const { data, error } = await supabase
    .from('demo_enquiries')
    .update({
      approval_status: 'rejected',
      status: 'rejected',
      approved_by: session.user.id,
      approved_at: nowIso,
      rejection_reason: trimmedRejection,
      approval_exception_reason: null,
    })
    .eq('id', enquiry.id)
    .setHeader('Authorization', `Bearer ${session.access_token}`)
    .select('*')
    .single()

  if (error) {
    throw handleOwnerError(error, 'Failed to reject application.')
  }

  await supabase
    .from('demo_enquiry_audit_logs')
    .insert({
      demo_enquiry_id: enquiry.id,
      action: 'rejected',
      actor_id: session.user.id,
      details: { rejection_reason: trimmedRejection },
    })
    .setHeader('Authorization', `Bearer ${session.access_token}`)

  return data as DemoEnquiryRecord
}

export async function fetchDemoEnquiryAuditLogs(
  limit = 40
): Promise<DemoEnquiryAuditLog[]> {
  const session = await getOwnerSession()

  const { data, error } = await supabase
    .from('demo_enquiry_audit_logs')
    .select('*')
    .setHeader('Authorization', `Bearer ${session.access_token}`)
    .order('created_at', { ascending: false })
    .limit(limit)

  if (error) {
    throw handleOwnerError(error, 'Failed to load approval audit trail.')
  }

  return (data ?? []) as DemoEnquiryAuditLog[]
}

export async function fetchInstitutionInvitations(): Promise<InstitutionInvitationRecord[]> {
  const session = await getOwnerSession()

  const { data, error } = await supabase
    .from('institution_invitations')
    .select(
      'id, demo_enquiry_id, institution_name, institution_code, institution_slug, contact_name, contact_email, status, expires_at, accepted_at, accepted_by, institution_id, created_by, created_at, updated_at'
    )
    .setHeader('Authorization', `Bearer ${session.access_token}`)
    .order('created_at', { ascending: false })

  if (error) {
    throw handleOwnerError(error, 'Failed to load institution invitations.')
  }

  return (data ?? []) as InstitutionInvitationRecord[]
}

export interface IssueInvitationInput {
  demoEnquiryId: string
  institutionName: string
  institutionCode: string
  contactName: string
  contactEmail: string
  expiresInHours?: number
}

export interface IssueInvitationResult {
  invitation: InstitutionInvitationRecord
  emailSent: boolean
  emailWarning: string | null
  inviteUrl: string
}

export async function issueInstitutionInvitation(
  input: IssueInvitationInput
): Promise<IssueInvitationResult> {
  const session = await getOwnerSession()

  const { data, error } = await supabase.functions.invoke('issue-institution-invitation', {
    headers: {
      Authorization: `Bearer ${session.access_token}`,
    },
    body: {
      ...input,
      appOrigin: typeof window !== 'undefined' ? window.location.origin : undefined,
    },
  })

  if (error) {
    throw new Error(error.message || 'Failed to issue onboarding invitation.')
  }

  const payload = data as {
    success?: boolean
    error?: string
    invitation?: InstitutionInvitationRecord
    emailSent?: boolean
    emailWarning?: string | null
    inviteUrl?: string
  } | null

  if (!payload?.success || !payload.invitation) {
    throw new Error(payload?.error || 'Unable to issue onboarding invitation.')
  }

  return {
    invitation: payload.invitation,
    emailSent: Boolean(payload.emailSent),
    emailWarning: payload.emailWarning ?? null,
    inviteUrl: payload.inviteUrl || '',
  }
}

export async function revokeInstitutionInvitation(
  invitationId: string,
  demoEnquiryId: string
): Promise<void> {
  const session = await getOwnerSession()

  const { error } = await supabase
    .from('institution_invitations')
    .update({ status: 'revoked', updated_at: new Date().toISOString() })
    .eq('id', invitationId)
    .setHeader('Authorization', `Bearer ${session.access_token}`)

  if (error) {
    throw handleOwnerError(error, 'Failed to revoke invitation.')
  }

  await supabase
    .from('demo_enquiry_audit_logs')
    .insert({
      demo_enquiry_id: demoEnquiryId,
      action: 'invitation_revoked',
      actor_id: session.user.id,
      details: { invitation_id: invitationId },
    })
    .setHeader('Authorization', `Bearer ${session.access_token}`)
}

export async function reconcileProcessingInvitation(
  invitationId: string
): Promise<{ outcome: string; message: string; requiresManualIntervention?: boolean }> {
  const session = await getOwnerSession()

  const { data, error } = await supabase.functions.invoke('accept-institution-invitation', {
    headers: {
      Authorization: `Bearer ${session.access_token}`,
    },
    body: {
      action: 'reconcile',
      invitationId,
    },
  })

  if (error) {
    throw new Error(error.message || 'Failed to reconcile processing invitation.')
  }

  const payload = data as {
    success?: boolean
    error?: string
    outcome?: string
    message?: string
    requiresManualIntervention?: boolean
  } | null

  if (!payload?.success) {
    throw new Error(payload?.error || 'Unable to reconcile invitation.')
  }

  return {
    outcome: payload.outcome || 'reconciled',
    message: payload.message || 'Invitation reconciled successfully.',
    requiresManualIntervention: Boolean(payload.requiresManualIntervention),
  }
}

export async function fetchAllInstitutions(): Promise<OwnerInstitutionRecord[]> {
  const session = await getOwnerSession()

  const { data, error } = await supabase
    .from('institutions')
    .select('id, name, slug, code, owner_profile_id, status, created_at, updated_at')
    .setHeader('Authorization', `Bearer ${session.access_token}`)
    .order('created_at', { ascending: true })

  if (error) {
    throw handleOwnerError(error, 'Failed to load institutions.')
  }

  return (data ?? []) as OwnerInstitutionRecord[]
}

export interface VerifiedInvitationInfo {
  institutionName: string
  institutionCode: string
  contactName: string
  contactEmail: string
  expiresAt: string
}

export async function verifyInvitationToken(token: string): Promise<VerifiedInvitationInfo> {
  const { data, error } = await supabase.functions.invoke('accept-institution-invitation', {
    body: { action: 'verify', token },
  })

  if (error) {
    throw new Error(error.message || 'Unable to verify invitation link.')
  }

  const payload = data as {
    valid?: boolean
    error?: string
    invitation?: VerifiedInvitationInfo
  } | null

  if (!payload?.valid || !payload.invitation) {
    throw new Error(payload?.error || 'This invitation link is invalid or has expired.')
  }

  return payload.invitation
}

export async function acceptInvitationToken(params: {
  token: string
  fullName: string
  password: string
}): Promise<{ institutionName: string; institutionCode: string; email: string }> {
  const { data, error } = await supabase.functions.invoke('accept-institution-invitation', {
    body: {
      action: 'accept',
      token: params.token,
      fullName: params.fullName,
      password: params.password,
    },
  })

  if (error) {
    throw new Error(error.message || 'Failed to complete institution activation.')
  }

  const payload = data as {
    success?: boolean
    error?: string
    email?: string
    institution?: { name: string; code: string }
  } | null

  if (!payload?.success || !payload.institution) {
    throw new Error(payload?.error || 'Unable to activate institution.')
  }

  return {
    institutionName: payload.institution.name,
    institutionCode: payload.institution.code,
    email: payload.email || '',
  }
}
