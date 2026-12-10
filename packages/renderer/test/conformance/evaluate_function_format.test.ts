/**
 * Conformance adapter for the formatting cases of the official `evaluate_function` action
 * (architecture.md §10.3): formatNumber, formatCurrency, formatDate and pluralize.
 *
 * A focused subset of `evaluate_function.test.ts`. The D34 currency skip comes from
 * `conformance/skip/evaluate_function.json`.
 */
import { type ConformanceCase, casesFor } from "@tswebui/protocol/conformance/load"
import { formatReport, runCase, runConformance } from "@tswebui/protocol/conformance/run"
import type { FunctionCall, JsonValue } from "@tswebui/protocol/types"
import { describe, expect, it } from "vitest"
import { normalizeValue } from "../../src/core/dialect"
import { FORMAT_FUNCTIONS } from "../../src/core/functions/basic/format"
import { createBasicFunctionRegistry } from "../../src/core/functions/basic/index"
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
]
const FORMAT_NAMES: ReadonlySet<string> = new Set(FORMAT_FUNCTIONS.map((fn) => fn.name))

const isRecord = (value: unknown): value is { readonly [key: string]: unknown } =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const cases: readonly ConformanceCase[] = casesFor("evaluate_function").filter(
  (c) => typeof c.input.function === "string" && FORMAT_NAMES.has(c.input.function)
)

const adapter = (testCase: ConformanceCase): JsonValue => {
  for (const key of Object.keys(testCase.input)) {
    if (!INPUT_KEYS.includes(key)) throw new Error(`unsupported input key '${key}'`)
  }
  const call = testCase.input.function
  if (typeof call !== "string") throw new Error("'function' must be a string")
  const args = testCase.input.args ?? {}
  if (!isRecord(args)) throw new Error("'args' must be an object")
  const errors: FunctionError[] = []
  const ctx: FunctionContext = {
    registry: createBasicFunctionRegistry(),
    surface: new Surface({ id: "conformance", catalogId: "basic" }),
    locale: "en-GB",
    scope: "/",
    reportError: (error) => {
      errors.push(error)
    },
  }
  // An unversioned case is written in the suite\'s own notation.
  const wireArgs = testCase.input.protocolVersion === undefined ? toWire(args) : args
  const callArgs = normalizeValue(wireArgs) as FunctionCall["args"]
  const value = evaluateFunctionCall({ "@call": call, args: callArgs }, ctx)
  const [first] = errors
  if (first !== undefined) throw first
  return value === undefined ? null : value
}

describe("conformance evaluate_function (format functions)", () => {
  for (const testCase of cases) {
    it.skipIf(testCase.skipReason !== null)(testCase.id, async () => {
      const result = await runCase(testCase, adapter)
      expect(result.status, result.status === "failed" ? result.failure.message : "").toBe("passed")
    })
  }

  it("passes the selected cases", async () => {
    const report = await runConformance("evaluate_function", adapter, { cases })
    console.info(formatReport(report))
    expect(report.failures).toEqual([])
    expect(report.passed).toBe(report.total - 1)
    expect(report.skipped.length).toBe(1)
  })

  it("skips only the D34 currency case", () => {
    const skipped = cases.filter((c) => c.skipReason !== null)
    expect(skipped.map((c) => c.id)).toEqual([
      "functions.yaml#test_evaluate_function_format_currency_usd",
    ])
    expect(skipped[0]?.skipReason).toMatch(/^D34/)
  })

  it("formats the skipped USD case with the ISO code (D34)", () => {
    const testCase = cases.find(
      (c) => c.id === "functions.yaml#test_evaluate_function_format_currency_usd"
    )
    if (testCase === undefined) throw new Error("currency_usd case missing")
    expect(adapter(testCase)).toBe("USD 99.99")
  })
})
