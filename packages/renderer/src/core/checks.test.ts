/// <reference types="node" />
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { BASIC_CATALOG_ID } from "@tswebui/protocol/constants"
import type { CheckRule, JsonObject, JsonValue } from "@tswebui/protocol/types"
import { beforeEach, describe, expect, it, type Mock, vi } from "vitest"
import {
  checkRuleFailure,
  evaluateChecks,
  implicitMustBeTrue,
  implicitNumeric,
  implicitRequired,
  type NumericMessages,
  type Rule,
} from "./checks"
import { createBasicFunctionRegistry } from "./functions/basic/index"
import type { FunctionError } from "./functions/registry"
import type { ResolveContext, ResolveError } from "./resolve"
import { Surface } from "./surface"

const casesDir = fileURLToPath(
  new URL("../../../protocol/schemas/a2ui/v1_0/test/cases/", import.meta.url)
)

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const isCheckRule = (value: unknown): value is CheckRule => isRecord(value) && "condition" in value

/** Components with `checks` from the valid tests of an official case file. */
function checkedComponents(file: string): Map<string, CheckRule[]> {
  const parsed: unknown = JSON.parse(readFileSync(join(casesDir, file), "utf8"))
  const out = new Map<string, CheckRule[]>()
  if (!isRecord(parsed) || !Array.isArray(parsed.tests)) throw new Error(`Bad case file ${file}`)
  for (const test of parsed.tests) {
    if (!isRecord(test) || test.valid !== true || !isRecord(test.data)) continue
    const update = test.data.updateComponents
    if (!isRecord(update) || !Array.isArray(update.components)) continue
    for (const component of update.components) {
      if (!isRecord(component) || typeof component.id !== "string") continue
      const checks = component["@checks"]
      if (!Array.isArray(checks)) continue
      if (!checks.every(isCheckRule)) throw new Error(`Bad checks in ${component.id}`)
      out.set(component.id, checks)
    }
  }
  return out
}

const OFFICIAL = new Map([
  ...checkedComponents("checkable_components.json"),
  ...checkedComponents("button_checks.json"),
])

let surface: Surface
let ctx: ResolveContext
let reportError: Mock<(error: FunctionError) => void>
let reportResolveError: Mock<(error: ResolveError) => void>

function setData(data: JsonObject): void {
  surface.data.set("/", data)
}

beforeEach(() => {
  surface = new Surface({ id: "s", catalogId: "basic" })
  reportError = vi.fn<(error: FunctionError) => void>()
  reportResolveError = vi.fn<(error: ResolveError) => void>()
  ctx = {
    registry: createBasicFunctionRegistry(),
    locale: "en-GB",
    surface,
    reportError,
    reportResolveError,
  }
})

const form = (values: JsonObject): JsonObject => ({ formData: values })

interface Fixture {
  readonly data: JsonObject
  readonly expected: readonly string[]
}

const LEN_MSG = "Password must be 8-64 characters"
const SCORE_MSG = "Score must be between 0 and 100"
const CODE_MSG = "Code must start with letter or not start with number"
const CP_LEN_MSG = "Select exactly 2 interests"
const BTN_MSG = "Must accept terms and provide contact info"

const FIXTURES: Record<string, readonly Fixture[]> = {
  tf1: [
    { data: form({ email: "a@b.cz" }), expected: [] },
    { data: form({ email: "" }), expected: ["Email is required", "Must be valid email"] },
    { data: form({ email: "x" }), expected: ["Must be valid email"] },
  ],
  cp1: [
    { data: form({ interests: ["code"] }), expected: [] },
    { data: form({ interests: [] }), expected: ["Select at least one"] },
  ],
  sl1: [
    { data: form({ rating: 4 }), expected: [] },
    { data: form({ rating: 2 }), expected: ["Rating must be > 3"] },
  ],
  cb1: [
    { data: form({ agreed: true }), expected: [] },
    { data: form({}), expected: ["Must agree"] },
  ],
  dt1: [
    { data: form({ date: "2026-01-01" }), expected: [] },
    { data: form({ date: "" }), expected: ["Date required"] },
  ],
  tf_regex: [
    { data: form({ phone: "0123456789" }), expected: [] },
    { data: form({ phone: "123" }), expected: ["Must be 10 digits"] },
  ],
  tf_invalid: [
    { data: form({ email: "a@b.cz" }), expected: [] },
    // The rule has no message, so the function's own applies.
    {
      data: form({ email: "x" }),
      expected: ["Please enter a valid email address (e.g. user@example.com)."],
    },
  ],
  tf_len: [
    { data: form({ pw: "12345678" }), expected: [] },
    { data: form({ pw: "short" }), expected: [LEN_MSG] },
    { data: form({ pw: "x".repeat(65) }), expected: [LEN_MSG] },
  ],
  sl_num: [
    { data: form({ score: 0 }), expected: [] },
    { data: form({ score: 100 }), expected: [] },
    { data: form({ score: 101 }), expected: [SCORE_MSG] },
    { data: form({ score: -1 }), expected: [SCORE_MSG] },
  ],
  tf_complex: [
    { data: form({ code: "Abc" }), expected: [] },
    { data: form({ code: "abc" }), expected: [] },
    { data: form({ code: "1abc" }), expected: [CODE_MSG] },
    { data: form({ code: "" }), expected: [CODE_MSG] },
  ],
  cp_len: [
    { data: form({ interests: ["a", "b"] }), expected: [] },
    { data: form({ interests: ["a"] }), expected: [CP_LEN_MSG] },
    { data: form({ interests: ["a", "b", "c"] }), expected: [CP_LEN_MSG] },
  ],
  btn1: [
    { data: form({ terms: true, email: "x" }), expected: [] },
    { data: form({ terms: true, phone: "123" }), expected: [] },
    { data: form({ email: "x" }), expected: [BTN_MSG] },
    { data: form({ terms: true }), expected: [BTN_MSG] },
  ],
}

