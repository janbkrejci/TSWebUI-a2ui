import { Ajv2020, type ErrorObject, type ValidateFunction } from "ajv/dist/2020"
import addFormats from "ajv-formats"
import {
  type CatalogScope,
  callsIn,
  catalogOfCall,
  catalogOfComponent,
  catalogProblem,
  isSystemCall,
} from "./catalogs"
import {
  type ComponentSchemaOf,
  type CompositionIssue,
  checkComposition,
  hasConstraints,
} from "./composition"
import { BASIC_CATALOG_ID } from "./constants"
import { type ComponentValidator, ERROR_CODES, toValidationFailed } from "./errors"
import { formatPointer } from "./pointer"
import { a2uiSchemaIds, a2uiSchemas, type JsonSchemaDocument } from "./schemas"
import { type FunctionCall, INDEX_FUNCTION } from "./types"
import { unsupportedVersion } from "./version"

/**
 * Placeholder URI the official schemas use for "the catalog of this surface":
 * `agent_to_renderer.json` refers to `catalog.json#/$defs/anyComponent` and `common_types.json` to
 * `catalog.json#/$defs/anyFunction`, both relative to their `/specification/v1_0/` `$id`s.
 */
export const CATALOG_PLACEHOLDER_ID = "https://a2ui.org/specification/v1_0/catalog.json"

/**
 * Where the basic catalog's relative `common_types.json` refs resolve when the catalog is
 * registered under its own `$id` (`…/v1_0/catalogs/basic/catalog.json`).
 */
export const BASIC_COMMON_TYPES_ID =
  "https://a2ui.org/specification/v1_0/catalogs/basic/common_types.json"

/** A catalog JSON Schema document (official catalog format, architecture §1.12). */
export type CatalogJson = JsonSchemaDocument & { readonly catalogId: string }

export type ValidatorOptions = {
  /** Catalogs next to the basic one. */
  readonly catalogs?: readonly CatalogJson[]
}

export type ValidationErrorCode =
  | typeof ERROR_CODES.VALIDATION_FAILED
  | typeof ERROR_CODES.CATALOG_NOT_SUPPORTED
  | typeof ERROR_CODES.CATALOG_NOT_FOUND

export type ValidationResult =
  | { readonly valid: true }
  | {
      readonly valid: false
      readonly code: typeof ERROR_CODES.VALIDATION_FAILED
      /** JSON Pointer into the validated message or batch (toValidationFailed, architecture §3.9). */
      readonly path: string
      /** Short English description of the selected error (R2). */
      readonly message: string
      /** Raw Ajv errors (allErrors). */
      readonly errors: readonly ErrorObject[]
    }
  | {
      readonly valid: false
      readonly code: typeof ERROR_CODES.CATALOG_NOT_SUPPORTED
      /** The unsupported-catalog text. */
      readonly message: string
      /** Always empty. */
      readonly errors: readonly ErrorObject[]
    }
  | {
      readonly valid: false
      /** A component or a function call whose catalog cannot be resolved. */
      readonly code: typeof ERROR_CODES.CATALOG_NOT_FOUND
      /** JSON Pointer to the component or the call. */
      readonly path: string
      readonly message: string
      /** Always empty. */
      readonly errors: readonly ErrorObject[]
    }

/**
 * A message with another protocol version fails with VALIDATION_FAILED at `/version`
 * (`/<i>/version` in a batch) before anything else is checked.
 *
 * `catalogId` is the surface's catalog, "" for a surface without one. A component is checked against
 * the catalog it names (`@catalogId`), else the surface's, and so is a function call (`./catalogs`).
 */
export type A2uiValidator = {
  /** catalogIds this validator accepts (the basic catalog plus every option catalog). */
  readonly catalogIds: readonly string[]
  validateServerMessage(message: unknown, catalogId: string): ValidationResult
  /** Validates an array of messages against the list schema with one catalog. */
  validateServerBatch(batch: unknown, catalogId: string): ValidationResult
  validateClientMessage(message: unknown): ValidationResult
  /**
   * Validates one component against the schema its `component` names (RD14, the dev/test path):
   * one compiled schema per name, compiled lazily, never a `oneOf` over the catalog. Paths are
   * relative to the component; an unknown name is exactly one `Unknown component` failure.
   */
  validateComponent(component: unknown, catalogId: string): ValidationResult
  /**
   * Validates a server message like `validateServerMessage`, but checks the envelope without the
   * component union and each `createSurface` and `updateComponents` component by its name
   * (`validateComponent`). Returns the first failure, its path from the root of the message.
   */
  validateServerMessageByComponent(message: unknown, catalogId: string): ValidationResult
  /**
   * The composition violations (`allowedParents`, `allowedChildren`) of a message's components on a
   * surface: its `catalogId` ("" for none) and its components before the message, in wire form.
   * For a message that passed the validation; compiles no schema.
   */
  checkComposition(
    components: readonly unknown[],
    surface: { readonly catalogId: string; readonly components: Iterable<unknown> }
  ): readonly CompositionIssue[]
}

