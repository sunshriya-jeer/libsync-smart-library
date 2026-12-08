/**
 * TEMPORARY HACKATHON EVALUATION MODE
 * -----------------------------------
 * When enabled, judges can open the deployed LibSync website directly without
 * entering an email or password, and switch between Admin, Librarian, and Student
 * views using safe, non-sensitive in-memory evaluation data.
 *
 * TO RESTORE NORMAL SUPABASE AUTHENTICATION:
 *   1. Change `import.meta.env.VITE_HACKATHON_EVALUATION_MODE !== 'false'` to `false` below
 *      (or set `VITE_HACKATHON_EVALUATION_MODE=false` in your environment).
 */
export const HACKATHON_EVALUATION_MODE =
  import.meta.env.VITE_HACKATHON_EVALUATION_MODE !== 'false'

export type EvaluationRole = 'admin' | 'librarian' | 'student'

const EVAL_ROLE_STORAGE_KEY = 'libsync_eval_role'

export function getEvaluationRole(): EvaluationRole {
  if (typeof window === 'undefined') return 'admin'
  const stored = sessionStorage.getItem(EVAL_ROLE_STORAGE_KEY) || localStorage.getItem(EVAL_ROLE_STORAGE_KEY)
  if (stored === 'admin' || stored === 'librarian' || stored === 'student') {
    return stored
  }
  return 'admin'
}

export function setEvaluationRole(role: EvaluationRole): void {
  if (typeof window === 'undefined') return
  sessionStorage.setItem(EVAL_ROLE_STORAGE_KEY, role)
  localStorage.setItem(EVAL_ROLE_STORAGE_KEY, role)
}

export function clearEvaluationRole(): void {
  if (typeof window === 'undefined') return
  sessionStorage.removeItem(EVAL_ROLE_STORAGE_KEY)
  localStorage.removeItem(EVAL_ROLE_STORAGE_KEY)
}
