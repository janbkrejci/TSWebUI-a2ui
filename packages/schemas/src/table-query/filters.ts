/**
 * The Table filter language (catalog.md C36), ported from TSWebUI `ts-table/filters.ts`
 * (origin/main) as pure functions without TanStack. The TanStack v9 `filterFns` wrapper is
 * added by the Table component; it calls the per-value functions below.
 *
 * Every type: `*` = not empty, `!*` = empty, a leading `!` negates the rest.
 *  - text: case-insensitive substring; `*` (any run) and `?` (one char) wildcards match the
 *    whole text; `^` and `$` anchor the start and end.
 *  - number: exact or string prefix (`4` matches 42), ranges `10..20`, `..20`, `10..`;
 *    an unparsable filter falls back to a text match.
 *  - date: `D.M.YYYY`, `D.M.YY` (yy < 50 → 20yy), `YYYY-MM-DD`, `YYYY`, `M.YYYY`, ranges with
 *    `..` where the upper bound includes its whole period (day, month or year); otherwise a
 *    text match on the cell formatted in the client locale (B41: TS hard-coded cs-CZ).
 *  - boolean: `true`/`false`; any other token matches every row.
 *  - combobox: exact, case-sensitive string match.
 *
 * Deliberate differences from TS: date cells are parsed as calendar days (F6) instead of
 * `new Date(string)`; `datetime` columns use the date language (TS used the text filter on
 * the raw ISO string) because the cell is displayed as a date; number and boolean cells use
 * the tolerant cell parsers, so the filter agrees with what the cell shows; an empty boolean
 * cell never matches `true` or `false`.
 */

import {
  type CellZoneOptions,
  formatCellDate,
  formatCellDateTime,
  parseCellDate,
  parseCellWallDate,
} from "./dates"
import type { CellMatcher, TableQueryColumn } from "./types"
import { isEmptyCellValue, parseBooleanCellValue, parseNumberCellValue } from "./values"

const EMPTY_FILTER_VALUE = "!*"
const NOT_EMPTY_FILTER_VALUE = "*"

/** The filter dialect a column uses. */
export type FilterKind = "text" | "number" | "date" | "datetime" | "boolean" | "combobox"

/** The filter dialect of `column`, dispatched like TS `columns.tsx` (`filterWidget` wins). */
export function filterKindOf(column: TableQueryColumn): FilterKind {
  if (column.filterWidget === "combobox") return "combobox"
  return column.type ?? "text"
}

const isNotEmpty: CellMatcher = (cell) => !isEmptyCellValue(cell)

/** Splits a leading `!` off a trimmed filter text. */
function splitNegation(text: string): { negated: boolean; body: string } {
  if (text.startsWith("!") && text !== EMPTY_FILTER_VALUE) {
    return { negated: true, body: text.slice(1).trim() }
  }
  return { negated: false, body: text }
}

function negate(matcher: CellMatcher, negated: boolean): CellMatcher {
  return negated ? (cell) => !matcher(cell) : matcher
}

const REGEX_META_RE = /[.+^${}()|[\]\\]/g

/**
 * Compiles a text pattern once: case-insensitive; `^`/`$` anchors; without wildcards a
 * substring, prefix, suffix or equality test; with `*`/`?` a regex anchored on both ends
 * unless an explicit anchor is given.
 */
