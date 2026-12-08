/**
 * Date and time formatting utilities for LibSync Smart Library.
 * Enforces India Standard Time (IST, Asia/Kolkata, UTC+05:30) across all user-facing displays.
 */

export const IST_TIMEZONE = 'Asia/Kolkata'
const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/

/**
 * Safely parses a timestamp string or Date into a Date object.
 * - Pure calendar dates (YYYY-MM-DD) are anchored at 12:00:00Z so they never shift day in IST.
 * - Timestamps without an explicit timezone offset are treated as UTC.
 * - Returns null for null, undefined, empty, or invalid values.
 */
export function parseTimestamp(value?: string | Date | null): Date | null {
  if (!value) return null
  if (value instanceof Date) return isNaN(value.getTime()) ? null : value

  const str = String(value).trim()
  if (!str) return null

  if (/^\d+$/.test(str)) {
    const d = new Date(Number(str))
    return isNaN(d.getTime()) ? null : d
  }

  if (DATE_ONLY_RE.test(str)) {
    const d = new Date(`${str}T12:00:00Z`)
    return isNaN(d.getTime()) ? null : d
  }

  const isoCandidate = str.includes(' ') && !str.includes('T') ? str.replace(' ', 'T') : str
  const withZone = /(?:Z|[+-]\d{2}(?::?\d{2})?)$/i.test(isoCandidate)
    ? isoCandidate
    : `${isoCandidate}Z`
  const date = new Date(withZone)
  if (!isNaN(date.getTime())) return date

  const fallback = new Date(str)
  return isNaN(fallback.getTime()) ? null : fallback
}

function formatParts(
  date: Date,
  options: Intl.DateTimeFormatOptions
): Record<string, string> {
  const formatter = new Intl.DateTimeFormat('en-US', {
    ...options,
    timeZone: IST_TIMEZONE,
  })
  const parts: Record<string, string> = {}
  for (const part of formatter.formatToParts(date)) {
    parts[part.type] = part.value
  }
  return parts
}

/**
 * Formats an ISO / UTC timestamp or Date into a full IST date-time string.
 * Example output: "8 Dec 2026, 11:47 AM"
 */
export function formatIstDateTime(
  value?: string | Date | null,
  fallback = 'Not recorded'
): string {
  if (!value) return fallback
  const date = parseTimestamp(value)
  if (!date) {
    return typeof value === 'string' ? value : 'Invalid date'
  }

  const parts = formatParts(date, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })

  const period = (parts.dayPeriod || '').toUpperCase()
  return `${parts.day} ${parts.month} ${parts.year}, ${parts.hour}:${parts.minute} ${period}`.trim()
}

/**
 * Formats a timestamp into a compact IST date-time string for tables and lists.
 * Example output: "Dec 8, 11:47 AM"
 */
export function formatIstShortDateTime(
  value?: string | Date | null,
  fallback = '—'
): string {
  const date = parseTimestamp(value)
  if (!date) return fallback

  const parts = formatParts(date, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })

  const period = (parts.dayPeriod || '').toUpperCase()
  return `${parts.month} ${parts.day}, ${parts.hour}:${parts.minute} ${period}`.trim()
}

/**
 * Formats a timestamp into an IST time-only string.
 * Example output: "11:47 AM"
 */
export function formatIstTime(
  value?: string | Date | null,
  fallback = '—'
): string {
  const date = parseTimestamp(value)
  if (!date) return fallback

  const parts = formatParts(date, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  })

  const period = (parts.dayPeriod || '').toUpperCase()
  return `${parts.hour}:${parts.minute} ${period}`.trim()
}

/**
 * Formats a timestamp or calendar date into an IST date string.
 * Example outputs: "Dec 8", "Dec 8, 2026", "Tue, Dec 8, 2026"
 */
export function formatIstDate(
  value?: string | Date | null,
  options: { includeWeekday?: boolean; includeYear?: boolean } = {},
  fallback = '—'
): string {
  const date = parseTimestamp(value)
  if (!date) return fallback

  const { includeWeekday = false, includeYear = false } = options
  return new Intl.DateTimeFormat('en-US', {
    timeZone: IST_TIMEZONE,
    ...(includeWeekday ? { weekday: 'short' } : {}),
    month: 'short',
    day: 'numeric',
    ...(includeYear ? { year: 'numeric' } : {}),
  }).format(date)
}

/**
 * Formats a timestamp into an IST month and year string.
 * Example output: "Dec 2026"
 */
export function formatIstMonthYear(
  value?: string | Date | null,
  fallback = 'Recently'
): string {
  const date = parseTimestamp(value)
  if (!date) return fallback

  return new Intl.DateTimeFormat('en-US', {
    timeZone: IST_TIMEZONE,
    month: 'short',
    year: 'numeric',
  }).format(date)
}

/**
 * Returns the YYYY-MM-DD calendar date key in IST (Asia/Kolkata).
 */
export function getIstDateKey(value: string | Date = new Date()): string | null {
  if (typeof value === 'string' && DATE_ONLY_RE.test(value.trim())) {
    return value.trim()
  }
  const date = parseTimestamp(value)
  if (!date) return null

  return new Intl.DateTimeFormat('en-CA', {
    timeZone: IST_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date)
}

/**
 * Checks whether two timestamps fall on the same calendar day in IST (Asia/Kolkata).
 */
export function isSameIstDay(
  a?: string | Date | null,
  b: string | Date = new Date()
): boolean {
  if (!a) return false
  const keyA = getIstDateKey(a)
  const keyB = getIstDateKey(b)
  return Boolean(keyA && keyB && keyA === keyB)
}