type CompiledCatalog = {
  readonly ajv: Ajv2020
  readonly message: ValidateFunction
  readonly batch: ValidateFunction
  /** Validates one component against its own catalog branch (for toValidationFailed). */
  readonly component: ComponentValidator
  /** agent_to_renderer with `anyComponent` replaced by a bare `{id, component}` shape. */
  readonly envelope: ValidateFunction
}

/**
 * Stands in for `anyComponent` in the envelope schema: the component itself is validated by name.
 * `$defs/Component` closes the component with `unevaluatedProperties: false`, so the stand-in must
 * evaluate every property itself.
 */
const COMPONENT_ENVELOPE = {
  type: "object",
  required: ["id", "component"],
  properties: { id: { type: "string" }, component: { type: "string" } },
  additionalProperties: true,
} as const

const basicCatalog = a2uiSchemas.basicCatalog as CatalogJson

/**
 * R1 (architecture §13): `discriminator: true` was tried first. Ajv 8.20 rejects the official
 * basic catalog with "discriminator: oneOf subschemas (or referenced schemas) must have
 * properties/component", because the basic components declare `component` inside `allOf`.
 * Fallback per R1: no discriminator and `strict: false` (catalog documents also carry
 * non-schema keywords such as `catalogId`, `components` and `functions`). Plain `oneOf` still
 * selects the right branch because every component pins `component` with `const`; all official
 * `test/cases` pass with this setup (validate.test.ts).
 *
 * The project Ajv factory: a fresh Ajv2020 with ajv-formats and no data-mutating options
 * (no removeAdditional, useDefaults or coerceTypes). No schemas are registered; callers add
 * the official documents they need (for example `a2uiSchemas.commonTypes`).
 */
export function createAjv(): Ajv2020 {
  const ajv = new Ajv2020({ strict: false, discriminator: false, allErrors: true })
  addFormats(ajv)
  return ajv
}

const getCompiled = (ajv: Ajv2020, id: string): ValidateFunction => {
  const fn = ajv.getSchema(id)
  if (fn === undefined) throw new Error(`Schema not registered: ${id}`)
  return fn
}

const withDefs = (catalog: CatalogJson, defs: Readonly<Record<string, unknown>>): CatalogJson => ({
  ...catalog,
  $defs: { ...(catalog.$defs as Record<string, unknown> | undefined), ...defs },
})

/** Registers the placeholder catalog and the official documents the agent schemas reference. */
const registerCatalog = (ajv: Ajv2020, catalog: CatalogJson, basic: CatalogJson): void => {
  ajv.addSchema({ ...catalog, $id: CATALOG_PLACEHOLDER_ID })
  if (catalog.catalogId !== BASIC_CATALOG_ID) {
    // Lets other catalogs $ref basic components and functions by their absolute URL. Under its own
    // `$id` the basic catalog's relative `common_types.json` refs resolve to a sibling URI.
    ajv.addSchema({ ...basic })
    ajv.addSchema({ ...a2uiSchemas.commonTypes, $id: BASIC_COMMON_TYPES_ID })
  }
  ajv.addSchema({ ...a2uiSchemas.commonTypes })
  ajv.addSchema({ ...a2uiSchemas.agentToRenderer })
  ajv.addSchema({ ...a2uiSchemas.agentToRendererList })
}

/**
 * The compiled schema of one component name. A catalog component does not include ComponentCommon
 * (`@accessibility`, `@metadata`, `@catalogId`): `agent_to_renderer.json#/$defs/Component` adds it
 * and closes the object.
 */
const compileComponent = (ajv: Ajv2020, escapedName: string): ValidateFunction =>
  ajv.compile({
    allOf: [
      { $ref: `${a2uiSchemaIds.commonTypes}#/$defs/ComponentCommon` },
      { $ref: `${CATALOG_PLACEHOLDER_ID}#/components/${escapedName}` },
      { properties: { component: { not: { const: "Surface" } } } },
    ],
    unevaluatedProperties: false,
  })

