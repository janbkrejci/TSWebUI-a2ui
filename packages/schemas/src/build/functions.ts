/**
 * Catalog functions (architecture.md §3.5, AD7) as closed 1.0 `FunctionDefinition`s: the 14 basic
 * functions come from the basic catalog, the client functions from `functions/schemas.ts`.
 * Pure: no Vite, no React, no Node APIs.
 */

import { a2uiSchemas } from "@tswebui/protocol/schemas"
import type { JsonObject } from "@tswebui/protocol/types"
import {
  CLIENT_FUNCTION_ALLOWED_CALLERS,
  CLIENT_FUNCTION_NAMES,
  CLIENT_FUNCTION_RETURN_TYPES,
  CLIENT_FUNCTION_SPECS,
  type ClientFunctionName,
  type ClientFunctionSpec,
} from "../functions/schemas"
import { toCatalogSchema } from "./catalogRefs"
import { CatalogBuildError } from "./errors"
import { isJsonObject, toPlainObject } from "./json"

export { CLIENT_FUNCTION_NAMES, type ClientFunctionName }

/** Who may call the basic functions (the upstream default). */
const BASIC_ALLOWED_CALLERS = "rendererOnly"

/** Names of the basic catalog functions, in basic catalog order. */
export const BASIC_FUNCTION_NAMES: readonly string[] = Object.freeze(
  Object.keys(a2uiSchemas.basicCatalog.functions as Readonly<Record<string, unknown>>)
)

/** A client function as a `FunctionDefinition`. */
export function functionDefinition(
  name: ClientFunctionName,
  source: ClientFunctionSpec
): JsonObject {
  return {
    type: "object",
    description: source.description,
    returnType: CLIENT_FUNCTION_RETURN_TYPES[name],
    allowedCallers: CLIENT_FUNCTION_ALLOWED_CALLERS[name],
    properties: {
      "@call": { const: name },
      args: toCatalogSchema(source.args, `#/functions/${name}/properties/args`),
    },
    required: source.argsRequired ? ["@call", "args"] : ["@call"],
  }
}

/**
 * The basic catalog's functions (already relative refs), each with an explicit
 * `allowedCallers`; `requiresUserActivation` is kept from upstream (`openUrl`).
 */
export function basicFunctions(): Readonly<Record<string, JsonObject>> {
  const source = toPlainObject(a2uiSchemas.basicCatalog.functions)
  const functions: Record<string, JsonObject> = {}
  for (const [name, definition] of Object.entries(source)) {
    if (!isJsonObject(definition)) {
      throw new CatalogBuildError(`Basic function "${name}" is not an object`)
    }
    functions[name] = { allowedCallers: BASIC_ALLOWED_CALLERS, ...definition }
  }
  if (functions.openUrl?.requiresUserActivation !== true) {
    throw new CatalogBuildError('Basic function "openUrl" must require user activation')
  }
  return functions
}

/** The client functions' definitions, keyed by name. */
export const CLIENT_FUNCTION_DEFINITIONS: Readonly<Record<ClientFunctionName, JsonObject>> =
  Object.freeze(
    Object.fromEntries(
      CLIENT_FUNCTION_NAMES.map((name) => [
        name,
        functionDefinition(name, CLIENT_FUNCTION_SPECS[name]),
      ])
    ) as Record<ClientFunctionName, JsonObject>
  )
