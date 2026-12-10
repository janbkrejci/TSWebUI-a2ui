/**
 * Multi-key sorting. Text uses the cached `Intl.Collator(locale, {sensitivity: "accent"})`
 * (F10, TS `localeCompare`); number, date and boolean columns compare parsed values, and an
 * empty or unparsable cell sorts before every value ascending.
 */

import { getCollator } from "../runtime/format"
import { compileAccessor } from "./accessor"
import { parseCellDate } from "./dates"
import type { TableQueryColumn, TableSort } from "./types"
import { isEmptyCellValue, parseBooleanCellValue, parseNumberCellValue } from "./values"

type SortKey = number | string | null

function isTextColumn(column: TableQueryColumn): boolean {
  return column.filterWidget === "combobox" || !column.type || column.type === "text"
}

/** The comparable key of a cell: a string for text, a number or null otherwise. */
function sortKeyOf(value: unknown, column: TableQueryColumn): SortKey {
  if (isTextColumn(column)) return String(value ?? "")
  switch (column.type) {
    case "number":
      return parseNumberCellValue(value)
    case "date":
    case "datetime":
      return parseCellDate(value)?.getTime() ?? null
    case "boolean":
      return isEmptyCellValue(value) ? null : parseBooleanCellValue(value) ? 1 : 0
    default:
      return String(value ?? "")
  }
}

function compareNullable(a: number | null, b: number | null): number {
  if (a === null) return b === null ? 0 : -1
  if (b === null) return 1
  return a - b
}

/** Ascending comparison of two cells of `column` in `locale`. */
export function compareCellValues(
  a: unknown,
  b: unknown,
  column: TableQueryColumn,
  locale: string
): number {
  const ka = sortKeyOf(a, column)
  const kb = sortKeyOf(b, column)
  if (typeof ka === "string" || typeof kb === "string") {
    return getCollator(locale).compare(String(ka ?? ""), String(kb ?? ""))
  }
  return compareNullable(ka, kb)
}

/**
 * Turns the keys of one sort column into numbers: text keys become their collation rank
 * (distinct strings are sorted once, so row comparisons never call the collator) and empty
 * keys become -Infinity (before every value; parsed values are always finite).
 */
function numericKeys<R>(
  rows: readonly R[],
  column: TableQueryColumn,
  locale: string
): Float64Array {
  const keys = new Float64Array(rows.length)
  const read = compileAccessor(column.key)
  if (!isTextColumn(column)) {
    for (let i = 0; i < rows.length; i++) {
      const key = sortKeyOf(read(rows[i]), column)
      keys[i] = typeof key === "number" ? key : Number.NEGATIVE_INFINITY
    }
    return keys
  }
  const texts = new Array<string>(rows.length)
  const rank = new Map<string, number>()
  for (let i = 0; i < rows.length; i++) {
    const text = String(read(rows[i]) ?? "")
    texts[i] = text
    rank.set(text, 0)
  }
  const collator = getCollator(locale)
  const distinct = [...rank.keys()].sort(collator.compare)
  let current = 0
  let previous: string | undefined
  for (const value of distinct) {
    // Collation-equal strings (e.g. `a` and `A` with accent sensitivity) share a rank.
    if (previous !== undefined && collator.compare(previous, value) !== 0) current++
    rank.set(value, current)
    previous = value
  }
  for (let i = 0; i < rows.length; i++) keys[i] = rank.get(texts[i] as string) ?? 0
  return keys
}

/**
 * Sorts `rows` by the `sort` entries in order and returns a new array (stable; `rows` is not
 * mutated). Entries naming an unknown or non-sortable column are skipped.
 */
export function sortRows<R>(
  rows: readonly R[],
  columns: readonly TableQueryColumn[],
  sort: readonly TableSort[],
  locale: string
): R[] {
  const byKey = new Map(columns.map((c) => [c.key, c]))
  const keyColumns: Float64Array[] = []
  const signs: number[] = []
  for (const entry of sort) {
    const column = byKey.get(entry.key)
    if (!column || column.sortable === false) continue
    keyColumns.push(numericKeys(rows, column, locale))
    signs.push(entry.dir === "desc" ? -1 : 1)
  }
  if (keyColumns.length === 0) return rows.slice()

  // Keys are pre-multiplied by the direction, so `-Infinity - -Infinity` (two empties) is
  // NaN and falls through to the index, which keeps the sort stable.
  for (let k = 0; k < keyColumns.length; k++) {
    if (signs[k] === -1) {
      const keys = keyColumns[k] as Float64Array
      for (let i = 0; i < keys.length; i++) keys[i] = -(keys[i] as number)
    }
  }
  const order = rows.map((_, i) => i)
  const first = keyColumns[0] as Float64Array
  if (keyColumns.length === 1) {
    order.sort((i, j) => (first[i] as number) - (first[j] as number) || i - j)
  } else {
    order.sort((i, j) => {
      for (const keys of keyColumns) {
        const diff = (keys[i] as number) - (keys[j] as number)
        if (diff) return diff
      }
      return i - j
    })
  }
  const result = new Array<R>(order.length)
  for (let i = 0; i < order.length; i++) result[i] = rows[order[i] as number] as R
  return result
}
