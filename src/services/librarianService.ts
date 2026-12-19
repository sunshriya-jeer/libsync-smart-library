import type { Session } from '@supabase/supabase-js'
import { supabase } from './supabase'

export interface LibrarianMember {
  id: string
  full_name: string
  email: string
  phone: string | null
  created_at: string
  last_sign_in_at: string | null
}

export interface CreateLibrarianInput {
  fullName: string
  email: string
  phone?: string
}

async function getAdminSession(): Promise<Session> {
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
    throw new Error('Authentication required. Please sign in as an Institution Admin.')
  }

  return session
}

async function extractFunctionError(error: unknown, fallback: string): Promise<string> {
  if (error && typeof error === 'object' && 'context' in error) {
    const ctx = (error as { context?: Response }).context
    if (ctx && typeof ctx.json === 'function') {
      try {
        const body = (await ctx.json()) as { error?: string }
        if (body?.error) return body.error
      } catch {
        // Ignore parse error and fall back to error.message
      }
    }
  }
  if (error instanceof Error && error.message) {
    return error.message
  }
  return fallback
}

export async function fetchInstitutionLibrarians(): Promise<LibrarianMember[]> {
  const session = await getAdminSession()

  const { data, error } = await supabase.functions.invoke('create-institution-librarian', {
    headers: {
      Authorization: `Bearer ${session.access_token}`,
    },
    body: {
      action: 'list',
    },
  })

  if (error) {
    throw new Error(await extractFunctionError(error, 'Failed to load institution librarians.'))
  }

  const payload = data as {
    success?: boolean
    error?: string
    librarians?: LibrarianMember[]
  } | null

  if (!payload?.success) {
    throw new Error(payload?.error || 'Unable to load institution librarians.')
  }

  return payload.librarians ?? []
}

export async function createInstitutionLibrarian(
  input: CreateLibrarianInput
): Promise<LibrarianMember> {
  const session = await getAdminSession()

  const { data, error } = await supabase.functions.invoke('create-institution-librarian', {
    headers: {
      Authorization: `Bearer ${session.access_token}`,
    },
    body: {
      action: 'create',
      fullName: input.fullName.trim(),
      email: input.email.trim(),
      phone: input.phone?.trim() || undefined,
      appOrigin: typeof window !== 'undefined' ? window.location.origin : undefined,
    },
  })

  if (error) {
    throw new Error(await extractFunctionError(error, 'Failed to invite librarian.'))
  }

  const payload = data as {
    success?: boolean
    error?: string
    librarian?: LibrarianMember
  } | null

  if (!payload?.success || !payload.librarian) {
    throw new Error(payload?.error || 'Unable to create librarian account.')
  }

  return payload.librarian
}
