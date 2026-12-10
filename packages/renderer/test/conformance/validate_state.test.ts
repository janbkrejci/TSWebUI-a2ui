/**
 * Renderer runner for the 1.0 `validate` cases that carry renderer state.
 *
 * The protocol `validate` runner checks only that such a message is valid and ignores the
 * expected surface state (and its skip list sends the stateful error cases here). This runner
 * applies each step's `payload` (or `messages`) to a `SurfaceStore`, renders the surface view
 * (`resolvedView`, `checkView` from `./basicCatalog`) and compares only the expected keys:
 * `dataModel`, `components`, `isValid`, `validationErrors`, `validationResults` and
 * `validationResult` (the first failing result, only the keys the case lists).
 *
 * Error categories follow the cases: a pointer the data model refuses is a `DataError`, a
 * function failure while rendering a component a `ValidationError`, an integrity issue of a
 * strict-mode message an `IntegrityError` or a `RecursionError` (global depth limit).
 * Skips live in `SKIPPED` below, not in `skip/validate.json`, which the protocol runner reads.
 */
import { type ConformanceCase, casesFor } from "@tswebui/protocol/conformance/load"
import { formatValue, jsonEqual, runCase } from "@tswebui/protocol/conformance/run"
import { BASIC_CATALOG_ID } from "@tswebui/protocol/constants"
import { ERROR_CODES } from "@tswebui/protocol/errors"
import { checkMessageIntegrity, MAX_NESTING_DEPTH } from "@tswebui/protocol/integrity"
import { describe, expect, it } from "vitest"
import { createBasicFunctionRegistry } from "../../src/core/functions/basic/index"
import { FunctionRegistry, type FunctionScope } from "../../src/core/functions/registry"
import type { Surface } from "../../src/core/surface"
import { SurfaceStore, SurfaceStoreError } from "../../src/core/surfaceStore"
import { basicCatalog, checkView, collectingContext, resolvedView } from "./basicCatalog"
import { liftEnvelope } from "./notation"

type Obj = { readonly [key: string]: unknown }

const isObject = (value: unknown): value is Obj =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/** Cases this runner does not run, with the reason (Czech, like the skip lists). */
const SKIPPED: Readonly<Record<string, string>> = {
  "expressions.yaml#test_expression_parser_nested_function_call":
    "D34: formatCurrency zobrazuje měnu vždy ISO kódem (USD 49.99), případ čeká symbol $",
  "functions.yaml#test_function_format_currency_locale_and_symbol":
    "D34: formatCurrency zobrazuje měnu vždy ISO kódem (USD 1,234.50), případ čeká symbol $",
}

const STATE_KEYS = [
  "dataModel",
  "components",
  "isValid",
  "validationErrors",
  "validationResults",
  "validationResult",
] as const

/** An error with the conformance category the case expects. */
class CategorizedError extends Error {
  readonly category: string
  readonly code: string | undefined

  constructor(category: string, message: string, code?: string) {
    super(message)
    this.category = category
    this.code = code
  }
}

const hasState = (value: unknown): boolean =>
  isObject(value) &&
  isObject(value.surfaces) &&
  Object.values(value.surfaces).some(
    (surface) => isObject(surface) && STATE_KEYS.some((key) => key in surface)
  )

/** Files whose 1.0 validate cases all need the renderer (the plan's list for V1-T02). */
const RENDERER_FILES: readonly string[] = [
  "data_deletion.yaml",
  "validation_result.yaml",
  "index_function.yaml",
  "expressions.yaml",
  "functions.yaml",
  "message_processor_v1_0.yaml",
]

/** True for a 1.0 validate case whose expectation (top level or a step) needs renderer state. */
function needsRenderer(testCase: ConformanceCase): boolean {
  if (RENDERER_FILES.includes(testCase.file)) return true
  if (hasState(testCase.expected.expect)) return true
  const steps = Array.isArray(testCase.input.steps) ? testCase.input.steps : []
  return steps.some((step) => isObject(step) && hasState(step.expect))
}

/** The renderer-side error cases the protocol skip list hands to this task. */
const deferredHere = (testCase: ConformanceCase): boolean =>
  testCase.skipReason?.includes("V1-T02") === true

const cases: readonly ConformanceCase[] = casesFor("validate")
  .filter((c) => needsRenderer(c) || deferredHere(c))
  .map((c) => ({ ...c, skipReason: SKIPPED[c.id] ?? null }))

/** The inline catalogs of a case, by id. */
const inlineCatalogs = (testCase: ConformanceCase): ReadonlyMap<string, Obj> => {
  const raw = Array.isArray(testCase.input.catalogs) ? testCase.input.catalogs : []
  return new Map(raw.filter(isObject).map((catalog) => [String(catalog.catalogId), catalog]))
}

const BASIC_IDS: readonly string[] = ["basic", BASIC_CATALOG_ID]

function newStore(testCase: ConformanceCase): SurfaceStore {
  return new SurfaceStore({
    supportedCatalogIds: [...BASIC_IDS, ...inlineCatalogs(testCase).keys()],
  })
}

