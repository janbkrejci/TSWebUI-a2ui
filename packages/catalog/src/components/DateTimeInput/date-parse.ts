/**
 * DateTimeInput smart parser, bounds and wire serialization (catalog.md C30; F5, F6; D16, D17).
 *
 *  - One parser for cs and en (en = en-GB, D16): `D.M.YYYY`, `D.M.YY`, `D.M`, optional spaces
 *    after the separators and a trailing dot, `/` and `-` separators, compact `DDMMYYYY`,
 *    `DDMMYY` and `DDMM`, two-digit year pivot `> 50 -> 19xx`, otherwise `20xx`.
 *  - Overflowing dates such as `31.2.2024` are rejected by a round-trip check (B18).
 *  - User text is never passed to `new Date(text)` or `Date.parse`.
 *  - Wire values (D17): date `YYYY-MM-DD`, time `HH:mm[:ss]`, date-time ISO with the local
 *    offset. An ISO value with `Z` or an offset is read as an instant in the browser's zone.
 *  - TZ4: with a `zone` (the client time zone) the date-time mode works on a "wall Date" whose
 *    local fields are the zone's wall time (`zoned.ts` `wallDate`): an instant is read into the
 *    zone, "now" is the zone's now, and the value is written with the zone's offset
 *    (`2026-11-20T10:00:00-05:00`). A wall time in the zone's spring gap moves to the gap's end,
 *    one repeated in the autumn overlap is the earlier instant. In the browser's own zone the
 *    output is the D17 output. Date and time modes never take a zone.
 *
 * Functions that depend on "today" take an optional `now` so callers and tests stay deterministic.
 */

import {
  formatDate,
  formatDateTime,
  formatTime,
  isInstantValue,
  parseDateOnly,
  parseDateValue,
  toIsoDate,
  toIsoWithOffset,
} from "@tswebui/schemas/runtime/dates"
import { toIsoInZone, wallDate, wallFieldsOf, wallToInstant } from "@tswebui/schemas/runtime/zoned"

/** The DateTimeInput value kind. */
export type DateTimeMode = "date" | "datetime" | "time"

/** A wall-clock time of day. */
export interface TimeOfDay {
  hours: number
  minutes: number
  seconds: number
}

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const SEPARATED_RE = /^(\d{1,2})([./-])\s*(\d{1,2})(?:\2\s*(\d{2}|\d{4}))?\.?$/
const DIGITS_RE = /^\d+$/
const TIME_OF_DAY_RE = /^(\d{1,2})(?:[:.](\d{2}))?(?:[:.](\d{2}))?$/
const TIME_ALONE_RE = /^\d{1,2}:\d{2}(?::\d{2})?$/
const DATE_TIME_SPLIT_RE = /^(.+?),?\s+(\S+)$/
const WIRE_TIME_RE = /^(\d{2}):(\d{2})(?::(\d{2}))?$/

/**
 * A local date, or undefined when the parts are out of range. The day and month must survive the
 * round trip through the built date (B18). Hours are not round-tripped: a wall time in a DST gap
 * is left to JS normalization. `setFullYear` avoids the 0–99 -> 19xx mapping of `new Date(y, …)`.
 */
function makeLocalDate(y: number, m: number, d: number, h = 0, mi = 0, s = 0): Date | undefined {
  if (h > 23 || mi > 59 || s > 59) return undefined
  const date = new Date(0)
  date.setFullYear(y, m - 1, d)
  date.setHours(h, mi, s, 0)
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) {
    return undefined
  }
  return date
}

/** Two-digit year pivot: `> 50` -> 19xx, otherwise 20xx. */
function expandYear(text: string): number {
  const year = Number(text)
  if (text.length !== 2) return year
  return year > 50 ? 1900 + year : 2000 + year
}

/** "Now" as a wall Date in `zone` (TZ4), else the browser's now. */
export function nowIn(zone?: string, nowMs: number = Date.now()): Date {
  return zone ? wallDate(nowMs, zone) : new Date(nowMs)
}

/** C30: user text -> local midnight of that day, or undefined. */
export function parseSmartDate(text: string, now: Date = new Date()): Date | undefined {
  const t = text.trim()
  if (!t) return undefined

  const iso = ISO_DATE_RE.exec(t)
  if (iso) return makeLocalDate(Number(iso[1]), Number(iso[2]), Number(iso[3]))

  const sep = SEPARATED_RE.exec(t)
  if (sep) {
    const year = sep[4] === undefined ? now.getFullYear() : expandYear(sep[4])
    return makeLocalDate(year, Number(sep[3]), Number(sep[1]))
  }

  if (DIGITS_RE.test(t)) {
    const day = Number(t.slice(0, 2))
    const month = Number(t.slice(2, 4))
    if (t.length === 8) return makeLocalDate(Number(t.slice(4)), month, day)
    if (t.length === 6) return makeLocalDate(expandYear(t.slice(4)), month, day)
    if (t.length === 4) return makeLocalDate(now.getFullYear(), month, day)
  }
  return undefined
}