const compileCatalog = (catalog: CatalogJson, basic = basicCatalog): CompiledCatalog => {
  // One Ajv instance per catalog: the placeholder URI resolves to a different document each time.
  const ajv = createAjv()
  registerCatalog(ajv, catalog, basic)
  const components: unknown = catalog.components
  const branches = new Map<string, ValidateFunction | undefined>()
  const component: ComponentValidator = (name, value) => {
    if (typeof components !== "object" || components === null) return undefined
    if (!Object.hasOwn(components, name)) return undefined
    if (!branches.has(name)) {
      const escaped = name.replaceAll("~", "~0").replaceAll("/", "~1")
      branches.set(name, compileComponent(ajv, escaped))
    }
    const fn = branches.get(name)
    if (fn === undefined) return undefined
    // Copy: Ajv reuses `fn.errors` on the next call.
    return fn(value) === true ? [] : [...(fn.errors ?? [])]
  }
  // Compiled on first use: the by-name path never compiles the `anyComponent` union.
  let message: ValidateFunction | undefined
  let batch: ValidateFunction | undefined
  let envelope: ValidateFunction | undefined
  return {
    ajv,
    component,
    get message() {
      message ??= getCompiled(ajv, a2uiSchemaIds.agentToRenderer)
      return message
    },
    get batch() {
      batch ??= getCompiled(ajv, a2uiSchemaIds.agentToRendererList)
      return batch
    },
    get envelope() {
      if (envelope === undefined) {
        const envAjv = createAjv()
        registerCatalog(envAjv, withDefs(catalog, { anyComponent: COMPONENT_ENVELOPE }), basic)
        envelope = getCompiled(envAjv, a2uiSchemaIds.agentToRenderer)
      }
      return envelope
    },
  }
}

