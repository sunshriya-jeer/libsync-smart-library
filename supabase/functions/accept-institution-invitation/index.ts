// Supabase Edge Function: accept-institution-invitation
// Verifies a single-use, expiring hashed invitation token and atomically
// creates the Institution Admin auth user + provisions the approved institution
// via public.provision_approved_institution().

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

async function sha256Hex(value: string): Promise<string> {
  const data = new TextEncoder().encode(value)
  const digest = await crypto.subtle.digest('SHA-256', data)
  return toHex(new Uint8Array(digest))
}

Deno.serve(async (req: Request) => {
  const allowedOrigin = Deno.env.get('ALLOWED_ORIGIN') || '*'
  const corsHeaders = {
    'Access-Control-Allow-Origin': allowedOrigin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  }

  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')

  if (!supabaseUrl || !serviceRoleKey) {
    return new Response(JSON.stringify({ error: 'Server configuration missing.' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  let body: {
    action?: 'verify' | 'accept' | 'reconcile'
    token?: string
    invitationId?: string
    fullName?: string
    password?: string
  }

  try {
    body = await req.json()
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON request body.' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const action = body.action || 'verify'

  // Owner-only crash recovery / reconciliation for invitations stuck in 'processing'
  if (action === 'reconcile') {
    const authHeader = req.headers.get('Authorization') || ''
    const jwt = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : ''
    if (!jwt) {
      return new Response(JSON.stringify({ error: 'Authentication required.' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const {
      data: { user },
      error: userError,
    } = await supabaseAdmin.auth.getUser(jwt)

    if (userError || !user) {
      return new Response(JSON.stringify({ error: 'Invalid or expired session.' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const { data: callerProfile, error: profileError } = await supabaseAdmin
      .from('profiles')
      .select('id, role')
      .eq('id', user.id)
      .maybeSingle()

    if (profileError || !callerProfile || callerProfile.role !== 'super_admin') {
      return new Response(
        JSON.stringify({ error: 'Forbidden: Only the platform owner can reconcile invitations.' }),
        {
          status: 403,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      )
    }

    const invitationId = (body.invitationId || '').trim()
    if (!invitationId) {
      return new Response(JSON.stringify({ error: 'invitationId is required.' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const { data: procInvite, error: procError } = await supabaseAdmin
      .from('institution_invitations')
      .select(
        'id, demo_enquiry_id, institution_name, institution_code, institution_slug, contact_email, status, expires_at, accepted_by, institution_id'
      )
      .eq('id', invitationId)
      .maybeSingle()

    if (procError || !procInvite) {
      return new Response(JSON.stringify({ error: 'Invitation not found.' }), {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    if (procInvite.status === 'accepted') {
      return new Response(
        JSON.stringify({
          success: true,
          outcome: 'already_accepted',
          message: 'This invitation is already marked accepted.',
        }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    if (procInvite.status !== 'processing') {
      return new Response(
        JSON.stringify({
          error: `Only invitations in processing state can be reconciled (current: ${procInvite.status}).`,
        }),
        { status: 409, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const nowIso = new Date().toISOString()

    // Check if provision_approved_institution() already succeeded before a crash
    const { data: existingInst, error: instLookupError } = await supabaseAdmin
      .from('institutions')
      .select('id, owner_profile_id')
      .or(
        `code.ilike.${procInvite.institution_code},slug.ilike.${procInvite.institution_slug}`
      )
      .limit(1)
      .maybeSingle()

    if (instLookupError) {
      return new Response(
        JSON.stringify({ error: instLookupError.message || 'Failed to inspect institution state.' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    if (existingInst) {
      const ownerId = existingInst.owner_profile_id ?? procInvite.accepted_by ?? null

      const { error: finalizeInvError } = await supabaseAdmin
        .from('institution_invitations')
        .update({
          status: 'accepted',
          accepted_at: nowIso,
          accepted_by: ownerId,
          institution_id: existingInst.id,
          updated_at: nowIso,
        })
        .eq('id', procInvite.id)
        .eq('status', 'processing')

      if (finalizeInvError) {
        return new Response(
          JSON.stringify({ error: finalizeInvError.message || 'Failed to finalize invitation.' }),
          { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      await supabaseAdmin
        .from('demo_enquiries')
        .update({
          status: 'converted',
          institution_id: existingInst.id,
          updated_at: nowIso,
        })
        .eq('id', procInvite.demo_enquiry_id)

      await supabaseAdmin.from('demo_enquiry_audit_logs').insert({
        demo_enquiry_id: procInvite.demo_enquiry_id,
        action: 'institution_activated',
        actor_id: user.id,
        details: {
          invitation_id: procInvite.id,
          institution_id: existingInst.id,
          institution_code: procInvite.institution_code,
          reconciled: true,
        },
      })

      return new Response(
        JSON.stringify({
          success: true,
          outcome: 'finalized_accepted',
          message:
            'Provisioned institution was detected; invitation and enquiry have been finalized as accepted.',
        }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // No institution exists yet: safely locate any orphaned Auth user created by THIS invitation.
    // Never match by email alone; require either recorded accepted_by or matching
    // user_metadata.onboarding_invitation_id === procInvite.id, and never delete if
    // the user has a profile, student link, or institution ownership.
    let candidateUserId: string | null = procInvite.accepted_by ?? null
    let foundUnrelatedExistingAuthUser = false

    if (!candidateUserId) {
      let page = 1
      const perPage = 200
      while (page <= 10) {
        const { data: listData, error: listError } = await supabaseAdmin.auth.admin.listUsers({
          page,
          perPage,
        })
        if (listError || !listData?.users?.length) break

        for (const u of listData.users) {
          if ((u.email || '').toLowerCase() === procInvite.contact_email.toLowerCase()) {
            const meta = (u.user_metadata || {}) as Record<string, unknown>
            if (meta.onboarding_invitation_id === procInvite.id) {
              candidateUserId = u.id
            } else {
              foundUnrelatedExistingAuthUser = true
            }
            break
          }
        }

        if (candidateUserId || foundUnrelatedExistingAuthUser || listData.users.length < perPage) {
          break
        }
        page += 1
      }
    }

    if (foundUnrelatedExistingAuthUser && !candidateUserId) {
      return new Response(
        JSON.stringify({
          success: true,
          outcome: 'manual_recovery_required',
          requiresManualIntervention: true,
          message:
            `An existing Auth account for ${procInvite.contact_email} is not bound to this invitation and was NOT deleted. Revoke this invitation and issue a new one with a different admin email, or review the existing account manually.`,
        }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    if (candidateUserId) {
      const [profileCheck, studentCheck, ownerCheck] = await Promise.all([
        supabaseAdmin.from('profiles').select('id').eq('id', candidateUserId).maybeSingle(),
        supabaseAdmin.from('students').select('id').eq('profile_id', candidateUserId).maybeSingle(),
        supabaseAdmin
          .from('institutions')
          .select('id')
          .eq('owner_profile_id', candidateUserId)
          .maybeSingle(),
      ])

      if (profileCheck.data || studentCheck.data || ownerCheck.data) {
        return new Response(
          JSON.stringify({
            success: true,
            outcome: 'manual_recovery_required',
            requiresManualIntervention: true,
            message:
              'The associated Auth user already has a profile, student link, or institution ownership and cannot be deleted automatically. Please inspect the account manually.',
          }),
          { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      const { error: deleteOrphanError } = await supabaseAdmin.auth.admin.deleteUser(candidateUserId)
      if (deleteOrphanError) {
        return new Response(
          JSON.stringify({
            error:
              deleteOrphanError.message ||
              'Failed to clean up orphaned Auth user during reconciliation.',
          }),
          { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }
    }

    const nextStatus =
      new Date(procInvite.expires_at).getTime() <= Date.now() ? 'expired' : 'pending'

    const { error: restoreError } = await supabaseAdmin
      .from('institution_invitations')
      .update({
        status: nextStatus,
        accepted_by: null,
        updated_at: nowIso,
      })
      .eq('id', procInvite.id)
      .eq('status', 'processing')

    if (restoreError) {
      return new Response(
        JSON.stringify({ error: restoreError.message || 'Failed to restore invitation state.' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    return new Response(
      JSON.stringify({
        success: true,
        outcome: nextStatus === 'expired' ? 'marked_expired' : 'restored_pending',
        message:
          nextStatus === 'expired'
            ? 'No institution was provisioned and the invitation has expired.'
            : 'No institution was provisioned; cleaned up and restored invitation to pending for retry.',
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }

  const rawToken = (body.token || '').trim()

  if (!rawToken || !/^[a-f0-9]{64}$/i.test(rawToken)) {
    return new Response(JSON.stringify({ error: 'Invalid invitation token.' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  const tokenHash = await sha256Hex(rawToken)

  const { data: invite, error: inviteError } = await supabaseAdmin
    .from('institution_invitations')
    .select(
      'id, demo_enquiry_id, institution_name, institution_code, institution_slug, contact_name, contact_email, status, expires_at'
    )
    .eq('token_hash', tokenHash)
    .maybeSingle()

  if (inviteError || !invite) {
    return new Response(JSON.stringify({ error: 'Invitation not found or invalid.' }), {
      status: 404,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  if (invite.status !== 'pending') {
    return new Response(
      JSON.stringify({
        error:
          invite.status === 'accepted'
            ? 'This invitation has already been used.'
            : `This invitation is ${invite.status}.`,
      }),
      {
        status: 410,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    )
  }

  if (new Date(invite.expires_at).getTime() <= Date.now()) {
    await supabaseAdmin
      .from('institution_invitations')
      .update({ status: 'expired', updated_at: new Date().toISOString() })
      .eq('id', invite.id)
      .eq('status', 'pending')

    return new Response(JSON.stringify({ error: 'This invitation has expired.' }), {
      status: 410,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  if (action === 'verify') {
    return new Response(
      JSON.stringify({
        valid: true,
        invitation: {
          institutionName: invite.institution_name,
          institutionCode: invite.institution_code,
          contactName: invite.contact_name,
          contactEmail: invite.contact_email,
          expiresAt: invite.expires_at,
        },
      }),
      {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    )
  }

  if (action !== 'accept') {
    return new Response(JSON.stringify({ error: 'Unsupported action.' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  const fullName = (body.fullName || invite.contact_name || '').trim()
  const password = body.password || ''

  if (fullName.length < 2 || fullName.length > 120) {
    return new Response(JSON.stringify({ error: 'Full name must be 2-120 characters.' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  if (password.length < 8 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    return new Response(
      JSON.stringify({ error: 'Password must be at least 8 characters and include a letter and number.' }),
      {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    )
  }

  // Atomically claim the pending, unexpired invitation before creating any Auth user
  const claimIso = new Date().toISOString()
  const { data: claimedInvite, error: claimError } = await supabaseAdmin
    .from('institution_invitations')
    .update({ status: 'processing', updated_at: claimIso })
    .eq('id', invite.id)
    .eq('status', 'pending')
    .gt('expires_at', claimIso)
    .select('id')
    .maybeSingle()

  if (claimError || !claimedInvite) {
    return new Response(
      JSON.stringify({
        error: 'This invitation is already being processed, has been used, or has expired.',
      }),
      {
        status: 409,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    )
  }

  const restorePendingInvitation = async () => {
    const { error: restoreError } = await supabaseAdmin
      .from('institution_invitations')
      .update({
        status: 'pending',
        accepted_by: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', invite.id)
      .eq('status', 'processing')
    if (restoreError) {
      console.error('[accept-institution-invitation] Failed to restore pending status:', restoreError)
    }
  }

  // Create the Institution Admin auth user (never super_admin) and bind invitation metadata
  // so crash recovery can safely verify ownership even if accepted_by is not yet saved.
  const attemptId = crypto.randomUUID()
  const { data: createdAuth, error: authCreateError } = await supabaseAdmin.auth.admin.createUser({
    email: invite.contact_email,
    password,
    email_confirm: true,
    user_metadata: {
      full_name: fullName,
      onboarding_invitation_id: invite.id,
      onboarding_attempt_id: attemptId,
    },
  })

  if (authCreateError || !createdAuth?.user) {
    await restorePendingInvitation()
    return new Response(
      JSON.stringify({
        error:
          authCreateError?.message ||
          'Unable to create administrator account. An account with this email may already exist.',
      }),
      {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    )
  }

  const createdUserId = createdAuth.user.id

  // Record accepted_by while still in 'processing' so crash recovery can identify
  // any orphaned auth user if provisioning is interrupted
  await supabaseAdmin
    .from('institution_invitations')
    .update({ accepted_by: createdUserId, updated_at: new Date().toISOString() })
    .eq('id', invite.id)
    .eq('status', 'processing')

  // Provision institution + hardcoded 'admin' profile atomically via trusted RPC
  const { data: provisionData, error: provisionError } = await supabaseAdmin.rpc(
    'provision_approved_institution',
    {
      p_owner_user_id: createdUserId,
      p_institution_name: invite.institution_name,
      p_institution_code: invite.institution_code,
      p_institution_slug: invite.institution_slug,
      p_owner_full_name: fullName,
    }
  )

  const provisionResult = provisionData as {
    success?: boolean
    error?: string
    institution?: { id: string; name: string; code: string; slug: string }
  } | null

  if (provisionError || !provisionResult?.success || !provisionResult.institution?.id) {
    // Roll back auth user and restore invitation so no orphaned account remains
    const { error: deleteUserError } = await supabaseAdmin.auth.admin.deleteUser(createdUserId)
    if (deleteUserError) {
      console.error('[accept-institution-invitation] Failed to delete orphaned auth user:', deleteUserError)
    }
    await restorePendingInvitation()
    return new Response(
      JSON.stringify({
        error:
          provisionResult?.error ||
          provisionError?.message ||
          'Failed to provision approved institution.',
      }),
      {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    )
  }

  const nowIso = new Date().toISOString()
  const institutionId = provisionResult.institution.id

  // Mark invitation single-use accepted after successful provisioning
  const { error: acceptUpdateError } = await supabaseAdmin
    .from('institution_invitations')
    .update({
      status: 'accepted',
      accepted_at: nowIso,
      accepted_by: createdUserId,
      institution_id: institutionId,
      updated_at: nowIso,
    })
    .eq('id', invite.id)
    .eq('status', 'processing')

  if (acceptUpdateError) {
    console.error('[accept-institution-invitation] Failed to mark invitation accepted:', acceptUpdateError)
    return new Response(
      JSON.stringify({
        error: 'Institution was provisioned, but finalizing the invitation state failed. Please contact support.',
      }),
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    )
  }

  // Link demo enquiry and mark converted
  const { error: enquiryUpdateError } = await supabaseAdmin
    .from('demo_enquiries')
    .update({
      status: 'converted',
      institution_id: institutionId,
      updated_at: nowIso,
    })
    .eq('id', invite.demo_enquiry_id)

  if (enquiryUpdateError) {
    console.error('[accept-institution-invitation] Failed to update demo_enquiries:', enquiryUpdateError)
  }

  const { error: auditInsertError } = await supabaseAdmin.from('demo_enquiry_audit_logs').insert({
    demo_enquiry_id: invite.demo_enquiry_id,
    action: 'institution_activated',
    actor_id: createdUserId,
    details: {
      invitation_id: invite.id,
      institution_id: institutionId,
      institution_code: invite.institution_code,
    },
  })

  if (auditInsertError) {
    console.error('[accept-institution-invitation] Failed to insert audit log:', auditInsertError)
  }

  return new Response(
    JSON.stringify({
      success: true,
      institution: provisionResult.institution,
      email: invite.contact_email,
    }),
    {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    }
  )
})
