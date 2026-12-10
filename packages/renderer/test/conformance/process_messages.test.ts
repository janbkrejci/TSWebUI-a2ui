/**
 * Conformance adapter for the official `process_messages` action (architecture.md §10.3).
 *
 * Each case applies its messages to a fresh SurfaceStore and returns a projection of the store
 * shaped like the case's `expect`, so the runner's exact JSON comparison works.
 *
 * The store itself is lenient. In the product, catalog validation runs in the client before the
 * store and strict topology checks live in `@tswebui/protocol/integrity`. For
 * `strictMode: true` cases this adapter emulates that strict pipeline with the same building
 * blocks: the integrity rules, the schemas and the function names of the case's catalogs and the
 * candidate topology, all checked before the message is applied, so a refused message
 * leaves the surface unchanged. A step's `validationConfig` turns the topology rules on with its
 * own relaxations. A refused message is turned into the outgoing error and compared with
 * `rendererError`. A surface is projected from the components as received (`wire`).
 */

import { callsIn, isSystemCall } from "@tswebui/protocol/catalogs"
import { normalizeInlineCatalog } from "@tswebui/protocol/conformance/catalogs"
import { type ConformanceCase, casesFor } from "@tswebui/protocol/conformance/load"
import {
  describeErrorMismatch,
  formatReport,
  formatValue,
  jsonEqual,
  runCase,
  runConformance,
} from "@tswebui/protocol/conformance/run"
import { BASIC_CATALOG_ID } from "@tswebui/protocol/constants"
import {
  createGenericErrorMessage,
  createValidationFailedMessage,
  ERROR_CODES,
  type GenericErrorCode,
} from "@tswebui/protocol/errors"
import {
  basicChildRefs,
  checkMessageIntegrity,
  checkTopology,
  INTEGRITY_ISSUE_CODES,
  INTEGRITY_WIRE_CODES,
  type IntegrityIssue,
  isValidIdentifier,
} from "@tswebui/protocol/integrity"
import { formatPointer } from "@tswebui/protocol/pointer"
import { a2uiSchemas } from "@tswebui/protocol/schemas"
import { type ComponentDef, INDEX_FUNCTION } from "@tswebui/protocol/types"
import { type A2uiValidator, type CatalogJson, createValidator } from "@tswebui/protocol/validate"
import { describe, expect, it } from "vitest"
import { SurfaceStore, SurfaceStoreError } from "../../src/core/surfaceStore"
import { liftEnvelope } from "./notation"

type Obj = { readonly [key: string]: unknown }

const isObject = (value: unknown): value is Obj =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const TOPOLOGY_MESSAGES: { readonly [code: string]: string } = {
  [INTEGRITY_ISSUE_CODES.MISSING_ROOT]: "Missing root component",
  [INTEGRITY_ISSUE_CODES.CYCLE]: "Circular reference detected",
  [INTEGRITY_ISSUE_CODES.DANGLING_REFERENCE]: "Dangling reference",
  [INTEGRITY_ISSUE_CODES.ORPHAN]: "Orphaned component",
}

function messagesOf(testCase: ConformanceCase): unknown[] {
  const raw = testCase.input.messages
  if (Array.isArray(raw)) return raw
  if (isObject(raw) && Array.isArray(raw.messages)) return raw.messages
  throw new Error(`${testCase.id}: 'messages' must be an array or {messages: [...]}`)
}

function inlineCatalogsOf(testCase: ConformanceCase): Obj[] {
  const raw = testCase.input.catalogs ?? []
  if (!Array.isArray(raw) || !raw.every(isObject)) {
    throw new Error(`${testCase.id}: 'catalogs' must be an array of objects`)
  }
  return [...raw]
}

/** Fixture ids of the suite that name the basic catalog. */
const BASIC_FIXTURE_IDS = [
  "basic",
  "test-catalog-v10",
  "https://a2ui.org/catalogs/basic/v1/catalog.json",
  BASIC_CATALOG_ID,
]

const clientValidator = createValidator()

/** The catalogs of a case, the basic one under every fixture id included, and their validator. */
interface CaseCatalogs {
  readonly byId: ReadonlyMap<string, CatalogJson>
  readonly validator: A2uiValidator
}

const catalogsCache = new Map<string, CaseCatalogs>()