/** `H`, `H:mm`, `H.mm`, `H:mm:ss` -> a valid time of day, or undefined. */
export function parseTimeOfDay(text: string): TimeOfDay | undefined {
  const m = TIME_OF_DAY_RE.exec(text.trim())
  if (!m) return undefined
  const hours = Number(m[1])
  const minutes = Number(m[2] ?? 0)
  const seconds = Number(m[3] ?? 0)
  if (hours > 23 || minutes > 59 || seconds > 59) return undefined
  return { hours, minutes, seconds }
}

function onDay(day: Date, time: TimeOfDay): Date | undefined {
  return makeLocalDate(
    day.getFullYear(),
    day.getMonth() + 1,
    day.getDate(),
    time.hours,
    time.minutes,
    time.seconds
  )
}

/**
 * C30: `"<date> <H[:mm[:ss]]>"`, a date alone (midnight) or a time alone `HH:mm` (today).
 * Reads the F5 display of both locales: cs `16. 10. 2026 14:30`, en-GB `16/10/2026, 14:30`.
 */
export function parseSmartDateTime(text: string, now: Date = new Date()): Date | undefined {
  const t = text.trim()
  if (!t) return undefined

  if (TIME_ALONE_RE.test(t)) {
    const time = parseTimeOfDay(t)
    return time ? onDay(now, time) : undefined
  }

  const whole = parseSmartDate(t, now)
  if (whole) return whole

  const split = DATE_TIME_SPLIT_RE.exec(t)
  if (!split) return undefined
  const day = parseSmartDate(split[1] ?? "", now)
  const time = parseTimeOfDay(split[2] ?? "")
  if (!day || !time) return undefined
  return onDay(day, time)
}

/** Parses the input text of a DateTimeInput in the given mode; time mode lands on `now`'s day. */
export function parseInputText(
  text: string,
  mode: DateTimeMode,
  now: Date = new Date()
): Date | undefined {
  if (mode === "date") return parseSmartDate(text, now)
  if (mode === "datetime") return parseSmartDateTime(text, now)
  const time = parseTimeOfDay(text)
  return time ? onDay(now, time) : undefined
}

/**
 * A min/max bound. A date-only `YYYY-MM-DD` bound is the start or end of that local day; a
 * date-time bound is the exact instant. Anything else (also a time-only value) is undefined.
 */
export function parseBoundaryDate(
  value: string | undefined,
  edge: "start" | "end",
  zone?: string
): Date | undefined {
  const t = value?.trim()
  if (!t) return undefined
  if (ISO_DATE_RE.test(t)) {
    const day = parseDateOnly(t)
    if (!day) return undefined
    if (edge === "end") day.setHours(23, 59, 59, 999)
    else day.setHours(0, 0, 0, 0)
    return day
  }
  const date = parseDateValue(t)
  if (!date) return undefined
  // An instant bound is compared with wall Dates of the zone (TZ4).
  return zone && isInstantValue(t) ? wallDate(date.getTime(), zone) : date
}

/** Latest allowed instant from `disableFuture` and/or `max`; the earlier bound wins. */
export function resolveMaxDateBound(options: {
  disableFuture?: boolean
  max?: string
  now?: Date
  /** The client time zone (TZ4): "today" is the zone's day, an instant `max` its wall time. */
  timeZone?: string
}): Date | undefined {
  const bounds: number[] = []
  if (options.disableFuture) {
    const end = options.now ? new Date(options.now.getTime()) : nowIn(options.timeZone)
    end.setHours(23, 59, 59, 999)
    bounds.push(end.getTime())
  }
  const max = parseBoundaryDate(options.max, "end", options.timeZone)
  if (max) bounds.push(max.getTime())
  return bounds.length > 0 ? new Date(Math.min(...bounds)) : undefined
}

/** Earliest allowed instant from `min` (an instant `min` as a wall Date of `zone`, TZ4). */
export function resolveMinDateBound(min?: string, zone?: string): Date | undefined {
  return parseBoundaryDate(min, "start", zone)
}

