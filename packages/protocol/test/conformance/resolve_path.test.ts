import { describe, expect, it } from "vitest"
import { casesFor, type JsonObject } from "../../src/conformance/load"
import {
  type ConformanceAdapter,
  formatReport,
  runCase,
  runConformance,
} from "../../src/conformance/run"
import { resolvePath } from "../../src/pointer"

const isRecord = (value: unknown): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/** Adapter: `args: { path, contextPath? }` → `resolvePath(path, contextPath)`. */
const resolvePathAdapter: ConformanceAdapter = (testCase) => {
  const args = testCase.input.args
  if (!isRecord(args) || typeof args.path !== "string") {
    throw new TypeError(`${testCase.id}: args.path must be a string`)
  }
  const { contextPath } = args
  if (contextPath !== undefined && typeof contextPath !== "string") {
    throw new TypeError(`${testCase.id}: args.contextPath must be a string`)
  }
  return resolvePath(args.path, contextPath)
}

const cases = casesFor("resolve_path")

describe("resolve_path conformance", () => {
  for (const testCase of cases) {
    it.skipIf(testCase.skipReason !== null)(testCase.id, async () => {
      const result = await runCase(testCase, resolvePathAdapter)
      expect(result.status === "failed" ? result.failure.message : null).toBeNull()
    })
  }

  it(`passes all ${cases.length} selected cases`, async () => {
    // Vitest hides logs of passing tests by default; run with --silent=false to see this summary.
    const report = await runConformance("resolve_path", resolvePathAdapter)
    console.info(formatReport(report))
    expect(report.failures.map((failure) => failure.message)).toEqual([])
    expect(report.total).toBe(11)
    expect(report.passed + report.skipped.length).toBe(report.total)
  })
})
