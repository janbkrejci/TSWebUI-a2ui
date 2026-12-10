/**
 * Calendar (catalog.md C38): pure month-grid logic (no React, no DOM), so the contract is
 * testable without a DOM. Ported from the Omnibus client.
 *
 * Grid arithmetic runs in UTC so the host timezone never moves a day; only "today" is the
 * client's calendar date (in the client time zone when given, TZ8, else the browser's). Names come from `Intl` in the client locale (B46); the UI texts
 * live in the library strings (B45), so OB's `safeLocale` and `calendarText` are not ported.
 */

import type { JsonValue } from "@tswebui/protocol/types"
import { dayKeyInZone } from "../../runtime/zoned"
import { TONES, type ToneT } from "../../schema/constants"
import { CALENDAR_VIEWS } from "./constants"

export { CALENDAR_VIEWS }

/** Events shown per day before "+N" by default. */
export const MAX_VISIBLE = 3

/** The views of the calendar; the first is the default. */
export type CalendarView = (typeof CALENDAR_VIEWS)[number]

export const MINUTES_PER_DAY = 24 * 60
/** Duration of a timed event without `end`. */
export const DEFAULT_DURATION = 60
/** Shortest block height in the time grid, in minutes (also used for the overlap layout). */
export const MIN_BLOCK = 30

/** One event after normalisation; further keys of the raw entry are kept. */
export interface CalendarEvent {
  id: string | number
  /** 'YYYY-MM-DD' */
  date: string
  title: string
  tone?: ToneT
  /** 'HH:MM'; without it the event is an all-day event. */
  start?: string
  /** 'HH:MM' or '24:00', after `start`; only kept together with `start`. */
  end?: string
  [key: string]: JsonValue | undefined
}

export interface MonthParts {
  year: number
  /** 1–12 */
  month: number
}

type Rec = Record<string, unknown>

function isRecord(v: unknown): v is Rec {
  return typeof v === "object" && v !== null && !Array.isArray(v)
}

function isId(v: unknown): v is string | number {
  return typeof v === "string" || typeof v === "number"
}

const TONE_SET: ReadonlySet<string> = new Set(TONES)

const isTone = (v: unknown): v is ToneT => typeof v === "string" && TONE_SET.has(v)

const pad2 = (n: number) => String(n).padStart(2, "0")
const pad4 = (n: number) => String(n).padStart(4, "0")

/** `^\d{4}-(0[1-9]|1[0-2])$` → parts, else null. */
export function parseMonth(s: unknown): MonthParts | null {
  if (typeof s !== "string") return null
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(s)
  if (!m) return null
  return { year: Number(m[1]), month: Number(m[2]) }
}

export function monthKey(year: number, month: number): string {
  return `${pad4(year)}-${pad2(month)}`
}

export function dateKey(year: number, month: number, day: number): string {
  return `${pad4(year)}-${pad2(month)}-${pad2(day)}`
}

function utcDate(year: number, monthIndex: number, day: number): Date {
  const d = new Date(Date.UTC(year, monthIndex, day))
  // Date.UTC maps years 0–99 onto 1900–1999; pin the year explicitly.
  if (year >= 0 && year < 100) d.setUTCFullYear(d.getUTCFullYear() - 1900)
  return d
}

const keyOfUtc = (d: Date) => dateKey(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate())

/** `^\d{4}-\d{2}-\d{2}$` and a real calendar date (rejects 2026-02-30). */
export function isDateKey(s: unknown): s is string {
  if (typeof s !== "string") return false
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  if (!m) return false
  const y = Number(m[1])
  const mo = Number(m[2])
  const d = Number(m[3])
  if (mo < 1 || mo > 12 || d < 1) return false
  return keyOfUtc(utcDate(y, mo - 1, d)) === s
}

/**
 * The client's calendar date, 'YYYY-MM-DD': the day of `now` in `zone` when given (TZ8), else the
 * local getters (not UTC).
 */
export function todayKey(now: Date = new Date(), zone?: string): string {
  if (zone) return dayKeyInZone(now.getTime(), zone)
  return dateKey(now.getFullYear(), now.getMonth() + 1, now.getDate())
}

/** 'HH:MM' (00:00–23:59, or 24:00 when `allowEnd`) → minutes after midnight, else null. */
export function parseTime(s: unknown, allowEnd = false): number | null {
  if (typeof s !== "string") return null
  if (allowEnd && s === "24:00") return MINUTES_PER_DAY
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(s)
  return m ? Number(m[1]) * 60 + Number(m[2]) : null
}