function officialRules(id: string): CheckRule[] {
  const rules = OFFICIAL.get(id)
  if (rules === undefined) throw new Error(`Missing official component ${id}`)
  return rules
}

describe("evaluateChecks over the official case files", () => {
  it("collects every checked component of the valid tests", () => {
    expect([...OFFICIAL.keys()].sort()).toEqual(
      [
        "tf1",
        "cp1",
        "sl1",
        "cb1",
        "dt1",
        "tf_regex",
        "tf_len",
        "sl_num",
        "tf_complex",
        "tf_invalid",
        "cp_len",
        "btn1",
      ].sort()
    )
    expect(Object.keys(FIXTURES).sort()).toEqual([...OFFICIAL.keys()].sort())
  })

  for (const [id, fixtures] of Object.entries(FIXTURES)) {
    for (const [index, fixture] of fixtures.entries()) {
      it(`${id} #${index}: ${JSON.stringify(fixture.data)}`, () => {
        setData(fixture.data)
        const result = evaluateChecks(officialRules(id), "/", ctx)
        expect(result.messages).toEqual(fixture.expected)
        expect(result.valid).toBe(fixture.expected.length === 0)
        expect(reportError).not.toHaveBeenCalled()
        expect(reportResolveError).not.toHaveBeenCalled()
      })
    }
  }

  it("deduplicates the dependencies of tf1 across rules", () => {
    setData(form({ email: "" }))
    expect(evaluateChecks(officialRules("tf1"), "/", ctx).dependencies).toEqual({
      paths: ["/formData/email"],
      deps: [],
    })
  })

  it("collects lazy and/or operands of btn1 even when they are not evaluated", () => {
    setData(form({}))
    expect(evaluateChecks(officialRules("btn1"), "/", ctx).dependencies.paths).toEqual([
      "/formData/terms",
      "/formData/email",
      "/formData/phone",
    ])
  })
})

describe("evaluateChecks reactivity", () => {
  it("changes with a dependent path and not with an unrelated one", () => {
    setData({ formData: { terms: true, email: "x" }, other: { x: 1 } })
    const rules = officialRules("btn1")
    const first = evaluateChecks(rules, "/", ctx)
    expect(first.valid).toBe(true)
    expect(first.dependencies.paths).not.toContain("/other/x")

    surface.data.set("/other/x", 2)
    expect(evaluateChecks(rules, "/", ctx).messages).toEqual(first.messages)

    // `required` treats false as present, so remove the value to fail the rule.
    surface.data.delete("/formData/terms")
    expect(evaluateChecks(rules, "/", ctx).messages).toEqual([BTN_MSG])
  })

  it("notifies subscriptions on the dependency paths only for dependent writes", () => {
    setData({ formData: { terms: true, email: "x" }, other: { x: 1 } })
    const { dependencies } = evaluateChecks(officialRules("btn1"), "/", ctx)
    const listener = vi.fn()
    for (const path of dependencies.paths) surface.data.subscribe(path, listener)

    surface.data.set("/other/x", 2)
    expect(listener).not.toHaveBeenCalled()

    surface.data.set("/formData/phone", "123")
    expect(listener).toHaveBeenCalledTimes(1)
  })
})

