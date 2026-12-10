/** Pure example collection shared by `examples.ts` (Vite) and `examples.node.ts` (fs). */
import { TSWEBUI_CATALOG_ID } from "@tswebui/protocol/constants"
import type { JsonValue } from "@tswebui/protocol/types"
import type { DiscoveredSchema } from "../schema/discovery"
import { CatalogBuildError } from "./errors"
import { compareCodeUnits, isJsonObject, toPlainJson } from "./json"

/** One example of a component (P6): a message list starting with `createSurface`. */
export type ComponentExample = {
  readonly component: string
  readonly name: string
  readonly messages: readonly JsonValue[]
}

export type ExampleEntry = {
  readonly component: string
  readonly name: string
  readonly messages: unknown
}

function checkMessages(entry: ExampleEntry): readonly JsonValue[] {
  const where = `components/${entry.component}/examples/${entry.name}.json`
  const { messages } = entry
  if (!Array.isArray(messages) || messages.length === 0) {
    throw new CatalogBuildError(`${where}: expected a non-empty message list`)
  }
  const first: unknown = messages[0]
  const createSurface = isJsonObject(first) ? first.createSurface : undefined
  if (!isJsonObject(createSurface)) {
    throw new CatalogBuildError(`${where}: the first message must be createSurface`)
  }
  if (createSurface.catalogId !== TSWEBUI_CATALOG_ID) {
    throw new CatalogBuildError(`${where}: createSurface.catalogId must be ${TSWEBUI_CATALOG_ID}`)
  }
  return toPlainJson(messages) as JsonValue[]
}

/** Keeps examples of the listed components, checks them and sorts by component, then name. */
export function collectExamples(
  entries: Iterable<ExampleEntry>,
  components: readonly DiscoveredSchema[]
): ComponentExample[] {
  const names = new Set(components.map(({ name }) => name))
  const result: ComponentExample[] = []
  for (const entry of entries) {
    if (!names.has(entry.component)) continue
    result.push({ component: entry.component, name: entry.name, messages: checkMessages(entry) })
  }
  return result.sort(
    (a, b) => compareCodeUnits(a.component, b.component) || compareCodeUnits(a.name, b.name)
  )
}
