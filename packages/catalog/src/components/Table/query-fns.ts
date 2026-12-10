/**
 * TanStack v9 glue over `table-query` (catalog.md C36, D25): the sort and filter functions the
 * Table registers in its `sortFns` and `filterFns` feature slots. The dialect of a column
 * (text, number, date, datetime, boolean, combobox) comes from the column itself, so one
 * registered function per role is enough. No React here.
 */

import { constructFilterFn, constructSortFn, type TableFeatures } from "@tanstack/react-table"
import { compileColumnFilter, filterKindOf } from "@tswebui/schemas/table-query/filters"
import { compileSearch } from "@tswebui/schemas/table-query/search"
import { compareCellValues } from "@tswebui/schemas/table-query/sort"
import type { CellMatcher, TableQueryColumn } from "@tswebui/schemas/table-query/types"
import { cellQueryValue } from "@tswebui/schemas/table-query/values"
import type { SelectionViewMeta } from "./selection"

type QueryRowData = Record<string, unknown>

/**
 * Table meta the registered functions read (`options.meta`); the selection view fields are read
 * by the sorted row model wrapper (`withSelectionView`).
 */
export interface TableQueryMeta extends SelectionViewMeta {
  readonly locale: string
  /** The client time zone datetime cells are filtered and searched in (TZ4). */
  readonly timeZone?: string
  /** Every valid column (hidden and unshowable included) by key. */
  readonly columnsById: ReadonlyMap<string, TableQueryColumn>
  /** Every valid column in order; the global search runs over the filterable ones. */
  readonly queryColumns: readonly TableQueryColumn[]
}

/** The table shape the functions read: only `options.meta`. */
interface MetaHolder {
  readonly options: { readonly meta?: unknown }
}

function isQueryMeta(meta: unknown): meta is TableQueryMeta {
  if (typeof meta !== "object" || meta === null) return false
  const m = meta as Partial<TableQueryMeta>
  return (
    typeof m.locale === "string" && m.columnsById instanceof Map && Array.isArray(m.queryColumns)
  )
}

/** The query meta of `table`, or null when the table has none. */
export function readQueryMeta(table: MetaHolder): TableQueryMeta | null {
  const meta = table.options.meta
  return isQueryMeta(meta) ? meta : null
}

/** True when a filter value is inactive and TanStack should drop it from the state. */
export function isInactiveFilterValue(value: unknown): boolean {
  return value == null || (typeof value === "string" && value.trim() === "")
}

const COMPILE_CACHE_LIMIT = 128
const compileCache = new Map<string, CellMatcher | null>()

/**
 * `compileColumnFilter` with a small cache, so a filter is compiled once per query instead of
 * once per row (`resolveFilterValue` gets no column and cannot do it).
 */
export function compileCached(
  column: TableQueryColumn,
  value: unknown,
  locale: string,
  timeZone?: string
): CellMatcher | null {
  const key = `${locale}\u0000${timeZone ?? ""}\u0000${filterKindOf(column)}\u0000${String(value)}`
  if (compileCache.has(key)) return compileCache.get(key) ?? null
  if (compileCache.size >= COMPILE_CACHE_LIMIT) compileCache.clear()
  const matcher = compileColumnFilter(column, value, locale, { timeZone })
  compileCache.set(key, matcher)
  return matcher
}

/** Column filter in the `table-query` language of the column. Unknown columns match. */
export const filterFn_tableQuery = constructFilterFn<TableFeatures, QueryRowData>({
  filter(dataValue, filterValue, row, columnId) {
    const meta = readQueryMeta(row.table)
    const column = meta?.columnsById.get(columnId)
    if (meta === null || column === undefined) return true
    const matcher = compileCached(column, filterValue, meta.locale, meta.timeZone)
    return matcher === null ? true : matcher(cellQueryValue(dataValue))
  },
  autoRemove: isInactiveFilterValue,
})

interface SearchState {
  readonly locale: string
  readonly timeZone: string | undefined
  readonly value: string
  readonly predicate: ((row: unknown) => boolean) | null
  readonly results: WeakMap<object, boolean>
}

const searchStates = new WeakMap<readonly TableQueryColumn[], SearchState>()

function searchStateOf(meta: TableQueryMeta, value: string): SearchState {
  const current = searchStates.get(meta.queryColumns)
  if (
    current !== undefined &&
    current.locale === meta.locale &&
    current.timeZone === meta.timeZone &&
    current.value === value
  ) {
    return current
  }
  const next: SearchState = {
    locale: meta.locale,
    timeZone: meta.timeZone,
    value,
    predicate: compileSearch(meta.queryColumns, value, meta.locale, { timeZone: meta.timeZone }),
    results: new WeakMap(),
  }
  searchStates.set(meta.queryColumns, next)
  return next
}

/**
 * Global search: one whole-row predicate (`compileSearch`), so `!x` means "no cell matches".
 * TanStack calls the global filter once per column and ORs the results; the per-row memo makes
 * that one evaluation per row.
 */
export const filterFn_tableSearch = constructFilterFn<TableFeatures, QueryRowData>({
  filter(_dataValue, filterValue, row) {
    const meta = readQueryMeta(row.table)
    if (meta === null) return true
    const state = searchStateOf(meta, String(filterValue ?? ""))
    if (state.predicate === null) return true
    const original: object = row.original
    const cached = state.results.get(original)
    if (cached !== undefined) return cached
    const result = state.predicate(original)
    state.results.set(original, result)
    return result
  },
  autoRemove: isInactiveFilterValue,
})

/** Ascending comparison of two cells with `compareCellValues`; TanStack negates it for desc. */
export const sortFn_tableQuery = constructSortFn<TableFeatures, QueryRowData>({
  sort(a, b, rowA, _rowB, columnId) {
    const meta = readQueryMeta(rowA.table)
    const column = meta?.columnsById.get(columnId)
    if (meta === null || column === undefined) return 0
    return compareCellValues(cellQueryValue(a), cellQueryValue(b), column, meta.locale)
  },
})
