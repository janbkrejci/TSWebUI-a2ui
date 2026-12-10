/**
 * Conformance adapter for the official `parse_expression_template` action (`expressions.yaml`,
 * architecture.md §10.3). The `validate` cases of that file run in `validate_state.test.ts`, not by this
 * loader. The expected parts are in the suite's notation (`./notation`). No case is skipped.
 */
import { type ConformanceCase, casesFor } from "@tswebui/protocol/conformance/load"
import { formatReport, runCase, runConformance } from "@tswebui/protocol/conformance/run"
import type { JsonValue } from "@tswebui/protocol/types"
import { describe, expect, it } from "vitest"
import { parseTemplate } from "../../src/core/functions/template"
import { fromWire } from "./notation"

const INPUT_KEYS: readonly string[] = ["input"]

const cases: readonly ConformanceCase[] = casesFor("parse_expression_template")

function adapter(testCase: ConformanceCase): JsonValue {
  for (const key of Object.keys(testCase.input)) {
    if (!INPUT_KEYS.includes(key)) throw new Error(`unsupported input key '${key}'`)
  }
  const template = testCase.input.input
  if (typeof template !== "string") throw new Error("'input' must be a string")
  return fromWire(parseTemplate(template)) as JsonValue
}

describe("conformance parse_expression_template", () => {
  for (const testCase of cases) {
    it.skipIf(testCase.skipReason !== null)(testCase.id, async () => {
      const result = await runCase(testCase, adapter)
      expect(result.status, result.status === "failed" ? result.failure.message : "").toBe("passed")
    })
  }

  it("passes the whole action", async () => {
    const report = await runConformance("parse_expression_template", adapter, { cases })
    console.info(formatReport(report))
    expect(report.failures).toEqual([])
    expect(report.total).toBe(92)
    expect(report.passed).toBe(92)
    expect(report.skipped.length).toBe(0)
  })

  it("fails a case whose expectation does not hold", async () => {
    const [template] = cases
    if (template === undefined) throw new Error("no parse_expression_template case")
    const broken: ConformanceCase = {
      ...template,
      skipReason: null,
      input: { input: "${x}" },
      expected: { expect: [{ path: "y" }] },
    }
    expect((await runCase(broken, adapter)).status).toBe("failed")
    const unknownKey: ConformanceCase = {
      ...broken,
      input: { input: "${x}", surface: {} },
      expected: { expect: [{ path: "x" }] },
    }
    expect((await runCase(unknownKey, adapter)).status).toBe("failed")
  })
})
