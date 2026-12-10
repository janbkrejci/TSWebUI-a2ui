/**
 * Conformance adapter for the official `resolve_path` action (`data_context.yaml`,
 * architecture.md §10.3). No case is skipped.
 *
 * A second pass resolves the same path through a binding (`{"@path": path}`), so a binding reads the
 * same pointers.
 */
import { type ConformanceCase, casesFor } from "@tswebui/protocol/conformance/load"
import { formatReport, runCase, runConformance } from "@tswebui/protocol/conformance/run"
import type { JsonValue } from "@tswebui/protocol/types"
import { describe, expect, it } from "vitest"
import { normalizeValue } from "../../src/core/dialect"
import { createBasicFunctionRegistry } from "../../src/core/functions/basic/index"
import { collectDependencies, resolveDataPath, resolveDynamic } from "../../src/core/resolve"
import { Surface } from "../../src/core/surface"

const INPUT_KEYS: readonly string[] = ["args", "catalog"]
const ARG_KEYS: readonly string[] = ["path", "contextPath"]

const cases: readonly ConformanceCase[] = casesFor("resolve_path")

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

function argsOf(testCase: ConformanceCase): { path: string; contextPath: string | undefined } {
  for (const key of Object.keys(testCase.input)) {
    if (!INPUT_KEYS.includes(key)) throw new Error(`unsupported input key '${key}'`)
  }
  const args = testCase.input.args
  if (!isRecord(args)) throw new Error("'args' must be an object")
  for (const key of Object.keys(args)) {
    if (!ARG_KEYS.includes(key)) throw new Error(`unsupported arg '${key}'`)
  }
  if (typeof args.path !== "string") throw new Error("'path' must be a string")
  if (args.contextPath !== undefined && typeof args.contextPath !== "string") {
    throw new Error("'contextPath' must be a string")
  }
  return { path: args.path, contextPath: args.contextPath }
}

function adapter(testCase: ConformanceCase): JsonValue {
  const { path, contextPath } = argsOf(testCase)
  return resolveDataPath(path, contextPath)
}

/**
 * The pointer a `{"@path"}` binding depends on, after checking that `resolveDynamic` reads
 * the value stored at that pointer.
 */
function bindingAdapter(testCase: ConformanceCase): JsonValue {
  const { path, contextPath } = argsOf(testCase)
  const binding = normalizeValue({ "@path": path })
  const registry = createBasicFunctionRegistry()
  const scope = contextPath ?? "/"
  const [pointer] = collectDependencies(binding, scope, { registry }).paths
  if (pointer === undefined) throw new Error(`no dependency for '${path}'`)
  const surface = new Surface({ id: "s", catalogId: "basic" })
  const stored = pointer === "/" ? { marker: pointer } : `value at ${pointer}`
  surface.data.set(pointer, stored)
  const read = resolveDynamic(binding, scope, { registry, locale: "en-GB", surface })
  if (JSON.stringify(read) !== JSON.stringify(stored)) {
    throw new Error(`binding read ${JSON.stringify(read)} instead of the value at ${pointer}`)
  }
  return pointer
}

describe("conformance resolve_path", () => {
  for (const testCase of cases) {
    it.skipIf(testCase.skipReason !== null)(testCase.id, async () => {
      const result = await runCase(testCase, adapter)
      expect(result.status, result.status === "failed" ? result.failure.message : "").toBe("passed")
    })
  }

  it("selects every data_context.yaml case", () => {
    expect(cases.filter((c) => c.file === "data_context.yaml").length).toBe(11)
  })

  it("passes the whole action", async () => {
    const report = await runConformance("resolve_path", adapter, { cases })
    console.info(formatReport(report))
    expect(report.failures).toEqual([])
    expect(report.total).toBe(11)
    expect(report.passed).toBe(11)
    expect(report.skipped.length).toBe(0)
  })

  it("resolves every case the same through a binding", async () => {
    const report = await runConformance("resolve_path", bindingAdapter, { cases })
    console.info(formatReport(report))
    expect(report.failures).toEqual([])
    expect(report.passed).toBe(11)
  })

  it("fails a case whose expectation does not hold", async () => {
    const [template] = cases
    if (template === undefined) throw new Error("no resolve_path case")
    const broken: ConformanceCase = {
      ...template,
      skipReason: null,
      input: { args: { path: "a", contextPath: "/u" } },
      expected: { expect: "/x/a" },
    }
    expect((await runCase(broken, adapter)).status).toBe("failed")
    expect((await runCase(broken, bindingAdapter)).status).toBe("failed")
    const unknownKey: ConformanceCase = {
      ...broken,
      input: { args: { path: "a" }, surface: {} },
      expected: { expect: "/a" },
    }
    expect((await runCase(unknownKey, adapter)).status).toBe("failed")
  })
})
