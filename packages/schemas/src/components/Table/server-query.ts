/**
 * Server mode of the Table (catalog.md C36 T8, architecture.md §8.2): the pure query helpers and
 * the dispatch scheduler. No React, no TanStack runtime.
 *
 * The query is written to the `query` binding at once; `queryAction` follows after a delay per
 * change kind (page, page size and sort at once, column filters 500 ms, the global search
 * 300 ms; the selection view and a selection change in a view at once). A filter, search or view
 * change resets `page` to 1. The selection view travels as `selectionView` and
 * `selectedKeys`, both present only when the view is not "all".
 */

import type { JsonValue } from "@tswebui/protocol/types"
import type {
  SortDirection,
  TableQuery,
  TableSelectionView,
  TableSort,
} from "../../table-query/types"
import { readSelectionKeys, type SelectionKey } from "./selectionKeys"

/** Delay of `queryAction` after a column filter change (as the client-mode text filter). */
export const QUERY_FILTER_DELAY_MS = 500
/** Delay of `queryAction` after a global search change. */
export const QUERY_SEARCH_DELAY_MS = 300

/** What changed: drives the dispatch delay and the page reset. */
export type QueryChangeKind = "page" | "sort" | "filter" | "search" | "view" | "selection"

export function queryDelay(kind: QueryChangeKind): number {
  if (kind === "filter") return QUERY_FILTER_DELAY_MS
  if (kind === "search") return QUERY_SEARCH_DELAY_MS
  return 0
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0
}

/** The normalised query of a raw `query` value. */
export interface ReadQuery {
  /** `null` when the value is empty (undefined, null, not an object, or `{}`). */
  readonly query: TableQuery | null
  /** Something was dropped or replaced while normalising. */
  readonly invalid: boolean
}

/**
 * Reads a raw `query` value: `page` an integer ≥ 1 (else 1), `pageSize` a positive integer (else
 * `fallbackPageSize`), `sort` only `{key, dir: asc|desc}` entries, `filters` only non-empty string
 * values, `search` a string (else ""). `selectionView` "selected" or "unselected" is kept with its
 * `selectedKeys` (strings and finite numbers, duplicates dropped; missing: none); "all" drops both.
 * A missing field is filled without counting as invalid.
 */
export function readQuery(raw: unknown, fallbackPageSize: number): ReadQuery {
  if (raw == null) return { query: null, invalid: false }
  if (!isRecord(raw)) return { query: null, invalid: true }
  if (Object.keys(raw).length === 0) return { query: null, invalid: false }
  let invalid = false
  const page = isPositiveInteger(raw.page) ? raw.page : 1
  if (raw.page !== undefined && page !== raw.page) invalid = true
  const pageSize = isPositiveInteger(raw.pageSize) ? raw.pageSize : fallbackPageSize
  if (raw.pageSize !== undefined && pageSize !== raw.pageSize) invalid = true
  const sort: TableSort[] = []
  if (Array.isArray(raw.sort)) {
    for (const entry of raw.sort) {
      if (
        isRecord(entry) &&
        typeof entry.key === "string" &&
        entry.key !== "" &&
        (entry.dir === "asc" || entry.dir === "desc")
      ) {
        sort.push({ key: entry.key, dir: entry.dir })
      } else {
        invalid = true
      }
    }
  } else if (raw.sort !== undefined) {
    invalid = true
  }
  const filters: Record<string, string> = {}
  if (isRecord(raw.filters)) {
    for (const [key, value] of Object.entries(raw.filters)) {
      if (typeof value === "string") {
        if (value !== "") filters[key] = value
      } else {
        invalid = true
      }
    }
  } else if (raw.filters !== undefined) {
    invalid = true
  }
  const search = typeof raw.search === "string" ? raw.search : ""
  if (raw.search !== undefined && typeof raw.search !== "string") invalid = true
  const query: TableQuery = { page, pageSize, sort, filters, search }
  const view = raw.selectionView
  if (view === "selected" || view === "unselected") {
    const keys = readSelectionKeys(raw.selectedKeys)
    if (keys.invalid) invalid = true
    return { query: withQueryView(query, view, keys.keys), invalid }
  }
  if (view !== undefined && view !== "all") invalid = true
  return { query, invalid }
}

/**
 * `query` in the selection view `view` with the selected `keys`; "all" drops `selectionView` and
 * `selectedKeys`.
 */
export function withQueryView(
  query: TableQuery,
  view: TableSelectionView,
  keys: readonly SelectionKey[]
): TableQuery {
  const rest: TableQuery = {
    page: query.page,
    pageSize: query.pageSize,
    sort: query.sort,
    filters: query.filters,
    search: query.search,
  }
  return view === "all" ? rest : { ...rest, selectionView: view, selectedKeys: [...keys] }
}

