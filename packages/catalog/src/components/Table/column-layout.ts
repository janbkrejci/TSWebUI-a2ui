/**
 * Column layout helpers of Table (catalog.md C36 T5): the minimum width estimate, the effective
 * column order, moving a column with the header arrows and the column selector list. Ported from
 * TSWebUI `ts-table/columns.tsx`, `index.tsx` (`handleMoveColumn`) and `ts-table-toolbar.tsx`
 * (origin/main). Pure helpers, no React and no TanStack runtime.
 */

/** Id of the checkbox column; a data column with this key is rejected. */
export const SELECT_COLUMN_ID = "__select"
/** Id of the row and bulk menu column; a data column with this key is rejected. */
export const ACTIONS_COLUMN_ID = "__actions"
/**
 * Id of the trailing icon-actions column (`rowActions`, G7), pinned to the right; a data column
 * with this key is rejected.
 */
export const ROW_ACTIONS_COLUMN_ID = "__rowActions"
/**
 * Display columns that keep their position when data columns move: the leading select and actions
 * columns and the trailing row actions column.
 */
export const FIXED_COLUMN_IDS: ReadonlySet<string> = new Set([
  SELECT_COLUMN_ID,
  ACTIONS_COLUMN_ID,
  ROW_ACTIONS_COLUMN_ID,
])

/** Smallest width a column can be resized to (TS `columns.tsx`): the header must stay readable. */
export function minColumnWidthPx(title: string, sortable: boolean, reorderable: boolean): number {
  // ~8.5 px per character at text-sm (a slight over-estimate avoids truncation).
  const labelPx = Math.ceil(title.length * 8.5)
  // Sort icon: 16 px icon + 6 px gap.
  const sortPx = sortable ? 22 : 0
  // Move arrows: 2 × (12 px icon + 5 px padding) + 2 px gap.
  const reorderPx = reorderable ? 36 : 0
  // Cell padding: px-3 on both sides.
  const paddingPx = 24
  return Math.max(labelPx + sortPx + reorderPx + paddingPx, 60)
}

/**
 * The effective order: the ids of `order` that exist in `allIds`, then the remaining `allIds` in
 * their declared order (as TanStack column ordering).
 */
export function orderedIds(order: readonly string[], allIds: readonly string[]): string[] {
  const known = new Set(allIds)
  const out: string[] = []
  const seen = new Set<string>()
  for (const id of order) {
    if (known.has(id) && !seen.has(id)) {
      seen.add(id)
      out.push(id)
    }
  }
  for (const id of allIds) {
    if (!seen.has(id)) out.push(id)
  }
  return out
}

/**
 * The order after moving `id` one visible place left or right. The leading run of fixed ids (the
 * select and actions columns) and the trailing run (the row actions column) keep their positions;
 * inside the rest the column swaps with the nearest visible column in that direction (hidden
 * columns keep their slots). `null` when the column cannot move.
 */
export function moveColumn(
  allIds: readonly string[],
  visible: ReadonlySet<string>,
  id: string,
  direction: "left" | "right",
  fixedIds: ReadonlySet<string>
): string[] | null {
  let prefix = 0
  while (prefix < allIds.length && fixedIds.has(allIds[prefix] as string)) prefix++
  let end = allIds.length
  while (end > prefix && fixedIds.has(allIds[end - 1] as string)) end--
  const index = allIds.indexOf(id)
  if (index < prefix || index >= end) return null
  const step = direction === "left" ? -1 : 1
  let target = index + step
  while (target >= prefix && target < end && !visible.has(allIds[target] as string)) {
    target += step
  }
  if (target < prefix || target >= end) return null
  const out = allIds.slice()
  out[index] = allIds[target] as string
  out[target] = id
  return out
}

/**
 * The column selector list: data columns in displayed order (hidden columns stay in their
 * position), filtered by a case-insensitive substring of the title when `search` is not blank.
 */
