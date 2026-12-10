/// <reference types="vite/types/importMeta.d.ts" />
/**
 * Schema discovery for Vite and Vitest (convention P1): every `components/<Name>/schema.ts`
 * exports its `schema`. Node uses `discover.node.ts` instead (no `import.meta.glob`).
 */
import { type DiscoveredSchema, type DiscoverOptions, selectComponents } from "./schema/discovery"

const schemas = import.meta.glob<object>("./components/*/schema.ts", {
  eager: true,
  import: "schema",
})

const KEY_PATTERN = /^\.\/components\/([^/]+)\/schema\.ts$/

const discovered: readonly DiscoveredSchema[] = Object.entries(schemas).map(([key, schema]) => {
  const name = KEY_PATTERN.exec(key)?.[1]
  if (name === undefined) throw new Error(`Unexpected schema module path "${key}"`)
  return { name, schema }
})

/** `{name, schema}` of every component, sorted by name; internal (`_`) ones only with `includeInternal`. */
export function discoverSchemas(options?: DiscoverOptions): DiscoveredSchema[] {
  return selectComponents(discovered, options)
}
