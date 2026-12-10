/**
 * Global search (catalog.md C36): any filterable cell matches with the same tokens as the
 * text filter. A cell is matched on its raw value (as TS) and on its display text, so
 * `1 234,50` (cs) finds `1234.5` and `16. 10. 2026` finds `2026-10-16`.
 */

import { formatCurrency, formatNumber } from "../runtime/format"
import { compileAccessor } from "./accessor"
import {
  type CellZoneOptions,
  formatCellDate,
  formatCellDateTime,
  parseCellDate,
  parseCellWallDate,
} from "./dates"
import { compileGlobalToken } from "./filters"
import type { TableQueryColumn } from "./types"
import { cellQueryValue, isEmptyCellValue, parseNumberCellValue } from "./values"

// Intl output separates groups and units with no-break spaces; users type plain spaces.
const NBSP_RE = /[\u00A0\u202F]/g

/**
 * Display text of a cell as the Table renders it (no-break spaces as plain spaces), or null
 * for column types shown as their raw value and for unparsable cells.
 */
export function formatCellForSearch(
  value: unknown,
  column: TableQueryColumn,
  locale: string,
  options: CellZoneOptions = {}
): string | null {
  const text = displayText(value, column, locale, options.timeZone)
  return text === null ? null : text.replace(NBSP_RE, " ")
}

function displayText(
  value: unknown,
  column: TableQueryColumn,
  locale: string,
  timeZone: string | undefined
): string | null {
  switch (column.type) {
    case "number": {
      const n = parseNumberCellValue(value)
      if (n === null) return null
      const decimals = column.decimalPlaces ?? 2
      return column.currency
        ? formatCurrency(n, locale, column.currency, decimals)
        : formatNumber(n, locale, decimals)
    }
    case "date": {
      const d = parseCellDate(value)
      return d ? formatCellDate(d, locale) : null
    }
    case "datetime": {
      // An instant cell as its wall time in the zone (TZ4), formatted without a zone.
      const d = parseCellWallDate(value, timeZone)
      return d ? formatCellDateTime(d, locale) : null
    }
    default:
      return null
  }
}

// A sample whose display text shows every non-digit character a column format can produce.
const SAMPLE_NUMBER = -1234567.89
const SAMPLE_DATE = new Date(2026, 9, 16, 14, 30, 5)
const DIGITS = "0123456789"

/**
 * True when the display text of `column` can contain every character of `literal`. Display
 * texts consist of digits and the characters of the sample text, so a token with another
 * character (e.g. a letter) never matches them and formatting can be skipped.
 */
function formatCanContain(column: TableQueryColumn, literal: string, locale: string): boolean {
  const sample = formatCellForSearch(
    column.type === "number" ? SAMPLE_NUMBER : SAMPLE_DATE,
    column,
    locale
  )
  const allowed = new Set(`${DIGITS}${sample ?? ""}`.toLowerCase())
  for (const ch of literal) {
    if (!allowed.has(ch)) return false
  }
  return true
}

/**
 * Compiles the global search once per query into a row predicate over the filterable
 * columns. Null when `search` is blank.
 */
export function compileSearch(
  columns: readonly TableQueryColumn[],
  search: string,
  locale: string,
  options: CellZoneOptions = {}
): ((row: unknown) => boolean) | null {
  const token = compileGlobalToken(search)
  if (!token) return null
  const { kind, match, literal } = token
  const searched = columns.filter((c) => c.filterable !== false)
  const readers = searched.map((c) => compileAccessor(c.key))
  const formatted = searched.map(
    (c) =>
      literal !== null &&
      (c.type === "number" || c.type === "date" || c.type === "datetime") &&
      formatCanContain(c, literal, locale)
  )
  const some = (row: unknown): boolean => {
    for (let i = 0; i < searched.length; i++) {
      const column = searched[i] as TableQueryColumn
      const raw = cellQueryValue((readers[i] as (row: unknown) => unknown)(row))
      if (match(raw)) return true
      if (formatted[i] && !isEmptyCellValue(raw)) {
        const text = formatCellForSearch(raw, column, locale, options)
        if (text !== null && match(text)) return true
      }
    }
    return false
  }
  return kind === "some" ? some : (row) => !some(row)
}

/** True when `row` matches the global `search` over the filterable `columns`. */
export function matchesSearch(
  row: unknown,
  columns: readonly TableQueryColumn[],
  search: string,
  locale: string,
  options: CellZoneOptions = {}
): boolean {
  const predicate = compileSearch(columns, search, locale, options)
  return predicate ? predicate(row) : true
}