export function selectorColumns<C extends { readonly key: string; readonly title: string }>(
  columns: readonly C[],
  order: readonly string[],
  search: string,
  locale: string
): C[] {
  const byKey = new Map(columns.map((col) => [col.key, col]))
  const ordered = orderedIds(
    order,
    columns.map((col) => col.key)
  ).flatMap((key) => {
    const col = byKey.get(key)
    return col === undefined ? [] : [col]
  })
  const needle = search.trim().toLocaleLowerCase(locale)
  if (needle === "") return ordered
  return ordered.filter((col) => col.title.toLocaleLowerCase(locale).includes(needle))
}

/** Sticky placement of one frozen column: its inline-start offset and whether it is the last. */
export interface PinnedCell {
  readonly left: number
  readonly last: boolean
}

/**
 * Positional freeze (catalog.md C36 T6, TS `pinnedLeftOffsets`): the leading run of fixed columns
 * (select and actions) rides along for free; from the first data column on, each frozen column
 * spends one of `count` slots. Offsets accumulate the rendered widths. The result is indexed by
 * the position in the visible order; unfrozen positions are `undefined`.
 */
export function pinnedOffsets(
  columns: readonly { readonly id: string; readonly width: number }[],
  count: number,
  fixedIds: ReadonlySet<string> = FIXED_COLUMN_IDS
): (PinnedCell | undefined)[] {
  if (!Number.isFinite(count) || count <= 0) return []
  const offsets: (PinnedCell | undefined)[] = []
  let left = 0
  let pinned = 0
  let inFixedPrefix = true
  let lastIndex = -1
  for (const [i, column] of columns.entries()) {
    inFixedPrefix = inFixedPrefix && fixedIds.has(column.id)
    if (!inFixedPrefix) {
      if (pinned >= count) break
      pinned++
    }
    offsets[i] = { left, last: false }
    lastIndex = i
    left += column.width
  }
  const last = offsets[lastIndex]
  if (last !== undefined) offsets[lastIndex] = { left: last.left, last: true }
  return offsets
}

/**
 * The bound `columnLayout` value: the string keys of an array (other items dropped), `null` for
 * null or absent (the declared layout), `undefined` for any other value (ignored).
 */
export function readColumnLayout(value: unknown): readonly string[] | null | undefined {
  if (value === null || value === undefined) return null
  if (!Array.isArray(value)) return undefined
  return value.filter((key): key is string => typeof key === "string")
}

/**
 * The column order of a layout list: the leading fixed columns, the listed keys in their order,
 * the other data keys in declared order, the trailing row actions column. Listed keys that are not
 * (yet) columns stay in the list; TanStack ignores unknown ids.
 */
export function layoutOrder(layout: readonly string[], dataKeys: readonly string[]): string[] {
  const listed = [...new Set(layout)].filter((key) => !FIXED_COLUMN_IDS.has(key))
  const seen = new Set(listed)
  return [
    SELECT_COLUMN_ID,
    ACTIONS_COLUMN_ID,
    ...listed,
    ...dataKeys.filter((key) => !seen.has(key)),
    ROW_ACTIONS_COLUMN_ID,
  ]
}

/**
 * The column visibility: hidden are the columns not `visible` (no layout) or not listed and not
 * unhideable (a layout list), then the user's `overrides`, and `unshowable` columns always.
 */
export function layoutVisibility(
  columns: readonly {
    readonly key: string
    readonly visible: boolean
    readonly unshowable: boolean
  }[],
  layout: readonly string[] | null,
  overrides: Readonly<Record<string, boolean>>,
  unhideable: ReadonlySet<string>
): Record<string, boolean> {
  const listed = layout === null ? null : new Set(layout)
  const out: Record<string, boolean> = {}
  for (const col of columns) {
    const shown = listed === null ? col.visible : listed.has(col.key) || unhideable.has(col.key)
    if (!shown) out[col.key] = false
  }
  Object.assign(out, overrides)
  for (const col of columns) {
    if (col.unshowable) out[col.key] = false
  }
  return out
}

/** The `columnLayout` list: the visible data keys in display order. */
export function layoutKeys(
  order: readonly string[],
  dataKeys: readonly string[],
  visibility: Readonly<Record<string, boolean>>
): string[] {
  return orderedIds(order, dataKeys).filter((key) => visibility[key] !== false)
}
