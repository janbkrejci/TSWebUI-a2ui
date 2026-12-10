/**
 * Conformance adapter for the official `evaluate_function` action (architecture.md §10.3).
 *
 * Skips come only from `conformance/skip/evaluate_function.json`.
 *
 * A case without `surface` runs on a surface of the basic catalog; `surface: {}` is a surface without
 * a catalog. `catalogPaths` names only the basic catalog.
 */
import { type ConformanceCase, casesFor } from "@tswebui/protocol/conformance/load"
import { formatReport, runCase, runConformance } from "@tswebui/protocol/conformance/run"
import { BASIC_CATALOG_ID } from "@tswebui/protocol/constants"
import type { FunctionCall, JsonValue } from "@tswebui/protocol/types"
import { describe, expect, it } from "vitest"
import { normalizeValue } from "../../src/core/dialect"
import { BASIC_FUNCTIONS, createBasicFunctionRegistry } from "../../src/core/functions/basic/index"
import {
  evaluateFunctionCall,
  type FunctionContext,
  type FunctionError,
} from "../../src/core/functions/registry"
import { Surface } from "../../src/core/surface"
import { toWire } from "./notation"

const INPUT_KEYS: readonly string[] = [
  "function",
  "args",
  "protocolVersion",
  "catalogPaths",
  "surface",
  "catalogId",
  "dataModel",
]

/** catalogIds the cases use for the basic catalog. */
const BASIC_IDS: readonly string[] = ["basic", BASIC_CATALOG_ID]

const isRecord = (value: unknown): value is { readonly [key: string]: unknown } =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const cases: readonly ConformanceCase[] = casesFor("evaluate_function")

/** An adapter that records every URL its openUrl opener received. */
function createAdapter(): {
  readonly adapter: (testCase: ConformanceCase) => JsonValue
  readonly opened: string[]
} {
  const opened: string[] = []
  const adapter = (testCase: ConformanceCase): JsonValue => {
    for (const key of Object.keys(testCase.input)) {
      if (!INPUT_KEYS.includes(key)) throw new Error(`unsupported input key '${key}'`)
    }
    const call = testCase.input.function
    if (typeof call !== "string") throw new Error("'function' must be a string")
    const args = testCase.input.args ?? {}
    if (!isRecord(args)) throw new Error("'args' must be an object")
    const surfaceInput = testCase.input.surface ?? { catalogId: "basic" }
    if (!isRecord(surfaceInput)) throw new Error("'surface' must be an object")
    for (const key of Object.keys(surfaceInput)) {
      if (key !== "catalogId") throw new Error(`unsupported surface key '${key}'`)
    }
    const surfaceCatalogId = surfaceInput.catalogId ?? ""
    if (typeof surfaceCatalogId !== "string") {
      throw new Error("'surface.catalogId' must be a string")
    }
    const callCatalogId = testCase.input.catalogId
    if (callCatalogId !== undefined && typeof callCatalogId !== "string") {
      throw new Error("'catalogId' must be a string")
    }
    const dataModel = testCase.input.dataModel
    if (dataModel !== undefined && !isRecord(dataModel)) {
      throw new Error("'dataModel' must be an object")
    }
    const surface = new Surface({ id: "conformance", catalogId: surfaceCatalogId })
    if (dataModel !== undefined) surface.data.set("/", dataModel as { [key: string]: JsonValue })
    const errors: FunctionError[] = []
    const registry = createBasicFunctionRegistry()
    const catalogs = (id: string) => (BASIC_IDS.includes(id) ? registry : undefined)
    const ctx: FunctionContext = {
      registry: catalogs(surfaceCatalogId),
      catalogs,
      surface,
      locale: "en-GB",
      scope: "/",
      userActivation: true,
      baseUrl: "https://conformance.invalid/",
      openUrl: (url) => {
        opened.push(url)
      },
      reportError: (error) => {
        errors.push(error)
      },
    }
    // An unversioned case is written in the suite\'s own notation.
    const wireArgs = testCase.input.protocolVersion === undefined ? toWire(args) : args
    const callArgs = normalizeValue(wireArgs) as FunctionCall["args"]
    const value = evaluateFunctionCall(
      {
        "@call": call,
        args: callArgs,
        ...(callCatalogId === undefined ? {} : { catalogId: callCatalogId }),
      },
      ctx
    )
    const [first] = errors
    if (first !== undefined) throw first
    // An unversioned case expects the bare boolean of a ValidationResult.
    if (
      testCase.input.protocolVersion === undefined &&
      isRecord(value) &&
      typeof value.valid === "boolean"
    ) {
      return value.valid
    }
    return value === undefined ? null : value
  }
  return { adapter, opened }
}

const { adapter } = createAdapter()

describe("conformance evaluate_function", () => {
  for (const testCase of cases) {
    it.skipIf(testCase.skipReason !== null)(testCase.id, async () => {
      const result = await runCase(testCase, adapter)
      expect(result.status, result.status === "failed" ? result.failure.message : "").toBe("passed")
    })
  }

  it("passes the whole action", async () => {
    const report = await runConformance("evaluate_function", adapter, { cases })
    console.info(formatReport(report))
    expect(report.failures).toEqual([])
    expect(report.total).toBe(100)
    expect(report.passed).toBe(99)
    expect(report.skipped.length).toBe(1)
  })

  it("skips only the D34 case", () => {
    const skipped = cases.filter((c) => c.skipReason !== null)
    expect(skipped.map((c) => c.id)).toEqual([
      "functions.yaml#test_evaluate_function_format_currency_usd",
    ])
    expect(skipped[0]?.skipReason).toContain("D34")
  })

  it("calls only registered basic functions", () => {
    const names = new Set(BASIC_FUNCTIONS.map((fn) => fn.name))
    for (const c of cases) {
      expect(typeof c.input.function === "string" && names.has(c.input.function), c.id).toBe(true)
    }
  })

  it("opens the https URL of the openUrl case", async () => {
    const testCase = cases.find(
      (c) => c.id === "functions.yaml#test_evaluate_function_open_url_valid_https"
    )
    if (testCase === undefined) throw new Error("openUrl https case missing")
    const own = createAdapter()
    expect((await runCase(testCase, own.adapter)).status).toBe("passed")
    expect(own.opened).toEqual(["https://example.com/"])
  })

  it("fails a case whose expectation does not hold", async () => {
    const template = cases.find((c) => c.input.function === "required")
    if (template === undefined) throw new Error("no required case")
    const broken: ConformanceCase = {
      ...template,
      skipReason: null,
      input: { function: "required", args: { value: "x" } },
      expected: { expect: false },
    }
    expect((await runCase(broken, adapter)).status).toBe("failed")
    const unknownKey: ConformanceCase = {
      ...broken,
      input: { function: "required", args: { value: "x" }, steps: [] },
      expected: { expect: true },
    }
    expect((await runCase(unknownKey, adapter)).status).toBe("failed")
  })
})
