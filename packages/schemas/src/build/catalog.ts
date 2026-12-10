/**
 * In-memory TSWebUI catalog (architecture.md §4.3, P2). Pure: never imports `discover.ts`, so the
 * server can call it with `await discoverNode()`; the browser default lives in `browser.ts`.
 */
import { SURFACE_COMPONENT } from "@tswebui/protocol/composition"
import { PROTOCOL_VERSION, TSWEBUI_CATALOG_ID } from "@tswebui/protocol/constants"
import { isValidIdentifier } from "@tswebui/protocol/integrity"
import type { JsonObject } from "@tswebui/protocol/types"
import type { CatalogJson } from "@tswebui/protocol/validate"
import { CatalogComponentCommon } from "../schema/common"
import type { DiscoveredSchema } from "../schema/discovery"
import { toCatalogSchema } from "./catalogRefs"
import { CatalogBuildError } from "./errors"
import { basicFunctions, CLIENT_FUNCTION_DEFINITIONS, CLIENT_FUNCTION_NAMES } from "./functions"
import {
  escapePointerToken,
  isJsonObject,
  normalizeComponents,
  propsMember,
  sortKeysDeep,
  toPlainObject,
} from "./json"
import { buildRules } from "./rules"

/** `$defs` of the catalog. */
export type TswebuiCatalogDefName = "CatalogComponentCommon" | "anyComponent" | "anyFunction"

/** The TSWebUI catalog in the A2UI catalog format (`catalog_definition.json`). */
export type TswebuiCatalog = CatalogJson & {
  readonly $schema: string
  readonly $id: string
  readonly catalogId: string
  readonly protocolVersion: typeof PROTOCOL_VERSION
  readonly title: string
  readonly description: string
  /** The rules text (`buildRules`). */
  readonly instructions: string
  /** The catalog semver: the format forbids unknown top-level keys. */
  readonly metadata: { readonly extensions: { readonly tswebui: { readonly version: string } } }
  readonly components: Readonly<Record<string, JsonObject>>
  readonly functions: Readonly<Record<string, JsonObject>>
  readonly $defs: Readonly<Record<TswebuiCatalogDefName, JsonObject>>
}

export const CATALOG_TITLE = "TSWebUI A2UI Catalog"

/** Catalog semver within major `v1`; bump together with `CHANGELOG.md` (architecture.md §4.1). */
export const CATALOG_VERSION = "1.0.0"

export const CATALOG_DESCRIPTION =
  "TSWebUI component catalog for A2UI 1.0: a superset of the basic catalog (forms, tables, app shell, extras)."

const JSON_SCHEMA_DIALECT = "https://json-schema.org/draft/2020-12/schema"

/** `$defs.anyComponent`: a discriminated `oneOf`, or `{not: {}}` when there is no component. */
function anyComponent(names: readonly string[]): JsonObject {
  if (names.length === 0) {
    // `oneOf: []` is an invalid schema; `not: {}` rejects every component instead.
    return { not: {}, description: "No components are available in this build." }
  }
  return {
    oneOf: names.map((name) => ({ $ref: `#/components/${escapePointerToken(name)}` })),
    discriminator: { propertyName: "component" },
  }
}

const isComponentCommonRef = (member: unknown): boolean =>
  isJsonObject(member) &&
  typeof member.$ref === "string" &&
  member.$ref.endsWith("#/$defs/ComponentCommon")

/**
 * A component schema in the catalog format: without the `ComponentCommon` member and the top-level
 * `unevaluatedProperties` (the message envelope adds `ComponentCommon` and closes the object).
 */
function catalogComponent(name: string, schema: object): JsonObject {
  propsMember(schema, name)
  const { unevaluatedProperties: _closed, ...rest } = toPlainObject(schema)
  const allOf = Array.isArray(rest.allOf) ? rest.allOf : []
  return toCatalogSchema(
    { ...rest, allOf: allOf.filter((member) => !isComponentCommonRef(member)) },
    `#/components/${name}`
  ) as JsonObject
}

const notIdentifier = (what: string): CatalogBuildError =>
  new CatalogBuildError(`${what} is not a Unicode identifier (UAX #31)`)

/**
 * Checks the names a catalog exposes against UAX #31: component names, the top-level props of
 * each component, function names and the keys of each function's `args`.
 */
