import { describe, expect, it } from "vitest"
import type { CompositionIssue } from "../../src/composition"
import { normalizeInlineCatalog } from "../../src/conformance/catalogs"
import { type ConformanceCase, casesFor, type JsonObject } from "../../src/conformance/load"
import {
  type ConformanceAdapter,
  formatReport,
  runCase,
  runConformance,
} from "../../src/conformance/run"
import { BASIC_CATALOG_ID } from "../../src/constants"
import {
  INTEGRITY_ISSUE_CODES as C,
  checkMessageIntegrity,
  checkSurfaceLifecycle,
  checkTopology,
  INTEGRITY_WIRE_CODES,
  type IntegrityIssue,
  type IntegrityIssueCode,
  mergeComponents,
} from "../../src/integrity"
import { a2uiSchemas } from "../../src/schemas"
import type { ComponentDef } from "../../src/types"
import {
  type A2uiValidator,
  type CatalogJson,
  createValidator,
  type ValidationResult,
} from "../../src/validate"

const isRecord = (value: unknown): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const basicCatalog = a2uiSchemas.basicCatalog as CatalogJson
const BASIC_CATALOG_FILE = /schemas\/a2ui\/v1_0\/catalogs\/basic\/catalog\.json$/

/**
 * catalogIds the cases use for the basic catalog without vendoring it under that id. Any
 * other unregistered id stays unknown, so the CatalogError cases can see it.
 */
const BASIC_ALIASES: readonly string[] = [
  "basic",
  "https://a2ui.org/catalogs/basic/v1/catalog.json",
]

type Step = { readonly messages: readonly unknown[]; readonly expectError?: unknown }

/** A step's messages: `messages`, or `payload`. */
const messagesOf = (step: JsonObject): unknown[] | undefined => {
  if (Array.isArray(step.messages)) return step.messages
  if (Array.isArray(step.payload)) return step.payload
  return undefined
}

const stepsOf = (testCase: ConformanceCase): Step[] => {
  const steps = testCase.input.steps
  if (!Array.isArray(steps)) throw new TypeError(`${testCase.id}: steps must be an array`)
  return steps.map((step: unknown, index) => {
    const messages = isRecord(step) ? messagesOf(step) : undefined
    if (!isRecord(step) || messages === undefined) {
      throw new TypeError(`${testCase.id}: step ${index} needs a messages array`)
    }
    return step.expectError === undefined
      ? { messages }
      : { messages, expectError: step.expectError }
  })
}

/**
 * The validator's view of a case. The single-batch form (`payload` with a top-level
 * `expectError`, reserved_keys.yaml and error_responses.yaml) becomes one step. A top-level
 * `expect` (the data model or surfaces after processing, data_deletion.yaml and others) is the
 * renderer's result, not a validation result: the validator only proves that every step's
 * messages validate, and the renderer runners check the state.
 */
const forValidation = (testCase: ConformanceCase): ConformanceCase => {
  const { expectError, expect: _state, ...expected } = testCase.expected
  const payload = testCase.input.payload
  if (Array.isArray(payload)) {
    const { payload: _payload, ...input } = testCase.input
    const step =
      expectError === undefined ? { messages: payload } : { messages: payload, expectError }
    return { ...testCase, input: { ...input, steps: [step] }, expected }
  }
  // A top-level `expectError` next to `steps` belongs to the last step.
  const steps = testCase.input.steps
  if (expectError !== undefined && Array.isArray(steps) && steps.length > 0) {
    const last = steps[steps.length - 1]
    const withError = isRecord(last) ? { ...last, expectError } : last
    return {
      ...testCase,
      input: { ...testCase.input, steps: [...steps.slice(0, -1), withError] },
      expected,
    }
  }
  return { ...testCase, expected }
}

const createSurfaceOf = (message: unknown): JsonObject | undefined =>
  isRecord(message) && isRecord(message.createSurface) ? message.createSurface : undefined