describe("evaluateChecks semantics", () => {
  const rule = (condition: Rule["condition"], message: string): Rule => ({
    condition,
    message,
  })

  it("keeps rule order and returns every failing message", () => {
    setData({ a: "", b: "" })
    const rules = [
      rule({ "@call": "required", args: { value: { "@path": "/b" } } }, "b"),
      rule(true, "ok"),
      rule({ "@call": "required", args: { value: { "@path": "/a" } } }, "a"),
    ]
    const result = evaluateChecks(rules, "/", ctx)
    expect(result.messages).toEqual(["b", "a"])
    expect(result.dependencies.paths).toEqual(["/b", "/a"])
  })

  it("is valid with no dependencies for undefined or empty rules", () => {
    const empty = {
      messages: [],
      results: [],
      valid: true,
      dependencies: { paths: [], deps: [] },
    }
    expect(evaluateChecks(undefined, "/", ctx)).toEqual(empty)
    expect(evaluateChecks([], "/", ctx)).toEqual(empty)
  })

  it("fails an unknown function, reports it and does not throw", () => {
    const result = evaluateChecks([rule({ "@call": "noSuchFunction" }, "unknown")], "/", ctx)
    expect(result.messages).toEqual(["unknown"])
    expect(reportError).toHaveBeenCalled()
  })

  it("passes a literal true and fails a literal false", () => {
    expect(evaluateChecks([rule(true, "t"), rule(false, "f")], "/", ctx).messages).toEqual(["f"])
  })

  it("resolves relative paths against the scope and reports absolute dependencies", () => {
    setData({ users: [{ name: "" }, { name: "Ada" }] })
    const rules = [rule({ "@call": "required", args: { value: { "@path": "name" } } }, "name")]
    const first = evaluateChecks(rules, "/users/0", ctx)
    expect(first.messages).toEqual(["name"])
    expect(first.dependencies.paths).toEqual(["/users/0/name"])
    expect(evaluateChecks(rules, "/users/1", ctx).valid).toBe(true)
  })
})

describe("implicit rule builders", () => {
  const bound = { "@path": "/v" }
  const messagesFor = (value: JsonValue | undefined, rules: Rule[]): readonly string[] => {
    setData(value === undefined ? {} : { v: value })
    return evaluateChecks(rules, "/", ctx).messages
  }

  it("implicitRequired fails empty values", () => {
    const rule = implicitRequired("req")(bound)
    expect(rule).toEqual({
      condition: { "@call": "required", catalogId: BASIC_CATALOG_ID, args: { value: bound } },
      message: "req",
    })
    for (const value of ["", null, undefined, []]) {
      expect(messagesFor(value, [rule])).toEqual(["req"])
    }
    expect(messagesFor("x", [rule])).toEqual([])
  })

  const NUMERIC: NumericMessages = { range: "range", min: "min", max: "max" }

  it("implicitNumeric gives no rule without bounds", () => {
    expect(implicitNumeric(undefined, undefined, NUMERIC)).toBeUndefined()
  })

  it("implicitNumeric picks the message by the bounds that are set", () => {
    expect(implicitNumeric(1, 5, NUMERIC)?.(bound).message).toBe("range")
    expect(implicitNumeric(1, undefined, NUMERIC)?.(bound).message).toBe("min")
    expect(implicitNumeric(undefined, 5, NUMERIC)?.(bound).message).toBe("max")
  })

  it("implicitNumeric leaves unset bounds out of the condition", () => {
    const catalogId = BASIC_CATALOG_ID
    expect(implicitNumeric(undefined, 5, NUMERIC)?.(bound)).toEqual({
      condition: {
        "@call": "or",
        catalogId,
        args: {
          values: [
            {
              "@call": "not",
              catalogId,
              args: { value: { "@call": "required", catalogId, args: { value: bound } } },
            },
            { "@call": "numeric", catalogId, args: { value: bound, max: 5 } },
          ],
        },
      },
      message: "max",
    })
  })

  it("implicitNumeric passes empty and in-range values", () => {
    const build = implicitNumeric(1, 5, NUMERIC)
    if (build === undefined) throw new Error("expected a rule")
    const rule = build(bound)
    expect(messagesFor("", [rule])).toEqual([])
    expect(messagesFor(undefined, [rule])).toEqual([])
    expect(messagesFor(1, [rule])).toEqual([])
    expect(messagesFor(5, [rule])).toEqual([])
    expect(messagesFor(0, [rule])).toEqual(["range"])
    expect(messagesFor(6, [rule])).toEqual(["range"])
    expect(messagesFor("abc", [rule])).toEqual(["range"])
  })

  it("implicitMustBeTrue passes true and fails the rest", () => {
    const rule = implicitMustBeTrue("agree")(bound)
    expect(rule).toEqual({ condition: bound, message: "agree" })
    expect(messagesFor(true, [rule])).toEqual([])
    for (const value of [false, undefined, "no", null]) {
      expect(messagesFor(value, [rule])).toEqual(["agree"])
    }
  })

  it("works with a literal value", () => {
    expect(evaluateChecks([implicitRequired("req")("")], "/", ctx).messages).toEqual(["req"])
    expect(evaluateChecks([implicitRequired("req")("x")], "/", ctx).valid).toBe(true)
  })

  it("keeps the given order of explicit and implicit rules", () => {
    const rules: Rule[] = [
      implicitRequired("req")(bound),
      { condition: false, message: "explicit" },
      implicitNumeric(1, undefined, NUMERIC)?.(bound) ?? { condition: true },
    ]
    expect(messagesFor("a", rules)).toEqual(["explicit", "min"])
    expect(messagesFor("", rules)).toEqual(["req", "explicit"])
  })
})

