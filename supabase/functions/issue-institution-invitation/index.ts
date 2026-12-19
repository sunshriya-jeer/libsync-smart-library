// Supabase Edge Function: issue-institution-invitation
// Super Admin only: generates a cryptographically random, single-use, expiring
// invitation token, stores ONLY its SHA-256 hash in public.institution_invitations,
// and emails the onboarding link to the approved library contact via Resend.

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

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function deriveSlug(name: string, explicitSlug?: string): string {
  const base = explicitSlug?.trim() ? explicitSlug.trim() : name.trim()
  return base
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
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
  const resendApiKey = Deno.env.get('RESEND_API_KEY')
  const fromEmail = Deno.env.get('DEMO_EMAIL_FROM') || 'LibSync <onboarding@resend.dev>'

  if (!supabaseUrl || !serviceRoleKey) {
    return new Response(JSON.stringify({ error: 'Server configuration missing.' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  const authHeader = req.headers.get('Authorization') || ''
  const jwt = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : ''
  if (!jwt) {
    return new Response(JSON.stringify({ error: 'Authentication required.' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  // Verify caller is an authenticated platform super_admin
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
    .select('id, role, institution_id')
    .eq('id', user.id)
    .maybeSingle()

  if (profileError || !callerProfile || callerProfile.role !== 'super_admin') {
    return new Response(
      JSON.stringify({ error: 'Forbidden: Only the platform owner (super_admin) can issue invitations.' }),
      {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    )
  }

  let body: {
    demoEnquiryId?: string
    institutionName?: string
    institutionCode?: string
    institutionSlug?: string
    contactName?: string
    contactEmail?: string
    expiresInHours?: number
    appOrigin?: string
  }
  try {
    body = await req.json()
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON request body.' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  const demoEnquiryId = (body.demoEnquiryId || '').trim()
  const institutionName = (body.institutionName || '').trim()
  const institutionCode = (body.institutionCode || '').trim().toUpperCase()
  const institutionSlug = deriveSlug(institutionName, body.institutionSlug)
  const contactName = (body.contactName || '').trim()
  const contactEmail = (body.contactEmail || '').trim().toLowerCase()
  const expiresInHours = Math.min(168, Math.max(1, Number(body.expiresInHours) || 72))

  if (!demoEnquiryId) {
    return new Response(JSON.stringify({ error: 'demoEnquiryId is required.' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  if (institutionName.length < 2 || institutionName.length > 150) {
    return new Response(JSON.stringify({ error: 'Institution name must be 2-150 characters.' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  if (!/^[A-Z0-9][A-Z0-9_-]{1,31}$/.test(institutionCode)) {
    return new Response(
      JSON.stringify({ error: 'Institution code must be 2-32 characters (A-Z, 0-9, -, _).' }),
      {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    )
  }

  if (!institutionSlug || institutionSlug.length < 2 || institutionSlug.length > 80) {
    return new Response(JSON.stringify({ error: 'Invalid institution slug.' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  if (contactName.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) {
    return new Response(JSON.stringify({ error: 'Valid contact name and email are required.' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  // Verify the demo enquiry exists and is approved
  const { data: enquiry, error: enquiryError } = await supabaseAdmin
    .from('demo_enquiries')
    .select('id, approval_status, institution_id')
    .eq('id', demoEnquiryId)
    .maybeSingle()

  if (enquiryError || !enquiry) {
    return new Response(JSON.stringify({ error: 'Demo enquiry not found.' }), {
      status: 404,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  if (enquiry.approval_status !== 'approved') {
    return new Response(
      JSON.stringify({ error: 'Application must be approved before issuing an onboarding invitation.' }),
      {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    )
  }

  if (enquiry.institution_id) {
    return new Response(
      JSON.stringify({ error: 'An institution has already been onboarded for this application.' }),
      {
        status: 409,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    )
  }

  // Prevent duplicate institution code or slug
  const { data: existingInst } = await supabaseAdmin
    .from('institutions')
    .select('id, code, slug')
    .or(`code.ilike.${institutionCode},slug.ilike.${institutionSlug}`)
    .limit(1)
    .maybeSingle()

  if (existingInst) {
    return new Response(
      JSON.stringify({ error: 'Institution code or slug is already in use by an existing institution.' }),
      {
        status: 409,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    )
  }

  // Revoke any existing pending invitations for this enquiry
  await supabaseAdmin
    .from('institution_invitations')
    .update({ status: 'revoked', updated_at: new Date().toISOString() })
    .eq('demo_enquiry_id', demoEnquiryId)
    .eq('status', 'pending')

  // Generate 256-bit cryptographically secure random token; store only SHA-256 hash
  const randomBytes = new Uint8Array(32)
  crypto.getRandomValues(randomBytes)
  const rawToken = toHex(randomBytes)
  const tokenHash = await sha256Hex(rawToken)
  const expiresAt = new Date(Date.now() + expiresInHours * 60 * 60 * 1000).toISOString()

  const { data: invitation, error: insertError } = await supabaseAdmin
    .from('institution_invitations')
    .insert({
      demo_enquiry_id: demoEnquiryId,
      institution_name: institutionName,
      institution_code: institutionCode,
      institution_slug: institutionSlug,
      contact_name: contactName,
      contact_email: contactEmail,
      token_hash: tokenHash,
      status: 'pending',
      expires_at: expiresAt,
      created_by: user.id,
    })
    .select('id, demo_enquiry_id, institution_name, institution_code, institution_slug, contact_name, contact_email, status, expires_at, created_at')
    .single()

  if (insertError || !invitation) {
    return new Response(
      JSON.stringify({ error: insertError?.message || 'Failed to create institution invitation.' }),
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    )
  }

  const origin =
    (body.appOrigin && /^https?:\/\//i.test(body.appOrigin) ? body.appOrigin.replace(/\/+$/, '') : '') ||
    Deno.env.get('PUBLIC_APP_URL')?.replace(/\/+$/, '') ||
    ''
  const invitePath = `/accept-invitation?token=${rawToken}`
  const inviteUrl = origin ? `${origin}${invitePath}` : invitePath

  let emailSent = false
  let emailWarning: string | null = null

  if (resendApiKey) {
    const resendRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [contactEmail],
        subject: `LibSync Onboarding Invitation: ${institutionName}`,
        html: `
          <div style="font-family: Inter, system-ui, sans-serif; color: #0f172a; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #0a1628;">Welcome to LibSync</h2>
            <p>Hello ${escapeHtml(contactName)},</p>
            <p>Your library application for <strong>${escapeHtml(institutionName)}</strong> (${escapeHtml(institutionCode)}) has been approved.</p>
            <p>Use the single-use invitation link below to create your Institution Administrator account and activate your workspace. This link expires in ${expiresInHours} hours.</p>
            <p style="margin: 24px 0;">
              <a href="${escapeHtml(inviteUrl)}" style="display:inline-block;background:#4f46e5;color:#ffffff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600;">
                Complete Institution Setup
              </a>
            </p>
            <p style="font-size:12px;color:#64748b;">If you did not request this invitation, you can safely ignore this email.</p>
          </div>
        `,
      }),
    })

    if (resendRes.ok) {
      emailSent = true
    } else {
      emailWarning = `Invitation created, but email delivery returned HTTP ${resendRes.status}.`
    }
  } else {
    emailWarning = 'Invitation created, but RESEND_API_KEY is not configured.'
  }

  await supabaseAdmin.from('demo_enquiry_audit_logs').insert({
    demo_enquiry_id: demoEnquiryId,
    action: 'invitation_issued',
    actor_id: user.id,
    details: {
      invitation_id: invitation.id,
      institution_code: institutionCode,
      contact_email: contactEmail,
      expires_at: expiresAt,
      email_sent: emailSent,
    },
  })

  return new Response(
    JSON.stringify({
      success: true,
      invitation,
      emailSent,
      emailWarning,
      inviteUrl,
    }),
    {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    }
  )
})
