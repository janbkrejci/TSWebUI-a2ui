/**
 * Row identity for Table (catalog.md C36 `rowKey`): each row gets a unique TanStack row id from
 * its `rowKey` value, falling back to the row index when the value is missing, invalid or a
 * duplicate.
 */
import { compileAccessor } from "@tswebui/schemas/table-query/accessor"

export type RowKeyValue = string | number

export interface RowIdentity {
  /** Unique TanStack row ids, one per row. */
  readonly ids: readonly string[]
  /** Semantic keys (the rowKey value, or the index on fallback) for action payloads. */
  readonly keys: readonly RowKeyValue[]
}

const warned = new Set<string>()

function warnOnce(where: string, message: string): void {
  if (warned.has(where)) return
  warned.add(where)
  console.warn(`[${where}] ${message}`)
}

function isKey(value: unknown): value is RowKeyValue {
  return (
    (typeof value === "string" && value !== "") ||
    (typeof value === "number" && Number.isFinite(value))
  )
}

/**
 * Computes row ids. `indices[i]` is the original position of `rows[i]` in the bound array (used
 * as the fallback key); it defaults to `i`.
 */
export function computeRowIds(
  rows: readonly Record<string, unknown>[],
  rowKey: string,
  where: string,
  indices?: readonly number[]
): RowIdentity {
  const read = compileAccessor(rowKey)
  const values = rows.map((row) => read(row))
  const counts = new Map<string, number>()
  for (const value of values) {
    if (isKey(value)) counts.set(String(value), (counts.get(String(value)) ?? 0) + 1)
  }
  const ids: string[] = []
  const keys: RowKeyValue[] = []
  const used = new Set<string>()
  let duplicates = false
  // Valid unique keys claim their id first, so a fallback never steals one.
  for (const value of values) {
    if (isKey(value) && counts.get(String(value)) === 1) used.add(String(value))
  }
  values.forEach((value, i) => {
    const index = indices?.[i] ?? i
    if (isKey(value) && counts.get(String(value)) === 1) {
      ids.push(String(value))
      keys.push(value)
      return
    }
    if (isKey(value)) duplicates = true
    let id = String(index)
    for (let n = 1; used.has(id); n++) id = `${index}#${n}`
    used.add(id)
    ids.push(id)
    keys.push(index)
  })
  if (duplicates) warnOnce(where, `duplicate rowKey "${rowKey}" values, those rows use their index`)
  return { ids, keys }
}