function catalogsOf(testCase: ConformanceCase): CaseCatalogs {
  const inline = inlineCatalogsOf(testCase)
  if (isObject(testCase.input.catalog)) inline.push(testCase.input.catalog)
  const key = JSON.stringify(inline)
  const cached = catalogsCache.get(key)
  if (cached !== undefined) return cached
  const basic = a2uiSchemas.basicCatalog as CatalogJson
  const byId = new Map(BASIC_FIXTURE_IDS.map((id) => [id, { ...basic, catalogId: id }]))
  for (const raw of inline) {
    const catalog = normalizeInlineCatalog(raw)
    if (catalog !== undefined) byId.set(catalog.catalogId, catalog)
  }
  // The validator has the official basic catalog built in.
  const catalogs = [...byId.values()].filter((c) => c.catalogId !== BASIC_CATALOG_ID)
  const entry = { byId, validator: createValidator({ catalogs }) }
  catalogsCache.set(key, entry)
  return entry
}

/** A message refused by the store or by the emulated strict pipeline. */
class Refused extends Error {
  override readonly name = "Refused"
  constructor(
    readonly category: string,
    readonly code: string,
    message: string,
    readonly surfaceId: string | undefined,
    readonly path?: string
  ) {
    super(message)
  }
}

interface TopologyRules {
  readonly allowOrphans: boolean
  readonly allowDangling: boolean
}

const STRICT: TopologyRules = { allowOrphans: false, allowDangling: false }

/** The rules of one step: its `validationConfig` (strict defaults), else the case's mode. */
function topologyRules(strict: boolean, config: unknown): TopologyRules | undefined {
  if (isObject(config)) {
    return {
      allowOrphans: config.allowOrphanComponents === true,
      allowDangling: config.allowDanglingReferences === true,
    }
  }
  return strict ? STRICT : undefined
}

const surfaceIdOf = (message: Obj): string | undefined => {
  for (const value of Object.values(message)) {
    if (isObject(value) && typeof value.surfaceId === "string") return value.surfaceId
  }
  return undefined
}

/** Category and wire code of an integrity issue; a cycle is a recursion error (the YAML decides). */
function refuseIssue(issue: IntegrityIssue, surfaceId: string | undefined): Refused {
  const label = TOPOLOGY_MESSAGES[issue.code]
  const message = label === undefined ? issue.message : `${label}: ${issue.message}`
  if (issue.code === INTEGRITY_ISSUE_CODES.CYCLE) {
    return new Refused("IntegrityError", "RECURSION_LIMIT_EXCEEDED", message, surfaceId)
  }
  const code = INTEGRITY_WIRE_CODES[issue.code]
  const category = code === ERROR_CODES.INTEGRITY_ERROR ? "IntegrityError" : "ValidationError"
  return new Refused(category, code, message, surfaceId, issue.pointer)
}

/**
 * Strict mode: every function a component calls is a system function or in its catalog. An unknown
 * catalog is left to the validator.
 */
function checkFunctionNames(
  components: readonly unknown[],
  surfaceId: string | undefined,
  catalogId: unknown,
  { byId }: CaseCatalogs
): void {
  for (const { call, path } of callsIn(components)) {
    const name = call["@call"]
    const functions = byId.get(String(call.catalogId ?? catalogId))?.functions
    const problem = isSystemCall(call)
      ? name !== INDEX_FUNCTION && `Unrecognized system function '${name}'`
      : !isValidIdentifier(name)
        ? `Function name '${name}' is not a valid UAX #31 identifier`
        : isObject(functions) &&
          !Object.hasOwn(functions, name) &&
          `Unrecognized function '${name}'`
    if (problem === false) continue
    throw new Refused(
      "ValidationError",
      ERROR_CODES.VALIDATION_FAILED,
      problem,
      surfaceId,
      `/components${formatPointer(path)}`
    )
  }
}

