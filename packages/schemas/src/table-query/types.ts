/**
 * Types of the React-free table query engine (catalog.md C36, architecture.md §8.2).
 *
 * The engine is shared by the Table component (client mode) and the demo server (server
 * mode), so it imports neither React nor TanStack.
 */

/** Column value type: drives formatting, sorting and the filter language. */
export type ColumnType = "text" | "number" | "date" | "datetime" | "boolean"

/**
 * The subset of the catalog `TableColumn` (C36) the engine reads. Structural, so the server
 * can pass catalog columns as they are.
 */
export interface TableQueryColumn {
  /** Row property; a dotted key (`customer.name`) reads a nested value. */
  readonly key: string
  /** Defaults to `"text"`. */
  readonly type?: ColumnType
  /** Defaults to true. */
  readonly sortable?: boolean
  /** Defaults to true. */
  readonly filterable?: boolean
  /** Exact-match combobox filter. */
  readonly filterWidget?: "combobox"
  /** Fraction digits of a number column (default 2), used by the search formatting. */
  readonly decimalPlaces?: number
  /** A number column rendered as currency (ISO code), used by the search formatting. */
  readonly currency?: string
}

/** Sort direction. */
export type SortDirection = "asc" | "desc"

/** One sort key. */
export interface TableSort {
  readonly key: string
  readonly dir: SortDirection
}

/** The selection view of a server-mode Table (all → selected → unselected). */
export type TableSelectionView = "all" | "selected" | "unselected"

/** architecture.md §8.2: the table query; `page` is 1-based. */
export interface TableQuery {
  readonly page: number
  readonly pageSize: number
  readonly sort: readonly TableSort[]
  readonly filters: Readonly<Record<string, string>>
  readonly search: string
  /**
   * Restricts the rows to the selected (or unselected) `selectedKeys` after filters and search,
   * before sort and paging; `rowCount` counts the restricted set. Absent (or `"all"`): every row.
   */
  readonly selectionView?: TableSelectionView
  /** The selected row keys; read only when `selectionView` is "selected" or "unselected". */
  readonly selectedKeys?: readonly (string | number)[]
}

/** Result of `applyTableQuery`. */
export interface TableQueryResult<R> {
  /** Rows of the requested page. */
  readonly rows: R[]
  /** Total rows after filters, search and the selection view, before paging. */
  readonly rowCount: number
}

/** A compiled per-cell predicate. */
export type CellMatcher = (cell: unknown) => boolean
