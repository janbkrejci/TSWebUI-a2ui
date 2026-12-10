import { describe, expect, it } from "vitest"
import { PointerError } from "../pointer"
import type { ConformanceCase, JsonObject } from "./load"
import {
  type ConformanceAdapter,
  describeErrorMismatch,
  formatReport,
  formatValue,
  jsonEqual,
  runCase,
  runConformance,
} from "./run"

const makeCase = (
  name: string,
  expected: JsonObject,
  input: JsonObject = {},
  skipReason: string | null = null
): ConformanceCase => ({
  file: "synthetic.yaml",
  name,
  id: `synthetic.yaml#${name}`,
  action: "resolve_path",
  description: null,
  input,
  expected,
  catalogFiles: [],
  skipReason,
})

const returns =
  (value: unknown): ConformanceAdapter =>
  () =>
    value
const throws =
  (error: unknown): ConformanceAdapter =>
  () => {
    throw error
  }

class CategorizedError extends Error {
  constructor(
    message: string,
    readonly category: string,
    readonly code?: string
  ) {
    super(message)
  }
}

const failureOf = async (testCase: ConformanceCase, adapter: ConformanceAdapter) => {
  const result = await runCase(testCase, adapter)
  return result.status === "failed" ? result.failure.message : null
}

describe("runCase value expectations", () => {
  it("passes on a matching value", async () => {
    expect(await failureOf(makeCase("ok", { expect: "/a" }), returns("/a"))).toBeNull()
  })

  it("reports file, case name and both values on a mismatch", async () => {
    const result = await runCase(makeCase("bad", { expect: "/a" }), returns("/b"))
    expect(result.status).toBe("failed")
    if (result.status !== "failed") return
    expect(result.failure).toEqual({
      file: "synthetic.yaml",
      name: "bad",
      id: "synthetic.yaml#bad",
      message: 'synthetic.yaml#bad: expected "/a", got "/b"',
    })
  })

  it("distinguishes null from undefined", async () => {
    expect(await failureOf(makeCase("n", { expect: null }), returns(null))).toBeNull()
    expect(await failureOf(makeCase("u", { expect: null }), returns(undefined))).toBe(
      "synthetic.yaml#u: expected null, got undefined"
    )
  })

  it("compares expectDispatched structurally", async () => {
    const testCase = makeCase("d", { expectDispatched: { name: "go", context: { a: 1, b: [2] } } })
    expect(await failureOf(testCase, returns({ context: { b: [2], a: 1 }, name: "go" }))).toBeNull()
  })

  it("fails when the adapter throws", async () => {
    expect(
      await failureOf(makeCase("t", { expect: 1 }), throws(new PointerError("bad pointer", "/x")))
    ).toBe("synthetic.yaml#t: unexpected error: DataError: bad pointer")
    expect(await failureOf(makeCase("s", { expect: 1 }), throws("boom"))).toBe(
      "synthetic.yaml#s: unexpected error: boom"
    )
  })

  it("awaits async adapters", async () => {
    expect(await failureOf(makeCase("a", { expect: 2 }), async () => 2)).toBeNull()
    const rejecting: ConformanceAdapter = async () => {
      throw new Error("later")
    }
    expect(await failureOf(makeCase("r", { expect: 2 }), rejecting)).toBe(
      "synthetic.yaml#r: unexpected error: Error: later"
    )
  })
})

describe("runCase error expectations", () => {
  it("matches the category of a PointerError", async () => {
    const testCase = makeCase("e", { expectError: { category: "DataError" } })
    expect(await failureOf(testCase, throws(new PointerError("x", "/x")))).toBeNull()
  })

  it("matches the message as a substring", async () => {
    const testCase = makeCase("p", {
      expect_error: { category: "ParseError", message: "after argument name" },
    })
    const error = new CategorizedError("Expected ')' after argument name at 4", "ParseError")
    expect(await failureOf(testCase, throws(error))).toBeNull()
  })

  it.each([
    [
      { category: "ValidationError" },
      new CategorizedError("m", "ParseError"),
      'expected error category "ValidationError", got "ParseError" (message: m)',
    ],
    [
      { message: "missing" },
      new CategorizedError("other text", "ParseError"),
      'expected error message to contain "missing", got "other text"',
    ],
    [
      { category: "ParseError", code: "E1" },
      new CategorizedError("m", "ParseError", "E2"),
      'expected error code "E1", got "E2" (message: m)',
    ],
    [
      { category: "TypeError" },
      "plain string",
      'expected error category "TypeError", got undefined (message: plain string)',
    ],
  ])("reports a mismatch for %j", async (expected, error, reason) => {
    expect(await failureOf(makeCase("m", { expectError: expected }), throws(error))).toBe(
      `synthetic.yaml#m: ${reason}`
    )
  })

  it("falls back to error.name for the category", async () => {
    const testCase = makeCase("n", { expectError: { category: "TypeError", message: "nope" } })
    expect(await failureOf(testCase, throws(new TypeError("nope")))).toBeNull()
  })

  it("matches an exact code", async () => {
    const testCase = makeCase("c", { expectError: { code: "E1" } })
    expect(await failureOf(testCase, throws(new CategorizedError("m", "X", "E1")))).toBeNull()
  })

  it("fails when the adapter returns instead of throwing", async () => {
    const testCase = makeCase("v", { expectError: { category: "DataError" } })
    expect(await failureOf(testCase, returns("/a"))).toBe(
      'synthetic.yaml#v: expected error {"category":"DataError"}, got value "/a"'
    )
  })

  it("accepts any throw for a non-object expectation", async () => {
    expect(await failureOf(makeCase("b", { expectError: true }), throws("x"))).toBeNull()
  })
})