/** The query written on mount when `query` is empty: page 1, no search. */
export function defaultQuery(input: {
  readonly pageSize: number
  readonly sort: readonly TableSort[]
  readonly filters: Readonly<Record<string, string>>
}): TableQuery {
  const filters: Record<string, string> = {}
  for (const [key, value] of Object.entries(input.filters)) {
    if (value !== "") filters[key] = value
  }
  return { page: 1, pageSize: input.pageSize, sort: [...input.sort], filters, search: "" }
}

/** `next` with `page: 1` for a filter, search or view change (architecture.md §8.2). */
export function withChange(next: TableQuery, kind: QueryChangeKind): TableQuery {
  return (kind === "filter" || kind === "search" || kind === "view") && next.page !== 1
    ? { ...next, page: 1 }
    : next
}

function rowCountOf(rowCount: number): number {
  return Number.isFinite(rowCount) && rowCount > 0 ? Math.floor(rowCount) : 0
}

/** Pages for `rowCount` rows; at least 1 (B39). */
export function serverPageCount(rowCount: number, pageSize: number): number {
  if (!isPositiveInteger(pageSize)) return 1
  return Math.max(1, Math.ceil(rowCountOf(rowCount) / pageSize))
}

/**
 * The query on the last page when its page lies past `rowCount` (architecture.md §8.2 step 7);
 * the same object when it is in range or `rowCount` is 0 (nothing known yet, or no rows).
 */
export function clampQueryPage(query: TableQuery, rowCount: number): TableQuery {
  const count = rowCountOf(rowCount)
  if (count === 0) return query
  const last = serverPageCount(count, query.pageSize)
  return query.page > last ? { ...query, page: last } : query
}

/** Plain mutable JSON of a query, for the `query` write and the action context. */
export function queryToJson(query: TableQuery): { [key: string]: JsonValue } {
  const filters: { [key: string]: JsonValue } = {}
  for (const key of Object.keys(query.filters).sort()) {
    const value = query.filters[key]
    if (value !== undefined) filters[key] = value
  }
  const json: { [key: string]: JsonValue } = {
    page: query.page,
    pageSize: query.pageSize,
    sort: query.sort.map((s) => ({ key: s.key, dir: s.dir })),
    filters,
    search: query.search,
  }
  const view = query.selectionView
  if (view === "selected" || view === "unselected") {
    json.selectionView = view
    json.selectedKeys = [...(query.selectedKeys ?? [])]
  }
  return json
}

/** Stable identity of a query (filter keys sorted); `""` for none. */
export function queryKey(query: TableQuery | null): string {
  return query === null ? "" : JSON.stringify(queryToJson(query))
}

/** A TanStack sorting entry (structural, so this module needs no TanStack import). */
export interface SortEntry {
  readonly id: string
  readonly desc: boolean
}

/** A TanStack column filter entry (structural). */
export interface FilterEntry {
  readonly id: string
  readonly value: unknown
}

export function sortingOf(query: TableQuery): SortEntry[] {
  return query.sort.map((s) => ({ id: s.key, desc: s.dir === "desc" }))
}

export function sortOf(sorting: readonly SortEntry[]): TableSort[] {
  return sorting.map((s) => ({ key: s.id, dir: (s.desc ? "desc" : "asc") as SortDirection }))
}

export function filtersOf(query: TableQuery): FilterEntry[] {
  return Object.entries(query.filters).map(([id, value]) => ({ id, value }))
}

/** Column filters as `{key: string}`; empty values are dropped (an inactive filter). */
export function filtersFrom(columnFilters: readonly FilterEntry[]): Record<string, string> {
  const out: Record<string, string> = {}
  for (const f of columnFilters) {
    const text = f.value == null ? "" : String(f.value)
    if (text !== "") out[f.id] = text
  }
  return out
}

/** One pending `queryAction` per table: a new schedule replaces the pending one. */
export interface QueryScheduler {
  /** Fires after `delayMs`; 0 fires synchronously. Cancels the pending one first. */
  schedule(delayMs: number): void
  cancel(): void
}

export function createQueryScheduler(fire: () => void): QueryScheduler {
  let timer: ReturnType<typeof setTimeout> | null = null
  const cancel = (): void => {
    if (timer !== null) clearTimeout(timer)
    timer = null
  }
  return {
    schedule(delayMs) {
      cancel()
      if (delayMs <= 0) {
        fire()
        return
      }
      timer = setTimeout(() => {
        timer = null
        fire()
      }, delayMs)
    },
    cancel,
  }
}