const run = (
  fn: ValidateFunction,
  data: unknown,
  component?: ComponentValidator
): ValidationResult => {
  if (fn(data) === true) return { valid: true }
  const errors = [...(fn.errors ?? [])]
  const failure = toValidationFailed(errors, data, { validateComponent: component })
  return {
    valid: false,
    code: ERROR_CODES.VALIDATION_FAILED,
    path: failure.path,
    message: failure.message,
    errors,
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const failed = (
  path: string,
  message: string,
  errors: readonly ErrorObject[] = []
): ValidationResult => ({
  valid: false,
  code: ERROR_CODES.VALIDATION_FAILED,
  path,
  message,
  errors,
})

const byName = (compiled: CompiledCatalog, value: unknown): ValidationResult => {
  if (!isRecord(value) || typeof value.component !== "string") {
    return failed(
      "/component",
      'Missing or invalid property "component"; expected a component name.'
    )
  }
  const name = value.component
  const errors = compiled.component(name, value)
  if (errors === undefined) return failed("/component", `Unknown component "${name}".`)
  if (errors.length === 0) return { valid: true }
  const failure = toValidationFailed(errors, value)
  const label =
    typeof value.id === "string" ? `Component "${value.id}" (${name})` : `Component (${name})`
  return failed(failure.path, `${label}: ${failure.message}`, errors)
}

const notSupported = (catalogId: string): ValidationResult => ({
  valid: false,
  code: ERROR_CODES.CATALOG_NOT_SUPPORTED,
  message: `Catalog not supported: ${catalogId}`,
  errors: [],
})

/**
 * Stands in for `anyFunction`: a call with any name and any arguments (`@index` stays the system
 * function's, so the FunctionCall `oneOf` matches exactly once).
 */
const OPEN_FUNCTION = {
  type: "object",
  properties: {
    "@call": { type: "string", not: { const: "@index" } },
    args: { type: "object" },
    catalogId: { type: "string" },
  },
} as const

/**
 * The catalog functions in the renderer-to-agent schema: `callAgentFunction` names agent functions
 * that no renderer catalog lists.
 */
const AGENT_FUNCTION_PLACEHOLDER = {
  $id: CATALOG_PLACEHOLDER_ID,
  $defs: { anyFunction: OPEN_FUNCTION },
} as const

/** Where a catalog with open functions keeps its own `anyFunction`. */
const OWN_FUNCTIONS = "ownFunctions"

/** A catalog whose components accept any function call; each call is then checked on its own. */
const withAnyFunction = (catalog: CatalogJson): CatalogJson => {
  const defs = isRecord(catalog.$defs) ? catalog.$defs : {}
  return withDefs(catalog, {
    anyFunction: OPEN_FUNCTION,
    [OWN_FUNCTIONS]: defs.anyFunction ?? false,
  })
}

/** Checks the components and the calls of one catalog separately: they may mix catalogs. */
type MixedCatalog = {
  readonly components: CompiledCatalog
  readonly call: (call: FunctionCall) => ValidationResult
}

const compileMixed = (catalog: CatalogJson): MixedCatalog => {
  const components = compileCatalog(withAnyFunction(catalog), withAnyFunction(basicCatalog))
  const functions = isRecord(catalog.functions) ? catalog.functions : {}
  const compiled = new Map<string, ValidateFunction>()
  const compile = (pointer: string): ValidateFunction => {
    let fn = compiled.get(pointer)
    if (fn === undefined) {
      fn = components.ajv.compile({
        allOf: [
          { $ref: `${a2uiSchemaIds.commonTypes}#/$defs/FunctionCommon` },
          { $ref: `${CATALOG_PLACEHOLDER_ID}#${pointer}` },
        ],
        unevaluatedProperties: false,
      })
      compiled.set(pointer, fn)
    }
    return fn
  }
  return {
    components,
    call: (call) => {
      const name = call["@call"]
      if (Object.hasOwn(functions, name)) {
        return run(compile(formatPointer(["functions", name])), call)
      }
      // A catalog may accept functions it does not list (those of the agent).
      return compile(`/$defs/${OWN_FUNCTIONS}`)(call) === true
        ? { valid: true }
        : failed("", `Unrecognized function '${name}'`)
    },
  }
}

/** Catalog registry with one lazy compilation per catalog. */
const catalogRegistry = (extra: readonly CatalogJson[]) => {
  const registry = new Map<string, CatalogJson>([[BASIC_CATALOG_ID, basicCatalog]])
  for (const catalog of extra) {
    if (registry.has(catalog.catalogId)) {
      throw new Error(`Duplicate catalogId: ${catalog.catalogId}`)
    }
    registry.set(catalog.catalogId, catalog)
  }
  const agentOnly = new Map(
    [...registry].map(([id, catalog]) => [id, agentOnlyFunctions(catalog)] as const)
  )
  const anyAgentOnly = [...agentOnly.values()].some((names) => names.size > 0)
  /**
   * The failure of a component that calls an `agentOnly` function: `allowedCallers` is not JSON
   * Schema, so it is checked after it. A call without `catalogId` runs in `catalogId`.
   */
  const boundaryFailure = (
    message: unknown,
    catalogId: string,
    at = ""
  ): ValidationResult | undefined => {
    if (!anyAgentOnly) return undefined
    const refused = (call: Record<string, unknown>): boolean => {
      const name = call["@call"]
      const own = typeof call.catalogId === "string" ? call.catalogId : catalogId
      return typeof name === "string" && (agentOnly.get(own)?.has(name) ?? false)
    }
    for (const [prefix, components] of componentLists(message)) {
      const found = findCall(components, [], refused)
      if (found !== undefined) {
        return failed(
          `${at}${prefix}${formatPointer(found.path)}`,
          `Function "${found.name}" is agentOnly; a component cannot call it.`
        )
      }
    }
    return undefined
  }
  const cache = new Map<string, CompiledCatalog>()
  const forCatalog = (catalogId: string): CompiledCatalog | undefined => {
    const catalog = registry.get(catalogId)
    if (catalog === undefined) return undefined
    let compiled = cache.get(catalogId)
    if (compiled === undefined) {
      compiled = compileCatalog(catalog)
      cache.set(catalogId, compiled)
    }
    return compiled
  }
  const mixed = new Map<string, MixedCatalog>()
  const mixedCatalog = (catalogId: string): MixedCatalog => {
    let compiled = mixed.get(catalogId)
    if (compiled === undefined) {
      const catalog = registry.get(catalogId)
      if (catalog === undefined) throw new Error(`Catalog not registered: ${catalogId}`)
      compiled = compileMixed(catalog)
      mixed.set(catalogId, compiled)
    }
    return compiled
  }
  /** The result of a message that mixes catalogs (`isMixed`). */
  const validateMixed = (message: unknown, catalogId: string): ValidationResult => {
    const surface = forCatalog(catalogId === "" ? BASIC_CATALOG_ID : catalogId)
    if (surface === undefined) return notSupported(catalogId)
    const lists = componentLists(message)
    const scope: CatalogScope = {
      surfaceId: surfaceIdOf(message),
      catalogId,
      has: (id) => registry.has(id),
    }
    const envelope = run(surface.envelope, message)
    if (!envelope.valid) return envelope
    for (const [prefix, components] of lists) {
      const problem = catalogProblem(components, scope)
      if (problem !== undefined) {
        return {
          valid: false,
          code: ERROR_CODES.CATALOG_NOT_FOUND,
          path: `${prefix}${problem.path}`,
          message: problem.message,
          errors: [],
        }
      }
      for (const [i, component] of components.entries()) {
        const failure = mixedFailure(component as Record<string, unknown>, scope)
        if (failure !== undefined) return under(`${prefix}/${i}`, failure)
      }
    }
    return boundaryFailure(message, catalogId) ?? { valid: true }
  }
  /** The failure of one component and its calls; every catalog resolves. */
  const mixedFailure = (
    component: Record<string, unknown>,
    scope: CatalogScope
  ): ValidationResult | undefined => {
    const own = catalogOfComponent(component, scope).catalogId ?? ""
    const result = byName(mixedCatalog(own).components, component)
    if (!result.valid) return result
    for (const { call, path } of callsIn(component)) {
      const checked = isSystemCall(call)
        ? systemCall(call)
        : mixedCatalog(catalogOfCall(call, scope).catalogId ?? "").call(call)
      if (!checked.valid) return under(formatPointer(path), checked)
    }
    return undefined
  }
  const constrained = [...registry.values()].some(
    ({ components }) => isRecord(components) && Object.values(components).some(hasConstraints)
  )
  /** The composition issues of `components` on a surface (`A2uiValidator.checkComposition`). */
  const composition: A2uiValidator["checkComposition"] = (components, surface) => {
    if (!constrained) return []
    const scope: CatalogScope = {
      surfaceId: "",
      catalogId: surface.catalogId,
      has: (id) => registry.has(id),
    }
    const schemaOf: ComponentSchemaOf = (component) => {
      const schemas = registry.get(catalogOfComponent(component, scope).catalogId ?? "")?.components
      return isRecord(schemas) && Object.hasOwn(schemas, component.component)
        ? schemas[component.component]
        : undefined
    }
    return checkComposition(components, surface.components, schemaOf)
  }
  return { ids: [...registry.keys()], forCatalog, boundaryFailure, validateMixed, composition }
}

/** The failure moved under `prefix`; `/` is the failing value itself. */
const under = (prefix: string, result: ValidationResult): ValidationResult =>
  "path" in result
    ? { ...result, path: `${prefix}${result.path === "/" ? "" : result.path}` }
    : result

/** The component schema checks the arguments of `@index`; no other system function exists. */
const systemCall = (call: FunctionCall): ValidationResult =>
  call["@call"] === INDEX_FUNCTION
    ? { valid: true }
    : failed("", `Unrecognized system function '${call["@call"]}'`)

const surfaceIdOf = (message: unknown): string => {
  if (!isRecord(message)) return ""
  const payload = message.createSurface ?? message.updateComponents
  return isRecord(payload) && typeof payload.surfaceId === "string" ? payload.surfaceId : ""
}

/** True when a component or a call of the message has another catalog than `catalogId`, or none. */
const isMixed = (message: unknown, catalogId: string): boolean => {
  if (catalogId === "") return true
  const differs = (own: unknown) => own !== undefined && own !== catalogId
  return componentLists(message).some(([, components]) =>
    components.some((component) => {
      if (isRecord(component) && differs(component["@catalogId"])) return true
      for (const { call } of callsIn(component)) if (differs(call.catalogId)) return true
      return false
    })
  )
}

/** Components a message carries: `updateComponents` and inline `createSurface` ones. */
const componentLists = (message: unknown): [string, unknown[]][] => {
  if (!isRecord(message)) return []
  const lists: [string, unknown[]][] = []
  for (const kind of ["createSurface", "updateComponents"]) {
    const payload = message[kind]
    if (isRecord(payload) && Array.isArray(payload.components)) {
      lists.push([`/${kind}/components`, payload.components])
    }
  }
  return lists
}

/** The failure of a message with another protocol version; `at` is the message's own pointer. */
const versionFailure = (message: unknown, at = ""): ValidationResult | undefined => {
  const problem = unsupportedVersion(message)
  return problem === undefined ? undefined : failed(`${at}/version`, problem)
}

/** Names of a catalog's functions that only the agent may call. */
const agentOnlyFunctions = (catalog: CatalogJson): ReadonlySet<string> => {
  const functions = isRecord(catalog.functions) ? catalog.functions : {}
  return new Set(
    Object.keys(functions).filter((name) => {
      const definition = functions[name]
      return isRecord(definition) && definition.allowedCallers === "agentOnly"
    })
  )
}

/** The first call in `value` that `refused` names: its path and function. */
const findCall = (
  value: unknown,
  path: readonly string[],
  refused: (call: Record<string, unknown>) => boolean
): { readonly path: readonly string[]; readonly name: string } | undefined => {
  if (Array.isArray(value)) {
    for (const [i, item] of value.entries()) {
      const found = findCall(item, [...path, String(i)], refused)
      if (found !== undefined) return found
    }
    return undefined
  }
  if (!isRecord(value)) return undefined
  if (refused(value)) return { path, name: String(value["@call"]) }
  for (const [key, item] of Object.entries(value)) {
    // `@metadata` holds free data, never a call.
    if (key === "@metadata") continue
    const found = findCall(item, [...path, key], refused)
    if (found !== undefined) return found
  }
  return undefined
}

/** Creates a validator for A2UI 1.0 messages. */
export function createValidator(options: ValidatorOptions = {}): A2uiValidator {
  const catalogs = catalogRegistry(options.catalogs ?? [])

  let client: ValidateFunction | undefined
  const forClient = (): ValidateFunction => {
    if (client === undefined) {
      const ajv = createAjv()
      ajv.addSchema({ ...AGENT_FUNCTION_PLACEHOLDER })
      ajv.addSchema({ ...a2uiSchemas.commonTypes })
      ajv.addSchema({ ...a2uiSchemas.rendererToAgent })
      client = getCompiled(ajv, a2uiSchemaIds.rendererToAgent)
    }
    return client
  }

  const validateServerMessage = (message: unknown, catalogId: string): ValidationResult => {
    const refused = versionFailure(message)
    if (refused !== undefined) return refused
    if (isMixed(message, catalogId)) return catalogs.validateMixed(message, catalogId)
    const compiled = catalogs.forCatalog(catalogId)
    if (compiled === undefined) return notSupported(catalogId)
    const result = run(compiled.message, message, compiled.component)
    return result.valid ? (catalogs.boundaryFailure(message, catalogId) ?? result) : result
  }

  return {
    catalogIds: catalogs.ids,
    checkComposition: catalogs.composition,
    validateServerMessage,
    validateServerBatch(batch, catalogId) {
      for (const [i, message] of Array.isArray(batch) ? batch.entries() : []) {
        const refused = versionFailure(message, `/${i}`)
        if (refused !== undefined) return refused
      }
      if (Array.isArray(batch) && batch.some((message) => isMixed(message, catalogId))) {
        for (const [i, message] of batch.entries()) {
          const result = validateServerMessage(message, catalogId)
          if (!result.valid) return under(`/${i}`, result)
        }
        return { valid: true }
      }
      const compiled = catalogs.forCatalog(catalogId)
      if (compiled === undefined) return notSupported(catalogId)
      const result = run(compiled.batch, batch, compiled.component)
      if (!result.valid || !Array.isArray(batch)) return result
      for (const [i, message] of batch.entries()) {
        const failure = catalogs.boundaryFailure(message, catalogId, `/${i}`)
        if (failure !== undefined) return failure
      }
      return result
    },
    validateClientMessage(message) {
      return versionFailure(message) ?? run(forClient(), message)
    },
    validateComponent(component, catalogId) {
      const compiled = catalogs.forCatalog(catalogId)
      return compiled ? byName(compiled, component) : notSupported(catalogId)
    },
    validateServerMessageByComponent(message, catalogId) {
      const refused = versionFailure(message)
      if (refused !== undefined) return refused
      if (isMixed(message, catalogId)) return catalogs.validateMixed(message, catalogId)
      const compiled = catalogs.forCatalog(catalogId)
      if (compiled === undefined) return notSupported(catalogId)
      const envelope = run(compiled.envelope, message)
      if (!envelope.valid) return envelope
      for (const [prefix, components] of componentLists(message)) {
        for (const [i, component] of components.entries()) {
          const result = byName(compiled, component)
          if (!result.valid && result.code === ERROR_CODES.VALIDATION_FAILED) {
            return { ...result, path: `${prefix}/${i}${result.path}` }
          }
        }
      }
      return catalogs.boundaryFailure(message, catalogId) ?? { valid: true }
    },
  }
}