/** The checks of the strict pipeline that run before a message is applied. */
function checkBefore(
  store: SurfaceStore,
  message: unknown,
  rules: TopologyRules | undefined,
  strict: boolean,
  catalogs: CaseCatalogs
): void {
  if (!isObject(message)) return
  const surfaceId = surfaceIdOf(message)
  if (strict) {
    const [issue] = checkMessageIntegrity(message)
    if (issue !== undefined) throw refuseIssue(issue, surfaceId)
  }
  const payload = isObject(message.createSurface)
    ? message.createSurface
    : isObject(message.updateComponents)
      ? message.updateComponents
      : undefined
  const components =
    payload !== undefined && Array.isArray(payload.components) ? payload.components : undefined
  if (components === undefined) return
  if (strict) {
    const existing = surfaceId === undefined ? undefined : store.get(surfaceId)
    const catalogId = isObject(message.createSurface)
      ? (message.createSurface.catalogId ?? "")
      : existing?.catalogId
    checkFunctionNames(components, surfaceId, catalogId, catalogs)
    if (typeof catalogId === "string") {
      const result = catalogs.validator.validateServerMessageByComponent(message, catalogId)
      if (!result.valid) {
        throw new Refused(
          result.code === ERROR_CODES.VALIDATION_FAILED ? "ValidationError" : "CatalogError",
          result.code,
          // The suite quotes names with apostrophes.
          result.message.replaceAll('"', "'"),
          surfaceId,
          "path" in result ? result.path : undefined
        )
      }
    }
  }
  if (rules === undefined) return
  // The candidate state: the surface's components with this message's applied on top.
  const existing = surfaceId === undefined ? undefined : store.get(surfaceId)
  const merged = new Map<string, ComponentDef>()
  for (const def of existing?.components() ?? []) merged.set(def.id, def)
  for (const def of components) {
    if (isObject(def) && typeof def.id === "string") merged.set(def.id, def as ComponentDef)
  }
  const issues = checkTopology([...merged.values()], basicChildRefs)
  const [issue] = issues.filter(
    (i) =>
      !(rules.allowOrphans && i.code === INTEGRITY_ISSUE_CODES.ORPHAN) &&
      !(rules.allowDangling && i.code === INTEGRITY_ISSUE_CODES.DANGLING_REFERENCE) &&
      // Root may arrive later in a stream; a surface without root is not rendered yet.
      i.code !== INTEGRITY_ISSUE_CODES.MISSING_ROOT
  )
  // Without root every component is an orphan until root arrives (incremental streaming).
  if (issue !== undefined && (merged.has("root") || issue.code !== INTEGRITY_ISSUE_CODES.ORPHAN)) {
    throw refuseIssue(issue, surfaceId)
  }
  const [violation] = catalogs.validator.checkComposition(components, {
    catalogId: String(payload?.catalogId ?? existing?.catalogId ?? ""),
    components: existing?.componentIds().map((id) => existing.getEntry(id)?.wire) ?? [],
  })
  if (violation !== undefined) {
    const kind = isObject(message.createSurface) ? "createSurface" : "updateComponents"
    const path = `/${kind}/components${violation.path}`
    throw new Refused("ValidationError", violation.code, violation.message, surfaceId, path)
  }
}

/** Applies one message; a store refusal becomes a Refused. */
function apply(
  store: SurfaceStore,
  received: unknown,
  rules: TopologyRules | undefined,
  strict: boolean,
  catalogs: CaseCatalogs
): void {
  const message = liftEnvelope(
    received,
    (id) => store.get(String(id))?.catalogId,
    (catalogId, name) => {
      const components = catalogs.byId.get(catalogId)?.components
      return isObject(components) ? components[name] : undefined
    }
  )
  checkBefore(store, message, rules, strict, catalogs)
  try {
    store.apply(message)
  } catch (error) {
    if (!(error instanceof SurfaceStoreError)) throw error
    const surfaceId = error.surfaceId ?? (isObject(message) ? surfaceIdOf(message) : undefined)
    throw new Refused(error.category, error.code, error.message, surfaceId, error.path)
  }
}

/** The outgoing error of a refusal, built with the protocol builders and schema-checked. */
function rendererErrorOf(refused: Refused): Obj {
  const surfaceId = refused.surfaceId ?? ""
  const message =
    refused.code === ERROR_CODES.VALIDATION_FAILED ||
    refused.code === ERROR_CODES.UNALLOWED_PARENT ||
    refused.code === ERROR_CODES.UNALLOWED_CHILD
      ? createValidationFailedMessage(
          surfaceId,
          { path: refused.path ?? "/", message: refused.message },
          refused.code
        )
      : createGenericErrorMessage(
          // A suite code outside ERROR_CODES (RECURSION_LIMIT_EXCEEDED) is a generic code too.
          refused.code as GenericErrorCode,
          surfaceId,
          refused.message
        )
  const result = clientValidator.validateClientMessage(message)
  if (!result.valid) throw new Error(`renderer error is not valid: ${result.message}`)
  return message as unknown as Obj
}