const surfaceIdOf = (message: unknown): string | undefined => {
  if (!isRecord(message)) return undefined
  for (const key of ["createSurface", "updateComponents", "updateDataModel", "deleteSurface"]) {
    const payload = message[key]
    if (isRecord(payload) && typeof payload.surfaceId === "string") return payload.surfaceId
  }
  return undefined
}

/**
 * Validators keyed by their catalog list. Compiling Ajv schemas is the slow part of this runner,
 * and the aggregate test re-runs every case, so it reuses the per-case validators. The key is the
 * catalog list, not the case id, because the negative tests reuse case ids with changed steps.
 */
const validatorCache = new Map<string, A2uiValidator>()
const validatorFor = (catalogs: readonly CatalogJson[]): A2uiValidator => {
  const key = JSON.stringify(catalogs)
  let validator = validatorCache.get(key)
  if (validator === undefined) {
    validator = createValidator({ catalogs })
    validatorCache.set(key, validator)
  }
  return validator
}

/** The base catalog plus the aliases the case uses. */
const catalogSetup = (testCase: ConformanceCase, steps: readonly Step[]) => {
  const inline = isRecord(testCase.input.catalog)
    ? normalizeInlineCatalog(testCase.input.catalog)
    : undefined
  for (const file of testCase.catalogFiles) {
    if (!BASIC_CATALOG_FILE.test(file)) throw new Error(`unexpected catalog file ${file}`)
  }
  const base = inline ?? basicCatalog
  const catalogs: CatalogJson[] = inline === undefined ? [] : [base]
  const registered = new Set<string>([BASIC_CATALOG_ID, base.catalogId])
  const aliases = new Set(BASIC_ALIASES)
  for (const step of steps) {
    for (const message of step.messages) {
      const catalogId = createSurfaceOf(message)?.catalogId
      // Inline-catalog cases name their catalog freely; the others only by the known aliases.
      const alias = inline !== undefined || aliases.has(String(catalogId))
      if (typeof catalogId === "string" && !registered.has(catalogId) && alias) {
        registered.add(catalogId)
        catalogs.push({ ...base, catalogId })
      }
    }
  }
  return { validator: validatorFor(catalogs), defaultCatalogId: base.catalogId }
}

type Surface = { readonly catalogId: string; readonly components: Map<string, ComponentDef> }
type State = Map<string, Surface>

/**
 * Applies a schema-valid batch to a copy of the state; returns it and the surfaces with component
 * updates. `createSurface` may carry the first components inline.
 */
const applyBatch = (
  state: State,
  messages: readonly unknown[],
  defaultCatalogId = BASIC_CATALOG_ID
) => {
  const next: State = new Map(state)
  const touched = new Set<string>()
  for (const message of messages) {
    if (!isRecord(message)) continue
    const create = createSurfaceOf(message)
    if (create !== undefined && typeof create.surfaceId === "string") {
      const catalogId = typeof create.catalogId === "string" ? create.catalogId : defaultCatalogId
      const inline = Array.isArray(create.components) ? (create.components as ComponentDef[]) : []
      next.set(create.surfaceId, { catalogId, components: mergeComponents(new Map(), inline) })
      if (inline.length > 0) touched.add(create.surfaceId)
    }
    const remove = message.deleteSurface
    if (isRecord(remove) && typeof remove.surfaceId === "string") {
      next.delete(remove.surfaceId)
      touched.delete(remove.surfaceId)
    }
    const update = message.updateComponents
    if (
      isRecord(update) &&
      typeof update.surfaceId === "string" &&
      Array.isArray(update.components)
    ) {
      const surface = next.get(update.surfaceId) ?? {
        catalogId: BASIC_CATALOG_ID,
        components: new Map<string, ComponentDef>(),
      }
      // Schema-valid at this point, so every entry is a ComponentDef.
      const components = mergeComponents(surface.components, update.components as ComponentDef[])
      next.set(update.surfaceId, { catalogId: surface.catalogId, components })
      touched.add(update.surfaceId)
    }
    // updateDataModel does not change the topology.
  }
  return { next, touched }
}

