/**
 * Wall time in an IANA time zone (TZ2, TZ4). React-free, so the table engine and the server can
 * import it.
 *
 *  - A zone is valid when `Intl.supportedValuesOf('timeZone')` lists it, or it is `UTC`.
 *  - `wallParts` reads the zone's calendar fields of an instant; `wallToInstant` is the inverse.
 *    A wall time repeated in an autumn overlap resolves to the earlier instant; a wall time that
 *    does not exist in a spring gap resolves to the gap's end (the first instant after it).
 *  - `wallDate` is the DateTimeInput's internal value: a JS `Date` whose **local** fields equal the
 *    zone's wall fields, so the date-fns and react-day-picker code that reads local fields shows
 *    the zone's wall time. It is not the instant; convert back with `wallFieldsOf` and
 *    `wallToInstant`.
 */

/** Calendar fields of a wall time; `month` is 1–12. */
export interface WallParts {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
}

let zoneSet: ReadonlySet<string> | null = null

function supportedZones(): ReadonlySet<string> {
  if (zoneSet) return zoneSet
  const intl = Intl as { supportedValuesOf?: (key: string) => string[] }
  zoneSet = new Set(intl.supportedValuesOf ? intl.supportedValuesOf("timeZone") : [])
  return zoneSet
}

/** TZ2: a zone listed by `Intl.supportedValuesOf('timeZone')`, or `UTC`. */
export function isTimeZone(zone: unknown): zone is string {
  if (typeof zone !== "string" || zone === "") return false
  return zone === "UTC" || supportedZones().has(zone)
}

/** The browser's (process's) own zone; `UTC` when Intl reports none. */
export function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
  } catch {
    return "UTC"
  }
}

const partsCache = new Map<string, Intl.DateTimeFormat>()

function partsFormat(zone: string): Intl.DateTimeFormat {
  let fmt = partsCache.get(zone)
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
      era: "short",
    })
    partsCache.set(zone, fmt)
  }
  return fmt
}

/** The wall fields of instant `ms` in `zone` (seconds precision). */
export function wallParts(ms: number, zone: string): WallParts {
  const out: WallParts = { year: 0, month: 1, day: 1, hour: 0, minute: 0, second: 0 }
  let bc = false
  for (const part of partsFormat(zone).formatToParts(ms)) {
    switch (part.type) {
      case "year":
        out.year = Number(part.value)
        break
      case "month":
        out.month = Number(part.value)
        break
      case "day":
        out.day = Number(part.value)
        break
      case "hour":
        // Some engines write midnight as 24 even with h23.
        out.hour = Number(part.value) % 24
        break
      case "minute":
        out.minute = Number(part.value)
        break
      case "second":
        out.second = Number(part.value)
        break
      case "era":
        bc = part.value.startsWith("B")
        break
    }
  }
  if (bc) out.year = 1 - out.year
  return out
}

/** The wall fields read as if they were UTC, in epoch ms. */
function wallAsUtc(p: WallParts): number {
  const d = new Date(0)
  d.setUTCFullYear(p.year, p.month - 1, p.day)
  d.setUTCHours(p.hour, p.minute, p.second, 0)
  return d.getTime()
}

/** The zone's offset from UTC at instant `ms`, in minutes (Prague in winter: 60). */
export function offsetMinutes(ms: number, zone: string): number {
  const whole = Math.floor(ms / 1000) * 1000
  return Math.round((wallAsUtc(wallParts(whole, zone)) - whole) / 60_000)
}

const DAY_MS = 86_400_000

function sameWall(a: WallParts, b: WallParts): boolean {
  return (
    a.year === b.year &&
    a.month === b.month &&
    a.day === b.day &&
    a.hour === b.hour &&
    a.minute === b.minute &&
    a.second === b.second
  )
}

/**
 * The instant of wall time `parts` in `zone`. An overlap gives the earlier instant, a gap the
 * gap's end (Prague 2026-03-29 02:30 -> 03:00 CEST).
 */
export function wallToInstant(parts: WallParts, zone: string): number {
  const asUtc = wallAsUtc(parts)
  const before = offsetMinutes(asUtc - DAY_MS, zone) * 60_000
  const after = offsetMinutes(asUtc + DAY_MS, zone) * 60_000
  const candidates = [asUtc - before, asUtc - after].filter((ms) =>
    sameWall(wallParts(ms, zone), parts)
  )
  if (candidates.length > 0) return Math.min(...candidates)
  // A gap: the first instant whose offset is the later one, between the two guesses.
  let lo = Math.min(asUtc - before, asUtc - after)
  let hi = Math.max(asUtc - before, asUtc - after)
  const target = offsetMinutes(hi, zone)
  while (hi - lo > 1000) {
    const mid = Math.floor((lo + hi) / 2000) * 1000
    if (offsetMinutes(mid, zone) === target) hi = mid
    else lo = mid
  }
  return hi
}

const pad = (n: number, width = 2) => String(n).padStart(width, "0")

/** `YYYY-MM-DDTHH:mm:ss±HH:MM`: instant `ms` as the zone's wall time with the zone's offset. */
export function toIsoInZone(ms: number, zone: string): string {
  const p = wallParts(ms, zone)
  const offset = offsetMinutes(ms, zone)
  const sign = offset < 0 ? "-" : "+"
  const abs = Math.abs(offset)
  return (
    `${pad(p.year, 4)}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)}` +
    `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
  )
}

/** `YYYY-MM-DD`: the zone's calendar day of instant `ms`. */
export function dayKeyInZone(ms: number, zone: string): string {
  const p = wallParts(ms, zone)
  return `${pad(p.year, 4)}-${pad(p.month)}-${pad(p.day)}`
}

/**
 * A `Date` whose local fields equal the wall fields of `ms` in `zone` (milliseconds kept). A wall
 * time that does not exist in the browser's own zone (its DST gap) is moved by JS normalization.
 */
export function wallDate(ms: number, zone: string): Date {
  const p = wallParts(ms, zone)
  const d = new Date(0)
  d.setFullYear(p.year, p.month - 1, p.day)
  d.setHours(p.hour, p.minute, p.second, ((ms % 1000) + 1000) % 1000)
  return d
}

/** The local fields of a wall `Date` (see `wallDate`). */
export function wallFieldsOf(date: Date): WallParts {
  return {
    year: date.getFullYear(),
    month: date.getMonth() + 1,
    day: date.getDate(),
    hour: date.getHours(),
    minute: date.getMinutes(),
    second: date.getSeconds(),
  }
}