/** Whether `date` lies within [minBound, maxBound], both ends inclusive. */
export function isDateWithinBounds(date: Date, minBound?: Date, maxBound?: Date): boolean {
  const time = date.getTime()
  if (minBound && time < minBound.getTime()) return false
  if (maxBound && time > maxBound.getTime()) return false
  return true
}

const pad = (n: number) => String(n).padStart(2, "0")

/** D17 date: `YYYY-MM-DD` from local parts. */
export function serializeDate(date: Date): string {
  return toIsoDate(date)
}

/** D17 time: `HH:mm`, or `HH:mm:ss` with `withSeconds`. */
export function serializeTime(date: Date, options?: { withSeconds?: boolean }): string {
  const base = `${pad(date.getHours())}:${pad(date.getMinutes())}`
  return options?.withSeconds ? `${base}:${pad(date.getSeconds())}` : base
}

/**
 * D17 date-time: local wall time with the local offset. With `zone` (TZ4) `date` is a wall Date
 * of that zone, written with the zone's offset (gap: the gap's end; overlap: the earlier one).
 */
export function serializeDateTime(date: Date, zone?: string): string {
  if (!zone) return toIsoWithOffset(date)
  return toIsoInZone(wallToInstant(wallFieldsOf(date), zone), zone)
}

/**
 * D17 wire value of `date` in `mode`; time mode writes `HH:mm:ss` when `withSeconds`. Empty is
 * `""`. `timeZone` applies to the date-time mode only (TZ4).
 */
export function serializeValue(
  date: Date | undefined,
  mode: DateTimeMode,
  options?: { withSeconds?: boolean; timeZone?: string }
): string {
  if (!date) return ""
  if (mode === "date") return serializeDate(date)
  if (mode === "time") return serializeTime(date, options)
  return serializeDateTime(date, options?.timeZone)
}

/** A time-of-day bound `HH:mm[:ss]` on `now`'s day (time-only mode), else undefined. */
export function resolveTimeBound(
  value: string | undefined,
  now: Date = new Date()
): Date | undefined {
  const m = WIRE_TIME_RE.exec(value?.trim() ?? "")
  if (!m) return undefined
  const time = parseTimeOfDay(m[0])
  return time ? onDay(now, time) : undefined
}

/** Whether a time-only wire value carries seconds (`HH:mm:ss`); date-time values give false. */
export function hasWireSeconds(value: unknown): boolean {
  return typeof value === "string" && /^\d{2}:\d{2}:\d{2}$/.test(value.trim())
}

/**
 * `day`'s calendar date with the wall time of `time` (hours, minutes and seconds copied,
 * milliseconds 0); local midnight when `time` is undefined. Local setters keep it right across DST.
 */
export function withTimeOf(day: Date, time: Date | undefined): Date {
  const next = new Date(day.getTime())
  if (time) next.setHours(time.getHours(), time.getMinutes(), time.getSeconds(), 0)
  else next.setHours(0, 0, 0, 0)
  return next
}

/**
 * Reads a D17 wire value; `Z`/offset instants come out in the browser's zone, or in the date-time
 * mode as a wall Date of `zone` when given (TZ4).
 */
export function parseWireValue(
  value: unknown,
  mode: DateTimeMode,
  now: Date = new Date(),
  zone?: string
): Date | undefined {
  if (typeof value !== "string") return undefined
  const t = value.trim()
  if (!t) return undefined
  if (mode === "time") {
    const m = WIRE_TIME_RE.exec(t)
    if (m) {
      return onDay(now, {
        hours: Number(m[1]),
        minutes: Number(m[2]),
        seconds: Number(m[3] ?? 0),
      })
    }
  }
  if (mode === "date" && ISO_DATE_RE.test(t)) return parseDateOnly(t) ?? undefined
  const date = parseDateValue(t)
  if (!date) return undefined
  return mode === "datetime" && zone && isInstantValue(t) ? wallDate(date.getTime(), zone) : date
}

/** F5 display text for the input. */
export function formatInputText(date: Date, mode: DateTimeMode, locale: string): string {
  if (mode === "date") return formatDate(date, locale)
  if (mode === "time") return formatTime(date, locale)
  return formatDateTime(date, locale)
}

/**
 * F5 display text of a wire value; empty -> `""`, invalid -> `String(value)`. A date-time instant
 * is shown in `zone` when given (TZ4).
 */
export function formatWireValue(
  value: unknown,
  mode: DateTimeMode,
  locale: string,
  zone?: string
): string {
  if (value === null || value === undefined || value === "") return ""
  const date = parseWireValue(value, mode, undefined, zone)
  if (!date) return String(value)
  return formatInputText(date, mode, locale)
}