/** Fallback map from conformance phrases to issue codes, for phrases our messages word differently. */
const PHRASE_CODES: Readonly<Record<string, readonly IntegrityIssueCode[]>> = {
  "Circular component reference": [C.CYCLE],
  "Circular reference detected": [C.CYCLE],
  "Self-reference detected": [C.CYCLE],
  "Dangling reference": [C.DANGLING_REFERENCE],
  "is not reachable from": [C.ORPHAN],
  "Missing root component": [C.MISSING_ROOT],
  "Duplicate component ID": [C.DUPLICATE_ID, C.MULTIPLE_ROOTS],
  "Global recursion limit exceeded": [C.COMPONENT_DEPTH_EXCEEDED, C.DATA_MODEL_DEPTH_EXCEEDED],
  "Invalid path syntax": [C.INVALID_PATH],
  "functionCall depth": [C.FUNCTION_CALL_DEPTH_EXCEEDED],
  "already exists": [C.SURFACE_ID_REUSED],
  "must be a valid": [C.INVALID_IDENTIFIER],
}

const issueMatches = (phrase: string, issue: IntegrityIssue): boolean =>
  issue.message.includes(phrase) ||
  issue.componentId === phrase ||
  (PHRASE_CODES[phrase]?.includes(issue.code) ?? false)

const describeSchema = (schema: ValidationResult): string =>
  schema.valid ? "none" : `${"path" in schema ? schema.path : ""}: ${schema.message}`

/** Every JSON Pointer the schema failure points at, including the raw Ajv errors. */
const candidatePaths = (schema: ValidationResult): string[] => {
  if (schema.valid) return []
  const paths = "path" in schema ? [schema.path] : []
  for (const error of schema.errors) {
    paths.push(error.instancePath)
    const params: unknown = error.params
    if (!isRecord(params)) continue
    if (error.keyword === "required" && typeof params.missingProperty === "string") {
      paths.push(`${error.instancePath}/${params.missingProperty}`)
    }
    if (error.keyword === "additionalProperties" && typeof params.additionalProperty === "string") {
      paths.push(`${error.instancePath}/${params.additionalProperty}`)
    }
  }
  return paths
}

const segmentsOfPointer = (pointer: string): string[] =>
  pointer.split("/").filter((segment) => segment !== "")

/**
 * Dotted conformance paths: `messages.<i>.…` is absolute within the step batch (exact match);
 * anything else is relative to the failing component (suffix match).
 */
const pathMatches = (dotted: string, candidates: readonly string[]): boolean => {
  const wanted = dotted.split(".")
  const absolute = wanted[0] === "messages"
  const target = absolute ? wanted.slice(1) : wanted
  return candidates.some((candidate) => {
    const segments = segmentsOfPointer(candidate)
    if (absolute) {
      return segments.length === target.length && segments.every((s, i) => s === target[i])
    }
    const offset = segments.length - target.length
    return offset >= 0 && target.every((s, i) => segments[offset + i] === s)
  })
}

/** The composition issues of a schema-valid batch, with paths into the batch. */
const compositionIssues = (
  validator: A2uiValidator,
  state: State,
  messages: readonly unknown[],
  defaultCatalogId: string
): CompositionIssue[] => {
  const issues: CompositionIssue[] = []
  let current = state
  messages.forEach((message, i) => {
    const surfaceId = surfaceIdOf(message)
    const { next } = applyBatch(current, [message], defaultCatalogId)
    const catalogId = next.get(surfaceId ?? "")?.catalogId ?? defaultCatalogId
    for (const kind of ["createSurface", "updateComponents"]) {
      const payload = isRecord(message) ? message[kind] : undefined
      if (!isRecord(payload) || !Array.isArray(payload.components)) continue
      const before = kind === "createSurface" ? undefined : current.get(surfaceId ?? "")
      const components = before?.components.values() ?? []
      for (const issue of validator.checkComposition(payload.components, {
        catalogId,
        components,
      })) {
        issues.push({ ...issue, path: `/${i}/${kind}/components${issue.path}` })
      }
    }
    current = next
  })
  return issues
}

