/**
 * Conformance runner for the upstream `validate_common_type` action
 * (`conformance/core/common_types.yaml`).
 *
 * Every step value is validated against `$defs/<input.definition>` of the vendored
 * `schemas/a2ui/v1_0/json/common_types.json` with the project Ajv factory (`createAjv`).
 * A step with `expectError` must be rejected; any other step must be accepted and must come
 * out of validation unchanged (the round-trip half: Ajv must not mutate data, so no
 * removeAdditional, useDefaults or coerceTypes).
 *
 * `$defs/FunctionCall` refers to `catalog.json#/$defs/anyFunction`, the "catalog of this surface"
 * placeholder. Common-type validation is catalog-agnostic, so neither the basic catalog (it would
 * reject function names it does not define) nor `anyFunction: true` (it would accept unknown keys)
 * fits. The placeholder registered here only closes the key set to FunctionCommon's keys (`@call`,
 * `args`, `catalogId`); it declares them as properties, so `unevaluatedProperties: false` of
 * `FunctionCall` sees them evaluated, and it leaves `@index` to `IndexSystemFunction`, so the
 * `oneOf` matches exactly once.
 */
import { Ajv2020, type ValidateFunction } from "ajv/dist/2020"
import { describe, expect, it } from "vitest"
import { type ConformanceCase, casesFor, type JsonObject } from "../../src/conformance/load"
import {
  type ConformanceAdapter,
  formatReport,
  formatValue,
  jsonEqual,
  runCase,
  runConformance,
} from "../../src/conformance/run"
import { a2uiSchemas, COMMON_TYPES_SCHEMA_ID } from "../../src/schemas"
import { CATALOG_PLACEHOLDER_ID, createAjv } from "../../src/validate"

const isRecord = (value: unknown): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const commonTypeDefs = (): JsonObject => {
  const defs = a2uiSchemas.commonTypes.$defs
  if (!isRecord(defs)) throw new Error("common_types.json has no $defs")
  return defs
}

/** FunctionCommon's keys. */
const FUNCTION_COMMON_KEYS = ["@call", "args", "catalogId"]

/** Registers common_types.json and the catalog-agnostic placeholder catalog on `ajv`. */
const registerCommonTypes = (ajv: Ajv2020): Ajv2020 => {
  ajv.addSchema({ ...a2uiSchemas.commonTypes })
  ajv.addSchema({
    $id: CATALOG_PLACEHOLDER_ID,
    $defs: {
      anyFunction: {
        properties: { "@call": { not: { const: "@index" } }, args: true, catalogId: true },
        propertyNames: { enum: FUNCTION_COMMON_KEYS },
      },
    },
  })
  return ajv
}

type Step = { readonly index: number; readonly value: unknown; readonly expectsError: boolean }

const definitionOf = (testCase: ConformanceCase): string => {
  const { definition } = testCase.input
  if (typeof definition !== "string") {
    throw new TypeError(`${testCase.id}: input.definition must be a string`)
  }
  return definition
}

const stepsOf = (testCase: ConformanceCase): Step[] => {
  const { steps } = testCase.input
  if (!Array.isArray(steps)) throw new TypeError(`${testCase.id}: input.steps must be an array`)
  return steps.map((step: unknown, index) => {
    if (!isRecord(step) || !("value" in step)) {
      throw new TypeError(`${testCase.id}: step ${index} must be an object with a value`)
    }
    return { index, value: step.value, expectsError: "expectError" in step }
  })
}

/** Adapter factory: validates every step of a case against one common type definition. */
const makeAdapter = (ajv: Ajv2020): ConformanceAdapter => {
  const validators = new Map<string, ValidateFunction>()
  const validatorFor = (definition: string): ValidateFunction => {
    const cached = validators.get(definition)
    if (cached !== undefined) return cached
    if (!Object.hasOwn(commonTypeDefs(), definition)) {
      throw new Error(`unknown common type definition ${definition}`)
    }
    const escaped = definition.replaceAll("~", "~0").replaceAll("/", "~1")
    const fn = ajv.getSchema(`${COMMON_TYPES_SCHEMA_ID}#/$defs/${escaped}`)
    if (fn === undefined) throw new Error(`unknown common type definition ${definition}`)
    validators.set(definition, fn)
    return fn
  }

  return (testCase) => {
    const definition = definitionOf(testCase)
    const validate = validatorFor(definition)
    for (const step of stepsOf(testCase)) {
      const before = structuredClone(step.value)
      // Validate the original value (not a clone) to prove Ajv leaves it untouched.
      const ok = validate(step.value) === true
      if (step.expectsError && ok) {
        throw new Error(
          `step ${step.index}: expected ${definition} to reject ${formatValue(before)}`
        )
      }
      if (!step.expectsError && !ok) {
        throw new Error(
          `step ${step.index}: expected ${definition} to accept ${formatValue(before)}: ${ajv.errorsText(validate.errors)}`
        )
      }
      if (!step.expectsError && !jsonEqual(step.value, before)) {
        throw new Error(
          `step ${step.index}: round-trip changed value ${formatValue(before)} to ${formatValue(step.value)}`
        )
      }
    }
    return undefined
  }
}