/** The functions a surface's calls find: an inline catalog implements none. */
function functionsOf(surface: Surface): FunctionScope {
  const basic = createBasicFunctionRegistry()
  const none = new FunctionRegistry()
  const catalogs = (id: string) => (id === "" ? undefined : BASIC_IDS.includes(id) ? basic : none)
  return { registry: catalogs(surface.catalogId), catalogs }
}

/** Nesting depth of a JSON value (a scalar is 0, `{}` and `[]` are 1). */
function depthOf(value: unknown): number {
  if (Array.isArray(value)) return 1 + Math.max(0, ...value.map(depthOf))
  if (isObject(value)) return 1 + Math.max(0, ...Object.values(value).map(depthOf))
  return 0
}

/**
 * Applies one message, mapping store and integrity failures to the conformance categories.
 * Strict mode emulates the strict pipeline before the store (like the `process_messages`
 * runner): the integrity checker, plus the global recursion limit of `MAX_NESTING_DEPTH` levels
 * on a component, which the integrity checker enforces only for data model values.
 */
function apply(store: SurfaceStore, message: unknown, strict: boolean): void {
  if (strict && isObject(message) && isObject(message.updateComponents)) {
    const components = message.updateComponents.components
    for (const def of Array.isArray(components) ? components : []) {
      const depth = depthOf(def)
      if (depth > MAX_NESTING_DEPTH) {
        throw new CategorizedError(
          "RecursionError",
          `Global recursion limit exceeded: component nested ${depth} levels deep (limit ${MAX_NESTING_DEPTH}).`
        )
      }
    }
  }
  if (strict) {
    const [issue] = checkMessageIntegrity(message)
    if (issue !== undefined) {
      const category = issue.message.startsWith("Global recursion limit exceeded")
        ? "RecursionError"
        : "IntegrityError"
      throw new CategorizedError(category, issue.message)
    }
  }
  try {
    store.apply(message)
  } catch (error) {
    if (!(error instanceof SurfaceStoreError)) throw error
    // The store reports a pointer the data model refuses as a failed updateDataModel.path.
    const dataError =
      error.code === ERROR_CODES.VALIDATION_FAILED && error.path === "/updateDataModel/path"
    throw new CategorizedError(dataError ? "DataError" : error.category, error.message, error.code)
  }
}

/** The view of every surface the expectation names, limited to its keys. */
function project(store: SurfaceStore, expected: unknown): unknown {
  if (!isObject(expected) || !isObject(expected.surfaces)) {
    throw new Error(`unsupported expectation ${formatValue(expected)}`)
  }
  const catalog = basicCatalog()
  const surfaces: Record<string, unknown> = {}
  for (const [id, keys] of Object.entries(expected.surfaces)) {
    if (!isObject(keys)) throw new Error(`'expect.surfaces.${id}' must be an object`)
    const surface = store.get(id)
    if (surface === undefined) {
      surfaces[id] = null
      continue
    }
    const errors: Error[] = []
    const ctx = collectingContext(surface, functionsOf(surface), errors)
    const components = resolvedView(surface, catalog, ctx)
    const checks = checkView(surface, catalog, ctx)
    const out: Record<string, unknown> = {}
    for (const [key, want] of Object.entries(keys)) {
      const perComponent = (read: (id: string, wantOne: unknown) => unknown) =>
        isObject(want)
          ? Object.fromEntries(Object.entries(want).map(([cid, w]) => [cid, read(cid, w)]))
          : want
      switch (key) {
        case "dataModel":
          out[key] = surface.data.get("/")
          break
        case "components":
          out[key] = perComponent((cid, w) => {
            const view = components.get(cid)
            if (view === undefined) return null
            return isObject(w) ? Object.fromEntries(Object.keys(w).map((k) => [k, view[k]])) : view
          })
          break
        case "isValid":
          out[key] = perComponent((cid) => checks.get(cid)?.isValid ?? null)
          break
        case "validationErrors":
          out[key] = perComponent((cid) => checks.get(cid)?.validationErrors ?? null)
          break
        case "validationResults":
          out[key] = perComponent((cid) => checks.get(cid)?.validationResults ?? null)
          break
        case "validationResult":
          out[key] = perComponent((cid, w) => {
            const [first] = checks.get(cid)?.validationResults ?? []
            if (first === undefined) return null
            const view = first as unknown as Obj
            return isObject(w) ? Object.fromEntries(Object.keys(w).map((k) => [k, view[k]])) : first
          })
          break
        default:
          throw new Error(`unsupported surface expectation key '${key}'`)
      }
    }
    surfaces[id] = out
  }
  return { surfaces }
}

/** Renders every surface; a function or resolve failure is the case's ValidationError. */
function render(store: SurfaceStore): void {
  const catalog = basicCatalog()
  for (const surface of store.list()) {
    const errors: Error[] = []
    const ctx = collectingContext(surface, functionsOf(surface), errors)
    resolvedView(surface, catalog, ctx)
    checkView(surface, catalog, ctx)
    const [first] = errors
    if (first !== undefined) throw new CategorizedError("ValidationError", first.message)
  }
}

