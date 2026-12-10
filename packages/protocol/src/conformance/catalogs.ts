/** The inline catalogs of the conformance cases as catalog documents; shared by the runners. */
import type { CatalogJson } from "../validate"
import type { JsonObject } from "./load"

const isRecord = (value: unknown): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/**
 * A component without `additionalProperties: false`: the message envelope closes the component and
 * adds `id` and the `@` keys, which such a schema would refuse.
 */
const openComponent = (schema: unknown): unknown => {
  if (!isRecord(schema) || schema.additionalProperties !== false) return schema
  const { additionalProperties: _closed, ...open } = schema
  return open
}

/**
 * Inline catalogs: `{protocolVersion}` alone means the basic catalog (undefined);
 * `{catalogSchema}` wraps the catalog; else `{catalogId, components?, functions?}`. Functions become
 * `anyFunction`, as in the official catalogs.
 */
export const normalizeInlineCatalog = (raw: JsonObject): CatalogJson | undefined => {
  const source = isRecord(raw.catalogSchema) ? raw.catalogSchema : raw
  if (typeof source.catalogId !== "string") return undefined
  const components = Object.fromEntries(
    Object.entries(isRecord(source.components) ? source.components : {}).map(([name, schema]) => [
      name,
      openComponent(schema),
    ])
  )
  const functions = isRecord(source.functions) ? source.functions : {}
  const refs = (kind: string, names: readonly string[]) =>
    names.length > 0
      ? {
          oneOf: names.map((name) => ({
            $ref: `#/${kind}/${name.replaceAll("~", "~0").replaceAll("/", "~1")}`,
          })),
        }
      : false
  return {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    catalogId: source.catalogId,
    components,
    functions,
    $defs: {
      anyComponent: refs("components", Object.keys(components)),
      anyFunction: refs("functions", Object.keys(functions)),
    },
  }
}