describe("evaluateChecks results", () => {
  function ctxFor(data: JsonObject): ResolveContext {
    const surface = new Surface({ id: "s", catalogId: "basic" })
    surface.data.set("/", data)
    return { registry: createBasicFunctionRegistry(), locale: "en", surface }
  }
  const email = { "@call": "email", args: { value: { "@path": "/email" } } }

  it("keeps a ValidationResult, with the rule message winning", () => {
    const ctx1 = ctxFor({ email: "nope" })
    const own = evaluateChecks([{ condition: email }], "/", ctx1)
    expect(own.results).toEqual([
      {
        valid: false,
        code: "INVALID_EMAIL",
        message: "Please enter a valid email address (e.g. user@example.com).",
        severity: "error",
      },
    ])
    expect(own.messages).toEqual(["Please enter a valid email address (e.g. user@example.com)."])
    expect(own.valid).toBe(false)
    const ruled = evaluateChecks([{ condition: email, message: "Bad mail" }], "/", ctx1)
    expect(ruled.results).toEqual([
      { valid: false, code: "INVALID_EMAIL", message: "Bad mail", severity: "error" },
    ])
  })

  it("keeps warnings and info out of the blocking messages", () => {
    const ctx1 = ctxFor({
      w: { valid: false, code: "W", message: "warn", severity: "warning" },
      i: { valid: false, message: "note", severity: "info" },
      ok: { valid: true },
    })
    const result = evaluateChecks(
      [
        { condition: { "@path": "/w" } },
        { condition: { "@path": "/i" } },
        { condition: { "@path": "/ok" } },
      ],
      "/",
      ctx1
    )
    expect(result.valid).toBe(true)
    expect(result.messages).toEqual([])
    expect(result.results).toEqual([
      { valid: false, code: "W", message: "warn", severity: "warning" },
      { valid: false, message: "note", severity: "info" },
    ])
  })

  it("coerces other values as DynamicBoolean and fails without a message as ''", () => {
    const ctx1 = ctxFor({ yes: "TRUE", no: "hello", zero: 0 })
    const result = evaluateChecks(
      [
        { condition: { "@path": "/yes" }, message: "y" },
        { condition: { "@path": "/no" }, message: "n" },
        { condition: { "@path": "/zero" } },
      ],
      "/",
      ctx1
    )
    expect(result.messages).toEqual(["n", ""])
    expect(result.results).toEqual([
      { valid: false, message: "n", severity: "error" },
      { valid: false, severity: "error" },
    ])
  })
})

describe("checkRuleFailure", () => {
  it("reads a ValidationResult and coerces other values", () => {
    expect(checkRuleFailure({ condition: true, message: "m" }, { valid: true })).toBe(undefined)
    expect(
      checkRuleFailure({ condition: true }, { valid: false, code: "C", message: "own" })
    ).toEqual({ valid: false, code: "C", message: "own", severity: "error" })
    expect(
      checkRuleFailure({ condition: true, message: "rule" }, { valid: false, message: "own" })
    ).toEqual({ valid: false, message: "rule", severity: "error" })
    expect(checkRuleFailure({ condition: true }, { valid: false, severity: "warning" })).toEqual({
      valid: false,
      severity: "warning",
    })
    expect(checkRuleFailure({ condition: true }, "TRUE")).toBeUndefined()
    expect(checkRuleFailure({ condition: true }, 0)).toEqual({
      valid: false,
      severity: "error",
    })
  })
})