/** The messages of a step; some cases write the envelope keys of components without the `@`. */
function* messagesOf(step: Obj, store: SurfaceStore, testCase: ConformanceCase): Generator {
  const raw = step.payload ?? step.messages ?? []
  if (!Array.isArray(raw)) throw new Error("'payload' must be an array")
  const inline = inlineCatalogs(testCase)
  for (const message of raw) {
    yield liftEnvelope(
      message,
      (id) => store.get(String(id))?.catalogId,
      (catalogId, name) => {
        const components = inline.get(catalogId)?.components
        return isObject(components) ? components[name] : undefined
      }
    )
  }
}

const describeError = (error: unknown): string =>
  error instanceof CategorizedError
    ? `${error.category}: ${error.message}`
    : error instanceof Error
      ? error.message
      : String(error)

/** Checks a step's own expectation; throws on a mismatch. */
function checkStep(store: SurfaceStore, step: Obj, index: number, testCase: ConformanceCase): void {
  const strict = testCase.input.strictMode === true
  let failure: unknown
  try {
    for (const message of messagesOf(step, store, testCase)) apply(store, message, strict)
    render(store)
  } catch (error) {
    failure = error
  }
  if ("expectError" in step) {
    if (failure === undefined) throw new Error(`step ${index}: expected an error, got none`)
    const want = step.expectError
    if (isObject(want)) {
      const category = failure instanceof CategorizedError ? failure.category : undefined
      if (want.category !== undefined && want.category !== category) {
        throw new Error(
          `step ${index}: expected category ${String(want.category)}, got ${describeError(failure)}`
        )
      }
      const message = failure instanceof Error ? failure.message : String(failure)
      if (typeof want.message === "string" && !message.includes(want.message)) {
        throw new Error(
          `step ${index}: expected message containing ${formatValue(want.message)}, got ${formatValue(message)}`
        )
      }
    }
    return
  }
  if (failure !== undefined) throw failure
  if ("expect" in step) {
    const actual = project(store, step.expect)
    if (!jsonEqual(actual, step.expect)) {
      throw new Error(
        `step ${index}: expected ${formatValue(step.expect)}, got ${formatValue(actual)}`
      )
    }
  }
}

function adapter(testCase: ConformanceCase): unknown {
  const store = newStore(testCase)
  const steps = Array.isArray(testCase.input.steps)
    ? testCase.input.steps
    : [{ payload: testCase.input.payload ?? testCase.input.messages }]
  steps.forEach((step, index) => {
    if (!isObject(step)) throw new Error(`step ${index} must be an object`)
    checkStep(store, step, index, testCase)
  })
  return "expect" in testCase.expected ? project(store, testCase.expected.expect) : undefined
}

/** Top-level `payload` without steps: errors propagate to the runner's expectError check. */
function topLevelAdapter(testCase: ConformanceCase): unknown {
  if (Array.isArray(testCase.input.steps)) return adapter(testCase)
  const store = newStore(testCase)
  const strict = testCase.input.strictMode === true
  for (const message of messagesOf(testCase.input, store, testCase)) apply(store, message, strict)
  render(store)
  return "expect" in testCase.expected ? project(store, testCase.expected.expect) : undefined
}

describe("conformance validate (1.0 renderer state)", () => {
  for (const testCase of cases) {
    it.skipIf(testCase.skipReason !== null)(testCase.id, async () => {
      const result = await runCase(testCase, topLevelAdapter)
      expect(result.status, result.status === "failed" ? result.failure.message : "").toBe("passed")
    })
  }

  it("selects the stateful 1.0 cases of every listed file", () => {
    const files = new Set(cases.map((c) => c.file))
    for (const file of [
      "data_deletion.yaml",
      "validation_result.yaml",
      "index_function.yaml",
      "expressions.yaml",
      "functions.yaml",
      "message_processor_v1_0.yaml",
    ]) {
      expect(files.has(file), file).toBe(true)
    }
    expect(cases.filter((c) => c.file === "data_deletion.yaml")).toHaveLength(7)
    expect(cases.filter((c) => c.file === "validation_result.yaml")).toHaveLength(6)
    expect(cases.filter((c) => c.file === "index_function.yaml")).toHaveLength(4)
  })

  it("skips only selected cases", () => {
    const ids = new Set(cases.map((c) => c.id))
    for (const id of Object.keys(SKIPPED)) expect(ids.has(id), id).toBe(true)
  })

  it("fails a case whose expectation does not hold", async () => {
    const template = cases.find((c) => c.name === "test_data_deletion_value_null")
    if (template === undefined) throw new Error("deletion case not selected")
    const wrong: ConformanceCase = {
      ...template,
      expected: { expect: { surfaces: { s1: { dataModel: { user: {} } } } } },
    }
    expect((await runCase(wrong, topLevelAdapter)).status).toBe("failed")
    const unknownKey: ConformanceCase = {
      ...template,
      expected: { expect: { surfaces: { s1: { frobnicated: true } } } },
    }
    expect((await runCase(unknownKey, topLevelAdapter)).status).toBe("failed")
  })
})