describe("runCase special cases", () => {
  it("passes adapter-checked cases without an expectation unless the adapter throws", async () => {
    expect(await failureOf(makeCase("s", {}), returns(undefined))).toBeNull()
    expect(await failureOf(makeCase("f", {}), throws(new Error("step 2 differs")))).toBe(
      "synthetic.yaml#f: unexpected error: Error: step 2 differs"
    )
  })

  it("rejects unsupported and conflicting expectations", async () => {
    expect(await failureOf(makeCase("x", { expectFile: "a.json" }), returns(1))).toBe(
      "synthetic.yaml#x: unsupported expectation key expectFile"
    )
    expect(await failureOf(makeCase("y", { expect: 1, expectError: {} }), returns(1))).toBe(
      "synthetic.yaml#y: conflicting expectations: expect, expectError"
    )
  })

  it("skips without calling the adapter", async () => {
    let calls = 0
    const adapter: ConformanceAdapter = () => {
      calls += 1
      return 1
    }
    const result = await runCase(makeCase("k", { expect: 1 }, {}, "not supported"), adapter)
    expect(result).toMatchObject({ status: "skipped", reason: "not supported" })
    expect(calls).toBe(0)
  })
})

describe("runConformance and formatReport", () => {
  it("aggregates results in order", async () => {
    const cases = [
      makeCase("a", { expect: 1 }),
      makeCase("b", { expect: 2 }),
      makeCase("c", { expect: 1 }, {}, "why"),
    ]
    const report = await runConformance("resolve_path", returns(1), { cases })
    expect(report).toEqual({
      action: "resolve_path",
      total: 3,
      passed: 1,
      skipped: [{ id: "synthetic.yaml#c", reason: "why" }],
      failures: [
        {
          file: "synthetic.yaml",
          name: "b",
          id: "synthetic.yaml#b",
          message: "synthetic.yaml#b: expected 2, got 1",
        },
      ],
    })
    expect(formatReport(report)).toBe(
      [
        "conformance resolve_path: 3 selected, 1 passed, 1 skipped, 1 failed",
        "  skip synthetic.yaml#c: why",
        "  FAIL synthetic.yaml#b: expected 2, got 1",
      ].join("\n")
    )
  })

  it("loads the selected cases when none are given", async () => {
    const report = await runConformance("resolve_path", returns(null))
    expect(report.total).toBe(11)
    expect(report.failures).toHaveLength(11)
  })
})

describe("jsonEqual", () => {
  it.each([
    [{ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] }, true],
    [{ a: 1, b: 2 }, { b: 2, a: 1 }, true],
    [[1, 2], [1, 2, 3], false],
    [[1, 2], [1, 3], false],
    [null, {}, false],
    [{}, null, false],
    [[], {}, false],
    [{}, [], false],
    [{ a: 1, b: undefined }, { a: 1 }, true],
    [{ a: 1 }, { b: 1 }, false],
    [{ a: 1 }, { a: 1, b: 2 }, false],
    [1, "1", false],
    [0, -0, true],
    [new Date(0), new Date(0), false],
  ])("jsonEqual(%j, %j) is %s", (actual, expected, result) => {
    expect(jsonEqual(actual, expected)).toBe(result)
  })

  it("treats null-prototype objects as plain", () => {
    const bare: Record<string, unknown> = Object.create(null)
    bare.a = 1
    expect(jsonEqual(bare, { a: 1 })).toBe(true)
  })
})

describe("formatValue and describeErrorMismatch", () => {
  it("formats values that JSON cannot", () => {
    const cyclic: Record<string, unknown> = {}
    cyclic.self = cyclic
    expect(formatValue(undefined)).toBe("undefined")
    expect(formatValue(() => 1)).toBe("() => 1")
    expect(formatValue(cyclic)).toBe("[object Object]")
    expect(formatValue({ a: 1 })).toBe('{"a":1}')
  })

  it("returns null when everything matches", () => {
    const error = new CategorizedError("Unexpected token", "ParseError", "E1")
    expect(
      describeErrorMismatch({ category: "ParseError", code: "E1", message: "token" }, error)
    ).toBeNull()
  })
})
