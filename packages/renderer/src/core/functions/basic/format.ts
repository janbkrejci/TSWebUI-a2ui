/**
 * Locale-aware formatting functions of the basic catalog (architecture.md §1.9, §1.15 F6):
 * `formatNumber`, `formatCurrency`, `formatDate` and `pluralize`.
 *
 * The locale comes from `ctx.locale` (`cs-CZ` or `en-GB`, D16), so every function declares
 * `deps: ["locale"]`. Currencies are always shown with their ISO 4217 code, never a symbol
 * (D34, catalog.md F4). `decimals` absent means the locale default: 0–2 fraction digits for
 * numbers, 2 for currency (catalog.md F12). Dates use Unicode TR35 patterns through date-fns 4
 * with the additional week-year and day-of-year tokens enabled (F6). DOM-free and React-free.
 */
import type { JsonValue } from "@tswebui/protocol/types"
import type { Locale } from "date-fns"
import { format as formatWithDateFns } from "date-fns/format"
import { cs } from "date-fns/locale/cs"
import { enGB } from "date-fns/locale/en-GB"
import { type A2uiFunction, FunctionError } from "../registry"
import { optionalNumber, toText } from "./coerce"

const CACHE_LIMIT = 256
const MAX_FRACTION_DIGITS = 20

const numberFormats = new Map<string, Intl.NumberFormat>()
const pluralRules = new Map<string, Intl.PluralRules>()

function cached<T>(cache: Map<string, T>, key: string, create: () => T): T {
  const hit = cache.get(key)
  if (hit !== undefined) return hit
  const value = create()
  if (cache.size >= CACHE_LIMIT) cache.clear()
  cache.set(key, value)
  return value
}

function numberFormat(locale: string, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  return cached(
    numberFormats,
    JSON.stringify([locale, options]),
    () => new Intl.NumberFormat(locale, options)
  )
}

function pluralRule(locale: string): Intl.PluralRules {
  return cached(pluralRules, JSON.stringify([locale]), () => new Intl.PluralRules(locale))
}

function fail(fnName: string, message: string): never {
  throw new FunctionError({ functionName: fnName, message: `${fnName}: ${message}` })
}

/** The numeric `value`; null/undefined give undefined (rendered as ""), anything else non-finite throws. */
function amount(fnName: string, value: JsonValue | undefined): number | undefined {
  if (value === undefined || value === null) return undefined
  return optionalNumber(fnName, "value", value)
}

interface FractionDigits {
  readonly minimumFractionDigits: number
  readonly maximumFractionDigits: number
}

/** `decimals` forces min = max fraction digits; absent gives `defaults`. */
function fractionOptions(
  fnName: string,
  decimals: JsonValue | undefined,
  defaults: FractionDigits
): FractionDigits {
  const digits = optionalNumber(fnName, "decimals", decimals, { integer: true, min: 0 })
  if (digits === undefined) return defaults
  if (digits > MAX_FRACTION_DIGITS) {
    fail(fnName, `decimals must be at most ${MAX_FRACTION_DIGITS}, got ${digits}`)
  }
  return { minimumFractionDigits: digits, maximumFractionDigits: digits }
}

/** `grouping` defaults to true; anything other than a boolean throws. */
function grouping(fnName: string, value: JsonValue | undefined): boolean {
  if (value === undefined) return true
  if (typeof value === "boolean") return value
  return fail(fnName, `grouping must be a boolean, got ${JSON.stringify(value)}`)
}

/** Formats a number with the locale separators. */
export const formatNumber: A2uiFunction = {
  name: "formatNumber",
  returnType: "string",
  booleanArgs: ["grouping"],
  deps: ["locale"],
  execute(args, ctx) {
    const value = amount("formatNumber", args.value)
    const options: Intl.NumberFormatOptions = {
      ...fractionOptions("formatNumber", args.decimals, {
        minimumFractionDigits: 0,
        maximumFractionDigits: 2,
      }),
      useGrouping: grouping("formatNumber", args.grouping),
    }
    if (value === undefined) return ""
    return numberFormat(ctx.locale, options).format(value)
  },
}

const ISO_4217 = /^[A-Za-z]{3}$/

/** Formats an amount of money, always with the ISO 4217 code (D34); default currency CZK (F4). */
export const formatCurrency: A2uiFunction = {
  name: "formatCurrency",
  returnType: "string",
  booleanArgs: ["grouping"],
  deps: ["locale"],
  execute(args, ctx) {
    const value = amount("formatCurrency", args.value)
    const raw = args.currency
    let currency = "CZK"
    if (raw !== undefined && raw !== null) {
      if (typeof raw !== "string" || !ISO_4217.test(raw)) {
        fail("formatCurrency", `currency must be an ISO 4217 code, got ${JSON.stringify(raw)}`)
      }
      currency = raw.toUpperCase()
    }
    const options: Intl.NumberFormatOptions = {
      style: "currency",
      currency,
      currencyDisplay: "code",
      useGrouping: grouping("formatCurrency", args.grouping),
      ...fractionOptions("formatCurrency", args.decimals, {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }),
    }
    if (value === undefined) return ""
    return numberFormat(ctx.locale, options).format(value)
  },
}

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/
const DATE_TIME =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|[+-]\d{2}:?\d{2})?$/

interface ParsedDate {
  readonly date: Date
  /**
   * The wall-clock date and time as written, in host-local fields; set only for a date-time with
   * an explicit offset (1.0 formats it in that offset, `functions.yaml#…keeps_written_offset`).
   */
  readonly wall?: Date
  /** A `YYYY-MM-DD` calendar date (F6: never shifted by timezone). */
  readonly dateOnly: boolean
  readonly year: number
  readonly month: number
  readonly day: number
}