/** Compares a refusal with `expectError`; returns the mismatch or null. */
function errorMismatch(expected: unknown, error: unknown): string | null {
  const basic = describeErrorMismatch(expected, error)
  if (basic !== null || !isObject(expected) || !(error instanceof Refused)) return basic
  if (expected.surfaceId !== undefined && expected.surfaceId !== error.surfaceId) {
    return `expected surfaceId ${formatValue(expected.surfaceId)}, got ${formatValue(error.surfaceId)}`
  }
  const want = expected.rendererError
  if (!isObject(want)) return null
  const got = rendererErrorOf(error)
  if (got.version !== want.version)
    return `expected rendererError version ${formatValue(want.version)}`
  const wantError = isObject(want.error) ? want.error : {}
  const gotError = isObject(got.error) ? got.error : {}
  for (const [key, value] of Object.entries(wantError)) {
    const actual = gotError[key]
    const ok =
      key === "message"
        ? String(actual).includes(String(value))
        : key === "path"
          ? // The suite's paths are relative to the payload of the message.
            String(actual).endsWith(String(value))
          : actual === value
    if (!ok) {
      return `expected rendererError.error.${key} ${formatValue(value)}, got ${formatValue(actual)}`
    }
  }
  return null
}

/** Copies keys with `@@` unescaped, recursively; the stored literal is the unescaped key. */
function unescapeLiterals(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(unescapeLiterals)
  if (!isObject(value)) return value
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key.startsWith("@@") ? key.slice(1) : key,
      unescapeLiterals(item),
    ])
  )
}

/**
 * A component as the store keeps it: the received definition with literal keys unescaped and
 * without `@catalogId`, which the suite does not list.
 */
function stored(wire: Obj): Obj {
  const out: { [key: string]: unknown } = {}
  for (const [key, value] of Object.entries(wire)) {
    if (key !== "@catalogId") out[key] = unescapeLiterals(value)
  }
  return out
}

/** Picks the expected keys; an expected `null` stands for an absent key. */
function pick(def: Obj | undefined, expected: unknown): unknown {
  if (def === undefined) return null
  if (!isObject(expected)) return def
  return Object.fromEntries(
    Object.keys(expected).map((key) => [
      key,
      Object.hasOwn(def, key) ? def[key] : expected[key] === null ? null : undefined,
    ])
  )
}

/** Projects surfaces onto the keys of `expect.surfaces`. */
function project(store: SurfaceStore, expected: unknown): unknown {
  if (!isObject(expected) || Object.keys(expected).some((key) => key !== "surfaces")) {
    throw new Error(`unsupported expectation ${formatValue(expected)}`)
  }
  const surfaces = expected.surfaces
  if (!isObject(surfaces)) throw new Error("'expect.surfaces' must be an object")
  const result: { [id: string]: unknown } = {}
  for (const [id, keys] of Object.entries(surfaces)) {
    if (!isObject(keys)) throw new Error(`'expect.surfaces.${id}' must be an object`)
    const surface = store.get(id)
    const storedOf = (cid: string): Obj | undefined => {
      const entry = surface?.getEntry(cid)
      return entry === undefined ? undefined : stored(entry.wire ?? entry.def)
    }
    const view: { [key: string]: unknown } = {}
    for (const [key, want] of Object.entries(keys)) {
      if (key === "exists") {
        view[key] = surface !== undefined
        continue
      }
      if (surface === undefined) {
        view[key] = null
        continue
      }
      switch (key) {
        case "sendDataModel":
          view[key] = surface.sendDataModel
          break
        case "metadata":
          view[key] = surface.metadata
          break
        case "dataModel":
          view[key] = surface.data.get("/")
          break
        case "components": {
          const ids = surface.componentIds()
          view[key] = Array.isArray(want)
            ? ids.map((cid, index) => pick(storedOf(cid), want[index]))
            : isObject(want)
              ? Object.fromEntries(
                  Object.entries(want).map(([cid, w]) => [cid, pick(storedOf(cid), w)])
                )
              : ids.map(storedOf)
          break
        }
        default:
          throw new Error(`unsupported surface expectation key '${key}'`)
      }
    }
    result[id] = view
  }
  return { surfaces: result }
}

function newStore(testCase: ConformanceCase): SurfaceStore {
  return new SurfaceStore({ supportedCatalogIds: catalogsOf(testCase).byId.keys() })
}

const STEP_KEYS: readonly string[] = [
  "messages",
  "payload",
  "expect",
  "expectError",
  "validationConfig",
]