const matchPhrase = (
  phrase: string,
  schema: ValidationResult,
  issues: readonly IntegrityIssue[],
  allowSchema: boolean
): string | null => {
  if (issues.some((issue) => issueMatches(phrase, issue))) return null
  if (allowSchema && !schema.valid && schema.message.includes(phrase)) return null
  if (issues.length === 0) {
    return `expected integrity error '${phrase}', got schema error at ${describeSchema(schema)}`
  }
  return `expected integrity error '${phrase}', got ${issues.map((issue) => issue.message).join(" | ")}`
}

/** Issue codes that a RecursionError (RECURSION_LIMIT_EXCEEDED) names. */
const RECURSION_CODES: readonly IntegrityIssueCode[] = [
  C.CYCLE,
  C.COMPONENT_DEPTH_EXCEEDED,
  C.DATA_MODEL_DEPTH_EXCEEDED,
  C.FUNCTION_CALL_DEPTH_EXCEEDED,
]

/** An unsupported surface catalog, or a component or a call without a catalog. */
const isCatalogFailure = (schema: ValidationResult): boolean =>
  !schema.valid && schema.code !== "VALIDATION_FAILED"

/** The renderer error code a schema failure produces. */
const schemaWireCode = (schema: ValidationResult): string | undefined => {
  if (schema.valid) return undefined
  if (isCatalogFailure(schema)) return "CATALOG_NOT_FOUND"
  return "path" in schema && schema.path.includes("/callRendererFunction")
    ? "INVALID_FUNCTION_CALL"
    : "VALIDATION_FAILED"
}

/** The renderer error codes an issue may produce. */
const issueWireCodes = (issue: IntegrityIssue): string[] =>
  RECURSION_CODES.includes(issue.code)
    ? [INTEGRITY_WIRE_CODES[issue.code], "RECURSION_LIMIT_EXCEEDED"]
    : [INTEGRITY_WIRE_CODES[issue.code]]

/** Slash pointers of an expectation are relative to a message payload: suffix match. */
const pointerMatches = (pointer: string, candidates: readonly string[]): boolean => {
  const wanted = segmentsOfPointer(pointer)
  return candidates.some((candidate) => {
    const segments = segmentsOfPointer(candidate)
    const offset = segments.length - wanted.length
    return offset >= 0 && wanted.every((s, i) => segments[offset + i] === s)
  })
}

/**
 * Compares a step's `expectError`: a phrase, or an object with the category
 * (`ValidationError`: a schema or integrity failure; `IntegrityError`: an integrity issue;
 * `RecursionError`: a cycle or depth issue; `CatalogError`: an unsupported catalog), a top-level
 * `path` and `details[].path` (slash pointers relative to the message payload or component,
 * matched as a suffix), and `rendererError.error`: its `code` must agree with the wire code of
 * a failure (`INTEGRITY_WIRE_CODES` for issues), its `path` is matched like `path`. Its `message`
 * is a hint naming the offending id or property, written by the reference renderer; our sentences
 * differ, so it only has to appear in our messages or in the failing batch and never fails a case
 * whose code and path agree.
 */
