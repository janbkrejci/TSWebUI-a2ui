import type { FunctionCall, JsonValue } from "@tswebui/protocol/types"
import { describe, expect, it } from "vitest"
import { Surface } from "../surface"
import { BASIC_FUNCTIONS } from "./basic/index"
import {
  type A2uiFunction,
  evaluateFunctionCall,
  type FunctionContext,
  FunctionError,
  FunctionRegistry,
  type FunctionScope,
  invokeFunctionCall,
} from "./registry"

const echo: A2uiFunction = {
  name: "echo",
  returnType: "any",
  execute: (args) => ({ ...args }) as JsonValue,
}

const boom: A2uiFunction = {
  name: "boom",
  returnType: "any",
  execute: () => {
    throw new Error("kaput")
  },
}

function setup(overrides: Partial<FunctionContext> = {}) {
  const errors: FunctionError[] = []
  const surface = new Surface({ id: "s", catalogId: "basic" })
  surface.data.set("/", {
    name: "Root",
    users: [{ firstName: "Ada" }, { firstName: "Bob" }],
  })
  const ctx: FunctionContext = {
    registry: new FunctionRegistry([echo, boom, ...BASIC_FUNCTIONS]),
    surface,
    locale: "en-GB",
    scope: "/",
    reportError: (error) => {
      errors.push(error)
    },
    ...overrides,
  }
  return { ctx, errors }
}

const call = (name: string, args?: FunctionCall["args"]): FunctionCall =>
  args === undefined ? { "@call": name } : { "@call": name, args }

describe("evaluateFunctionCall", () => {
  it("passes literal args unchanged", () => {
    const { ctx } = setup()
    expect(evaluateFunctionCall(call("echo", { a: "x", b: 1, c: true }), ctx)).toEqual({
      a: "x",
      b: 1,
      c: true,
    })
  })

  it("resolves data bindings against the scope", () => {
    const { ctx } = setup()
    expect(evaluateFunctionCall(call("echo", { v: { "@path": "/name" } }), ctx)).toEqual({
      v: "Root",
    })
    const scoped = { ...ctx, scope: "/users/0" }
    expect(evaluateFunctionCall(call("echo", { v: { "@path": "firstName" } }), scoped)).toEqual({
      v: "Ada",
    })
    expect(evaluateFunctionCall(call("echo", { v: { "@path": "/name" } }), scoped)).toEqual({
      v: "Root",
    })
    expect(evaluateFunctionCall(call("echo", { v: { "@path": "/missing" } }), ctx)).toEqual({
      v: undefined,
    })
  })

  it("evaluates nested calls, arrays element-wise and keeps plain objects", () => {
    const { ctx } = setup()
    expect(evaluateFunctionCall(call("echo", { v: call("not", { value: false }) }), ctx)).toEqual({
      v: true,
    })
    expect(
      evaluateFunctionCall(
        call("echo", {
          v: [{ "@path": "/name" }, call("not", { value: true }), { "@path": "/nope" }],
        }),
        ctx
      )
    ).toEqual({ v: ["Root", false, null] })
    expect(
      evaluateFunctionCall(call("echo", { a: { valid: false }, b: { path: "/x", extra: 1 } }), ctx)
    ).toEqual({ a: { valid: false }, b: { path: "/x", extra: 1 } })
  })

  it("reports an unknown function once per registry", () => {
    const { ctx, errors } = setup()
    expect(evaluateFunctionCall(call("nope"), ctx)).toBeUndefined()
    expect(errors).toHaveLength(1)
    const [error] = errors
    expect(error).toBeInstanceOf(FunctionError)
    expect(error?.code).toBe("FUNCTION_ERROR")
    expect(error?.category).toBe("ExpressionError")
    expect(error?.unknownFunction).toBe(true)
    expect(evaluateFunctionCall(call("nope"), ctx)).toBeUndefined()
    expect(errors).toHaveLength(1)

    const fresh = setup()
    evaluateFunctionCall(call("nope"), fresh.ctx)
    expect(fresh.errors).toHaveLength(1)
  })

  it("reports an unknown nested call once and returns undefined", () => {
    const { ctx, errors } = setup()
    expect(evaluateFunctionCall(call("echo", { v: call("ghost") }), ctx)).toBeUndefined()
    expect(errors).toHaveLength(1)
    expect(errors[0]?.functionName).toBe("ghost")
  })

  it("wraps other thrown errors", () => {
    const { ctx, errors } = setup()
    expect(evaluateFunctionCall(call("boom"), ctx)).toBeUndefined()
    expect(errors).toHaveLength(1)
    expect(errors[0]).toBeInstanceOf(FunctionError)
    expect((errors[0]?.cause as Error).message).toBe("kaput")
    expect(evaluateFunctionCall(call("boom"), ctx)).toBeUndefined()
    expect(errors).toHaveLength(2)
  })

  it("reports a binding with a forbidden segment", () => {
    const { ctx, errors } = setup()
    expect(
      evaluateFunctionCall(call("echo", { v: { "@path": "/__proto__/x" } }), ctx)
    ).toBeUndefined()
    expect(errors).toHaveLength(1)
  })

  it("does not throw without reportError", () => {
    const { ctx } = setup({ reportError: undefined })
    expect(evaluateFunctionCall(call("boom"), ctx)).toBeUndefined()
  })

  it("short-circuits and/or", () => {
    let calls = 0
    const probe: A2uiFunction = {
      name: "probe",
      returnType: "boolean",
      execute: () => {
        calls += 1
        return true
      },
    }
    const { ctx } = setup({ registry: new FunctionRegistry([...BASIC_FUNCTIONS, probe]) })
    expect(evaluateFunctionCall(call("and", { values: [false, call("probe")] }), ctx)).toBe(false)
    expect(calls).toBe(0)
    expect(evaluateFunctionCall(call("or", { values: [true, call("probe")] }), ctx)).toBe(true)
    expect(calls).toBe(0)
    expect(evaluateFunctionCall(call("and", { values: [true, call("probe")] }), ctx)).toBe(true)
    expect(calls).toBe(1)
  })
})

