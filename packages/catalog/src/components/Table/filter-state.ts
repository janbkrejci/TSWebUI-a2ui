/**
 * Predefined filters and their "touched" state (catalog.md C36, ported from TSWebUI
 * `ts-table/index.tsx`). A predefined filter is touched once the user changes its value; "clear
 * all filters" keeps the untouched predefined filters and drops everything else. Pure helpers,
 * no React and no TanStack runtime.
 */

/** One column filter entry (structurally TanStack `ColumnFilter`). */
export interface ColumnFilterEntry {
  readonly id: string
  readonly value: unknown
}

/** The column the helpers need to know about. */
export interface FilterStateColumn {
  readonly key: string
  readonly filterable: boolean
}

/** Text of a filter value; a missing value is `""`. */
function textOf(value: unknown): string {
  return value == null ? "" : String(value)
}

function valuesOf(filters: readonly ColumnFilterEntry[]): Map<string, string> {
  return new Map(filters.map((f) => [f.id, textOf(f.value)]))
}

/**
 * The applicable predefined filters: entries whose key is a known filterable column, values as
 * strings. `onIgnored` is called with each dropped key.
 */
export function predefinedFrom(
  predefined: unknown,
  columns: readonly FilterStateColumn[],
  onIgnored?: (key: string) => void
): Record<string, string> {
  const out: Record<string, string> = {}
  if (typeof predefined !== "object" || predefined === null || Array.isArray(predefined)) {
    return out
  }
  const byKey = new Map(columns.map((c) => [c.key, c]))
  for (const [key, value] of Object.entries(predefined)) {
    const column = byKey.get(key)
    if (column === undefined || !column.filterable || value == null) {
      onIgnored?.(key)
      continue
    }
    out[key] = String(value)
  }
  return out
}

/** The predefined filters as initial column filter state (blank values left out). */
export function initialFilters(predefined: Readonly<Record<string, string>>): ColumnFilterEntry[] {
  return Object.entries(predefined)
    .filter(([, value]) => value.trim() !== "")
    .map(([id, value]) => ({ id, value }))
}

/**
 * The touched set after the filters changed from `prev` to `next`: a predefined key becomes
 * touched once its value differs between the two; touched keys stay touched.
 */
export function markTouched(
  predefined: Readonly<Record<string, string>>,
  touched: ReadonlySet<string>,
  prev: readonly ColumnFilterEntry[],
  next: readonly ColumnFilterEntry[]
): ReadonlySet<string> {
  const before = valuesOf(prev)
  const after = valuesOf(next)
  let out: Set<string> | null = null
  for (const key of Object.keys(predefined)) {
    if (touched.has(key)) continue
    if ((before.get(key) ?? "") !== (after.get(key) ?? "")) {
      out ??= new Set(touched)
      out.add(key)
    }
  }
  return out ?? touched
}

/** "Clear all filters": only the untouched predefined filters remain, at their predefined value. */
export function clearAllFilters(
  predefined: Readonly<Record<string, string>>,
  touched: ReadonlySet<string>
): ColumnFilterEntry[] {
  return initialFilters(
    Object.fromEntries(Object.entries(predefined).filter(([key]) => !touched.has(key)))
  )
}

/**
 * True when "clear all filters" would change something: the search is not blank, or an active
 * filter is not an untouched predefined filter at its predefined value.
 */
export function hasClearableFilters(
  filters: readonly ColumnFilterEntry[],
  globalFilter: string,
  predefined: Readonly<Record<string, string>>,
  touched: ReadonlySet<string>
): boolean {
  if (globalFilter.trim() !== "") return true
  for (const filter of filters) {
    const value = textOf(filter.value)
    if (value.trim() === "") continue
    const kept = Object.hasOwn(predefined, filter.id) && !touched.has(filter.id)
    if (!kept || predefined[filter.id] !== value) return true
  }
  return false
}
