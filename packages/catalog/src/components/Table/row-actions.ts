/**
 * Row action helpers for Table (catalog.md C36 T4): the row item scope (architecture.md C2), the
 * click filter update, the selected rows of the bulk action, the `rowMenu` / `bulkMenu` item
 * validation and the `rowActions` item validation (G7). No React here.
 */

import type { ColumnFiltersState, RowSelectionState } from "@tanstack/react-table"
import { type Action, isDataBinding, type JsonValue } from "@tswebui/protocol/types"
import { TONES, type ToneT } from "@tswebui/schemas/schema/constants"
import type { RowIdentity } from "./rowIds"

/** A `rowMenu` / `bulkMenu` item after validation. */
export interface ResolvedMenuItem {
  readonly id: string
  readonly label: string
  readonly icon: string | undefined
  readonly tone: ToneT | undefined
  /** The `confirmation` dialog config; undefined dispatches at once. */
  readonly confirmation: Record<string, unknown> | undefined
}

/** A `rowActions` item after validation (G7). */
export interface ResolvedRowAction {
  readonly icon: string
  readonly label: string
  readonly tone: ToneT | undefined
  /** The action as given; it resolves at dispatch in the row item scope. */
  readonly action: Action
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/** The `path` of the `rows` DataBinding, when `rows` is bound. */
export function rowsPathOf(def: unknown): string | undefined {
  if (!isRecord(def)) return undefined
  const rows = def.rows
  return isDataBinding(rows) ? rows["@path"] : undefined
}

/**
 * The item scope of the row at `index` of the bound array (C2): `<rows path>/<index>`, so relative
 * paths in an action context resolve against the row. Undefined when `rows` is not bound.
 */
export function itemScope(rowsPath: string | undefined, index: number): string | undefined {
  if (rowsPath === undefined) return undefined
  if (rowsPath === "/") return `/${index}`
  return `${rowsPath.replace(/\/$/, "")}/${index}`
}

/**
 * Column filters after a click on a cell of a `clickFilterColumns` column (as TS): the column's
 * filter is replaced by the cell value, or removed when the value is empty.
 */
export function clickFilterUpdate(
  prev: ColumnFiltersState,
  key: string,
  raw: unknown
): ColumnFiltersState {
  const value = raw == null ? "" : String(raw)
  const rest = prev.filter((f) => f.id !== key)
  return value === "" ? rest : [...rest, { id: key, value }]
}

/** The selected rows present in the bound array, in data order (the bulk action `rows`). */
export function selectedRowsOf(
  rows: readonly Record<string, unknown>[],
  identity: RowIdentity,
  rowSelection: RowSelectionState
): JsonValue[] {
  const out: JsonValue[] = []
  rows.forEach((row, i) => {
    const id = identity.ids[i]
    // The rows come from the JSON data model, so they are JSON values.
    if (id !== undefined && rowSelection[id] === true) out.push(row as JsonValue)
  })
  return out
}

/**
 * Valid items of `rowMenu` / `bulkMenu`: a non-empty string `id` (the first item wins on a
 * duplicate), a string `label` (falling back to the id), the icon as given, a known tone and an
 * object `confirmation`.
 * Invalid items are dropped with a warning.
 */
export function menuItemsOf(
  value: unknown,
  where: string,
  name: string,
  warn: (id: string, message: string) => void
): ResolvedMenuItem[] {
  if (!Array.isArray(value)) {
    if (value !== undefined) warn(`${where}:${name}`, `[${where}] ${name} is not an array, ignored`)
    return []
  }
  const out: ResolvedMenuItem[] = []
  const seen = new Set<string>()
  value.forEach((item: unknown, index) => {
    if (!isRecord(item) || typeof item.id !== "string" || item.id === "" || seen.has(item.id)) {
      warn(`${where}:${name}.${index}`, `[${where}] invalid ${name} item at ${index}, ignored`)
      return
    }
    seen.add(item.id)
    const tone =
      typeof item.tone === "string" && (TONES as readonly string[]).includes(item.tone)
        ? (item.tone as ToneT)
        : undefined
    if (item.tone !== undefined && tone === undefined) {
      warn(`${where}:${name}.${index}.tone`, `[${where}] unknown ${name} item tone, ignored`)
    }
    const confirmation = isRecord(item.confirmation) ? item.confirmation : undefined
    if (item.confirmation !== undefined && confirmation === undefined) {
      warn(
        `${where}:${name}.${index}.confirmation`,
        `[${where}] ${name} item confirmation is not an object, ignored`
      )
    }
    out.push({
      id: item.id,
      label: typeof item.label === "string" && item.label !== "" ? item.label : item.id,
      icon: typeof item.icon === "string" ? item.icon : undefined,
      tone,
      confirmation,
    })
  })
  return out
}

/**
 * Valid items of `rowActions` (G7): a non-empty string `icon`, a record `action`, a string `label`
 * (falling back to the icon) and a known tone. Invalid items are dropped with a warning.
 */
export function rowActionItemsOf(
  value: unknown,
  where: string,
  warn: (id: string, message: string) => void
): ResolvedRowAction[] {
  if (!Array.isArray(value)) {
    if (value !== undefined) {
      warn(`${where}:rowActions`, `[${where}] rowActions is not an array, ignored`)
    }
    return []
  }
  const out: ResolvedRowAction[] = []
  value.forEach((item: unknown, index) => {
    if (
      !isRecord(item) ||
      typeof item.icon !== "string" ||
      item.icon === "" ||
      !isRecord(item.action)
    ) {
      warn(
        `${where}:rowActions.${index}`,
        `[${where}] invalid rowActions item at ${index}, ignored`
      )
      return
    }
    const tone =
      typeof item.tone === "string" && (TONES as readonly string[]).includes(item.tone)
        ? (item.tone as ToneT)
        : undefined
    if (item.tone !== undefined && tone === undefined) {
      warn(`${where}:rowActions.${index}.tone`, `[${where}] unknown rowActions item tone, ignored`)
    }
    out.push({
      icon: item.icon,
      label: typeof item.label === "string" && item.label !== "" ? item.label : item.icon,
      tone,
      // A record from the props of the component, typed by its schema as an Action.
      action: item.action as unknown as Action,
    })
  })
  return out
}