describe("invokeFunctionCall", () => {
  it("throws instead of reporting", () => {
    const { ctx, errors } = setup()
    expect(() => invokeFunctionCall(call("boom"), ctx)).toThrow(FunctionError)
    expect(() => invokeFunctionCall(call("nope"), ctx)).toThrow("Unknown function: nope")
    expect(errors).toHaveLength(0)
  })
})

describe("FunctionRegistry", () => {
  it("rejects duplicates and keeps registration order", () => {
    const registry = new FunctionRegistry([echo, boom])
    expect(() => registry.register(echo)).toThrow()
    expect(registry.names()).toEqual(["echo", "boom"])
    expect(registry.has("echo")).toBe(true)
    expect(registry.get("missing")).toBeUndefined()
    expect(registry.claimUnknownReport("x")).toBe(true)
    expect(registry.claimUnknownReport("x")).toBe(false)
  })
})

describe("evaluation of 1.0 calls", () => {
  function setup1(scope: string) {
    const surface = new Surface({ id: "s", catalogId: "basic" })
    surface.data.set("/", { items: ["a", "b", "c"], off: 10 })
    return setup({ surface, scope })
  }

  it("evaluates @index in a template scope, with an offset", () => {
    const { ctx, errors } = setup1("/items/2")
    expect(evaluateFunctionCall(call("@index"), ctx)).toBe(2)
    expect(evaluateFunctionCall(call("@index", { offset: 1 }), ctx)).toBe(3)
    expect(evaluateFunctionCall(call("@index", { offset: { "@path": "/off" } }), ctx)).toBe(12)
    expect(errors).toEqual([])
  })

  it("fails @index outside a template", () => {
    const { ctx, errors } = setup1("/")
    expect(evaluateFunctionCall(call("@index"), ctx)).toBeUndefined()
    expect(errors.map((e) => e.message)).toEqual([
      "@index function can only be evaluated inside a collection template iteration scope.",
    ])
  })

  it("coerces DynamicBoolean arguments", () => {
    const grouping = { "@call": "required", args: { value: "" } }
    const v1 = setup1("/")
    expect(
      evaluateFunctionCall(call("formatNumber", { value: 1234, decimals: 0, grouping }), v1.ctx)
    ).toBe("1234")
    expect(
      evaluateFunctionCall(
        call("formatNumber", {
          value: 1234,
          decimals: 0,
          grouping: { ...grouping, args: { value: "x" } },
        }),
        v1.ctx
      )
    ).toBe("1,234")
  })
})