function adapter(testCase: ConformanceCase): unknown {
  const strict = testCase.input.strictMode === true
  const store = newStore(testCase)
  const catalogs = catalogsOf(testCase)
  const steps = testCase.input.steps
  if (steps === undefined) {
    const rules = topologyRules(strict, testCase.input.validationConfig)
    try {
      for (const message of messagesOf(testCase)) apply(store, message, rules, strict, catalogs)
    } catch (error) {
      const expected = testCase.expected.expectError
      if (expected !== undefined && error instanceof Refused) {
        const mismatch = errorMismatch(expected, error)
        if (mismatch !== null) throw new Error(mismatch)
      }
      throw error
    }
    return "expect" in testCase.expected ? project(store, testCase.expected.expect) : undefined
  }
  if (!Array.isArray(steps)) throw new Error("'steps' must be an array")
  steps.forEach((step: unknown, index) => {
    if (!isObject(step)) throw new Error(`step ${index} must be an object`)
    for (const key of Object.keys(step)) {
      if (!STEP_KEYS.includes(key)) throw new Error(`step ${index}: unsupported key '${key}'`)
    }
    const rules = topologyRules(strict, step.validationConfig ?? testCase.input.validationConfig)
    const raw = step.messages ?? step.payload
    const messages = Array.isArray(raw) ? raw : []
    let refused: unknown
    try {
      for (const message of messages) apply(store, message, rules, strict, catalogs)
    } catch (error) {
      if (!(error instanceof Refused)) throw error
      refused = error
    }
    // A top-level `expectError` belongs to the last step; the runner sees the refusal.
    const last = index === steps.length - 1 ? testCase.expected.expectError : undefined
    if (last !== undefined && refused !== undefined) {
      const mismatch = errorMismatch(last, refused)
      throw mismatch === null ? refused : new Error(mismatch)
    }
    if (step.expectError !== undefined) {
      if (refused === undefined) throw new Error(`step ${index}: expected an error`)
      const mismatch = errorMismatch(step.expectError, refused)
      if (mismatch !== null) throw new Error(`step ${index}: ${mismatch}`)
    } else if (refused !== undefined) {
      throw new Error(`step ${index}: unexpected error ${(refused as Error).message}`)
    }
    if (step.expect !== undefined) {
      const actual = project(store, step.expect)
      if (!jsonEqual(actual, step.expect)) {
        throw new Error(
          `step ${index}: expected ${formatValue(step.expect)}, got ${formatValue(actual)}`
        )
      }
    }
  })
  return "expect" in testCase.expected ? project(store, testCase.expected.expect) : undefined
}

const cases = casesFor("process_messages")

describe("conformance process_messages", () => {
  for (const testCase of cases) {
    it.skipIf(testCase.skipReason !== null)(testCase.id, async () => {
      const result = await runCase(testCase, adapter)
      expect(result.status, result.status === "failed" ? result.failure.message : "").toBe("passed")
    })
  }

  it("passes the whole action", async () => {
    const report = await runConformance("process_messages", adapter)
    console.info(formatReport(report))
    expect(report.failures).toEqual([])
    expect(report.total).toBe(86)
    expect(report.skipped).toEqual([])
    expect(report.passed).toBe(86)
  })

  it("selects the message processor cases", () => {
    const files = new Set(cases.map((c) => c.file))
    expect([...files].sort()).toEqual([
      "composition_constraints.yaml",
      "message_processor_v1_0.yaml",
      "reserved_keys.yaml",
    ])
  })

  it("fails a case whose expectation does not hold", async () => {
    const find = (name: string): ConformanceCase => {
      const found = cases.find((c) => c.name === name)
      if (found === undefined) throw new Error(`${name} not selected`)
      return found
    }
    const inline = find("test_v10_create_surface_inline_initialization")
    const wrongData: ConformanceCase = {
      ...inline,
      expected: { expect: { surfaces: { s_v10: { dataModel: { counter: 43 } } } } },
    }
    expect((await runCase(wrongData, adapter)).status).toBe("failed")
    const duplicate = find("test_batch_duplicate_component_ids_in_same_message_error")
    const wrongCode: ConformanceCase = {
      ...duplicate,
      expected: {
        expectError: {
          category: "IntegrityError",
          rendererError: { version: "1.0", error: { code: "VALIDATION_FAILED" } },
        },
      },
    }
    expect((await runCase(wrongCode, adapter)).status).toBe("failed")
    const deleted = find("test_update_components_on_deleted_surface_error")
    const steps = deleted.input.steps as Obj[]
    const wrongStep: ConformanceCase = {
      ...deleted,
      input: {
        ...deleted.input,
        steps: [{ ...steps[0], expect: { surfaces: { s_del: { exists: true } } } }, steps[1]],
      },
    }
    expect((await runCase(wrongStep, adapter)).status).toBe("failed")
  })
})
