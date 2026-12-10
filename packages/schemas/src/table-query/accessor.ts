/**
 * Cell access shared by filter, search and sort.
 */

/**
 * Reads the cell `key` of `row` like TanStack `accessorKey`: a dotted key (`customer.name`)
 * walks nested objects; a missing or non-object intermediate yields `undefined`.
 */
export function getCellValue(row: unknown, key: string): unknown {
  if (row === null || typeof row !== "object") return undefined
  if (!key.includes(".")) return (row as Record<string, unknown>)[key]
  let result: unknown = row
  for (const part of key.split(".")) {
    if (result === null || typeof result !== "object") return undefined
    result = (result as Record<string, unknown>)[part]
  }
  return result
}

/**
 * Compiles `getCellValue(row, key)` for one key, splitting a dotted key once instead of per
 * row. Use it in loops over many rows.
 */
export function compileAccessor(key: string): (row: unknown) => unknown {
  if (!key.includes(".")) {
    return (row) =>
      row !== null && typeof row === "object" ? (row as Record<string, unknown>)[key] : undefined
  }
  const parts = key.split(".")
  return (row) => {
    let result: unknown = row
    for (const part of parts) {
      if (result === null || typeof result !== "object") return undefined
      result = (result as Record<string, unknown>)[part]
    }
    return result
  }
}