const matchError = (
  expected: unknown,
  messages: readonly unknown[],
  schema: ValidationResult,
  issues: readonly IntegrityIssue[],
  composition: readonly CompositionIssue[]
): string | null => {
  if (typeof expected === "string") return matchPhrase(expected, schema, issues, false)
  if (!isRecord(expected))
    throw new TypeError(`unsupported expectError ${JSON.stringify(expected)}`)
  const category = expected.category
  if (category === "IntegrityError" && issues.length === 0) {
    return `expected an integrity error, got schema error at ${describeSchema(schema)}`
  }
  if (category === "RecursionError" && !issues.some((i) => RECURSION_CODES.includes(i.code))) {
    return `expected a recursion error, got ${issues.map((i) => i.message).join(" | ") || describeSchema(schema)}`
  }
  if (category === "CatalogError" && !isCatalogFailure(schema)) {
    return `expected an unsupported catalog, got ${describeSchema(schema)}`
  }
  if (
    category !== undefined &&
    !["ValidationError", "IntegrityError", "RecursionError", "CatalogError"].includes(
      String(category)
    )
  ) {
    throw new TypeError(`unsupported error category ${JSON.stringify(category)}`)
  }
  const candidates = [
    ...candidatePaths(schema),
    ...issues.flatMap((issue) => (issue.pointer === undefined ? [] : [issue.pointer])),
    ...composition.map((issue) => issue.path),
  ]
  const rendererError = isRecord(expected.rendererError) ? expected.rendererError.error : undefined
  const wanted: unknown[] = [expected.path]
  if (isRecord(rendererError)) wanted.push(rendererError.path)
  for (const path of wanted) {
    if (typeof path === "string" && path !== "" && !pointerMatches(path, candidates)) {
      return `expected error at ${path}, got ${candidates.join(", ")}`
    }
  }
  if (isRecord(rendererError) && typeof rendererError.code === "string") {
    const codes = [
      schemaWireCode(schema),
      ...issues.flatMap(issueWireCodes),
      ...composition.map((issue) => issue.code),
    ]
    if (!codes.includes(rendererError.code)) {
      return `expected renderer error ${rendererError.code}, got ${codes.filter(Boolean).join(", ")}`
    }
  }
  if (isRecord(rendererError) && typeof rendererError.message === "string") {
    const hint = rendererError.message
    const texts = [
      schema.valid ? "" : schema.message,
      ...(schema.valid ? [] : schema.errors.map((e) => JSON.stringify(e))),
      ...issues.map((issue) => issue.message),
      ...composition.map((issue) => issue.message),
      JSON.stringify(messages),
    ]
    if (!texts.some((text) => text.includes(hint))) {
      return `expected the error to name ${JSON.stringify(hint)}`
    }
  }
  if (Array.isArray(expected.details)) {
    for (const detail of expected.details) {
      if (!isRecord(detail) || typeof detail.path !== "string") {
        throw new TypeError(`unsupported error detail ${JSON.stringify(detail)}`)
      }
      const ok = detail.path.startsWith("/")
        ? pointerMatches(detail.path, candidates)
        : pathMatches(detail.path, candidates)
      if (!ok) return `expected error at ${detail.path}, got ${candidates.join(", ")}`
    }
  }
  if (typeof expected.message === "string") {
    if (composition.some((issue) => issue.message === expected.message)) return null
    return matchPhrase(expected.message, schema, issues, true)
  }
  return null
}

/**
 * Adapter: per step `validateServerBatch` + `checkMessageIntegrity` + `checkTopology` (strict, AD9)
 * + `checkComposition`.
 * It also runs `checkSurfaceLifecycle` across the steps and skips the topology check when the case
 * sets `strictMode: false` (a streamed tree may be incomplete there).
 */
const validateAdapter: ConformanceAdapter = (testCase) => {
  const steps = stepsOf(testCase)
  const { validator, defaultCatalogId } = catalogSetup(testCase, steps)
  const strict = testCase.input.strictMode !== false
  let state: State = new Map()
  steps.forEach((step, index) => {
    const created = step.messages
      .map((message) => createSurfaceOf(message)?.catalogId)
      .find((id): id is string => typeof id === "string")
    const firstSurface = surfaceIdOf(step.messages[0])
    const known = firstSurface === undefined ? undefined : state.get(firstSurface)?.catalogId
    const catalogId = created ?? known ?? defaultCatalogId

    const schema = validator.validateServerBatch(step.messages, catalogId)
    // Integrity runs on schema-invalid input too (functionCall depth with unknown functions).
    const issues = step.messages.flatMap((message) => checkMessageIntegrity(message))
    issues.push(...checkSurfaceLifecycle(step.messages, new Set(state.keys())).issues)
    let next = state
    const composition: CompositionIssue[] = []
    if (schema.valid && issues.length === 0) {
      composition.push(...compositionIssues(validator, state, step.messages, defaultCatalogId))
      const applied = applyBatch(state, step.messages, defaultCatalogId)
      next = applied.next
      for (const surfaceId of strict ? applied.touched : []) {
        const surface = next.get(surfaceId)
        if (surface === undefined) continue
        const components = [...surface.components.values()]
        issues.push(...checkTopology(components))
      }
    }
    const failed = !schema.valid || issues.length > 0 || composition.length > 0
    if (!failed) state = next

    if (step.expectError === undefined) {
      if (failed) {
        const what = schema.valid
          ? [...issues, ...composition].map((issue) => issue.message).join(" | ")
          : describeSchema(schema)
        throw new Error(`step ${index}: unexpected ${what}`)
      }
      return
    }
    if (!failed) {
      throw new Error(`step ${index}: expected error ${JSON.stringify(step.expectError)}, got none`)
    }
    const mismatch = matchError(step.expectError, step.messages, schema, issues, composition)
    if (mismatch !== null) throw new Error(`step ${index}: ${mismatch}`)
  })
  return undefined
}