/** The current local month as parts. */
function currentMonthParts(): MonthParts {
  const now = new Date()
  return { year: now.getFullYear(), month: now.getMonth() + 1 }
}

/** Parts of `month`, or of the current month when it is invalid. */
const monthOrCurrent = (month: unknown): MonthParts => parseMonth(month) ?? currentMonthParts()

/** 'YYYY-MM' ± delta months, with year wrap. An invalid input is treated as today's month. */
export function shiftMonth(month: unknown, delta: number): string {
  const parts = monthOrCurrent(month)
  const idx = parts.year * 12 + (parts.month - 1) + delta
  return monthKey(Math.floor(idx / 12), (((idx % 12) + 12) % 12) + 1)
}

/** A finite number ≥ 1 is floored; anything else is `MAX_VISIBLE`. */
export function toMaxVisible(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) && v >= 1 ? Math.floor(v) : MAX_VISIBLE
}

/**
 * Keeps only objects with a string|number `id` and a real 'YYYY-MM-DD' `date`. `title` falls
 * back to String(id); a tone outside TONES is dropped. Non-array input → []. Duplicate ids:
 * the first wins. An invalid `start` is dropped together with `end` (all-day event); an invalid
 * `end`, or one not after `start`, is dropped.
 */
export function normalizeEvents(raw: unknown): CalendarEvent[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: CalendarEvent[] = []
  for (const entry of raw) {
    if (!isRecord(entry) || !isId(entry.id) || !isDateKey(entry.date)) continue
    const key = String(entry.id)
    if (seen.has(key)) continue
    seen.add(key)
    const { tone, ...rest } = entry as Record<string, JsonValue>
    const ev: CalendarEvent = {
      ...rest,
      id: entry.id,
      date: entry.date,
      title: typeof entry.title === "string" ? entry.title : String(entry.id),
    }
    if (isTone(tone)) ev.tone = tone
    const start = parseTime(entry.start)
    const end = parseTime(entry.end, true)
    delete ev.start
    delete ev.end
    if (start !== null) {
      ev.start = entry.start as string
      if (end !== null && end > start) ev.end = entry.end as string
    }
    out.push(ev)
  }
  return out
}

export interface CalendarDay {
  /** 'YYYY-MM-DD' */
  date: string
  /** 1–31 */
  day: number
  inMonth: boolean
  isToday: boolean
  /** All events on that date, in array order. */
  events: CalendarEvent[]
  /** events.slice(0, maxVisible) */
  visible: CalendarEvent[]
  /** max(0, events.length - maxVisible) */
  more: number
}

export interface MonthGrid {
  /** The 'YYYY-MM' actually shown (after fallback). */
  month: string
  year: number
  /** 1–12 */
  monthNumber: number
  /** Each week has 7 days, Monday first. */
  weeks: CalendarDay[][]
}

/** month: the shown value (invalid → today's month). today: 'YYYY-MM-DD'. dayTotals: the
 *  `dayTotals` prop; a day's "+N" counts every event of its total that is not drawn. */
export function buildMonth(
  month: unknown,
  events: readonly CalendarEvent[],
  today: string,
  maxVisible: number = MAX_VISIBLE,
  dayTotals?: unknown
): MonthGrid {
  const totals = toDayTotals(dayTotals)
  const { year: y, month: m } = monthOrCurrent(month)

  const byDate = new Map<string, CalendarEvent[]>()
  for (const ev of events) {
    const list = byDate.get(ev.date)
    if (list) list.push(ev)
    else byDate.set(ev.date, [ev])
  }

  const offset = (utcDate(y, m - 1, 1).getUTCDay() + 6) % 7
  const dim = utcDate(y, m, 0).getUTCDate()
  const cells = Math.ceil((offset + dim) / 7) * 7

  const weeks: CalendarDay[][] = []
  let week: CalendarDay[] = []
  for (let i = 0; i < cells; i++) {
    const d = utcDate(y, m - 1, 1 - offset + i)
    const date = keyOfUtc(d)
    const evs = byDate.get(date) ?? []
    if (i % 7 === 0) {
      week = []
      weeks.push(week)
    }
    week.push({
      date,
      day: d.getUTCDate(),
      inMonth: d.getUTCFullYear() === y && d.getUTCMonth() + 1 === m,
      isToday: date === today,
      events: evs,
      visible: evs.slice(0, maxVisible),
      more: Math.max(
        0,
        evs.length - maxVisible,
        (totals.get(date) ?? 0) - Math.min(evs.length, maxVisible)
      ),
    })
  }

  return { month: monthKey(y, m), year: y, monthNumber: m, weeks }
}

