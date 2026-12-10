/**
 * Table (catalog.md C36) on TanStack Table v9 (D25), ported from TSWebUI `ts-table/`
 * (origin/main).
 *
 * T1: core render, typed and locale-formatted cells, `rowKey` row ids with an index fallback,
 * column widths, the empty state and the `loading` overlay.
 * T2: header sorting (asc → desc → none, locale collation), the filter row (debounced text,
 * boolean Select, combobox of distinct values), the global search, `predefinedFilters` with their
 * touched state and `defaultSorting`. Matching and ordering come from `table-query`, registered as
 * the `sortFns` and `filterFns` feature slots (`query-fns.ts`).
 *
 * T3: the pagination bar (`paginated`, `pageSize`, `pageSizeOptions`, at least "1 of 1", B39; not
 * drawn while the table has no rows, none at all or none matching; a single `pageSizeOptions` value is a fixed page size without the rows-per-page selector, G5), the
 * checkbox selection column (header selects the current page, indeterminate when some but not all
 * page rows are selected), the two-way `selection` key array and the selection view mode
 * (all → selected → unselected) applied before pagination (B40, `selection.ts`).
 *
 * T4: `rowAction` on a row click (Enter on the focused row) and on a clickable cell, fired in the
 * row item scope (architecture.md C2) with `{rowKey, row, column?}`; `clickableColumns` with the
 * column `clickable` flag, where a cell of a `clickFilterColumns` column sets that column's filter
 * instead; the actions column with the per-row ⋮ menu (`rowMenuAction`, `{actionId, rowKey, row}`)
 * and, while rows are selected, the bulk menu (`bulkAction`, `{actionId, rowKeys, rows}`; in the
 * toolbar's selection bar with the count and "Clear selection"); an item with a `confirmation` opens one dialog per
 * Table first and dispatches on confirm with the payload captured when it was chosen
 * (`menu-confirmation.tsx`); the create button (`createAction`, `createLabel`).
 * G7: `rowActions`, icon buttons in a trailing column pinned to the right, each firing its own
 * action in the row item scope with `{key, row}` and never `rowAction` (`row-icon-actions.tsx`).
 *
 * T5: the column selector in the toolbar (`showColumnSelector`; search, visibility,
 * `unhideableColumns`, `unshowable`, filter indicator, "Clear all filters" keeping the untouched
 * predefined filters, `column-selector.tsx`), column resizing (`resizable`; TanStack `onChange`
 * mode, 8 px handle, double click resets, minimum width estimate) and moving columns with the
 * header arrows (`reorderable`; the leading select and actions columns stay fixed,
 * `column-layout.ts`).
 *
 * T6: `pinnedColumnCount` freezes the first N visible data columns by position (the leading select
 * and actions columns ride along) with `position: sticky` and offsets accumulated from the rendered
 * widths (`column-layout.ts`, no TanStack pinning); frozen cells get an opaque `bg-surface` backing
 * with the row tint as an overlay and `border-r` on the last one. `stickyHeader` keeps both header
 * rows in place; the filter row's `top` is the label row height measured by a ResizeObserver. The
 * table uses separated borders (`border-separate border-spacing-0`, TS fix #65: with collapsed
 * borders Blink leaves the seam between the sticky rows unpainted). `maxHeight` caps the inner
 * scroll container.
 *
 * T7: a column `cell` template (a ComponentId) is rendered in the row item scope, so relative paths
 * read the row; it replaces the built-in formatting, the copy buttons and the link of its column
 * (as TS `renderCell`). It goes through the v9 column def `cell` and `flexRender`; the other cells
 * stay on the direct fast path (R5). `canBeCopied` adds a copy button shown on row hover and focus,
 * `copyOnly` shows only the button, never the value (`copy-button.tsx`, B42).
 *
 * T8: `mode: "server"` (D5, architecture.md §8.2): `rows` hold one page, already sorted and
 * filtered; TanStack runs with `manualPagination`, `manualSorting`, `manualFiltering` and
 * `rowCount`, so the slot row models are bypassed and nothing is sorted, filtered or paged locally.
 * The sorting, filter, search and pagination slices come from the two-way `query` binding
 * (`use-server-query.ts`): every change is written to `query` at once and `queryAction` follows
 * with `{query}` in its context and a per-table `coalesceKey` (page, page size and sort at once,
 * column filters after 500 ms, the search after 300 ms; a filter or search change resets `page`
 * to 1, `server-query.ts`). The page count comes from `rowCount`, a page past it is clamped to the
 * last one (unless `rowCountCapped` says `rowCount` is only a lower bound: then the pager shows
 * "n+", Next stays enabled past the counted pages, Last is disabled and nothing is clamped), an empty `query` on mount gets the defaults (`pageSize`, `defaultSorting`,
 * `predefinedFilters`) and fires `queryAction` once. A header click cycles asc → desc → none as in
 * the client mode (none writes `sort: []`). A fixed page size (one `pageSizeOptions` value) is
 * always the query's `pageSize`; a query with another size is corrected and written on mount. While it is pending the old rows stay and the
 * app's busy overlay shows the wait; the table's own overlay follows only `loading`. Selection keys persist across pages; the
 * header checkbox acts on the current page. The selection view toggle shows once any
 * key is selected: it writes `selectionView` and every selected key (`selectedKeys`) to `query`
 * (page 1, `queryAction` at once), a selection change in a view re-sends the keys, and an empty
 * selection goes back to all rows; the agent restricts the rows, the client never filters a page.
 * A combobox filter offers the column's `filterOptions` instead of local values.
 *
 * `toolbar` names a component drawn in place of the own toolbar row, inside
 * `TableToolbarContext` (`toolbar-context.ts`): the search input, the controls (Columns, the
 * filter row toggle, create) and, while rows are selected for the bulk menu, the selection bar
 * (`{n} selected`, the bulk menu, Clear selection), which a Toolbar shows instead of its content;
 * the own toolbar shows it the same way. `filterRowToggle` and the two-way `showFilterRow` hide the
 * filter row (hiding clears the column filters; `filterRowAction` gets `visible`). A datetime column
 * with `showSeconds: false` shows no seconds (`cells.tsx`).
 */