describe("@index (system function)", () => {
  function v1(scope: string) {
    const errors: FunctionError[] = []
    const surface = new Surface({ id: "s", catalogId: "basic" })
    surface.data.set("/", { start: 10 })
    const ctx: FunctionContext = {
      registry: new FunctionRegistry(BASIC_FUNCTIONS),
      surface,
      locale: "en-GB",
      scope,
      reportError: (error) => {
        errors.push(error)
      },
    }
    return { ctx, errors }
  }

  it("is the template item index plus the offset", () => {
    expect(invokeFunctionCall({ "@call": "@index" }, v1("/items/2").ctx)).toBe(2)
    expect(invokeFunctionCall({ "@call": "@index", args: { offset: 1 } }, v1("/a/0").ctx)).toBe(1)
    const bound: FunctionCall = { "@call": "@index", args: { offset: { "@path": "/start" } } }
    expect(invokeFunctionCall(bound, v1("/rows/3").ctx)).toBe(13)
  })

  it("fails outside a template scope", () => {
    const { ctx, errors } = v1("/")
    expect(evaluateFunctionCall({ "@call": "@index" }, ctx)).toBeUndefined()
    expect(errors.map((e) => e.message)).toEqual([
      "@index function can only be evaluated inside a collection template iteration scope.",
    ])
    expect(() => invokeFunctionCall({ "@call": "@index" }, ctx)).toThrow(FunctionError)
  })

  it("coerces a DynamicBoolean argument", () => {
    const { ctx } = v1("/")
    const required = { "@call": "required", args: { value: "" } }
    const viaCall: FunctionCall = {
      "@call": "formatNumber",
      args: { value: 1234, grouping: required },
    }
    expect(invokeFunctionCall(viaCall, ctx)).toBe("1234")
    const call: FunctionCall = {
      "@call": "formatNumber",
      args: { value: 1234, grouping: { valid: false } },
    }
    expect(invokeFunctionCall(call, ctx)).toBe("1234")
  })
})

describe("catalogs of calls", () => {
  const own = new FunctionRegistry([{ ...echo, name: "own" }])
  const basic = new FunctionRegistry(BASIC_FUNCTIONS)
  const scope = (registry: FunctionRegistry | undefined): FunctionScope => ({
    registry,
    catalogs: (id) => (id === "own" ? own : id === "basic" ? basic : undefined),
  })
  const not = (value: JsonValue): FunctionCall => ({
    ...call("not", { value }),
    catalogId: "basic",
  })

  it("runs a call in the catalog it names, else in the surface's", () => {
    const { ctx, errors } = setup(scope(own))
    expect(evaluateFunctionCall(call("own", { a: 1 }), ctx)).toEqual({ a: 1 })
    expect(evaluateFunctionCall(not(false), ctx)).toBe(true)
    expect(errors).toEqual([])
    expect(() => invokeFunctionCall(call("not", { value: true }), ctx)).toThrow("Unknown function")
  })

  it("has no fallback for an unknown catalog or a surface without one", () => {
    for (const [target, registry, message] of [
      [{ ...call("not"), catalogId: "nope" }, basic, "Catalog not found: nope"],
      [{ ...call("not"), catalogId: "" }, basic, "Catalog not found"],
      [call("not"), undefined, "has no default catalogId"],
    ] as const) {
      const { ctx, errors } = setup(scope(registry))
      expect(evaluateFunctionCall(target, ctx)).toBeUndefined()
      expect(errors).toMatchObject([{ category: "CatalogError", code: "CATALOG_NOT_FOUND" }])
      expect(errors[0]?.message).toContain(message)
    }
  })

  it("does not pass the catalog on to a nested call", () => {
    const { ctx, errors } = setup(scope(undefined))
    evaluateFunctionCall(not(call("not", { value: true })), ctx)
    expect(errors[0]?.category).toBe("CatalogError")
  })

  it("runs the calls of a template in the catalog of formatString", () => {
    const { ctx, errors } = setup({ ...scope(undefined), scope: "/users/1" })
    const template: FunctionCall = {
      ...call("formatString", { value: "${@index()}: ${not(value: not(value: true))}" }),
      catalogId: "basic",
    }
    expect(evaluateFunctionCall(template, ctx)).toBe("1: true")
    expect(errors).toEqual([])
  })
})
