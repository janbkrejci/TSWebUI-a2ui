import type { FunctionCall, JsonValue } from "@tswebui/protocol/types"
import { describe, expect, it } from "vitest"
import { Surface } from "../../surface"
import { evaluateFunctionCall, type FunctionContext, type FunctionError } from "../registry"
import { createBasicFunctionRegistry } from "./index"

function setup() {
  const errors: FunctionError[] = []
  const surface = new Surface({ id: "s", catalogId: "basic" })
  surface.data.set("/", { pair: [true, 1], single: [true] })
  const ctx: FunctionContext = {
    registry: createBasicFunctionRegistry(),
    surface,
    locale: "en-GB",
    scope: "/",
    reportError: (error) => {
      errors.push(error)
    },
  }
  const run = (
    name: string,
    args: Readonly<Record<string, JsonValue>> = {}
  ): JsonValue | undefined =>
    evaluateFunctionCall({ "@call": name, args: args as FunctionCall["args"] }, ctx)
  return { run, errors }
}

describe("and / or / not", () => {
  it("coerce operands", () => {
    const { run, errors } = setup()
    expect(run("and", { values: [true, true] })).toBe(true)
    expect(run("and", { values: [true, false] })).toBe(false)
    expect(run("and", { values: [1, "true"] })).toBe(true)
    expect(run("and", { values: [1, ""] })).toBe(false)
    expect(run("or", { values: [false, false] })).toBe(false)
    expect(run("or", { values: [0, "TRUE"] })).toBe(true)
    expect(run("not", { value: true })).toBe(false)
    expect(run("not", { value: "" })).toBe(true)
    expect(errors).toHaveLength(0)
  })

  it("report too few values or a non-array", () => {
    const { run, errors } = setup()
    expect(run("and", { values: [true] })).toBeUndefined()
    expect(run("or", { values: [false] })).toBeUndefined()
    expect(run("and", { values: true })).toBeUndefined()
    expect(errors).toHaveLength(3)
    expect(errors.every((e) => e.category === "ExpressionError")).toBe(true)
  })

  it("resolve a bound values list", () => {
    const { run, errors } = setup()
    expect(run("and", { values: { "@path": "/pair" } })).toBe(true)
    expect(errors).toHaveLength(0)
    expect(run("and", { values: { "@path": "/single" } })).toBeUndefined()
    expect(errors).toHaveLength(1)
  })
})

describe("logic operands from the data model", () => {
  function run1(name: string, args: Readonly<Record<string, JsonValue>>): JsonValue | undefined {
    const surface = new Surface({ id: "s", catalogId: "basic" })
    surface.data.set("/", { email: "a@b.cz", phone: "" })
    const ctx: FunctionContext = {
      registry: createBasicFunctionRegistry(),
      surface,
      locale: "en-GB",
      scope: "/",
    }
    return evaluateFunctionCall({ "@call": name, args: args as FunctionCall["args"] }, ctx)
  }

  it("coerces operands as DynamicBoolean", () => {
    expect(run1("and", { values: [{ valid: true }, { valid: false }] })).toBe(false)
    expect(run1("and", { values: ["TRUE", 1] })).toBe(true)
    expect(run1("or", { values: [{ valid: false }, "hello"] })).toBe(false)
    expect(run1("or", { values: [{}, "true"] })).toBe(true)
    expect(run1("not", { value: { valid: false } })).toBe(true)
    expect(run1("not", { value: "hello" })).toBe(true)
  })

  it("coerces the ValidationResult of a nested validation call", () => {
    const required = (path: string) => ({ "@call": "required", args: { value: { "@path": path } } })
    expect(run1("and", { values: [required("/email"), required("/phone")] })).toBe(false)
    expect(run1("or", { values: [required("/email"), required("/phone")] })).toBe(true)
    expect(run1("not", { value: required("/phone") })).toBe(true)
  })
})

describe("and / or / not coercion", () => {
  it("coerce operands as DynamicBoolean (protocol rule 1 and 3)", () => {
    const { run, errors } = setup()
    expect(run("and", { values: ["TRUE", 1] })).toBe(true)
    expect(run("and", { values: [{ valid: true }, { valid: false, code: "x" }] })).toBe(false)
    expect(run("or", { values: ["hello", {}] })).toBe(false)
    expect(run("or", { values: [null, "false", 0, []] })).toBe(false)
    expect(run("not", { value: { valid: false } })).toBe(true)
    expect(run("not", { value: "hello" })).toBe(true)
    expect(run("not", { value: { "@call": "required", args: { value: "" } } })).toBe(true)
    expect(errors).toEqual([])
  })
})