import {
  type Column,
  type ColumnDef,
  type ColumnFiltersState,
  type ColumnOrderState,
  type ColumnSizingState,
  type ColumnVisibilityState,
  columnFacetingFeature,
  columnFilteringFeature,
  columnOrderingFeature,
  columnResizingFeature,
  type columnResizingState,
  columnSizingFeature,
  columnVisibilityFeature,
  createColumnHelper,
  createFacetedRowModel,
  createFacetedUniqueValues,
  createFilteredRowModel,
  createPaginatedRowModel,
  createSortedRowModel,
  flexRender,
  functionalUpdate,
  globalFilteringFeature,
  type PaginationState,
  type Row,
  type RowSelectionState,
  rowPaginationFeature,
  rowSelectionFeature,
  rowSortingFeature,
  type SortingState,
  tableFeatures,
  type Updater,
  useTable,
} from "@tanstack/react-table"
import type { Action, JsonValue } from "@tswebui/protocol/types"
import { resolveDataPath } from "@tswebui/renderer/core/resolve"
import type { WidgetProps } from "@tswebui/renderer/react"
import {
  COLUMN_ALIGNS,
  COLUMN_TYPES,
  type ColumnAlign,
  type ColumnType,
  QUERY_COLUMN_TYPES,
} from "@tswebui/schemas/components/Table/constants"
import type { TableDef } from "@tswebui/schemas/components/Table/schema"
import {
  readSelectionKeys,
  type SelectionKey,
} from "@tswebui/schemas/components/Table/selectionKeys"
import {
  defaultQuery,
  filtersFrom,
  filtersOf,
  type QueryChangeKind,
  queryKey,
  serverPageCount,
  sortingOf,
  sortOf,
  withQueryView,
} from "@tswebui/schemas/components/Table/server-query"
import { getCollator } from "@tswebui/schemas/runtime/format"
import { TONES, type ToneT } from "@tswebui/schemas/schema/constants"
import { compileAccessor } from "@tswebui/schemas/table-query/accessor"
import type { TableQueryColumn } from "@tswebui/schemas/table-query/types"
import {
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { cn } from "../../lib/cn"
import { renderIcon } from "../../runtime/icons"
import { useLocale } from "../../runtime/locale"
import { useT } from "../../runtime/strings"
import { useTimeZone } from "../../runtime/timeZone"
import { Button } from "../../ui/button"
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from "../../ui/table"
import {
  ALIGN_TEXT,
  type CellFormat,
  columnWidthPx,
  formatCellText,
  JUSTIFY,
  renderCellContent,
} from "./cells"
import {
  ACTIONS_COLUMN_ID,
  FIXED_COLUMN_IDS,
  layoutKeys,
  layoutOrder,
  layoutVisibility,
  minColumnWidthPx,
  moveColumn,
  orderedIds,
  type PinnedCell,
  pinnedOffsets,
  ROW_ACTIONS_COLUMN_ID,
  readColumnLayout,
  SELECT_COLUMN_ID,
} from "./column-layout"
import { ColumnSelector, type SelectorColumn } from "./column-selector"
import { CopyButton } from "./copy-button"
import {
  BooleanFilter,
  ComboboxFilter,
  DebouncedFilterInput,
  TableSearchInput,
} from "./filter-controls"
import {
  clearAllFilters,
  hasClearableFilters,
  initialFilters,
  markTouched,
  predefinedFrom,
} from "./filter-state"
import { MenuConfirmation } from "./menu-confirmation"
import { BulkMenu, RowMenu } from "./menus"
import { TablePagination } from "./pagination"
import {
  filterFn_tableQuery,
  filterFn_tableSearch,
  sortFn_tableQuery,
  type TableQueryMeta,
} from "./query-fns"
import {
  clickFilterUpdate,
  itemScope,
  menuItemsOf,
  type ResolvedMenuItem,
  rowActionItemsOf,
  rowsPathOf,
  selectedRowsOf,
} from "./row-actions"
import { RowIconActions } from "./row-icon-actions"
import { computeRowIds } from "./rowIds"
import {
  mergeSelection,
  nextSelectionViewMode,
  type SelectionViewMode,
  selectionViewTitleKey,
  toRowSelection,
  withSelectionView,
} from "./selection"
import { TableToolbarContext, type TableToolbarValue } from "./toolbar-context"
import { useServerQuery } from "./use-server-query"

/**
 * Registered table features and row-model slots (module level, stable, D25). Column filtering is
 * registered before global filtering and faceting, which build on it. The selection view mode
 * wraps the sorted model, so it runs after filtering and sorting and before pagination (B40).
 */
const features = tableFeatures({
  rowSortingFeature,
  columnFilteringFeature,
  globalFilteringFeature,
  columnFacetingFeature,
  columnVisibilityFeature,
  columnOrderingFeature,
  // Sizing before resizing, which builds on it.
  columnSizingFeature,
  columnResizingFeature,
  rowPaginationFeature,
  rowSelectionFeature,
  sortedRowModel: withSelectionView(createSortedRowModel()),
  filteredRowModel: createFilteredRowModel(),
  facetedRowModel: createFacetedRowModel(),
  facetedUniqueValues: createFacetedUniqueValues(),
  paginatedRowModel: createPaginatedRowModel(),
  sortFns: { tableQuery: sortFn_tableQuery },
  filterFns: { tableQuery: filterFn_tableQuery, tableSearch: filterFn_tableSearch },
  tableMeta: {} as TableQueryMeta,
})

type TableRowData = Record<string, unknown>
type Features = typeof features
type TableColumn = Column<Features, TableRowData, unknown>

const helper = createColumnHelper<Features, TableRowData>()

const EMPTY_ROWS: readonly TableRowData[] = []
const EMPTY_INDICES: readonly number[] = []

const SELECT_WIDTH = 40
const ACTIONS_WIDTH = 40
/** Width of the row actions column: 32 px `icon-sm` buttons, a 4 px gap, 8 px padding a side. */
const rowActionsWidth = (count: number): number => count * 32 + (count - 1) * 4 + 16
/** No resize in progress (TanStack's default resizing state, which 9.3.1 does not export). */
const IDLE_RESIZING: columnResizingState = {
  startOffset: null,
  startSize: null,
  deltaOffset: null,
  deltaPercentage: null,
  isResizingColumn: false,
  columnSizingStart: [],
}
/** Page size used when `paginated` is false (as TS): every row on one page. */
const NO_PAGING_SIZE = 999999
const DEFAULT_PAGE_SIZE = 10
const DEFAULT_PAGE_SIZES: readonly number[] = [5, 10, 20, 50, 100]

/** A column after validation, with every option the renderer reads. */
interface ResolvedColumn extends CellFormat {
  readonly key: string
  readonly title: string
  readonly align: ColumnAlign
  readonly widthPx: number
  /**
   * `grow` (RD16): the column takes the free width, `widthPx` is its minimum. Only the first
   * growing column keeps it.
   */
  readonly grow: boolean
  /** Initial visibility (`visible`); the user changes it in the column selector. */
  readonly visible: boolean
  /** Never shown and dimmed in the selector (its data still feeds the search). */
  readonly unshowable: boolean
  readonly sortable: boolean
  readonly filterable: boolean
  readonly filterWidget: "combobox" | undefined
  /** Values of the combobox filter in server mode (`filterOptions`, T8). */
  readonly filterOptions: readonly string[] | undefined
  /** Column `clickable` flag; live only with the table's `clickableColumns`. */
  readonly clickable: boolean
  /** A copy button after the value, shown on row hover (T7). */
  readonly canBeCopied: boolean
  /** Only an always visible copy button; the value is never shown (T7). */
  readonly copyOnly: boolean
  /** ComponentId of the cell template (`cell`, T7). */
  readonly cellTemplate: string | undefined
}

/**
 * Body row and cell classes of `ui/table.tsx` (TableRow, TableCell), written out so the 1000s of
 * body cells skip the per-render `cn` merge of the primitives (R5).
 */
const ROW_CLASSES =
  "group/row hover:bg-muted/50 data-[state=selected]:bg-muted border-b transition-colors"
const CLICKABLE_ROW_CLASSES = `${ROW_CLASSES} cursor-pointer focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-ring/50`
const CELL_CLASSES =
  "h-10 px-2 py-1 align-middle whitespace-nowrap [&:has([role=checkbox])]:pr-0 *:[[role=checkbox]]:translate-y-0.5"
const SELECT_CELL_CLASSES = `${CELL_CLASSES} w-10 px-0 text-center`
const SELECT_CELL_STYLE = { width: `${SELECT_WIDTH}px` }
const ACTIONS_CELL_STYLE = { width: `${ACTIONS_WIDTH}px` }
const CELL_LINK_CLASSES =
  "max-w-full cursor-pointer truncate rounded-sm text-left font-label text-primary hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
const CHECKBOX_CLASSES = "size-4 cursor-pointer align-middle accent-primary"

/** Row tints painted over the opaque backing of frozen and sticky cells (T6, tokens only). */
const LABEL_TINT = "bg-muted/50"
const FILTER_TINT = "bg-muted/30"
const BODY_TINT =
  "transition-colors group-hover/row:bg-muted/50 group-data-[state=selected]/row:bg-muted"

/**
 * The tint overlay of a cell with an opaque backing: the cell paints `bg-surface`, this span the row
 * colour on top of it (a sticky cell is the containing block, its z-index the stacking context).
 */
function TintOverlay({ tint }: { readonly tint: string }): ReactNode {
  return (
    <span aria-hidden="true" className={cn("pointer-events-none absolute inset-0 -z-10", tint)} />
  )
}

interface PinnedCellProps {
  readonly className: string
  readonly style: CSSProperties
  readonly "data-pinned": "true"
  readonly "data-pinned-last"?: "true"
}

/** Sticky placement of a frozen cell (T6); `null` for a cell that is not frozen. */
function pinnedProps(p: PinnedCell | undefined, zIndex: number): PinnedCellProps | null {
  if (p === undefined) return null
  return {
    className: p.last ? "bg-surface border-r" : "bg-surface",
    style: { position: "sticky", left: `${p.left}px`, zIndex },
    "data-pinned": "true",
    ...(p.last ? { "data-pinned-last": "true" as const } : {}),
  }
}

interface RightPinnedCellProps {
  readonly className: string
  readonly style: CSSProperties
  readonly "data-pinned-right": "true"
}

/** Sticky placement of the trailing row actions column (G7), pinned to the right edge. */
function rightPinnedProps(zIndex: number, width: number): RightPinnedCellProps {
  return {
    className: "bg-surface border-l",
    style: { position: "sticky", right: 0, zIndex, width: `${width}px` },
    "data-pinned-right": "true",
  }
}

/** Props of a header cell of the row actions column (label or filter row), sticky at `top`. */
function rightHeaderCellProps(
  sticky: boolean,
  top: number,
  width: number,
  className: string
): RightPinnedCellProps {
  const pin = rightPinnedProps(sticky ? 30 : 20, width)
  return {
    ...pin,
    className: cn(className, pin.className),
    style: { ...pin.style, ...(sticky ? { top: `${top}px` } : {}) },
  }
}

/** Props of a header cell (label or filter row): frozen and/or sticky at `top`. */
function headerCellProps(
  p: PinnedCell | undefined,
  sticky: boolean,
  top: number,
  className: string,
  style: CSSProperties
): { className: string; style: CSSProperties; backed: boolean } & Partial<PinnedCellProps> {
  const pin = pinnedProps(p, sticky ? 30 : 20)
  if (pin === null && !sticky) return { className, style, backed: false }
  return {
    ...(pin ?? {}),
    className: cn(className, pin?.className ?? "bg-surface"),
    style: {
      ...style,
      ...(pin?.style ?? {}),
      ...(sticky ? { position: "sticky", top: `${top}px` } : {}),
      ...(pin === null ? { zIndex: 20 } : {}),
    },
    backed: true,
  }
}

/** Controls a cell template may hold; a click on one is theirs, not the row's. */
const INTERACTIVE_SELECTOR =
  "button, a[href], input, select, textarea, [role=button], [role=checkbox], [role=switch], [role=combobox], [role=menuitem], [role=link]"

/**
 * Stops a click on a control inside a template cell from reaching the row (`rowAction`): A2UI
 * authors cannot stop propagation themselves as TS `renderCell` code could. A click on plain
 * template content still fires the row action.
 */
function stopIfInteractive(e: MouseEvent<HTMLElement>): void {
  const target = e.target
  if (!(target instanceof Element)) return
  const control = target.closest(INTERACTIVE_SELECTOR)
  if (control !== null && e.currentTarget.contains(control)) e.stopPropagation()
}

const warned = new Set<string>()

function warnOnce(id: string, message: string): void {
  if (warned.has(id)) return
  warned.add(id)
  console.warn(message)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function pick<T extends string>(value: unknown, values: readonly T[], fallback: T): T {
  return typeof value === "string" && (values as readonly string[]).includes(value)
    ? (value as T)
    : fallback
}

function labelOf(value: unknown): string | null {
  if (!isRecord(value)) return null
  const text = value.label
  return typeof text === "string" && text !== "" ? text : null
}

/** The `toneMap` entries whose tone is valid; a non-object is no map. */
function resolveToneMap(value: unknown): Record<string, ToneT> | undefined {
  if (!isRecord(value)) return undefined
  const out: Record<string, ToneT> = {}
  for (const [key, tone] of Object.entries(value)) {
    if (typeof tone === "string" && (TONES as readonly string[]).includes(tone)) {
      out[key] = tone as ToneT
    }
  }
  return out
}

/**
 * Every valid column, hidden ones included: their data feeds the search and the filters. The
 * initial visibility seeds the `columnVisibility` state; the column selector changes it (T5).
 */
function resolveColumns(columns: unknown, where: string): ResolvedColumn[] {
  if (!Array.isArray(columns)) {
    if (columns !== undefined) {
      warnOnce(`${where}:columns`, `[${where}] columns is not an array, ignored`)
    }
    return []
  }
  const out: ResolvedColumn[] = []
  const seen = new Set<string>()
  let growing = false
  columns.forEach((col: unknown, index) => {
    if (
      !isRecord(col) ||
      typeof col.key !== "string" ||
      col.key === "" ||
      col.key === SELECT_COLUMN_ID ||
      col.key === ACTIONS_COLUMN_ID ||
      col.key === ROW_ACTIONS_COLUMN_ID ||
      seen.has(col.key)
    ) {
      warnOnce(`${where}:columns.${index}`, `[${where}] invalid column at ${index}, ignored`)
      return
    }
    seen.add(col.key)
    const cell = col.cell
    const cellTemplate = typeof cell === "string" && cell !== "" ? cell : undefined
    if (cell !== undefined && cellTemplate === undefined) {
      warnOnce(
        `${where}:columns.${col.key}.cell`,
        `[${where}] column "${col.key}" cell is not a component id, ignored`
      )
    }
    const grow = col.grow === true && !growing
    if (grow) growing = true
    out.push({
      key: col.key,
      title: typeof col.title === "string" ? col.title : col.key,
      type: pick<ColumnType>(col.type, COLUMN_TYPES, "text"),
      align: pick<ColumnAlign>(col.align, COLUMN_ALIGNS, "left"),
      widthPx: columnWidthPx(col.width, `${where}:columns.${col.key}.width`),
      grow,
      decimalPlaces: typeof col.decimalPlaces === "number" ? col.decimalPlaces : undefined,
      currency: typeof col.currency === "string" ? col.currency : undefined,
      toneMap: resolveToneMap(col.toneMap),
      defaultTone:
        typeof col.defaultTone === "string" &&
        (TONES as readonly string[]).includes(col.defaultTone)
          ? (col.defaultTone as ToneT)
          : undefined,
      visible: col.visible !== false,
      unshowable: col.unshowable === true,
      // An avatar value may be an image URL, whose order means nothing (C36, G8).
      sortable: col.sortable !== false && col.type !== "avatar",
      filterable: col.filterable !== false,
      filterWidget: col.filterWidget === "combobox" ? "combobox" : undefined,
      filterOptions: Array.isArray(col.filterOptions)
        ? col.filterOptions.filter((v: unknown): v is string => typeof v === "string")
        : undefined,
      clickable: col.clickable === true,
      showSeconds: col.showSeconds !== false,
      canBeCopied: col.canBeCopied === true,
      copyOnly: col.copyOnly === true,
      cellTemplate,
    })
  })
  return out
}

interface ResolvedRows {
  readonly rows: readonly TableRowData[]
  /** Original index in the bound array of each kept row. */
  readonly indices: readonly number[]
}

function resolveRows(rows: unknown, where: string): ResolvedRows {
  if (!Array.isArray(rows)) {
    if (rows !== undefined) warnOnce(`${where}:rows`, `[${where}] rows is not an array, ignored`)
    return { rows: EMPTY_ROWS, indices: EMPTY_INDICES }
  }
  const kept: TableRowData[] = []
  const indices: number[] = []
  rows.forEach((row: unknown, index) => {
    if (isRecord(row)) {
      kept.push(row)
      indices.push(index)
    }
  })
  if (kept.length !== rows.length) {
    warnOnce(`${where}:rows.items`, `[${where}] rows that are not objects are ignored`)
  }
  return { rows: kept, indices }
}

/** Column types whose cell is text that `truncate` may cut, so the cell carries it as a tooltip. */
const TOOLTIP_TYPES: ReadonlySet<ColumnType> = new Set<ColumnType>([
  "text",
  "code",
  "badge",
  "number",
  "date",
  "datetime",
])

/**
 * RD16: the `title` of a body cell, its shown text, so a truncated cell can be read on hover.
 * None for an empty value, a template or copy-only cell and the non-text types (R5: one string
 * per cell, no component).
 */
function cellTooltip(
  col: ResolvedColumn | undefined,
  value: unknown,
  locale: string,
  timeZone: string
): string | undefined {
  if (
    col === undefined ||
    col.cellTemplate !== undefined ||
    col.copyOnly ||
    !TOOLTIP_TYPES.has(col.type ?? "text")
  ) {
    return undefined
  }
  if (value == null) return undefined
  const text = formatCellText(value, col, locale, timeZone)
  return text === "" ? undefined : text
}

function toQueryColumn(col: ResolvedColumn): TableQueryColumn {
  return {
    key: col.key,
    type: QUERY_COLUMN_TYPES[col.type ?? "text"],
    sortable: col.sortable,
    filterable: col.filterable,
    ...(col.filterWidget === undefined ? {} : { filterWidget: col.filterWidget }),
    ...(col.decimalPlaces === undefined ? {} : { decimalPlaces: col.decimalPlaces }),
    ...(col.currency === undefined ? {} : { currency: col.currency }),
  }
}

/** `defaultSorting` as TanStack sorting state (entries not checked against the columns yet). */
function initialSorting(value: unknown): SortingState {
  if (!Array.isArray(value)) return []
  const out: SortingState = []
  for (const entry of value) {
    if (isRecord(entry) && typeof entry.key === "string" && entry.key !== "") {
      out.push({ id: entry.key, desc: entry.dir === "desc" })
    }
  }
  return out
}

/** `predefinedFilters` as `{key: string}` (entries not checked against the columns yet). */
function predefinedStrings(value: unknown): Record<string, string> {
  if (!isRecord(value)) return {}
  const out: Record<string, string> = {}
  for (const [key, v] of Object.entries(value)) {
    if (v != null) out[key] = String(v)
  }
  return out
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0
}

/** Valid `pageSizeOptions`, deduplicated and ascending; the default list when none is valid. */
function pageSizesOf(value: unknown): readonly number[] {
  if (!Array.isArray(value)) return DEFAULT_PAGE_SIZES
  const sizes = [...new Set(value.filter(isPositiveInteger))].sort((a, b) => a - b)
  return sizes.length > 0 ? sizes : DEFAULT_PAGE_SIZES
}

function filterText(value: unknown): string {
  return value == null ? "" : String(value)
}

/** Sorted distinct non-blank values of a combobox column (faceted by the other filters). */
function comboboxOptions(column: TableColumn, locale: string): string[] {
  const values = new Set<string>()
  for (const key of column.getFacetedUniqueValues().keys()) {
    if (key == null) continue
    const text = String(key)
    if (text.trim() !== "") values.add(text)
  }
  return [...values].sort(getCollator(locale).compare)
}

interface SortHeaderProps {
  readonly col: ResolvedColumn
  readonly column: TableColumn
}

/** Header label; a sort button cycling asc → desc → none when the column can sort. */
function SortHeader({ col, column }: SortHeaderProps): ReactNode {
  if (!column.getCanSort()) return <span className="block truncate">{col.title}</span>
  const sorted = column.getIsSorted()
  const right = col.align === "right"
  const icon = renderIcon(sorted === "asc" ? "arrowUp" : sorted === "desc" ? "arrowDown" : "sort", {
    size: 16,
    className: cn(
      "shrink-0",
      sorted === false && "opacity-0 transition-opacity group-hover/header:opacity-50"
    ),
  })
  return (
    <button
      type="button"
      data-slot="table-sort"
      className={cn(
        "inline-flex h-8 max-w-full cursor-pointer items-center gap-1 rounded-sm font-label",
        "focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
      )}
      onClick={() => {
        if (sorted === "asc") column.toggleSorting(true, false)
        else if (sorted === "desc") column.clearSorting()
        else column.toggleSorting(false, false)
      }}
    >
      {right && icon}
      <span className="truncate">{col.title}</span>
      {!right && icon}
    </button>
  )
}

/** The column's `filterOptions`, sorted (server mode: no local values to offer). */
function serverOptions(col: ResolvedColumn, locale: string): string[] {
  return [...new Set(col.filterOptions ?? [])]
    .filter((v) => v.trim() !== "")
    .sort(getCollator(locale).compare)
}

interface FilterCellProps {
  readonly col: ResolvedColumn
  readonly column: TableColumn
  readonly locale: string
  /** Server mode: `filterOptions` for the combobox, no own debounce of the text input. */
  readonly server: boolean
}

function FilterCell({ col, column, locale, server }: FilterCellProps): ReactNode {
  if (!column.getCanFilter()) return null
  const value = filterText(column.getFilterValue())
  const onChange = (next: string): void => column.setFilterValue(next)
  if (col.filterWidget === "combobox") {
    return (
      <ComboboxFilter
        label={col.title}
        value={value}
        onChange={onChange}
        getOptions={() => (server ? serverOptions(col, locale) : comboboxOptions(column, locale))}
      />
    )
  }
  if (col.type === "boolean") {
    return <BooleanFilter label={col.title} value={value} onChange={onChange} />
  }
  // In server mode the 500 ms live in the query scheduler, so the input reports every keystroke.
  return (
    <DebouncedFilterInput
      label={col.title}
      value={value}
      onChange={onChange}
      {...(server ? { debounceMs: 0 } : {})}
    />
  )
}

interface HeaderCheckboxProps {
  readonly label: string
  readonly checked: boolean
  readonly indeterminate: boolean
  readonly onChange: (checked: boolean) => void
}

/** Native checkbox (as TS) with the `indeterminate` DOM property kept in sync. */
function HeaderCheckbox({
  label,
  checked,
  indeterminate,
  onChange,
}: HeaderCheckboxProps): ReactNode {
  return (
    <input
      type="checkbox"
      data-slot="table-select-all"
      className={CHECKBOX_CLASSES}
      aria-label={label}
      checked={checked}
      ref={(el) => {
        if (el !== null) el.indeterminate = indeterminate
      }}
      onChange={(e) => onChange(e.target.checked)}
    />
  )
}

interface SelectionViewToggleProps {
  readonly mode: SelectionViewMode
  readonly onToggle: () => void
}

/** Cycles the selection view mode; the funnel icon carries a check or a cross badge. */
function SelectionViewToggle({ mode, onToggle }: SelectionViewToggleProps): ReactNode {
  const t = useT()
  return (
    <button
      type="button"
      data-slot="table-selection-view"
      data-mode={mode}
      aria-label={t("table.toggleSelectionView")}
      title={t(selectionViewTitleKey(mode))}
      className={cn(
        "relative inline-flex shrink-0 cursor-pointer items-center justify-center rounded-sm p-0.5 hover:bg-accent",
        "focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
      )}
      onClick={onToggle}
    >
      {renderIcon("filter", {
        size: 14,
        className: mode === "all" ? "text-muted-foreground" : "text-primary",
      })}
      {mode === "selected" &&
        renderIcon("check", { size: 8, className: "absolute -right-0.5 -bottom-0.5 text-primary" })}
      {mode === "unselected" &&
        renderIcon("close", {
          size: 8,
          className: "absolute -right-0.5 -bottom-0.5 text-destructive",
        })}
    </button>
  )
}

interface MoveButtonProps {
  readonly direction: "left" | "right"
  /** First (left) or last (right) visible data column: the button is disabled and invisible. */
  readonly edge: boolean
  readonly onMove: () => void
}

/**
 * Header arrow moving a column (TS `ts-table-view.tsx`). Shown on header hover and, unlike TS, on
 * keyboard focus too.
 */
function MoveButton({ direction, edge, onMove }: MoveButtonProps): ReactNode {
  const t = useT()
  const left = direction === "left"
  return (
    <button
      type="button"
      data-slot={left ? "table-move-left" : "table-move-right"}
      aria-label={t(left ? "table.moveLeft" : "table.moveRight")}
      disabled={edge}
      className={cn(
        "shrink-0 cursor-pointer rounded-sm p-0.5 opacity-0 transition-opacity hover:bg-accent group-hover/header:opacity-100",
        "focus-visible:opacity-100 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
        edge && "invisible"
      )}
      onClick={onMove}
    >
      {renderIcon(left ? "chevronLeft" : "chevronRight", { size: 12 })}
    </button>
  )
}

interface ResizeHandleProps {
  readonly column: TableColumn
  readonly onStart: (event: unknown) => void
}

/**
 * The 8 px drag handle on the right header edge (TS `ts-table-view.tsx`); a double click resets
 * the width. A pointer-only affordance, as in TS: it is hidden from assistive technology.
 */
function ResizeHandle({ column, onStart }: ResizeHandleProps): ReactNode {
  const resizing = column.getIsResizing()
  return (
    <div
      data-slot="table-resize-handle"
      data-resizing={resizing || undefined}
      aria-hidden="true"
      onMouseDown={onStart}
      onTouchStart={onStart}
      onDoubleClick={() => column.resetSize()}
      className={cn(
        // Inside the th: each sticky th is its own stacking context, so an overhang would lie under
        // the next header cell and a drag starting there would do nothing (stickyHeader).
        "absolute top-0 right-0 z-10 h-full w-2 cursor-col-resize touch-none select-none",
        "after:absolute after:top-1 after:right-0 after:bottom-1 after:w-px after:bg-border",
        "hover:after:w-0.5 hover:after:bg-primary/50",
        resizing && "after:w-0.5 after:bg-primary"
      )}
    />
  )
}

export function Table({ def, props, api }: WidgetProps<TableDef>): ReactNode {
  const where = `${def.component}#${def.id}`
  const locale = useLocale()
  const timeZone = useTimeZone()
  const t = useT()
  const titleId = useId()

  const rowKey = typeof props.rowKey === "string" && props.rowKey !== "" ? props.rowKey : "id"
  const rawColumns: unknown = props.columns
  const rawRows: unknown = props.rows
  const tableSortable = props.sortable !== false
  const filterable = props.filterable !== false
  // The filter row toggle and the two-way `showFilterRow`. Unbound, the row shows
  // whenever filterable (today's behaviour), or, with the toggle, starts hidden; bound, it follows
  // the bound boolean (a missing value is hidden).
  const filterRowToggle = filterable && props.filterRowToggle === true
  const rowBound = api.isBound("showFilterRow")
  const rawShowFilterRow: unknown = props.showFilterRow
  const [localFilterRow, setLocalFilterRow] = useState(!filterRowToggle)
  const showFilterRow = filterable && (rowBound ? rawShowFilterRow === true : localFilterRow)
  const showSearch = props.showSearch !== false
  const selectable = props.selectable !== false
  const paginated = props.paginated !== false
  // T8: server mode; any other `mode` is client mode.
  const server = props.mode === "server"
  const rawRowCount: unknown = props.rowCount
  const rowCount =
    typeof rawRowCount === "number" && Number.isFinite(rawRowCount) && rawRowCount >= 0
      ? Math.floor(rawRowCount)
      : 0
  const rowCountCapped = server && props.rowCountCapped === true
  // T5: the column selector, resizing and moving columns.
  const showColumnSelector = props.showColumnSelector !== false
  const resizable = props.resizable !== false
  const reorderable = props.reorderable !== false
  const rawUnhideable: unknown = props.unhideableColumns
  // T6: pinned columns, sticky header, height cap.
  const rawPinned: unknown = props.pinnedColumnCount
  const pinnedCount =
    typeof rawPinned === "number" && Number.isFinite(rawPinned)
      ? Math.max(0, Math.floor(rawPinned))
      : 0
  const stickyHeader = props.stickyHeader === true
  const rawMaxHeight: unknown = props.maxHeight
  const maxHeight =
    typeof rawMaxHeight === "number" && Number.isFinite(rawMaxHeight) && rawMaxHeight >= 0
      ? `${rawMaxHeight}px`
      : typeof rawMaxHeight === "string" && rawMaxHeight.trim() !== ""
        ? rawMaxHeight
        : undefined
  const capped = maxHeight !== undefined
  // The filter row sticks below the label row: its `top` is the measured label row height (TS).
  const labelRowRef = useRef<HTMLTableRowElement>(null)
  const [labelRowHeight, setLabelRowHeight] = useState(0)
  useLayoutEffect(() => {
    const el = labelRowRef.current
    if (!stickyHeader || !showFilterRow || el === null || typeof ResizeObserver === "undefined") {
      return
    }
    const update = (): void => setLabelRowHeight(el.getBoundingClientRect().height)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [stickyHeader, showFilterRow])
  const unhideableKey = JSON.stringify(rawUnhideable ?? null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed on the JSON signature so an equal re-resolved array keeps the same set
  const unhideable = useMemo(
    () =>
      new Set(
        Array.isArray(rawUnhideable)
          ? rawUnhideable.filter((key): key is string => typeof key === "string")
          : []
      ),
    [unhideableKey]
  )

  // T4: row and cell clicks, the row and bulk menus, the create button.
  const rowAction = props.rowAction
  const clickableColumns = props.clickableColumns === true
  const rawRowMenu: unknown = props.rowMenu
  const rawBulkMenu: unknown = props.bulkMenu
  const rowMenuKey = JSON.stringify(rawRowMenu ?? null)
  const bulkMenuKey = JSON.stringify(rawBulkMenu ?? null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed on the JSON signature so an equal re-resolved array keeps the same items
  const rowMenu = useMemo(
    () => menuItemsOf(rawRowMenu, where, "rowMenu", warnOnce),
    [rowMenuKey, where]
  )
  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed on the JSON signature so an equal re-resolved array keeps the same items
  const bulkMenu = useMemo(
    () => menuItemsOf(rawBulkMenu, where, "bulkMenu", warnOnce),
    [bulkMenuKey, where]
  )
  // G7: the icon actions of each row.
  const rawRowActions: unknown = props.rowActions
  const rowActionsKey = JSON.stringify(rawRowActions ?? null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed on the JSON signature so an equal re-resolved array keeps the same items
  const rowActions = useMemo(
    () => rowActionItemsOf(rawRowActions, where, warnOnce),
    [rowActionsKey, where]
  )
  const rowActionCount = rowActions.length
  const rowActionsPx = rowActionCount > 0 ? rowActionsWidth(rowActionCount) : 0
  const rawClickFilter: unknown = props.clickFilterColumns
  const clickFilterKey = JSON.stringify(rawClickFilter ?? null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed on the JSON signature so an equal re-resolved array keeps the same set
  const clickFilter = useMemo(
    () =>
      new Set(
        Array.isArray(rawClickFilter)
          ? rawClickFilter.filter((key): key is string => typeof key === "string")
          : []
      ),
    [clickFilterKey]
  )
  const rowsPath = rowsPathOf(def)
  // The bulk menu lives in the toolbar's selection bar, so only a row menu needs the
  // actions column.
  const hasActionsColumn = rowMenu.length > 0

  const signature = JSON.stringify(rawColumns ?? null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed on the JSON signature so an equal re-resolved array keeps the same columns
  const columns = useMemo(() => resolveColumns(rawColumns, where), [signature, where])

  const { rows, indices } = useMemo(() => resolveRows(rawRows, where), [rawRows, where])
  const identity = useMemo(
    () => computeRowIds(rows, rowKey, where, indices),
    [rows, rowKey, where, indices]
  )
  const getRowId = useCallback(
    (_row: TableRowData, index: number) => identity.ids[index] ?? String(index),
    [identity]
  )
  // TanStack 9.3.1 memoises the filtered and sorted row models on the state and the core row
  // model only, not on the locale, the column types or `meta`. A new array identity on a locale
  // or column change rebuilds the core model, so filtering, search and sorting run again. The
  // order is unchanged, so `getRowId` keeps working.
  // biome-ignore lint/correctness/useExhaustiveDependencies: locale, time zone and the column signature are deliberate extra keys (see above)
  const data = useMemo(() => rows.slice(), [rows, locale, timeZone, signature])

  const queryMeta = useMemo<TableQueryMeta>(() => {
    const queryColumns = columns.map(toQueryColumn)
    return {
      locale,
      timeZone,
      queryColumns,
      columnsById: new Map(queryColumns.map((col) => [col.key, col])),
    }
  }, [columns, locale, timeZone])

  // T7: a cell template renders in the item scope of its row's original index. `renderChild`
  // takes the scope as is, so a relative `rows` path is made absolute against the node scope.
  const renderTemplate = (templateId: string, dataIndex: number, cellId: string): ReactNode => {
    const original = indices[dataIndex]
    const scope = original === undefined ? undefined : itemScope(rowsPath, original)
    return api.renderChild(templateId, {
      key: cellId,
      ...(scope === undefined ? {} : { scope: resolveDataPath(scope, api.scope) }),
    })
  }
  const latestTemplate = useRef(renderTemplate)
  latestTemplate.current = renderTemplate
  // The Avatar and Progress cells (G8) get the widget api through a ref too.
  const latestApi = useRef(api)
  latestApi.current = api

  const columnDefs = useMemo<ColumnDef<Features, TableRowData, unknown>[]>(() => {
    const data = columns.map((col): ColumnDef<Features, TableRowData, unknown> => {
      const read = compileAccessor(col.key)
      const template = col.cellTemplate
      return helper.accessor((row: TableRowData): unknown => read(row), {
        id: col.key,
        header: () => col.title,
        // A template renders in the row item scope (T7); the ref keeps this memo free of `api`.
        cell:
          template === undefined
            ? (ctx) =>
                renderCellContent(
                  ctx.getValue(),
                  col,
                  locale,
                  col.title,
                  latestApi.current,
                  timeZone
                )
            : (ctx) => latestTemplate.current(template, ctx.row.index, ctx.cell.id),
        enableSorting: col.sortable,
        sortFn: "tableQuery",
        // The table-query comparator places empty cells itself (first asc, last desc).
        sortUndefined: false,
        enableColumnFilter: col.filterable,
        filterFn: "tableQuery",
        // The search predicate is row-wide and skips non-filterable columns itself.
        enableGlobalFilter: true,
        size: col.widthPx,
        minSize: minColumnWidthPx(col.title, col.sortable && tableSortable, reorderable),
        enableResizing: resizable,
        enableHiding: true,
      })
    })
    // The checkbox, menu and row action cells are rendered by the body loop itself (R5). Order as
    // TS: select, actions, data; then the row actions column (G7).
    const display = (id: string, size = SELECT_WIDTH): ColumnDef<Features, TableRowData, unknown> =>
      helper.display({
        id,
        header: () => null,
        cell: () => null,
        enableSorting: false,
        enableColumnFilter: false,
        enableGlobalFilter: false,
        enableHiding: false,
        size,
        minSize: size,
        maxSize: size,
        enableResizing: false,
      })
    return [
      ...(selectable ? [display(SELECT_COLUMN_ID)] : []),
      ...(hasActionsColumn ? [display(ACTIONS_COLUMN_ID)] : []),
      ...data,
      ...(rowActionCount > 0 ? [display(ROW_ACTIONS_COLUMN_ID, rowActionsPx)] : []),
    ]
  }, [
    columns,
    locale,
    timeZone,
    selectable,
    hasActionsColumn,
    rowActionCount,
    rowActionsPx,
    tableSortable,
    reorderable,
    resizable,
  ])

  // Column layout (two-way `columnLayout`, a list of visible keys in display order): a bound list
  // replaces the columns' own visibility and order; null or absent restores both, a non-array is
  // ignored. Mirror state as `selection` (X6): an external change always wins, and the list
  // written back on a user change is marked as seen so its echo does not reapply it. Nothing is
  // written on mount or when the bound value is read.
  const dataKeys = useMemo(() => columns.map((col) => col.key), [columns])
  const externalLayout = readColumnLayout(props.columnLayout)
  const layoutKey = externalLayout === undefined ? undefined : JSON.stringify(externalLayout)
  const [layoutBase, setLayoutBase] = useState<readonly string[] | null>(
    () => externalLayout ?? null
  )
  const [seenLayout, setSeenLayout] = useState(layoutKey)

  // Visibility: the initial `visible` of each column (or the bound layout) overlaid with the
  // user's changes, which are all the own state holds; a bound column arriving later still gets
  // its initial visibility. `unshowable` columns are never shown (TS `index.tsx`).
  const [visibilityOverrides, setVisibilityOverrides] = useState<ColumnVisibilityState>({})
  const columnVisibility = useMemo<ColumnVisibilityState>(
    () => layoutVisibility(columns, layoutBase, visibilityOverrides, unhideable),
    [columns, layoutBase, visibilityOverrides, unhideable]
  )

  // Order and sizes: the user's moves and drags (or the bound layout), kept across column updates
  // (stale ids are ignored by TanStack).
  const [columnOrder, setColumnOrder] = useState<ColumnOrderState>(() =>
    externalLayout ? layoutOrder(externalLayout, dataKeys) : []
  )
  if (layoutKey !== undefined && layoutKey !== seenLayout) {
    setSeenLayout(layoutKey)
    setLayoutBase(externalLayout ?? null)
    setVisibilityOverrides({})
    setColumnOrder(externalLayout ? layoutOrder(externalLayout, dataKeys) : [])
  }
  /** Writes the visible data keys in display order to `columnLayout` (user changes only). */
  const writeLayout = (visibility: ColumnVisibilityState, order: readonly string[]): void => {
    const keys = layoutKeys(order, dataKeys, visibility)
    if (api.isBound("columnLayout")) setSeenLayout(JSON.stringify(keys))
    api.write("columnLayout", keys)
  }
  const onColumnVisibilityChange = (updater: Updater<ColumnVisibilityState>): void => {
    const next = functionalUpdate(updater, columnVisibility)
    const out: ColumnVisibilityState = { ...visibilityOverrides }
    for (const [key, value] of Object.entries(next)) {
      const col = byKey.get(key)
      if (col === undefined || col.unshowable || unhideable.has(key)) continue
      if (value !== (columnVisibility[key] ?? true)) out[key] = value
    }
    setVisibilityOverrides(out)
    writeLayout(layoutVisibility(columns, layoutBase, out, unhideable), columnOrder)
  }

  const [columnSizing, setColumnSizing] = useState<ColumnSizingState>({})
  const [columnResizing, setColumnResizing] = useState<columnResizingState>(IDLE_RESIZING)
  // The resize handler fills the new sizes inside its resizing updater and reads them in the
  // sizing updater right after, so the resizing updater must run at once, not in React's next
  // render (which would process the sizing hook first). The ref also hands the latest drag state
  // to mouse events that arrive before a re-render.
  const resizingRef = useRef(columnResizing)
  const onColumnResizingChange = useCallback((updater: Updater<columnResizingState>) => {
    const next = functionalUpdate(updater, resizingRef.current)
    resizingRef.current = next
    setColumnResizing(next)
  }, [])

  // Initial sorting and filters are read once on mount (as TS); later changes of
  // `defaultSorting` and `predefinedFilters` do not reset what the user did.
  const [sorting, setSorting] = useState<SortingState>(() => initialSorting(props.defaultSorting))
  const [predefinedRaw] = useState(() => predefinedStrings(props.predefinedFilters))
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>(() =>
    initialFilters(predefinedRaw)
  )
  const [globalFilter, setGlobalFilter] = useState("")

  const filterColumns = useMemo(
    () => columns.map((col) => ({ key: col.key, filterable: col.filterable })),
    [columns]
  )
  const predefined = useMemo(
    () => predefinedFrom(predefinedRaw, filterColumns),
    [predefinedRaw, filterColumns]
  )
  /** Predefined filter keys the user changed (catalog.md C36; read by "clear all", T5). */
  const touched = useRef<ReadonlySet<string>>(new Set())

  // Entries naming an unknown, non-sortable or non-filterable column are ignored (with a warning
  // once the columns are known; bound columns may arrive after the first render).
  const byKey = useMemo(() => new Map(columns.map((col) => [col.key, col])), [columns])
  const activeSorting = useMemo(
    () =>
      tableSortable
        ? sorting.filter((s) => byKey.get(s.id)?.sortable === true)
        : ([] as SortingState),
    [sorting, byKey, tableSortable]
  )
  const activeFilters = useMemo(
    () => columnFilters.filter((f) => byKey.get(f.id)?.filterable === true),
    [columnFilters, byKey]
  )
  useEffect(() => {
    if (columns.length === 0) return
    for (const entry of initialSorting(props.defaultSorting)) {
      const col = byKey.get(entry.id)
      if (col === undefined || !col.sortable || !tableSortable) {
        warnOnce(
          `${where}:defaultSorting.${entry.id}`,
          `[${where}] defaultSorting key "${entry.id}" is not a sortable column, ignored`
        )
      }
    }
    predefinedFrom(predefinedRaw, filterColumns, (key) =>
      warnOnce(
        `${where}:predefinedFilters.${key}`,
        `[${where}] predefinedFilters key "${key}" is not a filterable column, ignored`
      )
    )
  }, [columns, byKey, filterColumns, predefinedRaw, props.defaultSorting, tableSortable, where])

  // Page sizes. A single valid `pageSizeOptions` value is a fixed page size (G5): no selector,
  // it overrides `pageSize` and, in server mode, is written to `query.pageSize`.
  const rawPageSizes: unknown = props.pageSizeOptions
  const pageSizesKey = JSON.stringify(rawPageSizes ?? null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed on the JSON signature so an equal re-resolved array keeps the same options
  const pageSizeOptions = useMemo(() => pageSizesOf(rawPageSizes), [pageSizesKey])
  const fixedPageSize =
    paginated && Array.isArray(rawPageSizes) && pageSizeOptions.length === 1
      ? pageSizeOptions[0]
      : undefined
  const configuredPageSize =
    fixedPageSize ?? (isPositiveInteger(props.pageSize) ? props.pageSize : DEFAULT_PAGE_SIZE)

  // T8: the server query. The defaults filter `defaultSorting` and `predefinedFilters` by the
  // columns once they are known.
  const initialPageSize = paginated ? configuredPageSize : NO_PAGING_SIZE
  const rawDefaultSorting: unknown = props.defaultSorting
  const serverDefaults = () =>
    defaultQuery({
      pageSize: initialPageSize,
      sort: sortOf(
        initialSorting(rawDefaultSorting).filter(
          (s) => columns.length === 0 || (tableSortable && byKey.get(s.id)?.sortable === true)
        )
      ),
      filters: columns.length === 0 ? predefinedRaw : predefined,
    })
  const serverQuery = useServerQuery({
    enabled: server,
    api,
    rawQuery: props.query,
    queryAction: props.queryAction,
    defaults: serverDefaults,
    fallbackPageSize: initialPageSize,
    fixedPageSize,
    rowCount,
    rowCountCapped,
    paginated,
    where,
    warn: warnOnce,
  })
  const sq = serverQuery.query
  const changeQuery = serverQuery.change
  useEffect(() => {
    if (server && rawRowCount === undefined) {
      warnOnce(`${where}:rowCount`, `[${where}] server mode without rowCount: one page is shown`)
    }
  }, [server, rawRowCount, where])
  const serverSorting = useMemo(
    () =>
      tableSortable
        ? (sortingOf(sq) as SortingState).filter((s) => byKey.get(s.id)?.sortable === true)
        : ([] as SortingState),
    [sq, byKey, tableSortable]
  )
  const serverFilters = useMemo(
    () => (filtersOf(sq) as ColumnFiltersState).filter((f) => byKey.get(f.id)?.filterable === true),
    [sq, byKey]
  )
  const serverPages = paginated ? serverPageCount(rowCount, sq.pageSize) : 1
  const serverPage = rowCountCapped
    ? Math.max(1, sq.page)
    : Math.min(Math.max(1, sq.page), serverPages)
  const toPage = (page: number): void => changeQuery({ ...sq, page }, "page")

  // Pagination. The initial page size is read once on mount (as TS). The page goes back to the
  // first one only when the filters, the search or the view mode change, not on a data or a
  // selection change (a live rows update must not jump pages); TanStack's automatic reset is off
  // because it runs inside a row model memo, possibly while a child renders.
  const [pagination, setPagination] = useState<PaginationState>(() => ({
    pageIndex: 0,
    pageSize: configuredPageSize,
  }))
  const resetPage = useCallback(() => {
    setPagination((prev) => (prev.pageIndex === 0 ? prev : { ...prev, pageIndex: 0 }))
  }, [])
  const shownPageSize = server ? sq.pageSize : pagination.pageSize
  const shownPageSizes = useMemo(
    () =>
      pageSizeOptions.includes(shownPageSize)
        ? pageSizeOptions
        : [...pageSizeOptions, shownPageSize].sort((a, b) => a - b),
    [pageSizeOptions, shownPageSize]
  )

  const onColumnFiltersChange = (updater: Updater<ColumnFiltersState>): void => {
    if (server) {
      const next = functionalUpdate(updater, serverFilters)
      touched.current = markTouched(predefined, touched.current, serverFilters, next)
      changeQuery({ ...sq, filters: filtersFrom(next) }, "filter")
      return
    }
    setColumnFilters((prev) => {
      const next = functionalUpdate(updater, prev)
      touched.current = markTouched(predefined, touched.current, prev, next)
      return next
    })
    resetPage()
  }
  const changeServer = (patch: Partial<typeof sq>, kind: QueryChangeKind): void =>
    changeQuery({ ...sq, ...patch }, kind)

  // Selection: mirror state of the bound key array (X6); an external change always wins. Keys of
  // rows that are not in `rows` are kept (server mode pages, T8).
  const external = readSelectionKeys(props.selection)
  const externalKey = JSON.stringify(external.keys)
  const [selectionKeys, setSelectionKeys] = useState<SelectionKey[]>(external.keys)
  const [seenExternal, setSeenExternal] = useState(externalKey)
  if (externalKey !== seenExternal) {
    setSeenExternal(externalKey)
    setSelectionKeys(external.keys)
  }
  useEffect(() => {
    if (external.invalid) {
      warnOnce(
        `${where}:selection`,
        `[${where}] selection must be an array of strings and numbers; other items are ignored`
      )
    }
  }, [external.invalid, where])
  const rowSelection = useMemo(
    () => toRowSelection(selectionKeys, identity),
    [selectionKeys, identity]
  )
  const writeSelection = (keys: SelectionKey[]): void => {
    setSelectionKeys(keys)
    // A bound write comes back as the same external value; an unbound (or literal) selection
    // stays local, so its unchanged external value must not reset it.
    if (api.isBound("selection")) setSeenExternal(JSON.stringify(keys))
    api.write("selection", keys)
  }
  const onRowSelectionChange = (updater: Updater<RowSelectionState>): void => {
    writeSelection(mergeSelection(selectionKeys, functionalUpdate(updater, rowSelection), identity))
  }
  const selectedCount = Object.keys(rowSelection).length

  // Selection view mode; it falls back to "all" when nothing is selected, so the toggle (shown
  // only with a selection) can never leave an empty view behind.
  const [viewMode, setViewMode] = useState<SelectionViewMode>("all")
  // The open confirmation of a rowMenu / bulkMenu item and its captured dispatch.
  const [pendingMenu, setPendingMenu] = useState<{
    readonly config: Record<string, unknown>
    readonly fire: () => void
  } | null>(null)
  // Server mode sends the view and every selected key with the query, and the agent restricts the
  // rows; the current page alone may hold no selected row, so it counts all keys.
  const selectedTotal = server ? selectionKeys.length : selectedCount
  const viewAvailable = selectable && selectedTotal > 0
  if (!server && viewMode !== "all" && !viewAvailable) setViewMode("all")
  const serverView: SelectionViewMode = sq.selectionView ?? "all"
  const effectiveView: SelectionViewMode = viewAvailable ? (server ? serverView : viewMode) : "all"
  const toggleView = (): void => {
    if (server) {
      changeQuery(withQueryView(sq, nextSelectionViewMode(effectiveView), selectionKeys), "view")
      return
    }
    setViewMode(nextSelectionViewMode(effectiveView))
    resetPage()
  }
  // Server mode: keep the query's `selectedKeys` in step with the selection while a view is on,
  // and go back to all rows when nothing is selected (`change` drops an equal query, no loop).
  const selectionKeysJson = JSON.stringify(selectionKeys)
  const sqKey = queryKey(sq)
  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed on the selection and the query key; `sq` and `selectionKeys` are their values
  useEffect(() => {
    if (!server) return
    const view = sq.selectionView
    if (view !== "selected" && view !== "unselected") return
    if (!selectable || selectionKeys.length === 0) {
      changeQuery(withQueryView(sq, "all", []), "view")
    } else if (JSON.stringify(sq.selectedKeys ?? []) !== selectionKeysJson) {
      changeQuery(withQueryView(sq, view, selectionKeys), "selection")
    }
  }, [server, selectable, selectionKeysJson, sqKey, changeQuery])

  const meta = useMemo<TableQueryMeta>(
    // A server page is shown as sent: the view never filters it locally (T8).
    () => ({ ...queryMeta, selectionView: server ? "all" : effectiveView, rowSelection }),
    [queryMeta, server, effectiveView, rowSelection]
  )

  const table = useTable({
    features,
    columns: columnDefs,
    data,
    getRowId,
    meta,
    state: {
      sorting: server ? serverSorting : activeSorting,
      columnFilters: server ? serverFilters : activeFilters,
      globalFilter: server ? sq.search : globalFilter,
      columnVisibility,
      columnOrder,
      columnSizing,
      columnResizing,
      pagination: !paginated
        ? { pageIndex: 0, pageSize: NO_PAGING_SIZE }
        : server
          ? { pageIndex: serverPage - 1, pageSize: sq.pageSize }
          : pagination,
      rowSelection,
    },
    // T8: the server sends the page already sorted, filtered and paged.
    ...(server
      ? { manualPagination: true, manualSorting: true, manualFiltering: true, rowCount }
      : {}),
    onSortingChange: (updater) => {
      if (server) changeServer({ sort: sortOf(functionalUpdate(updater, serverSorting)) }, "sort")
      else setSorting((prev) => functionalUpdate(updater, prev))
    },
    onColumnFiltersChange,
    onColumnVisibilityChange,
    onColumnOrderChange: (updater) => setColumnOrder((prev) => functionalUpdate(updater, prev)),
    onColumnSizingChange: (updater) => setColumnSizing((prev) => functionalUpdate(updater, prev)),
    onColumnResizingChange,
    columnResizeMode: "onChange",
    enableColumnResizing: resizable,
    onGlobalFilterChange: (updater) => {
      if (server) {
        changeServer({ search: filterText(functionalUpdate(updater, sq.search)) }, "search")
        return
      }
      setGlobalFilter((prev) => filterText(functionalUpdate(updater, prev)))
      resetPage()
    },
    onPaginationChange: (updater) => {
      if (!paginated) return
      if (server) {
        const next = functionalUpdate(updater, { pageIndex: serverPage - 1, pageSize: sq.pageSize })
        changeServer({ page: next.pageIndex + 1, pageSize: next.pageSize }, "page")
      } else {
        setPagination((prev) => functionalUpdate(updater, prev))
      }
    },
    autoResetPageIndex: false,
    onRowSelectionChange,
    enableRowSelection: selectable,
    enableSorting: tableSortable,
    globalFilterFn: "tableSearch",
  })

  // B39: the page count is at least 1. A page past the end (rows removed by a binding
  // update, the last rows of the final page unchecked in the "selected" view) is clamped with a
  // guarded render-phase update of the own state.
  const pageCount = server ? serverPages : Math.max(1, table.getPageCount())
  // With no rows (none at all, or none matching the filters and search) there
  // is nothing to page or select, so the pagination bar is not drawn.
  const noRows = server
    ? rowCount === 0 && !rowCountCapped && table.getRowModel().rows.length === 0
    : table.getFilteredRowModel().rows.length === 0
  if (!server && paginated && pagination.pageIndex > pageCount - 1) {
    setPagination({ ...pagination, pageIndex: pageCount - 1 })
  }

  // Per-column <td> props, computed once instead of per cell (R5). No inline width: the table is
  // `table-fixed`, so the header cells set the column widths, and 1000 rows skip 5000 style writes.
  const cellProps = useMemo(
    () =>
      new Map(
        columns.map((col) => [
          col.key,
          { className: cn(CELL_CLASSES, "truncate", ALIGN_TEXT[col.align]) },
        ])
      ),
    [columns]
  )
  const visibleColumns = table.getVisibleLeafColumns()
  // The display columns are 40 px through their fixed size.
  const totalWidth = visibleColumns.reduce((sum, column) => sum + column.getSize(), 0)
  const visibleData = visibleColumns.filter((column) => !FIXED_COLUMN_IDS.has(column.id))
  // T6: indexed by the visible position, shared by both header rows and the body rows.
  // The row actions column is last and pinned right, so it never spends a left freeze slot.
  const pinned = pinnedOffsets(
    visibleColumns
      .filter((column) => column.id !== ROW_ACTIONS_COLUMN_ID)
      .map((column) => ({ id: column.id, width: column.getSize() })),
    pinnedCount
  )
  /**
   * RD16: a growing column without a user resize and not pinned has no header width, only its
   * minimum, so under `table-fixed` it takes the width the fixed columns leave free.
   */
  const growsAt = (col: ResolvedColumn, index: number): boolean =>
    col.grow && pinned[index] === undefined && columnSizing[col.key] === undefined
  const firstDataId = visibleData[0]?.id
  const lastDataId = visibleData[visibleData.length - 1]?.id
  const onMove = (id: string, direction: "left" | "right"): void => {
    const next = moveColumn(
      orderedIds(
        columnOrder,
        table.getAllLeafColumns().map((column) => column.id)
      ),
      new Set(visibleColumns.map((column) => column.id)),
      id,
      direction,
      FIXED_COLUMN_IDS
    )
    if (next === null) return
    table.setColumnOrder(next)
    writeLayout(columnVisibility, next)
  }

  // Column selector: "Clear all filters" acts on the column filters only and keeps the global
  // search (TS), so the search is left out of the check.
  const shownFilters = server ? serverFilters : activeFilters
  const filteredKeys = new Set(
    shownFilters.filter((f) => filterText(f.value).trim() !== "").map((f) => f.id)
  )
  const selectorItems: SelectorColumn[] = columns.map((col) => ({
    key: col.key,
    title: col.title,
    visible: columnVisibility[col.key] !== false,
    unhideable: unhideable.has(col.key),
    unshowable: col.unshowable,
    filtered: filteredKeys.has(col.key),
  }))
  const canClear = hasClearableFilters(shownFilters, "", predefined, touched.current)

  // Row actions. Row-bound actions resolve in the row item scope (C2) of the original index in
  // the bound array; the component keys win over author keys (X5). The handlers read the latest
  // render through a ref, so the memoised row menus get stable callbacks (R5).
  const rowContext = (index: number): { scope?: string; rowKey: JsonValue; row: JsonValue } => {
    const original = indices[index]
    const scope = original === undefined ? undefined : itemScope(rowsPath, original)
    return {
      ...(scope === undefined ? {} : { scope }),
      rowKey: identity.keys[index] ?? index,
      // The rows come from the JSON data model, so they are JSON values.
      row: (rows[index] ?? null) as JsonValue,
    }
  }
  const fireRow = (index: number, column?: string): void => {
    const { scope, rowKey: key, row } = rowContext(index)
    void api.dispatch(rowAction, {
      ...(scope === undefined ? {} : { scope }),
      context: { rowKey: key, row, ...(column === undefined ? {} : { column }) },
    })
  }
  // A menu item with a confirmation captures its payload now and dispatches it on confirm, so a
  // reload while the dialog is open cannot change the rows acted on.
  const fireOrConfirm = (
    item: ResolvedMenuItem | undefined,
    action: Action | undefined,
    options: { scope?: string; context: Record<string, JsonValue> }
  ): void => {
    const fire = (): void => void api.dispatch(action, options)
    if (item?.confirmation === undefined) fire()
    else setPendingMenu({ config: item.confirmation, fire })
  }
  const fireRowMenu = (index: number, actionId: string): void => {
    const { scope, rowKey: key, row } = rowContext(index)
    fireOrConfirm(
      rowMenu.find((item) => item.id === actionId),
      props.rowMenuAction,
      {
        ...(scope === undefined ? {} : { scope }),
        context: { actionId, rowKey: key, row },
      }
    )
  }
  const fireRowIconAction = (index: number, actionIndex: number): void => {
    const item = rowActions[actionIndex]
    if (item === undefined) return
    const { scope, rowKey: key, row } = rowContext(index)
    void api.dispatch(item.action, {
      ...(scope === undefined ? {} : { scope }),
      context: { key, row },
    })
  }
  const fireBulk = (actionId: string): void => {
    fireOrConfirm(
      bulkMenu.find((item) => item.id === actionId),
      props.bulkAction,
      {
        context: {
          actionId,
          // Every selected key, rows outside `rows` included (server pages, T8).
          rowKeys: [...selectionKeys],
          rows: selectedRowsOf(rows, identity, rowSelection),
        },
      }
    )
  }
  const latestRowMenu = useRef(fireRowMenu)
  latestRowMenu.current = fireRowMenu
  const onRowMenu = useCallback(
    (index: number, actionId: string) => latestRowMenu.current(index, actionId),
    []
  )
  const latestRowIconAction = useRef(fireRowIconAction)
  latestRowIconAction.current = fireRowIconAction
  const onRowIconAction = useCallback(
    (index: number, actionIndex: number) => latestRowIconAction.current(index, actionIndex),
    []
  )
  const onCellClick = (index: number, col: ResolvedColumn, value: unknown): void => {
    if (clickFilter.has(col.key) && col.filterable) {
      onColumnFiltersChange((prev) => clickFilterUpdate(prev, col.key, value))
    } else {
      fireRow(index, col.key)
    }
  }
  // Columns whose cells are links: a click filter, or a row action with the column key (R5).
  const linkColumns = new Set(
    clickableColumns
      ? columns
          .filter(
            (col) =>
              col.clickable &&
              // A template or copy-only cell is never a link (TS: no auto-wiring with renderCell).
              col.cellTemplate === undefined &&
              !col.copyOnly &&
              ((clickFilter.has(col.key) && col.filterable) || rowAction !== undefined)
          )
          .map((col) => col.key)
      : []
  )
  const selectRowLabel = t("table.selectRow")
  const copyLabel = t("table.copyToClipboard")
  /**
   * T7 copy wrapping of a cell body: `copyOnly` shows only the button (never the value, nothing
   * for an empty value), `canBeCopied` adds the button after the content (a sibling of a link
   * button, never inside it). Other cells keep the bare content without a wrapper (R5). TS copies
   * the raw value as text, not the formatted one.
   */
  const withCopy = (col: ResolvedColumn, value: unknown, content: ReactNode): ReactNode => {
    if (col.copyOnly) {
      return value != null && String(value) !== "" ? (
        <CopyButton text={String(value)} label={copyLabel} alwaysVisible />
      ) : null
    }
    if (!col.canBeCopied || value == null) return content
    return (
      <div className={cn("flex items-center gap-1", JUSTIFY[col.align])}>
        <span className="min-w-0 truncate">{content}</span>
        <CopyButton text={String(value)} label={copyLabel} />
      </div>
    )
  }
  // Body cell content straight from the column format: the column def `cell` renders the same,
  // but a FlexRender element per cell costs a component per cell (R5).
  const renderBodyCell = (id: string, value: unknown): ReactNode => {
    const col = byKey.get(id)
    if (col === undefined) return null
    return withCopy(
      col,
      value,
      col.copyOnly ? null : renderCellContent(value, col, locale, col.title, api, timeZone)
    )
  }
  const createAction = props.createAction
  const createLabel =
    typeof props.createLabel === "string" && props.createLabel !== ""
      ? props.createLabel
      : t("table.newRecord")

  const title = typeof props.title === "string" && props.title !== "" ? props.title : null
  const searchPlaceholder =
    typeof props.searchPlaceholder === "string" && props.searchPlaceholder !== ""
      ? props.searchPlaceholder
      : undefined
  const emptyText =
    typeof props.emptyText === "string" && props.emptyText !== ""
      ? props.emptyText
      : t("table.noRecords")
  const loading = props.loading === true
  const label = labelOf((props as { accessibility?: unknown }).accessibility)

  const bodyRows: Row<Features, TableRowData>[] = table.getRowModel().rows
  const headerGroups = table.getHeaderGroups()
  const leafHeaders = headerGroups[headerGroups.length - 1]?.headers ?? []
  const pageAll = selectable && table.getIsAllPageRowsSelected()
  const pageSome = selectable && table.getIsSomePageRowsSelected()
  const viewToggle = viewAvailable ? (
    <SelectionViewToggle mode={effectiveView} onToggle={toggleView} />
  ) : null

  // The toolbar parts. A toggle that hides the row clears the column filters (one
  // query change, page 1), so no hidden filter stays active.
  const toggleFilterRow = (): void => {
    const next = !showFilterRow
    setLocalFilterRow(next)
    api.write("showFilterRow", next)
    if (!next && shownFilters.some((f) => filterText(f.value) !== "")) {
      onColumnFiltersChange(() => [])
    }
    if (props.filterRowAction !== undefined) {
      void api.dispatch(props.filterRowAction, { context: { visible: next } })
    }
  }
  const columnSelector = showColumnSelector ? (
    <ColumnSelector
      columns={selectorItems}
      order={columnOrder}
      onToggle={(key, visible) => table.getColumn(key)?.toggleVisibility(visible)}
      canClear={canClear}
      onClearAll={() => onColumnFiltersChange(() => clearAllFilters(predefined, touched.current))}
    />
  ) : null
  const filterRowButton = filterRowToggle ? (
    <Button
      variant="outline"
      size="sm"
      className="h-control gap-2 aria-pressed:bg-accent aria-pressed:text-accent-foreground"
      data-slot="table-filter-row-toggle"
      aria-pressed={showFilterRow}
      onClick={toggleFilterRow}
    >
      {renderIcon("filter", { size: 16 })}
      {t("table.columnFilters")}
    </Button>
  ) : null
  const createButton =
    createAction !== undefined ? (
      <Button
        size="sm"
        className="h-control gap-2"
        data-slot="table-create"
        onClick={() => void api.dispatch(createAction)}
      >
        {renderIcon("add", { size: 16 })}
        {createLabel}
      </Button>
    ) : null
  const selectionBar =
    selectable && bulkMenu.length > 0 && selectionKeys.length > 0 ? (
      <div data-slot="table-selection-bar" className="flex h-control min-w-0 items-center gap-2">
        <span data-slot="table-selection-count" className="text-sm font-label" aria-live="polite">
          {t("table.selectedCount", { n: selectionKeys.length })}
        </span>
        <BulkMenu items={bulkMenu} onSelect={fireBulk} />
        <Button
          variant="ghost"
          size="sm"
          className="h-control"
          data-slot="table-clear-selection"
          onClick={() => writeSelection([])}
        >
          {t("table.clearSelection")}
        </Button>
      </div>
    ) : null
  const rawToolbar: unknown = props.toolbar
  const toolbarId = typeof rawToolbar === "string" && rawToolbar !== "" ? rawToolbar : undefined
  const toolbarValue: TableToolbarValue = {
    search: showSearch ? (
      <TableSearchInput
        value={server ? sq.search : globalFilter}
        onChange={(v) => table.setGlobalFilter(v)}
        placeholder={searchPlaceholder}
        className="w-full"
      />
    ) : undefined,
    controls:
      columnSelector === null && filterRowButton === null && createButton === null ? null : (
        <>
          {columnSelector}
          {filterRowButton}
          {createButton}
        </>
      ),
    selection: selectionBar,
  }

  return (
    <div
      data-slot="table-root"
      className="flex min-w-0 flex-col gap-2"
      aria-busy={loading || undefined}
    >
      {toolbarId !== undefined ? (
        <>
          {title !== null && (
            <div id={titleId} data-slot="table-title" className="text-lg font-heading">
              {title}
            </div>
          )}
          <TableToolbarContext.Provider value={toolbarValue}>
            {api.renderChild(toolbarId)}
          </TableToolbarContext.Provider>
        </>
      ) : (
        (selectionBar !== null ||
          title !== null ||
          showSearch ||
          showColumnSelector ||
          filterRowToggle ||
          createAction !== undefined) && (
          <div data-slot="table-toolbar" className="flex flex-wrap items-center gap-2">
            {selectionBar ?? (
              <>
                {title !== null && (
                  <div id={titleId} data-slot="table-title" className="text-lg font-heading">
                    {title}
                  </div>
                )}
                {showSearch && (
                  <TableSearchInput
                    value={server ? sq.search : globalFilter}
                    onChange={(v) => table.setGlobalFilter(v)}
                    placeholder={searchPlaceholder}
                  />
                )}
                {columnSelector}
                {filterRowButton}
                {createButton}
              </>
            )}
          </div>
        )
      )}
      <div
        data-slot="table-frame"
        className={cn(
          // A work surface on the page background (DD1): no frame, the rows keep their lines.
          "bg-surface text-surface-foreground relative min-w-0 rounded-lg",
          capped && "overflow-hidden"
        )}
      >
        <div
          data-slot="table-container"
          className={cn(
            "relative w-full rounded-[inherit]",
            capped ? "overflow-auto" : "overflow-x-auto"
          )}
          style={capped ? { maxHeight } : undefined}
        >
          <table
            data-slot="table"
            aria-labelledby={title !== null ? titleId : undefined}
            aria-label={title === null && label !== null ? label : undefined}
            className={cn(
              "w-full caption-bottom text-sm table-fixed",
              // Separated borders (TS fix #65): with border-collapse Blink leaves the seam between
              // the two sticky header rows unpainted, so the row borders move onto the cells.
              "border-separate border-spacing-0",
              "[&_tr]:border-b-0 [&_th]:border-b [&_td]:border-b",
              "[&_tbody_tr:last-child>td]:border-b-0"
            )}
            style={{ width: `${totalWidth}px`, minWidth: "100%" }}
          >
            <TableHeader className="bg-muted/50">
              {headerGroups.map((group, groupIndex) => (
                <TableRow
                  key={group.id}
                  data-slot="table-header-row"
                  ref={groupIndex === headerGroups.length - 1 ? labelRowRef : undefined}
                >
                  {group.headers.map((header, i) => {
                    const cellOf = (className: string, style: CSSProperties) => {
                      const { backed, ...rest } = headerCellProps(
                        pinned[i],
                        stickyHeader,
                        0,
                        className,
                        style
                      )
                      return { rest, overlay: backed ? <TintOverlay tint={LABEL_TINT} /> : null }
                    }
                    if (header.column.id === SELECT_COLUMN_ID) {
                      const { rest, overlay } = cellOf("w-10 px-0", SELECT_CELL_STYLE)
                      return (
                        <TableHead key={header.id} {...rest}>
                          {overlay}
                          <div className="flex h-8 items-center justify-center gap-1">
                            <HeaderCheckbox
                              label={t("table.selectAll")}
                              checked={pageAll}
                              // TanStack v9 "some" means at least one; TS shows some && !all.
                              indeterminate={pageSome && !pageAll}
                              onChange={(checked) => table.toggleAllPageRowsSelected(checked)}
                            />
                            {!showFilterRow && viewToggle}
                          </div>
                        </TableHead>
                      )
                    }
                    if (header.column.id === ACTIONS_COLUMN_ID) {
                      const { rest, overlay } = cellOf("w-10 px-0", ACTIONS_CELL_STYLE)
                      return (
                        <TableHead key={header.id} {...rest}>
                          {overlay}
                          <span className="sr-only">{t("table.actions")}</span>
                        </TableHead>
                      )
                    }
                    if (header.column.id === ROW_ACTIONS_COLUMN_ID) {
                      return (
                        <TableHead
                          key={header.id}
                          {...rightHeaderCellProps(stickyHeader, 0, rowActionsPx, "px-2")}
                        >
                          <TintOverlay tint={LABEL_TINT} />
                          <span className="sr-only">{t("table.rowActions")}</span>
                        </TableHead>
                      )
                    }
                    const col = byKey.get(header.column.id)
                    if (col === undefined) return null
                    const sorted = header.column.getIsSorted()
                    const id = header.column.id
                    const move = (direction: "left" | "right"): ReactNode =>
                      reorderable ? (
                        <MoveButton
                          direction={direction}
                          edge={id === (direction === "left" ? firstDataId : lastDataId)}
                          onMove={() => onMove(id, direction)}
                        />
                      ) : null
                    const { rest, overlay } = cellOf(
                      cn("group/header relative truncate", ALIGN_TEXT[col.align]),
                      growsAt(col, i)
                        ? { minWidth: `${header.getSize()}px` }
                        : {
                            width: `${header.getSize()}px`,
                            ...(resizable
                              ? { minWidth: `${header.column.columnDef.minSize ?? 0}px` }
                              : {}),
                          }
                    )
                    return (
                      <TableHead
                        key={header.id}
                        {...rest}
                        aria-sort={
                          sorted === "asc"
                            ? "ascending"
                            : sorted === "desc"
                              ? "descending"
                              : undefined
                        }
                      >
                        {overlay}
                        <div className="flex h-8 items-center gap-0.5">
                          {col.align === "right" && (
                            <div className="flex shrink-0 items-center">
                              {move("left")}
                              {move("right")}
                            </div>
                          )}
                          {col.align === "center" && move("left")}
                          <div
                            className={cn(
                              "min-w-0 flex-1",
                              col.align === "center" && "flex justify-center",
                              col.align === "right" && "flex justify-end"
                            )}
                          >
                            {header.isPlaceholder ? null : (
                              <SortHeader col={col} column={header.column} />
                            )}
                          </div>
                          {col.align === "left" && (
                            <div className="flex shrink-0 items-center">
                              {move("left")}
                              {move("right")}
                            </div>
                          )}
                          {col.align === "center" && move("right")}
                        </div>
                        {resizable && header.column.getCanResize() && (
                          <ResizeHandle
                            column={header.column}
                            onStart={header.getResizeHandler()}
                          />
                        )}
                      </TableHead>
                    )
                  })}
                </TableRow>
              ))}
              {showFilterRow && (
                <TableRow data-slot="table-filter-row" className="bg-muted/30 hover:bg-muted/30">
                  {leafHeaders.map((header, i) => {
                    const cellOf = (className: string, style: CSSProperties) => {
                      const { backed, ...rest } = headerCellProps(
                        pinned[i],
                        stickyHeader,
                        labelRowHeight,
                        className,
                        style
                      )
                      return { rest, overlay: backed ? <TintOverlay tint={FILTER_TINT} /> : null }
                    }
                    if (header.column.id === SELECT_COLUMN_ID) {
                      const { rest, overlay } = cellOf(
                        "w-10 px-0 py-1.5 text-center",
                        SELECT_CELL_STYLE
                      )
                      return (
                        <TableCell key={header.id} data-slot="table-filter-cell" {...rest}>
                          {overlay}
                          {viewToggle}
                        </TableCell>
                      )
                    }
                    if (header.column.id === ACTIONS_COLUMN_ID) {
                      const { rest, overlay } = cellOf("w-10 px-0 py-1.5", ACTIONS_CELL_STYLE)
                      return (
                        <TableCell key={header.id} data-slot="table-filter-cell" {...rest}>
                          {overlay}
                        </TableCell>
                      )
                    }
                    if (header.column.id === ROW_ACTIONS_COLUMN_ID) {
                      return (
                        <TableCell
                          key={header.id}
                          data-slot="table-filter-cell"
                          {...rightHeaderCellProps(
                            stickyHeader,
                            labelRowHeight,
                            rowActionsPx,
                            "px-2 py-1.5"
                          )}
                        >
                          <TintOverlay tint={FILTER_TINT} />
                        </TableCell>
                      )
                    }
                    const col = byKey.get(header.column.id)
                    if (col === undefined) return null
                    // Data cells, not headers: they hold controls, and an empty <th> (a column
                    // without a filter) has no accessible name.
                    const { rest, overlay } = cellOf(
                      "px-3 py-1.5",
                      growsAt(col, i)
                        ? { minWidth: `${header.getSize()}px` }
                        : { width: `${header.getSize()}px` }
                    )
                    return (
                      <TableCell key={header.id} data-slot="table-filter-cell" {...rest}>
                        {overlay}
                        <FilterCell
                          col={col}
                          column={header.column}
                          locale={locale}
                          server={server}
                        />
                      </TableCell>
                    )
                  })}
                </TableRow>
              )}
            </TableHeader>
            <TableBody>
              {bodyRows.length === 0 ? (
                <TableRow data-slot="table-empty">
                  <TableCell
                    colSpan={Math.max(1, visibleColumns.length)}
                    className="h-24 text-center text-muted-foreground"
                  >
                    {emptyText}
                  </TableCell>
                </TableRow>
              ) : (
                bodyRows.map((row) => {
                  const isSelected = selectable && row.getIsSelected()
                  const index = row.index
                  return (
                    <tr
                      key={row.id}
                      data-slot="table-row"
                      data-row-key={row.id}
                      data-state={isSelected ? "selected" : undefined}
                      className={rowAction === undefined ? ROW_CLASSES : CLICKABLE_ROW_CLASSES}
                      {...(rowAction === undefined
                        ? {}
                        : {
                            "data-clickable": true,
                            tabIndex: 0,
                            onClick: () => fireRow(index),
                            // Enter on the row itself only: keys in its controls are theirs.
                            onKeyDown: (e: KeyboardEvent<HTMLTableRowElement>) => {
                              if (e.key === "Enter" && e.target === e.currentTarget) fireRow(index)
                            },
                          })}
                    >
                      {row.getVisibleCells().map((cell, i) => {
                        // Frozen cells build their own props; the rest keep the shared ones (R5).
                        const pin = pinnedProps(pinned[i], 10)
                        const overlay =
                          pin === null ? null : <TintOverlay key="tint" tint={BODY_TINT} />
                        const dataProps =
                          pin === null
                            ? cellProps.get(cell.column.id)
                            : {
                                ...pin,
                                className: cn(
                                  cellProps.get(cell.column.id)?.className,
                                  pin.className
                                ),
                              }
                        const selectProps =
                          pin === null
                            ? { className: SELECT_CELL_CLASSES }
                            : { ...pin, className: cn(SELECT_CELL_CLASSES, pin.className) }
                        if (cell.column.id === ROW_ACTIONS_COLUMN_ID) {
                          const right = rightPinnedProps(10, rowActionsPx)
                          return (
                            <td
                              key={cell.id}
                              data-slot="table-row-actions-cell"
                              {...right}
                              className={cn(CELL_CLASSES, "px-2", right.className)}
                            >
                              <TintOverlay tint={BODY_TINT} />
                              <RowIconActions
                                items={rowActions}
                                rowIndex={index}
                                onAction={onRowIconAction}
                              />
                            </td>
                          )
                        }
                        if (cell.column.id === ACTIONS_COLUMN_ID) {
                          return (
                            <td key={cell.id} data-slot="table-actions-cell" {...selectProps}>
                              {overlay}
                              {rowMenu.length > 0 && (
                                <RowMenu items={rowMenu} rowIndex={index} onSelect={onRowMenu} />
                              )}
                            </td>
                          )
                        }
                        // T7: a template cell renders through the column def `cell` (flexRender).
                        if (byKey.get(cell.column.id)?.cellTemplate !== undefined) {
                          return (
                            <td
                              key={cell.id}
                              data-slot="table-cell"
                              data-template="true"
                              {...dataProps}
                            >
                              {overlay}
                              <div
                                data-slot="table-cell-template"
                                className="min-w-0"
                                onClick={stopIfInteractive}
                              >
                                {flexRender(cell.column.columnDef.cell, cell.getContext())}
                              </div>
                            </td>
                          )
                        }
                        // An empty cell is no link (as TS, where its empty span has no area).
                        const linkCol = linkColumns.has(cell.column.id)
                          ? byKey.get(cell.column.id)
                          : undefined
                        const linkValue = linkCol === undefined ? undefined : cell.getValue()
                        if (linkCol !== undefined && linkValue != null && linkValue !== "") {
                          const onClick = (e: MouseEvent): void => {
                            e.stopPropagation()
                            onCellClick(index, linkCol, linkValue)
                          }
                          return (
                            <td
                              key={cell.id}
                              data-slot="table-cell"
                              {...dataProps}
                              title={cellTooltip(linkCol, linkValue, locale, timeZone)}
                            >
                              {overlay}
                              {withCopy(
                                linkCol,
                                linkValue,
                                linkCol.type === "boolean" ? (
                                  // A switch inside a button breaks axe nested-interactive, so the
                                  // boolean cell is a mouse target only (as TS).
                                  <div
                                    data-slot="table-cell-link"
                                    className="cursor-pointer"
                                    onClick={onClick}
                                  >
                                    {renderCellContent(
                                      linkValue,
                                      linkCol,
                                      locale,
                                      linkCol.title,
                                      api,
                                      timeZone
                                    )}
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    data-slot="table-cell-link"
                                    className={CELL_LINK_CLASSES}
                                    onClick={onClick}
                                  >
                                    {renderCellContent(
                                      linkValue,
                                      linkCol,
                                      locale,
                                      linkCol.title,
                                      api,
                                      timeZone
                                    )}
                                  </button>
                                )
                              )}
                            </td>
                          )
                        }
                        return cell.column.id === SELECT_COLUMN_ID ? (
                          <td key={cell.id} data-slot="table-select-cell" {...selectProps}>
                            {overlay}
                            <input
                              type="checkbox"
                              className={CHECKBOX_CLASSES}
                              aria-label={selectRowLabel}
                              checked={isSelected}
                              onChange={(e) => row.toggleSelected(e.target.checked)}
                              onClick={(e) => e.stopPropagation()}
                            />
                          </td>
                        ) : (
                          <td
                            key={cell.id}
                            data-slot="table-cell"
                            {...dataProps}
                            title={cellTooltip(
                              byKey.get(cell.column.id),
                              cell.getValue(),
                              locale,
                              timeZone
                            )}
                          >
                            {overlay}
                            {renderBodyCell(cell.column.id, cell.getValue())}
                          </td>
                        )
                      })}
                    </tr>
                  )
                })
              )}
            </TableBody>
          </table>
        </div>
        {loading && (
          <div
            data-slot="table-loading"
            className="absolute inset-0 flex items-center justify-center bg-background/60"
          >
            <span
              aria-hidden="true"
              className="size-6 animate-spin rounded-full border-2 border-current border-t-transparent"
            />
            <span className="sr-only">{t("common.loading")}</span>
          </div>
        )}
      </div>
      {paginated && server && !noRows && (
        <TablePagination
          showSelected={selectable}
          selectedCount={selectionKeys.length}
          totalCount={rowCount}
          page={serverPage}
          pageCount={rowCountCapped ? Math.max(serverPages, serverPage) : serverPages}
          pageSize={sq.pageSize}
          pageSizeOptions={shownPageSizes}
          showPageSize={fixedPageSize === undefined}
          canPrevious={serverPage > 1}
          canNext={rowCountCapped || serverPage < serverPages}
          countCapped={rowCountCapped}
          onPageSize={(size) =>
            // The top row stays on the shown page (as the client mode).
            changeServer(
              { pageSize: size, page: Math.floor(((serverPage - 1) * sq.pageSize) / size) + 1 },
              "page"
            )
          }
          onFirst={() => toPage(1)}
          onPrevious={() => toPage(serverPage - 1)}
          onNext={() => toPage(serverPage + 1)}
          onLast={() => toPage(serverPages)}
        />
      )}
      {paginated && !server && !noRows && (
        <TablePagination
          showSelected={selectable}
          selectedCount={table.getFilteredSelectedRowModel().rows.length}
          totalCount={table.getFilteredRowModel().rows.length}
          page={Math.min(pagination.pageIndex, pageCount - 1) + 1}
          pageCount={pageCount}
          pageSize={pagination.pageSize}
          pageSizeOptions={shownPageSizes}
          showPageSize={fixedPageSize === undefined}
          canPrevious={table.getCanPreviousPage()}
          canNext={table.getCanNextPage()}
          onPageSize={(size) => table.setPageSize(size)}
          onFirst={() => table.firstPage()}
          onPrevious={() => table.previousPage()}
          onNext={() => table.nextPage()}
          onLast={() => {
            if (table.getCanNextPage()) table.lastPage()
          }}
        />
      )}
      {pendingMenu !== null && (
        <MenuConfirmation
          config={pendingMenu.config}
          onConfirm={() => {
            setPendingMenu(null)
            pendingMenu.fire()
          }}
          onCancel={() => setPendingMenu(null)}
          onOwnAction={(action) => void api.dispatch(action)}
        />
      )}
    </div>
  )
}