/** Valid per-day totals (`dayTotals` prop): non-negative integers keyed by day; others dropped. */
export function toDayTotals(raw: unknown): ReadonlyMap<string, number> {
  const out = new Map<string, number>()
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return out
  for (const [date, n] of Object.entries(raw)) {
    if (typeof n === "number" && Number.isInteger(n) && n >= 0) out.set(date, n)
  }
  return out
}

/** Seven short weekday names, Monday first (1 Jan 2024 is a Monday). */
export function weekdayNames(locale: string): string[] {
  const fmt = new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" })
  return Array.from({ length: 7 }, (_, i) => fmt.format(new Date(Date.UTC(2024, 0, 1 + i))))
}

/** 'March 2026' / 'Březen 2026': the first letter upper-cased. */
export function monthTitle(month: string, locale: string): string {
  const parts = monthOrCurrent(month)
  const s = new Intl.DateTimeFormat(locale, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(utcDate(parts.year, parts.month - 1, 1))
  return s.charAt(0).toLocaleUpperCase(locale) + s.slice(1)
}

/** Full date for the aria-labels of day cells. */
export function dayLabel(date: string, locale: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  if (!m) return date
  return new Intl.DateTimeFormat(locale, { dateStyle: "full", timeZone: "UTC" }).format(
    utcDate(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  )
}

/** A known view, else "month". */
export const toView = (v: unknown): CalendarView =>
  typeof v === "string" && (CALENDAR_VIEWS as readonly string[]).includes(v)
    ? (v as CalendarView)
    : "month"

/** 'YYYY-MM-DD' + n days (n may be negative). Expects a valid date key. */
export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number]
  return keyOfUtc(utcDate(y, m - 1, d + n))
}

/** The Monday on or before `date`. */
export function startOfWeek(date: string): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number]
  return addDays(date, -((utcDate(y, m - 1, d).getUTCDay() + 6) % 7))
}

const monthOfDate = (date: string): string => date.slice(0, 7)

/**
 * The date that anchors the shown range. Week and day views use a valid `date`. Otherwise (and
 * always in the month view) the shown month is `month`, else the month of a valid `date`, else
 * the current month; its anchor is `date` when it lies in that month, else today when it does,
 * else the 1st.
 */
export function resolveAnchor(
  view: CalendarView,
  month: unknown,
  date: unknown,
  today: string
): string {
  if (view !== "month" && isDateKey(date)) return date
  const parts = parseMonth(month)
  const shown = parts
    ? monthKey(parts.year, parts.month)
    : isDateKey(date)
      ? monthOfDate(date)
      : monthOfDate(today)
  if (isDateKey(date) && monthOfDate(date) === shown) return date
  if (monthOfDate(today) === shown) return today
  return `${shown}-01`
}

/** First and last shown day (inclusive): the whole month grid, the Monday–Sunday week or the day. */
export function visibleRange(view: CalendarView, anchor: string): { from: string; to: string } {
  if (view === "day") return { from: anchor, to: anchor }
  if (view === "week") {
    const from = startOfWeek(anchor)
    return { from, to: addDays(from, 6) }
  }
  const weeks = buildMonth(monthOfDate(anchor), [], "").weeks
  const first = weeks[0]?.[0]?.date ?? anchor
  const last = weeks[weeks.length - 1]?.[6]?.date ?? anchor
  return { from: first, to: last }
}

/** Context of navigateAction: the view, its anchor `date`, its `month` and the shown range. */
export type NavigateContext = {
  view: CalendarView
  /** 'YYYY-MM': the shown month (month view) or the month of `date`. */
  month: string
  /** 'YYYY-MM-DD': the anchor of the range. */
  date: string
  /** 'YYYY-MM-DD': first shown day. */
  from: string
  /** 'YYYY-MM-DD': last shown day (inclusive). */
  to: string
}

/** Context for showing `view` around `anchor` (view switch). */
export function viewContext(view: CalendarView, anchor: string): NavigateContext {
  return { view, month: monthOfDate(anchor), date: anchor, ...visibleRange(view, anchor) }
}

/**
 * Context of prev/next: one month, week or day before or after. In the month view the new
 * anchor is today when it lies in the target month, else the 1st.
 */