export function assertIdentifiers(
  components: Readonly<Record<string, JsonObject>>,
  functions: Readonly<Record<string, JsonObject>>
): void {
  for (const [name, schema] of Object.entries(components)) {
    if (!isValidIdentifier(name)) throw notIdentifier(`Component "${name}"`)
    const properties = propsMember(schema, name).properties
    for (const prop of isJsonObject(properties) ? Object.keys(properties) : []) {
      if (!isValidIdentifier(prop)) throw notIdentifier(`Component "${name}": prop "${prop}"`)
    }
  }
  for (const [name, definition] of Object.entries(functions)) {
    if (!isValidIdentifier(name)) throw notIdentifier(`Function "${name}"`)
    const properties = isJsonObject(definition.properties) ? definition.properties : {}
    const args = isJsonObject(properties.args) ? properties.args : {}
    const argProps = isJsonObject(args.properties) ? args.properties : {}
    for (const arg of Object.keys(argProps)) {
      if (!isValidIdentifier(arg)) throw notIdentifier(`Function "${name}": argument "${arg}"`)
    }
  }
}

/**
 * Builds the catalog JSON from the discovered components; deterministic (sorted keys).
 * `agentFunctions` are `FunctionDefinition`s of functions the agent has, for an agent that
 * advertises them; they may not reuse a name of the catalog.
 */
export function buildCatalog(
  components: readonly DiscoveredSchema[],
  agentFunctions: Readonly<Record<string, JsonObject>> = {}
): TswebuiCatalog {
  const list = normalizeComponents(components)
  const componentSchemas: Record<string, JsonObject> = {}
  for (const { name, schema } of list) {
    if (name === SURFACE_COMPONENT) {
      throw new CatalogBuildError(`Component name "${name}" is reserved by the protocol`)
    }
    componentSchemas[name] = catalogComponent(name, schema)
  }
  const functions: Record<string, JsonObject> = { ...basicFunctions() }
  for (const name of CLIENT_FUNCTION_NAMES) functions[name] = CLIENT_FUNCTION_DEFINITIONS[name]
  for (const [name, definition] of Object.entries(agentFunctions)) {
    if (Object.hasOwn(functions, name)) {
      throw new CatalogBuildError(`Function "${name}" is already in the catalog`)
    }
    functions[name] = definition
  }
  assertIdentifiers(componentSchemas, functions)
  const catalog = {
    $schema: JSON_SCHEMA_DIALECT,
    $id: TSWEBUI_CATALOG_ID,
    catalogId: TSWEBUI_CATALOG_ID,
    protocolVersion: PROTOCOL_VERSION,
    title: CATALOG_TITLE,
    description: CATALOG_DESCRIPTION,
    instructions: buildRules(list),
    metadata: { extensions: { tswebui: { version: CATALOG_VERSION } } },
    components: componentSchemas,
    functions,
    $defs: {
      CatalogComponentCommon: toCatalogSchema(
        CatalogComponentCommon,
        "#/$defs/CatalogComponentCommon"
      ) as JsonObject,
      anyComponent: anyComponent(list.map(({ name }) => name)),
      anyFunction: {
        oneOf: Object.keys(functions).map((name) => ({
          $ref: `#/functions/${escapePointerToken(name)}`,
        })),
      },
    },
  } satisfies JsonObject
  // Deep copy: the shared function definitions must never be reachable from a returned catalog.
  return sortKeysDeep(toPlainObject(catalog)) as unknown as TswebuiCatalog
}

/**
 * `catalog` for validating messages to a renderer, which sends the functions it does not have to
 * the agent: a call of a name outside the catalog is accepted with any `args` object. The catalog's
 * own functions keep their schemas.
 */
export function withOpenFunctions(catalog: TswebuiCatalog): TswebuiCatalog {
  const known = Object.keys(catalog.functions)
  const { anyFunction } = catalog.$defs
  const open: JsonObject = {
    type: "object",
    properties: {
      "@call": { type: "string", not: { enum: [...known, "@index"] } },
      args: { type: "object" },
    },
    required: ["@call"],
  }
  const branches = Array.isArray(anyFunction.oneOf) ? anyFunction.oneOf : []
  return {
    ...catalog,
    $defs: { ...catalog.$defs, anyFunction: { ...anyFunction, oneOf: [...branches, open] } },
  }
}
