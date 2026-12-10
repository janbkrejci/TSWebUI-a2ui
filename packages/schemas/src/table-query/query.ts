/**
 * `applyTableQuery` (architecture.md §8.2): column filters, global search, the selection view,
 * sort and a 1-based page over in-memory rows. Used by the Table in client mode and by the demo server.
 */

import { compileAccessor } from "./accessor"
import type { CellZoneOptions } from "./dates"
import { compileColumnFilter } from "./filters"
import { paginateRows } from "./paginate"
import { compileSearch } from "./search"
import { sortRows } from "./sort"
import type {
  CellMatcher,
  TableQuery,
  TableQueryColumn,
  TableQueryResult,
  TableSelectionView,
} from "./types"

/**
 * Keeps the rows passing every active column filter and the global search. Filter keys
 * without a column, or of a non-filterable column, are ignored. Returns a new array.
 */
export function filterRows<R>(
  rows: readonly R[],
  columns: readonly TableQueryColumn[],
  filters: Readonly<Record<string, string>>,
  search: string,
  locale: string,
  options: CellZoneOptions = {}
): R[] {
  const compiled: { read: (row: unknown) => unknown; match: CellMatcher }[] = []
  for (const column of columns) {
    if (column.filterable === false || !Object.hasOwn(filters, column.key)) continue
    const match = compileColumnFilter(column, filters[column.key], locale, options)
    if (match) compiled.push({ read: compileAccessor(column.key), match })
  }
  const searchMatch = compileSearch(columns, search, locale, options)
  if (compiled.length === 0 && !searchMatch) return rows.slice()
  return rows.filter((row) => {
    for (const { read, match } of compiled) {
      if (!match(read(row))) return false
    }
    return searchMatch ? searchMatch(row) : true
  })
}

function rowKeyText(value: unknown): string | undefined {
  if (typeof value === "string") return value === "" ? undefined : value
  if (typeof value === "number" && Number.isFinite(value)) return String(value)
  return undefined
}

/**
 * Keeps the rows of a selection view: "selected" the rows whose `rowKey` value has
 * the string form of one of `keys` (`"2"` matches the key 2), "unselected" the others. A row
 * without a key (missing, null, "" or not a string or finite number) is never selected. `"all"`,
 * an absent or an unknown view returns `rows` itself (no copy).
 */
export function selectionViewRows<R>(
  rows: readonly R[],
  view: TableSelectionView | undefined,
  keys: readonly (string | number)[] | undefined,
  rowKey: string
): readonly R[] {
  if (view !== "selected" && view !== "unselected") return rows
  const selected = new Set((Array.isArray(keys) ? keys : []).map((key) => String(key)))
  const read = compileAccessor(rowKey)
  const want = view === "selected"
  return rows.filter((row) => {
    const text = rowKeyText(read(row))
    return (text !== undefined && selected.has(text)) === want
  })
}

/** Options of `applyTableQuery`. */
export interface ApplyTableQueryOptions extends CellZoneOptions {
  /** The row key field the selection view matches `selectedKeys` against (default "id"). */
  readonly rowKey?: string
}

/**
 * Applies `query` to `rows`: filters and search, then the selection view, then sort, then the
 * 1-based page. `rowCount` is the number of rows before paging. `rows` is never mutated; a
 * partial query (JSON from a client) is tolerated.
 */
export function applyTableQuery<R>(
  rows: readonly R[],
  columns: readonly TableQueryColumn[],
  query: TableQuery,
  locale: string,
  options: ApplyTableQueryOptions = {}
): TableQueryResult<R> {
  const filtered = filterRows(rows, columns, query.filters ?? {}, query.search ?? "", locale, {
    timeZone: options.timeZone,
  })
  const viewed = selectionViewRows(
    filtered,
    query.selectionView,
    query.selectedKeys,
    options.rowKey ?? "id"
  )
  const sorted = sortRows(viewed, columns, query.sort ?? [], locale)
  return { rows: paginateRows(sorted, query.page, query.pageSize), rowCount: viewed.length }
}
