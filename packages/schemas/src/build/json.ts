/** Pure JSON helpers of the catalog build: plain copies, deterministic key order, props lookup. */

import type { JsonObject, JsonValue } from "@tswebui/protocol/types"
import type { DiscoveredSchema } from "../schema/discovery"
import { CatalogBuildError } from "./errors"

/** Code-unit comparison (locale independent). */
export const compareCodeUnits = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)

export const isJsonObject = (value: unknown): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/** A plain JSON copy: drops TypeBox symbols, non-enumerable keys and `undefined` values. */
export function toPlainJson(value: unknown): JsonValue {
  const text = JSON.stringify(value)
  if (text === undefined) throw new CatalogBuildError("Value is not JSON serializable")
  return JSON.parse(text) as JsonValue
}

/** A plain JSON object copy; throws when the value is not an object. */
export function toPlainObject(value: unknown): JsonObject {
  const json = toPlainJson(value)
  if (!isJsonObject(json)) throw new CatalogBuildError("Expected a JSON object")
  return json
}

/** A copy with object keys sorted by code unit at every level; arrays keep their order. */
export function sortKeysDeep<T extends JsonValue>(value: T): T
export function sortKeysDeep(value: JsonValue): JsonValue {
  if (Array.isArray(value)) return value.map((item) => sortKeysDeep(item))
  if (!isJsonObject(value)) return value
  const entries: [string, JsonValue][] = Object.keys(value)
    .sort(compareCodeUnits)
    .map((key) => [key, sortKeysDeep(value[key] as JsonValue)])
  return Object.fromEntries(entries)
}

/** The canonical text of a catalog: two-space indented JSON with a trailing newline. */
export const stringifyCatalog = (catalog: unknown): string =>
  `${JSON.stringify(catalog, null, 2)}\n`

/** The props member of a `componentSchema()` output: the `allOf` item pinning `component`. */
export function propsMember(schema: object, name: string): JsonObject {
  const allOf = (schema as { readonly allOf?: unknown }).allOf
  if (!Array.isArray(allOf)) {
    throw new CatalogBuildError(`Component "${name}": schema has no allOf`)
  }
  for (const member of allOf) {
    if (!isJsonObject(member)) continue
    const properties = member.properties
    if (!isJsonObject(properties)) continue
    const component = properties.component
    if (!isJsonObject(component) || !("const" in component)) continue
    if (component.const !== name) {
      throw new CatalogBuildError(
        `Component "${name}": schema pins component "${String(component.const)}"`
      )
    }
    return member
  }
  throw new CatalogBuildError(`Component "${name}": schema has no props member pinning component`)
}

/** A copy of the list sorted by name (code unit); throws on duplicate names. */
export function normalizeComponents(
  components: readonly DiscoveredSchema[]
): readonly DiscoveredSchema[] {
  const seen = new Set<string>()
  for (const { name } of components) {
    if (seen.has(name)) throw new CatalogBuildError(`Duplicate component name "${name}"`)
    seen.add(name)
  }
  return [...components].sort((a, b) => compareCodeUnits(a.name, b.name))
}

/** Escapes one JSON Pointer reference token (RFC 6901). */
export const escapePointerToken = (token: string): string =>
  token.replaceAll("~", "~0").replaceAll("/", "~1")

/** The composition constraints of a component schema, for the reference texts. */
export function placementOf(
  schema: object
): { readonly label: string; readonly names: readonly string[] }[] {
  const { allowedParents, allowedChildren } = schema as {
    readonly allowedParents?: readonly string[]
    readonly allowedChildren?: readonly string[]
  }
  return [
    ...(allowedParents === undefined ? [] : [{ label: "Allowed parents", names: allowedParents }]),
    ...(allowedChildren === undefined
      ? []
      : [{ label: "Allowed children", names: allowedChildren }]),
  ]
}
