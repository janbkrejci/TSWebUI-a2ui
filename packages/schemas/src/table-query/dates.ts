/**
 * React-free date parsing and display for the table engine.
 *
 * Same semantics and Intl options as `runtime/dates.ts` (F5, F6), which cannot be imported
 * here: it depends on `runtime/locale.ts`, which imports React, and the server must stay
 * React-free. A parity test keeps both in sync.
 *
 *  - `YYYY-MM-DD` is a calendar day (local midnight), never shifted by time zone.
 *  - `YYYY-MM-DD[T ]HH:mm[:ss[.fff]]` without an offset is local wall time.
 *  - A value with `Z` or an offset is an instant.
 *  - A finite number is epoch milliseconds.
 *  - An instant (`isInstantCell`) is shown in the zone the caller gives (TZ4), else the
 *    browser's; a calendar day or a wall time is never moved by a zone.
 */

import { wallDate } from "../runtime/zoned"

/** The client time zone a client-mode query reads date-times in (TZ4). */
export interface CellZoneOptions {
  /** IANA zone in which instant cells of `datetime` columns are shown, filtered and searched. */
  readonly timeZone?: string
}

const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const LOCAL_DATETIME_RE =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3})\d*)?)?$/
const OFFSET_RE = /(?:Z|[+-]\d{2}:?\d{2})$/i
const ISO_PREFIX_RE = /^\d{4}-\d{2}-\d{2}T/

function localDate(y: number, mo: number, d: number, h = 0, mi = 0, s = 0, ms = 0): Date | null {
  const date = new Date(y, mo - 1, d, h, mi, s, ms)
  if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d) return null
  if (h > 23 || mi > 59 || s > 59) return null
  // Year 0–99 would be mapped to 1900–1999 by the Date constructor.
  date.setFullYear(y)
  return date
}

/** Parses a date cell (Date, epoch ms or ISO-like string) to a Date, or null when invalid. */
export function parseCellDate(value: unknown): Date | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null
    const date = new Date(value)
    return Number.isNaN(date.getTime()) ? null : date
  }
  if (typeof value !== "string") return null
  const t = value.trim()
  const dateOnly = DATE_ONLY_RE.exec(t)
  if (dateOnly) return localDate(Number(dateOnly[1]), Number(dateOnly[2]), Number(dateOnly[3]))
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
  if (ISO_PREFIX_RE.test(t) && OFFSET_RE.test(t)) {
    const date = new Date(t)
    return Number.isNaN(date.getTime()) ? null : date
  }
  return null
}

type Kind = "date" | "datetime" | "datetimeSeconds"

const DATE_PARTS: Intl.DateTimeFormatOptions = { day: "numeric", month: "numeric", year: "numeric" }
const KIND_OPTIONS: Record<Kind, Intl.DateTimeFormatOptions> = {
  date: DATE_PARTS,
  datetime: { ...DATE_PARTS, hour: "2-digit", minute: "2-digit", hourCycle: "h23" },
  datetimeSeconds: {
    ...DATE_PARTS,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    second: "2-digit",
  },
}

const cache = new Map<string, Intl.DateTimeFormat>()

/** Whether a cell value is an instant: epoch ms, a Date, or a string with `Z` or an offset. */
export function isInstantCell(value: unknown): boolean {
  if (typeof value === "number" || value instanceof Date) return true
  if (typeof value !== "string") return false
  const t = value.trim()
  return ISO_PREFIX_RE.test(t) && OFFSET_RE.test(t)
}

/** `timeZone` when `value` is an instant, else undefined (the zone never moves a wall time). */
export function cellTimeZone(value: unknown, timeZone: string | undefined): string | undefined {
  return timeZone && isInstantCell(value) ? timeZone : undefined
}

function dateFormat(locale: string, kind: Kind, timeZone?: string): Intl.DateTimeFormat {
  // The zone is part of the key: under Node (tests) `TZ` can change at run time.
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
    ?.env
  const id = `${locale}:${kind}:${env?.TZ ?? ""}:${timeZone ?? ""}`
  let fmt = cache.get(id)
  if (!fmt) {
    const options = KIND_OPTIONS[kind]
    fmt = new Intl.DateTimeFormat(locale, timeZone ? { ...options, timeZone } : options)
    cache.set(id, fmt)
  }
  return fmt
}

/** F5 date display: cs `16. 10. 2026`, en `16/10/2026` (same as runtime `formatDate`). */
export function formatCellDate(date: Date, locale: string): string {
  return dateFormat(locale, "date").format(date)
}

/**
 * F5 date-time display, with seconds unless `seconds` is false (same as runtime
 * `formatDateTime(..., {withSeconds, timeZone})`: cs `16. 10. 2026 14:30:05`, without seconds
 * `16. 10. 2026 14:30`). `timeZone` applies to the instant `date` as given: pass it only for an
 * instant cell (`cellTimeZone`). The search and the filters match the text with seconds, of which
 * the text without them is a prefix.
 */
export function formatCellDateTime(
  date: Date,
  locale: string,
  timeZone?: string,
  seconds = true
): string {
  return dateFormat(locale, seconds ? "datetimeSeconds" : "datetime", timeZone).format(date)
}

/**
 * A datetime cell as a Date whose local fields are its wall time in `timeZone`: an instant cell
 * becomes the zone's wall time (`wallDate`), anything else is `parseCellDate` as it is. Format the
 * result without a zone. Null when the cell does not parse.
 */
export function parseCellWallDate(value: unknown, timeZone?: string): Date | null {
  const date = parseCellDate(value)
  if (!date || !cellTimeZone(value, timeZone)) return date
  return wallDate(date.getTime(), timeZone as string)
}
