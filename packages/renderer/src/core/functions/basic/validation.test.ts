import type { FunctionCall, JsonValue } from "@tswebui/protocol/types"
import { describe, expect, it } from "vitest"
import { Surface } from "../../surface"
import { evaluateFunctionCall, type FunctionContext, type FunctionError } from "../registry"
import { createBasicFunctionRegistry } from "./index"

function setup() {
  const errors: FunctionError[] = []
  const surface = new Surface({ id: "s", catalogId: "basic" })
  surface.data.set("/", { empty: "" })
  const ctx: FunctionContext = {
    registry: createBasicFunctionRegistry(),
    surface,
    locale: "en-GB",
    scope: "/",
    reportError: (error) => {
      errors.push(error)
    },
  }
  /** The `valid` of the returned ValidationResult; undefined when the call failed. */
  const run = (name: string, args: Readonly<Record<string, JsonValue>> = {}): unknown => {
    const result = evaluateFunctionCall(
      { "@call": name, args: args as FunctionCall["args"] },
      ctx
    ) as { readonly valid: boolean } | undefined
    return result?.valid
  }
  return { run, errors }
}

describe("required", () => {
  it("follows the emptiness rules", () => {
    const { run, errors } = setup()
    expect(run("required", { value: "hello" })).toBe(true)
    expect(run("required", { value: "" })).toBe(false)
    expect(run("required", { value: null })).toBe(false)
    expect(run("required", {})).toBe(false)
    expect(run("required", { value: [] })).toBe(false)
    expect(run("required", { value: [1] })).toBe(true)
    expect(run("required", { value: {} })).toBe(true)
    expect(run("required", { value: false })).toBe(true)
    expect(run("required", { value: 0 })).toBe(true)
    expect(run("required", { value: " " })).toBe(true)
    expect(run("required", { value: { "@path": "/empty" } })).toBe(false)
    expect(errors).toHaveLength(0)
  })
})

describe("regex", () => {
  it("tests the text of the value", () => {
    const { run, errors } = setup()
    expect(run("regex", { value: "abc123", pattern: "^[a-z]+\\d+$" })).toBe(true)
    expect(run("regex", { value: "abc", pattern: "^\\d+$" })).toBe(false)
    expect(run("regex", { value: null, pattern: "^$" })).toBe(true)
    expect(errors).toHaveLength(0)
  })

  it("reports an invalid or non-string pattern", () => {
    const { run, errors } = setup()
    expect(run("regex", { value: "x", pattern: "[invalid(" })).toBeUndefined()
    expect(errors).toHaveLength(1)
    expect(errors[0]?.message).toContain("UNSUPPORTED_SYNTAX")
    expect(run("regex", { value: "x", pattern: 3 })).toBeUndefined()
    expect(errors).toHaveLength(2)
  })
})

describe("length", () => {
  it("checks string and array lengths", () => {
    const { run, errors } = setup()
    expect(run("length", { value: "abc", min: 2, max: 4 })).toBe(true)
    expect(run("length", { value: "abcde", min: 2, max: 4 })).toBe(false)
    expect(run("length", { value: "a", min: 2 })).toBe(false)
    expect(run("length", { value: "abcdef", max: 5 })).toBe(false)
    expect(run("length", { value: ["a", "b", "c"], min: 2, max: 4 })).toBe(true)
    expect(run("length", { value: null, min: 1 })).toBe(false)
    expect(errors).toHaveLength(0)
  })

  it("reports invalid bounds", () => {
    const { run, errors } = setup()
    expect(run("length", { value: "a", min: -1 })).toBeUndefined()
    expect(run("length", { value: "a", min: 1.5 })).toBeUndefined()
    expect(run("length", { value: "a", max: "3" })).toBeUndefined()
    expect(errors).toHaveLength(3)
  })
})

describe("numeric", () => {
  it("parses numbers and checks inclusive bounds", () => {
    const { run, errors } = setup()
    expect(run("numeric", { value: 42.5, min: 0, max: 100 })).toBe(true)
    expect(run("numeric", { value: "42.5", min: 0, max: 100 })).toBe(true)
    expect(run("numeric", { value: -5, min: 0 })).toBe(false)
    expect(run("numeric", { value: 150, max: 100 })).toBe(false)
    expect(run("numeric", { value: 0, min: 0 })).toBe(true)
    expect(run("numeric", { value: "not_a_number" })).toBe(false)
    expect(run("numeric", { value: " " })).toBe(false)
    expect(run("numeric", { value: "Infinity" })).toBe(false)
    expect(run("numeric", { value: null })).toBe(false)
    expect(run("numeric", { value: true })).toBe(false)
    expect(errors).toHaveLength(0)
  })

  it("reports an invalid bound", () => {
    const { run, errors } = setup()
    expect(run("numeric", { value: 1, min: "x" })).toBeUndefined()
    expect(errors).toHaveLength(1)
  })
})

describe("email", () => {
  it("accepts plausible addresses only", () => {
    const { run } = setup()
    expect(run("email", { value: "user@example.com" })).toBe(true)
    expect(run("email", { value: "invalid-email" })).toBe(false)
    expect(run("email", { value: "test@test.c" })).toBe(false)
    expect(run("email", { value: "a b@c.de" })).toBe(false)
    expect(run("email", { value: 42 })).toBe(false)
  })
})

describe("validation results", () => {
  function run1(name: string, args: Readonly<Record<string, JsonValue>>): JsonValue | undefined {
    const ctx: FunctionContext = {
      registry: createBasicFunctionRegistry(),
      surface: new Surface({ id: "s", catalogId: "basic" }),
      locale: "en-GB",
      scope: "/",
    }
    return evaluateFunctionCall({ "@call": name, args: args as FunctionCall["args"] }, ctx)
  }

  it("returns ValidationResults", () => {
    expect(run1("required", { value: "" })).toEqual({ valid: false })
    expect(run1("required", { value: "x" })).toEqual({ valid: true })
    expect(run1("length", { value: "ab", min: 3 })).toEqual({ valid: false })
    expect(run1("numeric", { value: 15, min: 18 })).toEqual({ valid: false })
    expect(run1("numeric", { value: "x" })).toEqual({ valid: false })
    expect(run1("numeric", { value: 20, min: 18 })).toEqual({ valid: true })
    expect(run1("regex", { value: "abc", pattern: "^a" })).toEqual({ valid: true })
    expect(run1("email", { value: "a@example.com" })).toEqual({ valid: true })
  })

  it("gives email a code and a default message", () => {
    expect(run1("email", { value: "nope" })).toEqual({
      valid: false,
      code: "INVALID_EMAIL",
      message: "Please enter a valid email address (e.g. user@example.com).",
    })
  })

  it("applies the A2UI regex dialect", () => {
    expect(run1("regex", { value: "abc\n", pattern: "^abc$" })).toEqual({ valid: false })
    expect(run1("regex", { value: "a".repeat(4097), pattern: "^a+$" })).toEqual({ valid: false })
    expect(run1("regex", { value: "aa", pattern: "(a)\\1" })).toBeUndefined()
  })
})
