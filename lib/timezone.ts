import { enUS } from "date-fns/locale"
import { formatInTimeZone, fromZonedTime, getTimezoneOffset } from "date-fns-tz"

/** Where the rides happen. Admin views always use this; it is also the fallback for customers. */
export const BUSINESS_TIMEZONE = "America/Chicago"

type DateInput = Date | string | number

const DATETIME_LOCAL_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/

const FULL_FORMAT = "EEE, MMM d, yyyy h:mm a zzz"
const SAME_DAY_FORMAT = "h:mm a zzz"
const OTHER_DAY_FORMAT = "EEE, MMM d, h:mm a zzz"

/** True if `timeZone` is an IANA zone name this runtime understands (e.g. "Africa/Lagos"). */
export function isValidTimeZone(timeZone: unknown): timeZone is string {
  if (typeof timeZone !== "string" || timeZone.trim() === "") return false
  try {
    new Intl.DateTimeFormat("en-US", { timeZone })
    return true
  } catch {
    return false
  }
}

/** The customer's zone if it is usable, otherwise Dallas. Never the server's own zone. */
export function resolveCustomerTimezone(timeZone: unknown): string {
  return isValidTimeZone(timeZone) ? timeZone : BUSINESS_TIMEZONE
}

/**
 * Interprets an `<input type="datetime-local">` value (e.g. "2026-12-05T20:30")
 * as wall-clock time in `timeZone` and returns the matching instant.
 * Returns null if the value is not a well-formed, real calendar date/time.
 */
export function parseDateTimeInZone(value: string, timeZone: string): Date | null {
  const match = DATETIME_LOCAL_PATTERN.exec(value)
  if (!match) return null

  const [y, mo, d, h, mi, s] = match.slice(1).map((part) => Number(part ?? 0))

  // Reject values like 2026-02-30 or 25:00 instead of silently rolling them over.
  const check = new Date(Date.UTC(y, mo - 1, d, h, mi, s))
  if (
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() !== mo - 1 ||
    check.getUTCDate() !== d ||
    check.getUTCHours() !== h ||
    check.getUTCMinutes() !== mi ||
    check.getUTCSeconds() !== s
  ) {
    return null
  }

  // A string without an offset is read as wall-clock time in the given zone,
  // independent of the process's own TZ.
  const instant = fromZonedTime(value, timeZone)
  return isNaN(instant.getTime()) ? null : instant
}

/** parseDateTimeInZone in Dallas time. */
export function parseBusinessDateTime(value: string): Date | null {
  return parseDateTimeInZone(value, BUSINESS_TIMEZONE)
}

/**
 * Formats an instant in `timeZone`, e.g. "Sat, Dec 5, 2026 8:30 PM CST".
 * The locale is pinned so output is identical on every server and browser
 * (otherwise a UK browser would print "GMT-6" instead of "CST").
 */
export function formatDateTimeInZone(date: DateInput, timeZone: string, pattern = FULL_FORMAT): string {
  return formatInTimeZone(date, timeZone, pattern, { locale: enUS })
}

/** Dallas time only, for admin views and the admin alert email. */
export function formatBusinessDateTime(date: DateInput): string {
  return formatDateTimeInZone(date, BUSINESS_TIMEZONE)
}

/**
 * Customer-facing time. If the customer's zone shows the same clock time as
 * Dallas at that instant, prints Dallas time once. Otherwise prints both:
 *   "Sat, Dec 5, 2026 2:30 PM CST (Dallas) / 9:30 PM GMT+1 (your time)"
 * The customer half repeats the weekday and date only when it falls on a different day:
 *   "Sat, Dec 5, 2026 11:30 PM CST (Dallas) / Sun, Dec 6, 6:30 AM GMT+1 (your time)"
 * A null or invalid customer zone falls back to Dallas.
 */
export function formatCustomerDateTime(date: DateInput, customerTimezone: string | null | undefined): string {
  const instant = new Date(date)
  const customerZone = resolveCustomerTimezone(customerTimezone)
  const dallas = formatBusinessDateTime(instant)

  if (getTimezoneOffset(customerZone, instant) === getTimezoneOffset(BUSINESS_TIMEZONE, instant)) {
    return dallas
  }

  const sameDay =
    formatDateTimeInZone(instant, customerZone, "yyyy-MM-dd") ===
    formatDateTimeInZone(instant, BUSINESS_TIMEZONE, "yyyy-MM-dd")
  const customer = formatDateTimeInZone(instant, customerZone, sameDay ? SAME_DAY_FORMAT : OTHER_DAY_FORMAT)

  return `${dallas} (Dallas) / ${customer} (your time)`
}
