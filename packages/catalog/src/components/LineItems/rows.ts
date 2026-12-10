/**
 * The pure row model of LineItems (catalog.md C50): rows are plain JSON objects, every operation
 * returns a new array and never mutates its input (the data model value is shared). No React, no
 * DOM, so Vitest covers it directly.
 */
import { formatPointer, parsePointer } from "@tswebui/protocol/pointer"
import type { JsonValue } from "@tswebui/protocol/types"

export type Row = { readonly [key: string]: JsonValue }

function isRow(value: unknown): value is Row {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

/** The rows of a data model value: an array's elements, a non-object element as `{}`; else []. */
export function readRows(value: unknown): Row[] {
  if (!Array.isArray(value)) return []
  return value.map((row: unknown) => (isRow(row) ? row : {}))
}

/** A fresh copy of `template` (deep, so rows never share nested objects); `{}` for a non-object. */
export function createRow(template: unknown): Row {
  return isRow(template) ? (structuredClone(template) as Row) : {}
}

/** `rows` with `row` inserted at `index` (clamped to 0..length). */
export function insertRow<T>(rows: readonly T[], index: number, row: T): T[] {
  const at = Math.max(0, Math.min(index, rows.length))
  return [...rows.slice(0, at), row, ...rows.slice(at)]
}

/** `rows` without the element at `index`; the same elements for an index out of range. */
export function removeRow<T>(rows: readonly T[], index: number): T[] {
  if (index < 0 || index >= rows.length) return [...rows]
  return [...rows.slice(0, index), ...rows.slice(index + 1)]
}

/** `rows` with the element at `from` moved to `to` (both clamped to the list). */
export function moveRow<T>(rows: readonly T[], from: number, to: number): T[] {
  if (from < 0 || from >= rows.length) return [...rows]
  const target = Math.max(0, Math.min(to, rows.length - 1))
  const next = [...rows]
  const [item] = next.splice(from, 1)
  next.splice(target, 0, item as T)
  return next
}

/** `rows` with `row[key]` set to `value` at `index`; the other rows are kept as they are. */
export function setCell(rows: readonly Row[], index: number, key: string, value: JsonValue): Row[] {
  return rows.map((row, i) => (i === index ? { ...row, [key]: value } : row))
}

/**
 * Where a JSON Pointer of the row array at `arrayPath` points after the rows changed: `newIndex`
 * maps an old row index to the new one, or to undefined for a removed row. A pointer at or under a
 * row follows it, every other pointer stays.
 */
export function movePointer(
  pointer: string,
  arrayPath: string,
  newIndex: (index: number) => number | undefined
): string | undefined {
  // Keys of a server map; one that is no pointer names no row.
  if (!pointer.startsWith("/")) return pointer
  const base = parsePointer(arrayPath)
  const path = parsePointer(pointer)
  const segment = path[base.length]
  if (segment === undefined || !/^\d+$/.test(segment)) return pointer
  if (!base.every((part, i) => part === path[i])) return pointer
  const index = newIndex(Number(segment))
  if (index === undefined) return undefined
  return formatPointer([...base, String(index), ...path.slice(base.length + 1)])
}

/**
 * The target index of a row dropped into insertion slot `slot` (a gap counted before the dragged
 * row is removed, as `insertionIndex` of the Kanban dnd model returns it).
 */
export function dropTarget(from: number, slot: number): number {
  return slot > from ? slot - 1 : slot
}