const validateCommonTypeAdapter = makeAdapter(registerCommonTypes(createAjv()))

const cases = casesFor("validate_common_type")

const EXPECTED_IDS = [
  "test_v10_extensions_keys_are_unicode_identifiers",
  "test_v10_component_metadata_only_holds_extensions",
  "test_v10_function_response_has_exactly_one_outcome",
  "test_v10_index_system_function_requires_call",
  "test_v10_surface_component_is_surface",
  "test_v10_dynamic_value_object_branches_are_exclusive",
  "test_v10_surface_rejects_explicit_null",
  "test_v10_index_system_function_rejects_null_args",
  "test_v10_component_common_rejects_null_catalog_id",
  "test_v10_function_response_rejects_null_error",
  "test_v10_function_call_rejects_unknown_keys",
  "test_v10_child_list_is_ids_or_template",
].map((name) => `common_types.yaml#${name}`)

const firstCase = (): ConformanceCase => {
  const testCase = cases[0]
  if (testCase === undefined) throw new Error("no validate_common_type cases selected")
  return testCase
}

const synthetic = (definition: string, steps: readonly JsonObject[]): ConformanceCase => {
  const base = firstCase()
  return {
    ...base,
    skipReason: null,
    input: { ...base.input, definition, steps },
  }
}

describe("validate_common_type conformance", () => {
  for (const testCase of cases) {
    it.skipIf(testCase.skipReason !== null)(testCase.id, async () => {
      const result = await runCase(testCase, validateCommonTypeAdapter)
      expect(result.status === "failed" ? result.failure.message : null).toBeNull()
    })
  }

  it("selects the 1.0 cases of common_types.yaml", () => {
    expect(cases.map((testCase) => testCase.id).sort()).toEqual([...EXPECTED_IDS].sort())
  })

  it(`passes all ${cases.length} selected cases`, async () => {
    // Vitest hides logs of passing tests by default; run with --silent=false to see this summary.
    const report = await runConformance("validate_common_type", validateCommonTypeAdapter)
    console.info(formatReport(report))
    expect(report.failures.map((failure) => failure.message)).toEqual([])
    expect(report.total).toBe(12)
    expect(report.passed + report.skipped.length).toBe(report.total)
  })
})

describe("validate_common_type adapter", () => {
  it("fails when a step that must be rejected is valid", async () => {
    const result = await runCase(
      synthetic("ChildList", [{ value: ["a"], expectError: "x" }]),
      validateCommonTypeAdapter
    )
    expect(result.status).toBe("failed")
    if (result.status === "failed") {
      expect(result.failure.message).toContain("expected ChildList to reject")
    }
  })

  it("fails when a step that must be accepted is invalid", async () => {
    const result = await runCase(
      synthetic("ChildList", [{ value: "header" }]),
      validateCommonTypeAdapter
    )
    expect(result.status).toBe("failed")
    if (result.status === "failed") {
      expect(result.failure.message).toContain("expected ChildList to accept")
    }
  })

  it("fails on an unknown definition", async () => {
    const result = await runCase(synthetic("NoSuchType", [{ value: 1 }]), validateCommonTypeAdapter)
    expect(result.status).toBe("failed")
    if (result.status === "failed") {
      expect(result.failure.message).toContain("unknown common type definition")
    }
  })

  it("fails when validation mutates an accepted value", async () => {
    const mutating = makeAdapter(
      registerCommonTypes(new Ajv2020({ strict: false, useDefaults: true }))
    )
    const result = await runCase(
      synthetic("AccessibilityAttributes", [{ value: { label: "x" } }]),
      mutating
    )
    expect(result.status).toBe("failed")
    if (result.status === "failed") expect(result.failure.message).toContain("round-trip")
  })
})