function daysInMonth(year: number, month: number): number {
  const probe = new Date(0)
  probe.setUTCFullYear(year, month, 0)
  return probe.getUTCDate()
}

function validDay(year: number, month: number, day: number): boolean {
  return month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month)
}

function localDate(
  year: number,
  month: number,
  day: number,
  hours = 0,
  minutes = 0,
  seconds = 0,
  ms = 0
): Date {
  const date = new Date(0)
  date.setFullYear(year, month - 1, day)
  date.setHours(hours, minutes, seconds, ms)
  return date
}

/** Parses an epoch-ms number or an ISO 8601 date / date-time string; null when invalid. */
function toDate(value: JsonValue | undefined): ParsedDate | null {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null
    const date = new Date(value)
    if (Number.isNaN(date.getTime())) return null
    return { date, dateOnly: false, year: 0, month: 0, day: 0 }
  }
  if (typeof value !== "string") return null
  const dateOnly = DATE_ONLY.exec(value)
  if (dateOnly !== null) {
    const [year, month, day] = dateOnly.slice(1, 4).map(Number) as [number, number, number]
    if (!validDay(year, month, day)) return null
    return { date: localDate(year, month, day), dateOnly: true, year, month, day }
  }
  const match = DATE_TIME.exec(value)
  if (match === null) return null
  const [year, month, day, hours, minutes] = match.slice(1, 6).map(Number) as [
    number,
    number,
    number,
    number,
    number,
  ]
  const seconds = match[6] === undefined ? 0 : Number(match[6])
  const ms = match[7] === undefined ? 0 : Number(match[7].slice(0, 3).padEnd(3, "0"))
  if (!validDay(year, month, day) || hours > 23 || minutes > 59 || seconds > 59) return null
  const zone = match[8]
  if (zone === undefined) {
    return {
      date: localDate(year, month, day, hours, minutes, seconds, ms),
      dateOnly: false,
      year,
      month,
      day,
    }
  }
  let offsetMinutes = 0
  if (zone !== "Z") {
    const digits = zone.slice(1).replace(":", "")
    const offsetHours = Number(digits.slice(0, 2))
    const offsetMins = Number(digits.slice(2, 4))
    if (offsetHours > 23 || offsetMins > 59) return null
    offsetMinutes = (zone.startsWith("-") ? -1 : 1) * (offsetHours * 60 + offsetMins)
  }
  const utc = new Date(0)
  utc.setUTCFullYear(year, month - 1, day)
  utc.setUTCHours(hours, minutes, seconds, ms)
  return {
    date: new Date(utc.getTime() - offsetMinutes * 60_000),
    wall: localDate(year, month, day, hours, minutes, seconds, ms),
    dateOnly: false,
    year,
    month,
    day,
  }
}

/** date-fns locale for a BCP-47 tag; cs and en-GB are the only locales (D16). */
function dateLocale(tag: string): Locale {
  return tag.toLowerCase().startsWith("cs") ? cs : enGB
}

/**
 * Formats a date with a TR35 pattern, or `"ISO"` for UTC `YYYY-MM-DDTHH:mm:ss.sssZ`.
 * An unparseable or impossible date gives `""` (no error); an invalid pattern throws.
 */
export const formatDate: A2uiFunction = {
  name: "formatDate",
  returnType: "string",
  deps: ["locale"],
  execute(args, ctx) {
    const pattern = args.format
    if (typeof pattern !== "string" || pattern === "") {
      fail("formatDate", `format must be a non-empty string, got ${JSON.stringify(pattern)}`)
    }
    const parsed = toDate(args.value)
    if (parsed === null) return ""
    if (pattern === "ISO") {
      if (!parsed.dateOnly) return parsed.date.toISOString()
      const utc = new Date(0)
      utc.setUTCFullYear(parsed.year, parsed.month - 1, parsed.day)
      return utc.toISOString()
    }
    // An offset timestamp keeps its written wall clock.
    const shown = parsed.wall ?? parsed.date
    return formatWithDateFns(shown, pattern, {
      locale: dateLocale(ctx.locale),
      useAdditionalWeekYearTokens: true,
      useAdditionalDayOfYearTokens: true,
    })
  },
}

const PLURAL_CATEGORIES: ReadonlySet<string> = new Set([
  "zero",
  "one",
  "two",
  "few",
  "many",
  "other",
])

/**
 * Picks the text for a count: an explicit 0/1/2 match first (`zero`/`one`/`two`), then the
 * CLDR category of the locale (`Intl.PluralRules`), then `other`; an empty string counts as given.
 */
export const pluralize: A2uiFunction = {
  name: "pluralize",
  returnType: "string",
  deps: ["locale"],
  execute(args, ctx) {
    const value = args.value
    const n = typeof value === "number" && Number.isFinite(value) ? value : null
    if (n !== null) {
      if (n === 0 && args.zero !== undefined) return toText(args.zero)
      if (n === 1 && args.one !== undefined) return toText(args.one)
      if (n === 2 && args.two !== undefined) return toText(args.two)
      const category = pluralRule(ctx.locale).select(n)
      if (PLURAL_CATEGORIES.has(category) && args[category] !== undefined) {
        return toText(args[category])
      }
    }
    return toText(args.other)
  },
}

/** Formatting functions, appended to BASIC_FUNCTIONS. */
export const FORMAT_FUNCTIONS: readonly A2uiFunction[] = [
  formatNumber,
  formatCurrency,
  formatDate,
  pluralize,
]