export function navigateContext(
  view: CalendarView,
  anchor: string,
  delta: -1 | 1,
  today: string
): NavigateContext {
  const next =
    view === "month"
      ? resolveAnchor("month", shiftMonth(monthOfDate(anchor), delta), undefined, today)
      : addDays(anchor, view === "week" ? 7 * delta : delta)
  return viewContext(view, next)
}

/** Context added to openAction: the event id. */
export const openContext = (ev: CalendarEvent) => ({ event: ev.id })
/** Context added to createAction: the day, and the 'HH:MM' slot start in the time grid. */
export const createContext = (date: string, time?: string): Record<string, string> =>
  time === undefined ? { date } : { date, time }

/** A timed event placed in the time grid. Minutes are after midnight. */
export interface PlacedEvent {
  event: CalendarEvent
  start: number
  end: number
  /** 0-based column inside its overlap cluster. */
  lane: number
  /** Columns of its overlap cluster. */
  lanes: number
}

/**
 * Lays out the timed events of one day: sorted by start (longer first on a tie), each takes the
 * first free lane; overlapping events form a cluster that shares its width. An event without
 * `end` lasts DEFAULT_DURATION; every block lasts at least MIN_BLOCK, capped at midnight.
 */
export function layoutDay(events: readonly CalendarEvent[]): PlacedEvent[] {
  const items: PlacedEvent[] = []
  for (const event of events) {
    const start = parseTime(event.start)
    if (start === null) continue
    const end = parseTime(event.end, true) ?? start + DEFAULT_DURATION
    items.push({
      event,
      start,
      end: Math.min(MINUTES_PER_DAY, Math.max(end, start + MIN_BLOCK)),
      lane: 0,
      lanes: 1,
    })
  }
  items.sort((a, b) => a.start - b.start || b.end - a.end)
  let cluster: PlacedEvent[] = []
  let laneEnds: number[] = []
  let clusterEnd = -1
  const close = () => {
    for (const p of cluster) p.lanes = laneEnds.length
    cluster = []
    laneEnds = []
  }
  for (const item of items) {
    if (item.start >= clusterEnd) close()
    let lane = laneEnds.findIndex((end) => end <= item.start)
    if (lane === -1) lane = laneEnds.push(item.end) - 1
    else laneEnds[lane] = item.end
    item.lane = lane
    cluster.push(item)
    clusterEnd = Math.max(clusterEnd, item.end)
  }
  close()
  return items
}

/** One day column of the week or day view. */
export interface TimeGridDay {
  /** 'YYYY-MM-DD' */
  date: string
  /** 1–31 */
  day: number
  /** 0 = Monday … 6 = Sunday */
  weekday: number
  isToday: boolean
  /** Events without `start`, in array order. */
  allDay: CalendarEvent[]
  timed: PlacedEvent[]
}

/** The 7 days (week view, Monday first) or the one day (day view) around `anchor`. */
export function buildTimeGrid(
  view: "week" | "day",
  anchor: string,
  events: readonly CalendarEvent[],
  today: string
): TimeGridDay[] {
  const { from, to } = visibleRange(view, anchor)
  const out: TimeGridDay[] = []
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const own = events.filter((e) => e.date === date)
    const [y, m, d] = date.split("-").map(Number) as [number, number, number]
    out.push({
      date,
      day: d,
      weekday: (utcDate(y, m - 1, d).getUTCDay() + 6) % 7,
      isToday: date === today,
      allDay: own.filter((e) => e.start === undefined),
      timed: layoutDay(own),
    })
  }
  return out
}

const upperFirst = (s: string, locale: string) => s.charAt(0).toLocaleUpperCase(locale) + s.slice(1)

const dateOfKey = (date: string): Date => {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number]
  return utcDate(y, m - 1, d)
}

/** Header title: the month, the week range ('9.–15. února 2026') or the full day. */
export function rangeTitle(view: CalendarView, anchor: string, locale: string): string {
  if (view === "month") return monthTitle(monthOfDate(anchor), locale)
  if (view === "day") return upperFirst(dayLabel(anchor, locale), locale)
  const { from, to } = visibleRange("week", anchor)
  const fmt = new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  })
  return upperFirst(fmt.formatRange(dateOfKey(from), dateOfKey(to)), locale)
}

/** Minutes after midnight → 'HH:MM' (24:00 for midnight at the end). */
export function timeKey(minutes: number): string {
  return `${pad2(Math.floor(minutes / 60))}:${pad2(minutes % 60)}`
}

/** A time of day in the client locale ('9:00', '09:00' or '9:00 AM'). */
export function timeLabel(minutes: number, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(2024, 0, 1, 0, minutes)))
}
