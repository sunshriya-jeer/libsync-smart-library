// Supabase Edge Function: create-institution-librarian
// Institution Admin only: lists or invites librarians strictly within the caller's
// own institution_id (derived from public.profiles, never from client input).
// Uses inviteUserByEmail() so no temporary password is ever created or exposed.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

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

  // 1. Verify caller JWT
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

  // 2. Verify caller role is strictly 'admin' and derive institution_id from DB profile
  const { data: callerProfile, error: profileError } = await supabaseAdmin
    .from('profiles')
    .select('id, role, institution_id')
    .eq('id', user.id)
    .maybeSingle()

  if (profileError || !callerProfile) {
    return new Response(JSON.stringify({ error: 'Caller profile not found.' }), {
      status: 403,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  if (callerProfile.role !== 'admin' || !callerProfile.institution_id) {
    return new Response(
      JSON.stringify({
        error: 'Forbidden: Only an Institution Admin can manage librarians for their institution.',
      }),
      {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    )
  }

  const institutionId = callerProfile.institution_id as string

  let body: {
    action?: 'list' | 'create'
    fullName?: string
    email?: string
    phone?: string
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

  const action = body.action || 'create'

  // List librarians belonging strictly to the caller's institution_id
  if (action === 'list') {
    const { data: librarianProfiles, error: listError } = await supabaseAdmin
      .from('profiles')
      .select('id, full_name, role, institution_id, created_at')
      .eq('institution_id', institutionId)
      .eq('role', 'librarian')
      .order('created_at', { ascending: false })

    if (listError) {
      return new Response(
        JSON.stringify({ error: listError.message || 'Failed to load librarians.' }),
        {
          status: 500,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      )
    }

    const profilesList = librarianProfiles ?? []
    const enriched = await Promise.all(
      profilesList.map(async (prof) => {
        const { data: authUserData } = await supabaseAdmin.auth.admin.getUserById(prof.id)
        const authUser = authUserData?.user
        const meta = (authUser?.user_metadata || {}) as Record<string, unknown>
        return {
          id: prof.id,
          full_name: prof.full_name || (typeof meta.full_name === 'string' ? meta.full_name : ''),
          email: authUser?.email || '',
          phone: typeof meta.phone === 'string' ? meta.phone : null,
          created_at: prof.created_at,
          last_sign_in_at: authUser?.last_sign_in_at ?? null,
        }
      })
    )

    return new Response(JSON.stringify({ success: true, librarians: enriched }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  if (action !== 'create') {
    return new Response(JSON.stringify({ error: 'Unsupported action.' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  const fullName = (body.fullName || '').trim()
  const email = (body.email || '').trim().toLowerCase()
  const phone = (body.phone || '').trim()

  if (fullName.length < 2 || fullName.length > 120) {
    return new Response(JSON.stringify({ error: 'Full name must be 2-120 characters.' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return new Response(JSON.stringify({ error: 'Please provide a valid email address.' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  if (phone && (phone.length < 7 || phone.length > 30)) {
    return new Response(
      JSON.stringify({ error: 'Phone number must be between 7 and 30 characters.' }),
      {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    )
  }

  const origin =
    (body.appOrigin && /^https?:\/\//i.test(body.appOrigin)
      ? body.appOrigin.replace(/\/+$/, '')
      : '') ||
    Deno.env.get('PUBLIC_APP_URL')?.replace(/\/+$/, '') ||
    ''

  const redirectTo = origin ? `${origin}/reset-password` : undefined

  // 3. Invite user via Supabase Auth (secure password-setup link; zero temporary passwords)
  const { data: inviteData, error: inviteError } =
    await supabaseAdmin.auth.admin.inviteUserByEmail(email, {
      redirectTo,
      data: {
        full_name: fullName,
        phone: phone || null,
      },
    })

  if (inviteError || !inviteData?.user) {
    return new Response(
      JSON.stringify({
        error:
          inviteError?.message ||
          'Unable to invite librarian. An account with this email may already exist.',
      }),
      {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    )
  }

  const invitedUserId = inviteData.user.id

  // 4. Insert profile with hardcoded role='librarian' and caller's institution_id
  const { data: createdProfile, error: profileInsertError } = await supabaseAdmin
    .from('profiles')
    .insert({
      id: invitedUserId,
      role: 'librarian',
      full_name: fullName,
      institution_id: institutionId,
    })
    .select('id, full_name, role, institution_id, created_at')
    .single()

  if (profileInsertError || !createdProfile) {
    // Roll back Auth user creation if profile creation fails
    const { error: rollbackError } = await supabaseAdmin.auth.admin.deleteUser(invitedUserId)
    if (rollbackError) {
      console.error('[create-institution-librarian] Failed to roll back Auth user:', rollbackError)
    }

    return new Response(
      JSON.stringify({
        error: profileInsertError?.message || 'Failed to create librarian profile.',
      }),
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    )
  }

  return new Response(
    JSON.stringify({
      success: true,
      librarian: {
        id: createdProfile.id,
        full_name: createdProfile.full_name,
        email,
        phone: phone || null,
        created_at: createdProfile.created_at,
        last_sign_in_at: null,
      },
    }),
    {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    }
  )
})
