/**
 * Shared helpers of the two discovery entry points (`discover.ts` for Vite and Vitest,
 * `discover.node.ts` for the server under `tsx`). No imports, so both can use it.
 */

/** Folders starting with this prefix are internal (test infrastructure) components. */
export const INTERNAL_COMPONENT_PREFIX = "_"

export type DiscoverOptions = {
  /** Includes internal components such as `_Probe`; default false (production catalog). */
  readonly includeInternal?: boolean
}

/** A discovered component schema, keyed by the component (= folder) name. */
export type DiscoveredSchema = { readonly name: string; readonly schema: object }

export const isInternalComponent = (name: string): boolean =>
  name.startsWith(INTERNAL_COMPONENT_PREFIX)

/**
 * Drops internal components unless `includeInternal` is set, sorts by name (code unit order,
 * locale independent) and throws on duplicate names.
 */
export function selectComponents<T extends { readonly name: string }>(
  items: Iterable<T>,
  options: DiscoverOptions = {}
): T[] {
  const seen = new Set<string>()
  const result: T[] = []
  for (const item of items) {
    if (seen.has(item.name)) throw new Error(`Duplicate component name "${item.name}"`)
    seen.add(item.name)
    if (options.includeInternal !== true && isInternalComponent(item.name)) continue
    result.push(item)
  }
  return result.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
}