const cases = casesFor("validate").map(forValidation)

/**
 * The full run reuses the validators compiled by the per-case tests (`validatorFor`), so it is
 * fast alone; the explicit timeout stays as headroom for `pnpm verify` with coverage on a loaded
 * machine, where the default 5 s was exceeded.
 */
const FULL_RUN_TIMEOUT_MS = 30_000

describe("validate conformance", () => {
  for (const testCase of cases) {
    it.skipIf(testCase.skipReason !== null)(testCase.id, async () => {
      const result = await runCase(testCase, validateAdapter)
      expect(result.status === "failed" ? result.failure.message : null).toBeNull()
    })
  }

  it(
    `passes all ${cases.length} selected cases`,
    async () => {
      // Vitest hides logs of passing tests by default; run with --silent=false to see this summary.
      const report = await runConformance("validate", validateAdapter, { cases })
      console.info(formatReport(report))
      expect(report.failures.map((failure) => failure.message)).toEqual([])
      expect(report.total).toBe(118)
      expect(report.passed + report.skipped.length).toBe(report.total)
    },
    FULL_RUN_TIMEOUT_MS
  )

  it("fails a case whose error step has no expectation", async () => {
    const original = cases.find(
      (testCase) => testCase.name === "test_v10_topology_self_reference_error"
    )
    expect(original).toBeDefined()
    if (original === undefined) return
    const steps = stepsOf(original).map((step) => ({ messages: step.messages }))
    const broken: ConformanceCase = { ...original, input: { ...original.input, steps } }
    expect((await runCase(broken, validateAdapter)).status).toBe("failed")
  })

  it("turns the payload form into one step with the top-level expectError", async () => {
    const original = cases.find(
      (testCase) => testCase.name === "test_error_response_create_surface_duplicate_surface_id"
    )
    expect(original).toBeDefined()
    if (original === undefined) return
    expect(original.expected).toEqual({})
    expect(stepsOf(original)).toHaveLength(1)
    expect((await runCase(original, validateAdapter)).status).toBe("passed")
    // The same batch without its expectation must fail: the reused surfaceId is an error.
    const steps = stepsOf(original).map((step) => ({ messages: step.messages }))
    const broken: ConformanceCase = { ...original, input: { ...original.input, steps } }
    expect((await runCase(broken, validateAdapter)).status).toBe("failed")
  })

  it("fails a case whose renderer error code does not agree", async () => {
    const original = cases.find(
      (testCase) => testCase.name === "test_error_response_update_components_invalid_uax31_id"
    )
    expect(original).toBeDefined()
    if (original === undefined) return
    const steps = stepsOf(original).map((step) =>
      isRecord(step.expectError) && isRecord(step.expectError.rendererError)
        ? {
            ...step,
            expectError: {
              ...step.expectError,
              rendererError: { version: "1.0", error: { code: "INTEGRITY_ERROR" } },
            },
          }
        : step
    )
    const broken: ConformanceCase = { ...original, input: { ...original.input, steps } }
    expect((await runCase(original, validateAdapter)).status).toBe("passed")
    expect((await runCase(broken, validateAdapter)).status).toBe("failed")
  })
})