export function compileTextPattern(pattern: string): (text: string) => boolean {
  const lowPattern = pattern.toLowerCase()
  const hasStartAnchor = lowPattern.startsWith("^")
  const hasEndAnchor = lowPattern.endsWith("$")
  const body = lowPattern.slice(hasStartAnchor ? 1 : 0, hasEndAnchor ? -1 : undefined)
  const hasWildcards = body.includes("*") || body.includes("?")

  if (!hasWildcards) {
    if (hasStartAnchor && hasEndAnchor) return (text) => text.toLowerCase() === body
    if (hasStartAnchor) return (text) => text.toLowerCase().startsWith(body)
    if (hasEndAnchor) return (text) => text.toLowerCase().endsWith(body)
    return (text) => text.toLowerCase().includes(body)
  }

  const wildcardRegex = body.replace(REGEX_META_RE, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".")
  const source =
    hasStartAnchor || hasEndAnchor
      ? `${hasStartAnchor ? "^" : ""}${wildcardRegex}${hasEndAnchor ? "$" : ""}`
      : `^${wildcardRegex}$`
  let regex: RegExp
  try {
    regex = new RegExp(source)
  } catch {
    return (text) => text.toLowerCase().includes(body)
  }
  return (text) => regex.test(text.toLowerCase())
}

/** Matches `text` against a text pattern (see `compileTextPattern`). */
export function matchTextPattern(text: string, pattern: string): boolean {
  return compileTextPattern(pattern)(text)
}

// ---- text ----

function compileText(text: string): CellMatcher {
  const { negated, body } = splitNegation(text)
  const match = compileTextPattern(body)
  return negate((cell) => cell != null && match(String(cell)), negated)
}

// ---- number ----

function parseBound(text: string | undefined): number | null {
  const t = text?.trim()
  if (!t) return null
  const n = Number.parseFloat(t)
  return Number.isNaN(n) ? null : n
}

function parseNumberRange(filterValue: string): { min: number | null; max: number | null } | null {
  const trimmed = filterValue.trim()
  if (!trimmed) return null
  if (trimmed.includes("..")) {
    const parts = trimmed.split("..")
    return { min: parseBound(parts[0]), max: parseBound(parts[1]) }
  }
  const parsed = Number.parseFloat(trimmed)
  if (!Number.isNaN(parsed)) return { min: parsed, max: parsed }
  return null
}

function compileNumber(text: string): CellMatcher {
  const { negated, body } = splitNegation(text)
  const range = parseNumberRange(body)
  let match: (n: number) => boolean
  if (!range) {
    const pattern = compileTextPattern(body)
    match = (n) => pattern(String(n))
  } else if (range.min !== null && range.max !== null && range.min === range.max) {
    const exact = range.min
    match = (n) => n === exact || String(n).startsWith(body)
  } else {
    const { min, max } = range
    match = (n) => (min === null || n >= min) && (max === null || n <= max)
  }
  return negate((cell) => {
    const n = parseNumberCellValue(cell)
    return n !== null && match(n)
  }, negated)
}

// ---- date ----

const DMY_RE = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/
const DMYY_RE = /^(\d{1,2})\.(\d{1,2})\.(\d{2})$/
const YMD_RE = /^(\d{4})-(\d{1,2})-(\d{1,2})$/
const YEAR_RE = /^(\d{4})$/
const MONTH_YEAR_RE = /^(\d{1,2})\.(\d{4})$/

function parseFlexibleDate(dateStr: string): Date | null {
  const s = dateStr.trim()
  if (!s) return null
  const m1 = DMY_RE.exec(s)
  if (m1) return new Date(Number(m1[3]), Number(m1[2]) - 1, Number(m1[1]))
  const m2 = DMYY_RE.exec(s)
  if (m2) {
    const yr = Number(m2[3])
    return new Date(yr < 50 ? 2000 + yr : 1900 + yr, Number(m2[2]) - 1, Number(m2[1]))
  }
  const m3 = YMD_RE.exec(s)
  if (m3) return new Date(Number(m3[1]), Number(m3[2]) - 1, Number(m3[3]))
  const m4 = YEAR_RE.exec(s)
  if (m4) return new Date(Number(m4[1]), 0, 1)
  const m5 = MONTH_YEAR_RE.exec(s)
  if (m5) return new Date(Number(m5[2]), Number(m5[1]) - 1, 1)
  return null
}

