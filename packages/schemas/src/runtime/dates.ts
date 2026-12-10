/**
 * Date semantics and display (RF5, catalog.md §6: F5, F6; D17).
 *
 *  - A date-only value `YYYY-MM-DD` is a calendar day: it is never shifted by time zone.
 *  - An instant (epoch ms, a `Date`, a string with `Z` or an offset) is shown in the time zone
 *    the caller gives (`timeZone`, TZ4: the client store's zone), else in the browser's zone.
 *  - A date-time without an offset is wall time: shown as it is, never moved by a zone.
 *  - Date-times are written back as local wall time with the local offset (D17); DateTimeInput
 *    writes the client zone's offset instead (`zoned.ts`).
 *  - The week starts on Monday in both locales.
 *
 * Display formatters are cached per (locale, kind, zone).
 */

/** F6: Monday in both locales; usable as date-fns `weekStartsOn`. */
export const WEEK_STARTS_ON = 1 as const

/** A date, a time-of-day, or epoch milliseconds, as a component receives it. */
export type DateInput = string | number | Date

const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const LOCAL_DATETIME_RE =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3})\d*)?)?$/
const OFFSET_RE = /(?:Z|[+-]\d{2}:?\d{2})$/i
const TIME_RE = /^(\d{2}):(\d{2})(?::(\d{2}))?$/

function localDate(y: number, mo: number, d: number, h = 0, mi = 0, s = 0, ms = 0): Date | null {
  const date = new Date(y, mo - 1, d, h, mi, s, ms)
  if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d) return null
  if (h > 23 || mi > 59 || s > 59) return null
  // Year 0–99 would be mapped to 1900–1999 by the Date constructor.
  date.setFullYear(y)
  return date
}

/** F6: `YYYY-MM-DD` -> a local Date at 00:00 of that calendar day, or null when invalid. */
export function parseDateOnly(value: string): Date | null {
  const m = DATE_ONLY_RE.exec(value)
  if (!m) return null
  return localDate(Number(m[1]), Number(m[2]), Number(m[3]))
}

/**
 * F6: a date-time value -> Date, or null when invalid. Date-only strings use parseDateOnly,
 * strings with `Z` or an offset are instants, offset-less strings are local wall time,
 * numbers are epoch milliseconds.
 */
export function parseDateValue(value: DateInput): Date | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null
    const date = new Date(value)
    return Number.isNaN(date.getTime()) ? null : date
  }
  const t = value.trim()
  if (DATE_ONLY_RE.test(t)) return parseDateOnly(t)
  const local = LOCAL_DATETIME_RE.exec(t)
  if (local) {
    return localDate(
      Number(local[1]),
      Number(local[2]),
      Number(local[3]),
      Number(local[4]),
      Number(local[5]),
      Number(local[6] ?? 0),
      Number((local[7] ?? "0").padEnd(3, "0"))
    )
  }
  if (/^\d{4}-\d{2}-\d{2}T/.test(t) && OFFSET_RE.test(t)) {
    const date = new Date(t)
    return Number.isNaN(date.getTime()) ? null : date
  }
  return null
}

type DateKind = "date" | "datetime" | "datetimeSeconds" | "time"

const DATE_PARTS: Intl.DateTimeFormatOptions = { day: "numeric", month: "numeric", year: "numeric" }
const TIME_PARTS: Intl.DateTimeFormatOptions = {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
}

const KIND_OPTIONS: Record<DateKind, Intl.DateTimeFormatOptions> = {
  date: DATE_PARTS,
  datetime: { ...DATE_PARTS, ...TIME_PARTS },
  datetimeSeconds: { ...DATE_PARTS, ...TIME_PARTS, second: "2-digit" },
  time: TIME_PARTS,
}

const dateCache = new Map<string, Intl.DateTimeFormat>()

function dateFormat(locale: string, kind: DateKind, timeZone?: string): Intl.DateTimeFormat {
  // The zone is part of the key because Intl reads the default zone when the formatter is
  // built; under Node (tests) `TZ` can change at run time, in a browser it never does.
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
    ?.env
  const zone = env?.TZ ?? ""
  const id = `${locale}:${kind}:${zone}:${timeZone ?? ""}`
  let fmt = dateCache.get(id)
  if (!fmt) {
    const options = KIND_OPTIONS[kind]
    fmt = new Intl.DateTimeFormat(locale, timeZone ? { ...options, timeZone } : options)
    dateCache.set(id, fmt)
  }
  return fmt
}

/** Whether a value is an instant (epoch ms, a Date, or a string with `Z` or an offset). */
export function isInstantValue(value: unknown): boolean {
  if (typeof value === "number" || value instanceof Date) return true
  if (typeof value !== "string") return false
  const t = value.trim()
  return /^\d{4}-\d{2}-\d{2}T/.test(t) && OFFSET_RE.test(t)
}

function display(
  value: DateInput | null | undefined,
  locale: string,
  kind: DateKind,
  timeZone?: string
): string {
  if (value === null || value === undefined || value === "") return ""
  const date = parseDateValue(value)
  if (!date) return String(value)
  // Only an instant moves with the zone; a calendar day or a wall time is shown as it is.
  const zone = timeZone && isInstantValue(value) ? timeZone : undefined
  return dateFormat(locale, kind, zone).format(date)
}

/** Options of the date-time display functions. */
export interface DateTimeDisplayOptions {
  /** `:ss` after the minutes. */
  withSeconds?: boolean
  /** IANA zone in which an instant is shown; absent: the browser's zone. */
  timeZone?: string
}

/** F5 date: cs `16. 10. 2026`, en `16/10/2026`. Empty input gives `""`, invalid input `String(value)`. */
export function formatDate(value: DateInput | null | undefined, locale: string): string {
  return display(value, locale, "date")
}

/**
 * F5 date-time: cs `16. 10. 2026 14:30`, en `16/10/2026, 14:30`; `withSeconds` adds `:ss`. An
 * instant is shown in `timeZone` when given.
 */
export function formatDateTime(
  value: DateInput | null | undefined,
  locale: string,
  options?: DateTimeDisplayOptions
): string {
  return display(
    value,
    locale,
    options?.withSeconds ? "datetimeSeconds" : "datetime",
    options?.timeZone
  )
}

/**
 * 24-hour `HH:mm`; a wire time string `HH:mm[:ss]` (D17) is formatted without a Date round-trip.
 * An instant is shown in `timeZone` when given.
 */
export function formatTime(
  value: DateInput | null | undefined,
  locale: string,
  options?: { timeZone?: string }
): string {
  if (typeof value === "string") {
    const m = TIME_RE.exec(value.trim())
    if (m && Number(m[1]) <= 23 && Number(m[2]) <= 59) return `${m[1]}:${m[2]}`
  }
  return display(value, locale, "time", options?.timeZone)
}

const pad = (n: number, width = 2) => String(n).padStart(width, "0")

/** D17 date-only wire form `YYYY-MM-DD` from local parts. */
export function toIsoDate(date: Date): string {
  return `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** D17: local wall time with the local offset, e.g. `2026-10-16T14:30:00+02:00` (no milliseconds). */
export function toIsoWithOffset(date: Date): string {
  const offset = date.getTimezoneOffset()
  const sign = offset <= 0 ? "+" : "-"
  const abs = Math.abs(offset)
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  return `${toIsoDate(date)}T${time}${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
}
