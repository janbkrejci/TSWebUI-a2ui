/**
 * Conformance adapter for the official `data_model` action (architecture.md §10.3).
 *
 * The cases carry only step-level expectations, so the adapter checks every step assertion itself
 * and throws on a mismatch, an unknown step key or an unknown op.
 */
import { type ConformanceCase, casesFor } from "@tswebui/protocol/conformance/load"
import {
  describeErrorMismatch,
  formatReport,
  formatValue,
  jsonEqual,
  runCase,
  runConformance,
} from "@tswebui/protocol/conformance/run"
import type { JsonValue } from "@tswebui/protocol/types"
import { describe, expect, it } from "vitest"
import { DataModel } from "../../src/core/dataModel"

const STEP_KEYS: readonly string[] = [
  "op",
  "path",
  "value",
  "expect",
  "expect_absent",
  "expect_type",
  "expect_error",
  "expect_notified",
  "expect_values",
]

type Step = { readonly [key: string]: unknown }

const isRecord = (value: unknown): value is { readonly [key: string]: unknown } =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string")

function stepsOf(testCase: ConformanceCase): Step[] {
  const steps = testCase.input.steps
  if (!Array.isArray(steps) || !steps.every(isRecord)) {
    throw new Error(`${testCase.id}: 'steps' must be an array of objects`)
  }
  return steps
}

function watchOf(testCase: ConformanceCase): string[] {
  const watch = testCase.input.watch ?? []
  if (!isStringArray(watch)) throw new Error(`${testCase.id}: 'watch' must be a string array`)
  return watch
}

function pathOf(step: Step, where: string): string {
  if (typeof step.path !== "string") throw new Error(`${where}: 'path' must be a string`)
  return step.path
}

/** Runs one case's steps against a fresh DataModel; throws on the first failed assertion. */
function adapter(testCase: ConformanceCase): void {
  const model = new DataModel((testCase.input.initial ?? {}) as JsonValue)
  const fired: string[] = []
  const unsubscribers = watchOf(testCase).map((path) =>
    model.subscribe(path, () => {
      fired.push(path)
    })
  )

  stepsOf(testCase).forEach((step, k) => {
    const op = step.op
    const label = `step ${k} (${String(op)}${typeof step.path === "string" ? ` ${step.path}` : ""})`
    for (const key of Object.keys(step)) {
      if (!STEP_KEYS.includes(key)) throw new Error(`${label}: unknown step key '${key}'`)
    }
    fired.length = 0

    let got: JsonValue | undefined
    const execute = (): void => {
      switch (op) {
        case "get":
          got = model.get(pathOf(step, label))
          return
        case "set":
          if (!("value" in step)) throw new Error(`${label}: 'set' needs a 'value'`)
          model.set(pathOf(step, label), step.value as JsonValue)
          return
        case "delete":
          model.delete(pathOf(step, label))
          return
        case "dispose":
          for (const off of unsubscribers) off()
          return
        default:
          throw new Error(`${label}: unknown op ${formatValue(op)}`)
      }
    }

    if ("expect_error" in step) {
      let error: unknown
      let threw = false
      try {
        execute()
      } catch (caught) {
        threw = true
        error = caught
      }
      if (!threw) throw new Error(`${label}: expected error ${formatValue(step.expect_error)}`)
      const mismatch = describeErrorMismatch(step.expect_error, error)
      if (mismatch !== null) throw new Error(`${label}: ${mismatch}`)
    } else {
      execute()
    }

    if ("expect" in step && !jsonEqual(got, step.expect)) {
      throw new Error(`${label}: expected ${formatValue(step.expect)}, got ${formatValue(got)}`)
    }
    // "Absent" is undefined or null: the suite is written for languages without `undefined`, and
    // sparse-array padding (`test_data_model_sparse_list_write_pads_with_null`) stores null.
    if (step.expect_absent === true && got !== undefined && got !== null) {
      throw new Error(`${label}: expected absent, got ${formatValue(got)}`)
    }
    if ("expect_type" in step) {
      const ok =
        step.expect_type === "list"
          ? Array.isArray(got)
          : step.expect_type === "object"
            ? isRecord(got)
            : null
      if (ok === null)
        throw new Error(`${label}: unknown expect_type ${formatValue(step.expect_type)}`)
      if (!ok) {
        throw new Error(
          `${label}: expected type ${String(step.expect_type)}, got ${formatValue(got)}`
        )
      }
    }
    if ("expect_notified" in step) {
      if (!isStringArray(step.expect_notified)) {
        throw new Error(`${label}: 'expect_notified' must be a string array`)
      }
      const expected = [...step.expect_notified].sort()
      const actual = [...fired].sort()
      if (!jsonEqual(actual, expected)) {
        throw new Error(
          `${label}: expected notified ${formatValue(expected)}, got ${formatValue(actual)}`
        )
      }
    }
    if ("expect_values" in step) {
      if (!isRecord(step.expect_values)) {
        throw new Error(`${label}: 'expect_values' must be an object`)
      }
      for (const [path, value] of Object.entries(step.expect_values)) {
        const actual = model.get(path)
        if (!jsonEqual(actual, value)) {
          throw new Error(
            `${label}: expected ${path} = ${formatValue(value)}, got ${formatValue(actual)}`
          )
        }
      }
    }
  })
}

const cases = casesFor("data_model")

describe("conformance data_model", () => {
  for (const testCase of cases) {
    it.skipIf(testCase.skipReason !== null)(testCase.id, async () => {
      const result = await runCase(testCase, adapter)
      expect(result.status, result.status === "failed" ? result.failure.message : "").toBe("passed")
    })
  }

  it("passes the whole action", async () => {
    const report = await runConformance("data_model", adapter)
    console.info(formatReport(report))
    expect(report.failures).toEqual([])
    expect(report.total).toBe(52)
  })

  it("selects only data_model.yaml cases", () => {
    // data_model_pointers.yaml and data_deletion.yaml contain only `action: validate` cases,
    // which the validate runner covers; the data_model action selects none of them.
    expect(cases.length).toBeGreaterThan(0)
    expect(cases.every((c) => c.file === "data_model.yaml")).toBe(true)
    expect(cases.some((c) => c.file === "data_model_pointers.yaml")).toBe(false)
    expect(cases.some((c) => c.file === "data_deletion.yaml")).toBe(false)
  })

  it("fails a case whose step assertion does not hold", async () => {
    const [template] = cases
    if (template === undefined) throw new Error("no data_model cases")
    const broken: ConformanceCase = {
      ...template,
      skipReason: null,
      input: { initial: { a: 1 }, steps: [{ op: "get", path: "/a", expect: 2 }] },
      expected: {},
    }
    expect((await runCase(broken, adapter)).status).toBe("failed")
    const unknownKey: ConformanceCase = {
      ...broken,
      input: { steps: [{ op: "get", path: "/", expect_nothing: true }] },
    }
    expect((await runCase(unknownKey, adapter)).status).toBe("failed")
    const unknownOp: ConformanceCase = { ...broken, input: { steps: [{ op: "frobnicate" }] } }
    expect((await runCase(unknownOp, adapter)).status).toBe("failed")
  })
})
