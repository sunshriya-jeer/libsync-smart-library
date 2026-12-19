import { supabase } from './supabase'

export interface DemoEnquiryInput {
  institutionName: string
  contactPerson: string
  designation?: string
  phone: string
  email: string
  preferredDemoDate: string
  preferredDemoTime: string
  message?: string
}

function buildStoredMessage(designation?: string, message?: string): string | null {
  const trimmedDesignation = designation?.trim()
  const trimmedMessage = message?.trim()

  const parts: string[] = []
  if (trimmedDesignation) {
    parts.push(`Designation: ${trimmedDesignation}`)
  }
  if (trimmedMessage) {
    parts.push(trimmedMessage)
  }

  if (parts.length === 0) return null
  const combined = parts.join('\n\n')
  return combined.slice(0, 2000)
}

/**
 * Submits a public Book a Demo enquiry to public.demo_enquiries and triggers
 * the backend email notification Edge Function after the DB insert succeeds.
 * Intentionally omits .select() because public visitors have INSERT-only permission.
 */
export async function submitDemoEnquiry(input: DemoEnquiryInput): Promise<void> {
  const trimmedInstitution = input.institutionName.trim()
  const trimmedContact = input.contactPerson.trim()
  const trimmedDesignation = input.designation?.trim() || undefined
  const trimmedPhone = input.phone.trim()
  const trimmedEmail = input.email.trim()
  const trimmedTime = input.preferredDemoTime.trim()
  const trimmedMessage = input.message?.trim() || undefined

  const { error } = await supabase.from('demo_enquiries').insert({
    institution_name: trimmedInstitution,
    contact_person: trimmedContact,
    phone: trimmedPhone,
    email: trimmedEmail,
    preferred_demo_date: input.preferredDemoDate,
    preferred_demo_time: trimmedTime,
    message: buildStoredMessage(trimmedDesignation, trimmedMessage),
  })

  if (error) {
    if (error.code === '42501') {
      throw new Error('Unable to submit your enquiry right now. Please try again later.')
    }
    if (error.code === '23514') {
      throw new Error('Please check that all required fields and formats are valid.')
    }
    throw new Error(error.message || 'Failed to submit demo enquiry. Please try again.')
  }

  // Trigger email notification only after DB insert succeeds.
  // Enquiry remains saved even if email delivery fails or is not yet configured.
  try {
    const { error: fnError } = await supabase.functions.invoke('notify-demo-enquiry', {
      body: {
        institutionName: trimmedInstitution,
        contactPerson: trimmedContact,
        designation: trimmedDesignation ?? null,
        phone: trimmedPhone,
        email: trimmedEmail,
        preferredDemoDate: input.preferredDemoDate,
        preferredDemoTime: trimmedTime,
        message: trimmedMessage ?? null,
        submittedAt: new Date().toISOString(),
      },
    })

    if (fnError) {
      console.warn('[demoEnquiryService] Notification email was not delivered:', fnError.message)
    }
  } catch (notifyErr) {
    console.warn('[demoEnquiryService] Notification Edge Function unavailable:', notifyErr)
  }
}
