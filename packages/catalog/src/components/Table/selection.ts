/**
 * Row selection helpers for Table (catalog.md C36 T3): the `selection` key array ↔ TanStack
 * `RowSelectionState` mapping and the selection view mode (all → selected → unselected), applied
 * after sorting and before pagination (B40). No React here.
 */

import type {
  RowData,
  RowModel,
  RowSelectionState,
  Table,
  TableFeatures,
} from "@tanstack/react-table"
import type { SelectionKey } from "@tswebui/schemas/components/Table/selectionKeys"
import type { TableSelectionView } from "@tswebui/schemas/table-query/types"
import type { RowIdentity } from "./rowIds"

/** The same modes as the server query's `selectionView`. */
export type SelectionViewMode = TableSelectionView

export const SELECTION_VIEW_MODES: readonly SelectionViewMode[] = ["all", "selected", "unselected"]

/** The next mode of the view toggle: all → selected → unselected → all (as TS). */
export function nextSelectionViewMode(mode: SelectionViewMode): SelectionViewMode {
  const index = SELECTION_VIEW_MODES.indexOf(mode)
  return SELECTION_VIEW_MODES[(index + 1) % SELECTION_VIEW_MODES.length] ?? "all"
}

/** The `title` string key of the view toggle in `mode`. */
export function selectionViewTitleKey(
  mode: SelectionViewMode
): "table.showAllRows" | "table.showSelectedOnly" | "table.showUnselectedOnly" {
  if (mode === "selected") return "table.showSelectedOnly"
  if (mode === "unselected") return "table.showUnselectedOnly"
  return "table.showAllRows"
}

/**
 * TanStack row selection for the current rows: a key matches the row whose semantic key is equal
 * (same type) first, else the row whose key has the same string form (`"2"` selects the row 2).
 * Keys of rows that are not in the data select nothing.
 */
export function toRowSelection(
  keys: readonly SelectionKey[],
  identity: RowIdentity
): RowSelectionState {
  if (keys.length === 0) return {}
  const exact = new Map<SelectionKey, string>()
  const loose = new Map<string, string>()
  identity.keys.forEach((key, i) => {
    const id = identity.ids[i]
    if (id === undefined) return
    if (!exact.has(key)) exact.set(key, id)
    if (!loose.has(String(key))) loose.set(String(key), id)
  })
  const out: RowSelectionState = {}
  for (const key of keys) {
    const id = exact.get(key) ?? loose.get(String(key))
    if (id !== undefined) out[id] = true
  }
  return out
}

/**
 * The key array after TanStack produced `next`: previous keys of rows absent from the data stay
 * (a server page or a filtered-out live update must not drop them), previous keys of rows still
 * selected stay in their order, newly selected rows append their semantic key in data order.
 */
export function mergeSelection(
  prevKeys: readonly SelectionKey[],
  next: RowSelectionState,
  identity: RowIdentity
): SelectionKey[] {
  const idOfKey = toRowSelectionIds(prevKeys, identity)
  const out: SelectionKey[] = []
  const kept = new Set<string>()
  prevKeys.forEach((key, i) => {
    const id = idOfKey[i]
    if (id === undefined) {
      out.push(key)
      return
    }
    if (next[id] === true && !kept.has(id)) {
      out.push(key)
      kept.add(id)
    }
  })
  identity.ids.forEach((id, i) => {
    const key = identity.keys[i]
    if (next[id] === true && !kept.has(id) && key !== undefined) {
      out.push(key)
      kept.add(id)
    }
  })
  return out
}

/** The row id each key resolves to (undefined for keys of absent rows), as `toRowSelection`. */
function toRowSelectionIds(
  keys: readonly SelectionKey[],
  identity: RowIdentity
): (string | undefined)[] {
  return keys.map((key) => {
    const single = toRowSelection([key], identity)
    return Object.keys(single)[0]
  })
}

/** The meta fields the view filter reads (`options.meta`, set by Table). */
export interface SelectionViewMeta {
  readonly selectionView?: SelectionViewMode
  readonly rowSelection?: RowSelectionState
}

function readViewMeta(meta: unknown): { mode: SelectionViewMode; selection: RowSelectionState } {
  if (typeof meta !== "object" || meta === null) return { mode: "all", selection: {} }
  const m = meta as SelectionViewMeta
  const mode =
    typeof m.selectionView === "string" && SELECTION_VIEW_MODES.includes(m.selectionView)
      ? m.selectionView
      : "all"
  const selection =
    typeof m.rowSelection === "object" && m.rowSelection !== null ? m.rowSelection : {}
  return { mode, selection }
}

type RowModelFactory<TFeatures extends TableFeatures, TData extends RowData> = (
  table: Table<TFeatures, TData>
) => () => RowModel<TFeatures, TData>

/**
 * Wraps a sorted row model factory so the selection view mode drops rows after sorting and before
 * pagination (B40): the page count and the page slice see the view, while the filtered model (the
 * rows-selected label, combobox faceting) does not. In "all" the source model is returned as is.
 * The result is memoised on the source model, the mode and the selection identity.
 */
export function withSelectionView<TFeatures extends TableFeatures, TData extends RowData>(
  inner: RowModelFactory<TFeatures, TData>
): RowModelFactory<TFeatures, TData> {
  return (table) => {
    const source = inner(table)
    let last:
      | {
          source: RowModel<TFeatures, TData>
          mode: SelectionViewMode
          selection: RowSelectionState
          result: RowModel<TFeatures, TData>
        }
      | undefined
    return () => {
      const model = source()
      const { mode, selection } = readViewMeta(table.options.meta)
      if (mode === "all") return model
      if (
        last !== undefined &&
        last.source === model &&
        last.mode === mode &&
        last.selection === selection
      ) {
        return last.result
      }
      const want = mode === "selected"
      const rows = model.rows.filter((row) => (selection[row.id] === true) === want)
      const result: RowModel<TFeatures, TData> = {
        rows,
        flatRows: rows,
        rowsById: model.rowsById,
      }
      last = { source: model, mode, selection, result }
      return result
    }
  }
}