/** End of the period `input` names: year end for `YYYY`, month end for `M.YYYY`, else day end. */
function endOfPeriod(date: Date, input: string): number {
  const s = input.trim()
  const d = new Date(date)
  if (YEAR_RE.test(s)) {
    d.setMonth(11, 31)
  } else if (MONTH_YEAR_RE.test(s)) {
    d.setMonth(d.getMonth() + 1, 0)
  }
  d.setHours(23, 59, 59, 999)
  return d.getTime()
}

function compileDate(
  text: string,
  locale: string,
  withTime: boolean,
  timeZone: string | undefined
): CellMatcher {
  const { negated, body } = splitNegation(text)
  // `day` is the cell's local calendar day (ms at local midnight), `date` the parsed cell; for a
  // date-time column an instant cell is taken as its wall time in `timeZone` (TZ4).
  let match: (day: number, date: Date) => boolean
  if (!body) {
    match = () => true
  } else if (body.includes("..")) {
    const [startStr = "", endStr = ""] = body.split("..")
    const min = parseFlexibleDate(startStr)?.getTime() ?? null
    const max = parseFlexibleDate(endStr)
    const maxEnd = max ? endOfPeriod(max, endStr) : null
    match = (day) => (min === null || day >= min) && (maxEnd === null || day <= maxEnd)
  } else {
    const parsed = parseFlexibleDate(body)
    if (parsed) {
      const start = parsed.getTime()
      const end = endOfPeriod(parsed, body)
      match = (day) => day >= start && day <= end
    } else {
      const pattern = compileTextPattern(body)
      match = (day, date) =>
        pattern(withTime ? formatCellDateTime(date, locale) : formatCellDate(new Date(day), locale))
    }
  }
  const matchCell = (cell: unknown): boolean => {
    // As in TS, an empty or invalid cell never matches, not even a negated filter.
    if (!cell) return false
    const date = withTime ? parseCellWallDate(cell, timeZone) : parseCellDate(cell)
    if (!date) return false
    const day = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
    return match(day, date) !== negated
  }
  // Date columns repeat few distinct values; cache the outcome per string cell for this query.
  const cache = new Map<string, boolean>()
  return (cell) => {
    if (typeof cell !== "string") return matchCell(cell)
    let result = cache.get(cell)
    if (result === undefined) {
      result = matchCell(cell)
      cache.set(cell, result)
    }
    return result
  }
}

// ---- boolean ----

function booleanIs(expected: boolean): CellMatcher {
  return (cell) => !isEmptyCellValue(cell) && parseBooleanCellValue(cell) === expected
}

function compileBoolean(filterValue: unknown): CellMatcher {
  if (filterValue === true) return booleanIs(true)
  if (filterValue === false) return booleanIs(false)
  const { negated, body } = splitNegation(String(filterValue).trim())
  if (body === "true") return negate(booleanIs(true), negated)
  if (body === "false") return negate(booleanIs(false), negated)
  // 'all' or empty: every row (negated: none, as in TS).
  return () => !negated
}

// ---- compile ----

/** True when a filter value is inactive (`undefined`, `null`, or blank text). */
function isInactive(filterValue: unknown): boolean {
  return filterValue == null || (typeof filterValue === "string" && filterValue.trim() === "")
}

/**
 * Compiles a filter value of the given dialect into a cell predicate, once per query.
 * Returns null when the filter is inactive.
 */
export function compileFilter(
  kind: FilterKind,
  filterValue: unknown,
  locale: string,
  options: CellZoneOptions = {}
): CellMatcher | null {
  if (kind === "combobox") {
    if (!filterValue) return null
    const expected = String(filterValue)
    return (cell) => String(cell ?? "") === expected
  }
  if (isInactive(filterValue)) return null
  const text = String(filterValue).trim()
  if (text === EMPTY_FILTER_VALUE) return isEmptyCellValue
  if (text === NOT_EMPTY_FILTER_VALUE) return isNotEmpty
  switch (kind) {
    case "number":
      return compileNumber(text)
    case "date":
      return compileDate(text, locale, false, undefined)
    case "datetime":
      return compileDate(text, locale, true, options.timeZone)
    case "boolean":
      return compileBoolean(filterValue)
    default:
      return compileText(text)
  }
}

