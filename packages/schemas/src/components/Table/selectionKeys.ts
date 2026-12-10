/** The row keys of a Table's bound `selection` value. */

export type SelectionKey = string | number

function isSelectionKey(value: unknown): value is SelectionKey {
  return typeof value === "string" || (typeof value === "number" && Number.isFinite(value))
}

/**
 * Valid keys of a bound `selection` value: strings and finite numbers, duplicates dropped.
 * `invalid` is true when something was dropped or the value is not an array (for a warning).
 */
export function readSelectionKeys(value: unknown): { keys: SelectionKey[]; invalid: boolean } {
  if (value == null) return { keys: [], invalid: false }
  if (!Array.isArray(value)) return { keys: [], invalid: true }
  const keys: SelectionKey[] = []
  let invalid = false
  for (const item of value) {
    if (isSelectionKey(item) && !keys.includes(item)) keys.push(item)
    else invalid = true
  }
  return { keys, invalid }
}
