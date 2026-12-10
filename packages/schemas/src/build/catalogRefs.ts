/**
 * The catalog form of schema references. Apart from `json.ts`, because it reads the vendored A2UI
 * schemas and the client bundle loads `json.ts`.
 */

import { a2uiSchemas } from "@tswebui/protocol/schemas"
import type { JsonValue } from "@tswebui/protocol/types"
import { COMMON_TYPES_ID } from "../schema/common"
import { CatalogBuildError } from "./errors"
import { isJsonObject, toPlainJson } from "./json"

const COMMON_PREFIX = `${COMMON_TYPES_ID}#/$defs/`

const commonDefs = a2uiSchemas.commonTypes.$defs as Readonly<Record<string, unknown>>

/** The catalog form of one `$ref`; throws for a ref a catalog cannot carry. */
function catalogRef(ref: string, at: string): string {
  if (ref.startsWith("#/")) return ref
  if (!ref.startsWith(COMMON_PREFIX)) {
    throw new CatalogBuildError(`${at}: $ref "${ref}" cannot be expressed in the catalog`)
  }
  const name = ref.slice(COMMON_PREFIX.length)
  if (!Object.hasOwn(commonDefs, name)) {
    throw new CatalogBuildError(`${at}: common type "${name}" does not exist in A2UI 1.0`)
  }
  return `common_types.json#/$defs/${name}`
}

/** A deep plain copy of a schema with the catalog format's relative `common_types.json` refs. */
export function toCatalogSchema(value: unknown, at = "#"): JsonValue {
  const translate = (node: JsonValue, where: string): JsonValue => {
    if (Array.isArray(node)) return node.map((item, i) => translate(item, `${where}/${i}`))
    if (!isJsonObject(node)) return node
    return Object.fromEntries(
      Object.entries(node).map(([key, item]) => [
        key,
        key === "$ref" && typeof item === "string"
          ? catalogRef(item, `${where}/${key}`)
          : translate(item as JsonValue, `${where}/${key}`),
      ])
    )
  }
  return translate(toPlainJson(value), at)
}