/** Compiles the filter of `column` (see `compileFilter`); null when inactive. */
export function compileColumnFilter(
  column: TableQueryColumn,
  filterValue: unknown,
  locale: string,
  options: CellZoneOptions = {}
): CellMatcher | null {
  return compileFilter(filterKindOf(column), filterValue, locale, options)
}

function runFilter(kind: FilterKind, cell: unknown, filterValue: unknown, locale: string): boolean {
  const matcher = compileFilter(kind, filterValue, locale)
  return matcher ? matcher(cell) : true
}

/** Text filter for one cell; an inactive filter matches. */
export function textFilter(cellValue: unknown, filterValue: unknown): boolean {
  return runFilter("text", cellValue, filterValue, "cs-CZ")
}

/** Number filter for one cell; an inactive filter matches. */
export function numberFilter(cellValue: unknown, filterValue: unknown): boolean {
  return runFilter("number", cellValue, filterValue, "cs-CZ")
}

/** Date filter for one cell; the text fallback formats the cell in `locale`. */
export function dateFilter(cellValue: unknown, filterValue: unknown, locale = "cs-CZ"): boolean {
  return runFilter("date", cellValue, filterValue, locale)
}

/** Date filter for a `datetime` cell; the text fallback formats date and time in `locale`. */
export function datetimeFilter(
  cellValue: unknown,
  filterValue: unknown,
  locale = "cs-CZ"
): boolean {
  return runFilter("datetime", cellValue, filterValue, locale)
}

/** Boolean filter for one cell; an inactive filter matches. */
export function booleanFilter(cellValue: unknown, filterValue: unknown): boolean {
  return runFilter("boolean", cellValue, filterValue, "cs-CZ")
}

/** Combobox filter for one cell: exact string match; a falsy filter matches. */
export function comboboxFilter(cellValue: unknown, filterValue: unknown): boolean {
  return runFilter("combobox", cellValue, filterValue, "cs-CZ")
}

/** A compiled global search token (see `compileGlobalToken`). */
export interface GlobalToken {
  /** `"some"`: a row matches when some value matches; `"none"`: when no value matches. */
  readonly kind: "some" | "none"
  /** Predicate over one value. */
  readonly match: CellMatcher
  /**
   * The lowercased characters a matching text must contain (wildcards and anchors removed),
   * or null for tokens (`*`, `!*`, `!`) whose outcome a non-empty display text never changes.
   */
  readonly literal: string | null
}

/** Compiles a global search token once; null when the token is blank. */
export function compileGlobalToken(filterValue: unknown): GlobalToken | null {
  if (isInactive(filterValue)) return null
  const text = String(filterValue).trim()
  if (text === EMPTY_FILTER_VALUE) return { kind: "some", match: isEmptyCellValue, literal: null }
  if (text === NOT_EMPTY_FILTER_VALUE) return { kind: "some", match: isNotEmpty, literal: null }
  const { negated, body } = splitNegation(text)
  // `!` alone: TS returns !true, so no row matches.
  if (!body) return { kind: "none", match: () => true, literal: null }
  const pattern = compileTextPattern(body)
  return {
    kind: negated ? "none" : "some",
    match: (value) => value != null && pattern(String(value)),
    literal: body.toLowerCase().replace(/[\^$*?]/g, ""),
  }
}

/**
 * Global search over a list of cell values (TS `globalTextFilter`): `!*` = some value empty,
 * `*` = some value not empty, `!x` = no value matches `x`, else some value matches; blank matches.
 */
export function globalTextFilter(values: readonly unknown[], filterValue: unknown): boolean {
  const token = compileGlobalToken(filterValue)
  if (!token) return true
  const some = values.some(token.match)
  return token.kind === "some" ? some : !some
}
