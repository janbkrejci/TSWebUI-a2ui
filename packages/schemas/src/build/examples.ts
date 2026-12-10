/// <reference types="vite/types/importMeta.d.ts" />
/**
 * Component examples for Vite and Vitest (P6). The server uses `examples.node.ts` instead.
 */
import { discoverSchemas } from "../discover"
import type { DiscoveredSchema } from "../schema/discovery"
import { CatalogBuildError } from "./errors"
import { type ComponentExample, collectExamples, type ExampleEntry } from "./exampleSet"

const modules = import.meta.glob<unknown>("../components/*/examples/*.json", {
  eager: true,
  import: "default",
})

const KEY_PATTERN = /^\.\.\/components\/([^/]+)\/examples\/([^/]+)\.json$/

function entries(): ExampleEntry[] {
  return Object.entries(modules).map(([key, messages]) => {
    const match = KEY_PATTERN.exec(key)
    const component = match?.[1]
    const name = match?.[2]
    if (component === undefined || name === undefined) {
      throw new CatalogBuildError(`Unexpected example path "${key}"`)
    }
    return { component, name, messages }
  })
}

/** Examples of the given components (default: the discovered production components). */
export function loadExamples(
  components: readonly DiscoveredSchema[] = discoverSchemas()
): ComponentExample[] {
  return collectExamples(entries(), components)
}
