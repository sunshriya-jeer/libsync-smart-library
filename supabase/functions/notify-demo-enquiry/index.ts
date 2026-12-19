// Supabase Edge Function: notify-demo-enquiry
// Sends an email notification via Resend after a Book a Demo enquiry is saved.
// Required Supabase Secrets:
//   - RESEND_API_KEY
//   - DEMO_NOTIFICATION_EMAIL
// Optional Secrets:
//   - DEMO_EMAIL_FROM (defaults to 'LibSync Demo <onboarding@resend.dev>')
//   - ALLOWED_ORIGIN (defaults to '*')

interface DemoEnquiryPayload {
  institutionName?: unknown
  contactPerson?: unknown
  designation?: unknown
  phone?: unknown
  email?: unknown
  preferredDemoDate?: unknown
  preferredDemoTime?: unknown
  message?: unknown
  submittedAt?: unknown
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function asTrimmedString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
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

  const resendApiKey = Deno.env.get('RESEND_API_KEY')
  const recipientEmail = Deno.env.get('DEMO_NOTIFICATION_EMAIL')
  const fromEmail = Deno.env.get('DEMO_EMAIL_FROM') || 'LibSync Demo <onboarding@resend.dev>'

  if (!resendApiKey || !recipientEmail) {
    return new Response(
      JSON.stringify({ error: 'Email notification service is not configured.' }),
      {
        status: 503,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    )
  }

  let payload: DemoEnquiryPayload
  try {
    payload = (await req.json()) as DemoEnquiryPayload
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON request body.' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  const institutionName = asTrimmedString(payload.institutionName)
  const contactPerson = asTrimmedString(payload.contactPerson)
  const designation = asTrimmedString(payload.designation)
  const phone = asTrimmedString(payload.phone)
  const email = asTrimmedString(payload.email)
  const preferredDemoDate = asTrimmedString(payload.preferredDemoDate)
  const preferredDemoTime = asTrimmedString(payload.preferredDemoTime)
  const message = asTrimmedString(payload.message)
  const submittedAt = asTrimmedString(payload.submittedAt) || new Date().toISOString()

  if (
    institutionName.length < 2 ||
    institutionName.length > 200 ||
    contactPerson.length < 2 ||
    contactPerson.length > 120 ||
    phone.length < 7 ||
    phone.length > 30 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    !preferredDemoDate ||
    preferredDemoTime.length < 2 ||
    preferredDemoTime.length > 50 ||
    message.length > 2000
  ) {
    return new Response(JSON.stringify({ error: 'Invalid or incomplete demo enquiry fields.' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  const subject = `New LibSync Demo Enquiry: ${institutionName}`
  const textBody = [
    'New LibSync Book a Demo Enquiry',
    '--------------------------------',
    `Organization / Library: ${institutionName}`,
    `Contact Person: ${contactPerson}`,
    `Designation: ${designation || 'Not provided'}`,
    `Phone / WhatsApp: ${phone}`,
    `Email: ${email}`,
    `Preferred Demo Date: ${preferredDemoDate}`,
    `Preferred Demo Time: ${preferredDemoTime}`,
    `Submitted At: ${submittedAt}`,
    '',
    'Additional Message:',
    message || 'None',
  ].join('\n')

  const htmlBody = `
    <div style="font-family: Inter, system-ui, sans-serif; color: #0f172a; max-width: 600px; margin: 0 auto;">
      <h2 style="color: #0a1628; margin-bottom: 16px;">New LibSync Book a Demo Enquiry</h2>
      <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
        <tr><td style="padding: 8px; border-bottom: 1px solid #e2e8f0; font-weight: 600;">Organization / Library</td><td style="padding: 8px; border-bottom: 1px solid #e2e8f0;">${escapeHtml(institutionName)}</td></tr>
        <tr><td style="padding: 8px; border-bottom: 1px solid #e2e8f0; font-weight: 600;">Contact Person</td><td style="padding: 8px; border-bottom: 1px solid #e2e8f0;">${escapeHtml(contactPerson)}</td></tr>
        <tr><td style="padding: 8px; border-bottom: 1px solid #e2e8f0; font-weight: 600;">Designation</td><td style="padding: 8px; border-bottom: 1px solid #e2e8f0;">${escapeHtml(designation || 'Not provided')}</td></tr>
        <tr><td style="padding: 8px; border-bottom: 1px solid #e2e8f0; font-weight: 600;">Phone / WhatsApp</td><td style="padding: 8px; border-bottom: 1px solid #e2e8f0;">${escapeHtml(phone)}</td></tr>
        <tr><td style="padding: 8px; border-bottom: 1px solid #e2e8f0; font-weight: 600;">Email</td><td style="padding: 8px; border-bottom: 1px solid #e2e8f0;">${escapeHtml(email)}</td></tr>
        <tr><td style="padding: 8px; border-bottom: 1px solid #e2e8f0; font-weight: 600;">Preferred Demo Date</td><td style="padding: 8px; border-bottom: 1px solid #e2e8f0;">${escapeHtml(preferredDemoDate)}</td></tr>
        <tr><td style="padding: 8px; border-bottom: 1px solid #e2e8f0; font-weight: 600;">Preferred Demo Time</td><td style="padding: 8px; border-bottom: 1px solid #e2e8f0;">${escapeHtml(preferredDemoTime)}</td></tr>
        <tr><td style="padding: 8px; border-bottom: 1px solid #e2e8f0; font-weight: 600;">Submitted At</td><td style="padding: 8px; border-bottom: 1px solid #e2e8f0;">${escapeHtml(submittedAt)}</td></tr>
      </table>
      <div style="margin-top: 16px; padding: 12px; background: #f8fafc; border-radius: 8px; border: 1px solid #e2e8f0;">
        <div style="font-weight: 600; font-size: 13px; margin-bottom: 4px;">Additional Message</div>
        <div style="font-size: 14px; white-space: pre-wrap;">${escapeHtml(message || 'None')}</div>
      </div>
    </div>
  `

  const resendResponse = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${resendApiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: fromEmail,
      to: [recipientEmail],
      reply_to: email,
      subject,
      text: textBody,
      html: htmlBody,
    }),
  })

  if (!resendResponse.ok) {
    const errText = await resendResponse.text()
    console.error('[notify-demo-enquiry] Resend API error:', resendResponse.status, errText)
    return new Response(JSON.stringify({ error: 'Failed to deliver notification email.' }), {
      status: 502,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  return new Response(JSON.stringify({ success: true }), {
    status: 200,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
})
