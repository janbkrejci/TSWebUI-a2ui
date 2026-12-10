/**
 * Pagination (architecture.md §8.2: `page` is 1-based).
 */

/**
 * Returns page `page` (1-based) of `rows`. An invalid page becomes 1, an invalid page size
 * becomes 1 (fractions are floored); a page past the end is empty (the Table clamps).
 */
export function paginateRows<R>(rows: readonly R[], page: number, pageSize: number): R[] {
  const p = Number.isFinite(page) && page >= 1 ? Math.floor(page) : 1
  const size = Number.isFinite(pageSize) && pageSize >= 1 ? Math.floor(pageSize) : 1
  return rows.slice((p - 1) * size, p * size)
}
