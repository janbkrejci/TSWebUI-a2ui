import { describe, expect, it } from "vitest"
import {
  isLiteralWrapper,
  LITERAL_KEY,
  normalizeComponent,
  normalizeValue,
  toBoolean,
  unwrapLiterals,
} from "./dialect"

describe("normalizeValue", () => {
  it("keeps a @path binding", () => {
    expect(normalizeValue({ "@path": "/a/b" })).toEqual({ "@path": "/a/b" })
  })

  it("keeps a @call with normalized args and its catalogId", () => {
    expect(
      normalizeValue({
        "@call": "required",
        args: { value: { "@path": "/x" }, list: [{ "@path": "/y" }] },
        catalogId: "c",
      })
    ).toEqual({
      "@call": "required",
      args: { value: { "@path": "/x" }, list: [{ "@path": "/y" }] },
      catalogId: "c",
    })
    expect(normalizeValue({ "@call": "now" })).toEqual({ "@call": "now" })
  })

  it("keeps @index as a call", () => {
    expect(normalizeValue({ "@call": "@index", args: { offset: 1 } })).toEqual({
      "@call": "@index",
      args: { offset: 1 },
    })
  })

  it("unescapes @@ keys at any level", () => {
    expect(normalizeValue({ "@@type": "x" })).toEqual({ "@type": "x" })
    expect(normalizeValue({ a: { "@@call": "f", b: 1 } })).toEqual({ a: { "@call": "f", b: 1 } })
    expect(normalizeValue({ "@call": "f", args: { "@@k": 1 } })).toEqual({
      "@call": "f",
      args: { "@k": 1 },
    })
  })

  it("wraps a literal object that unescapes to a binding or a call", () => {
    expect(normalizeValue({ "@@path": "/x" })).toEqual({ [LITERAL_KEY]: { "@path": "/x" } })
    expect(normalizeValue({ "@@call": "f", args: { n: 1 } })).toEqual({
      [LITERAL_KEY]: { "@call": "f", args: { n: 1 } },
    })
  })

  it("leaves a literal {path} or {call} a literal", () => {
    for (const literal of [
      { path: "/x", n: 1 },
      { call: "f", n: 1 },
      { call: "f", args: {} },
      { componentId: "row", path: "/items" },
    ]) {
      expect(normalizeValue(literal)).toEqual(literal)
    }
    const [path, call] = ["path", "call"].map((key) => ({ [key]: "x" }))
    expect(normalizeValue([path, call])).toEqual([path, call])
  })

  it("recurses through arrays and leaves primitives", () => {
    expect(normalizeValue([1, "a", null, { "@path": "/p" }])).toEqual([
      1,
      "a",
      null,
      { "@path": "/p" },
    ])
    expect(normalizeValue("x")).toBe("x")
  })

  it("never mutates its input", () => {
    const input = { a: { "@path": "/x" }, b: [{ "@call": "f", args: { v: { "@path": "/y" } } }] }
    const copy = structuredClone(input)
    normalizeValue(input)
    expect(input).toEqual(copy)
  })
})

describe("normalizeComponent", () => {
  it("renames @checks and @accessibility and normalizes the props", () => {
    const def = {
      id: "f",
      component: "TextField",
      value: { "@path": "/name" },
      "@checks": [
        { condition: { "@call": "required", args: { value: { "@path": "/name" } } }, message: "m" },
        { condition: { "@path": "/ok" } },
      ],
      "@accessibility": { label: { "@path": "/l" }, live: "polite" },
      "@catalogId": "cat",
      "@metadata": { extensions: { trace: "t" } },
    }
    const copy = structuredClone(def)
    expect(normalizeComponent(def)).toEqual({
      id: "f",
      component: "TextField",
      value: { "@path": "/name" },
      checks: [
        { condition: { "@call": "required", args: { value: { "@path": "/name" } } }, message: "m" },
        { condition: { "@path": "/ok" } },
      ],
      accessibility: { label: { "@path": "/l" }, live: "polite" },
      "@catalogId": "cat",
      "@metadata": { extensions: { trace: "t" } },
    })
    expect(def).toEqual(copy)
  })

  it("ignores unprefixed checks and accessibility at the component root only", () => {
    const rules = [{ condition: { "@path": "/ok" }, message: "m" }]
    expect(
      normalizeComponent({
        id: "f",
        component: "TextField",
        checks: rules,
        accessibility: { label: "L" },
        data: { checks: 1, accessibility: 2 },
      })
    ).toEqual({ id: "f", component: "TextField", data: { checks: 1, accessibility: 2 } })
  })

  it("keeps a ChildList template and unescapes @@ props", () => {
    expect(
      normalizeComponent({
        id: "l",
        component: "List",
        children: { componentId: "row", path: "/items" },
        "@@custom": 1,
      })
    ).toEqual({
      id: "l",
      component: "List",
      children: { componentId: "row", path: "/items" },
      "@custom": 1,
    })
  })
})

describe("literal wrapper", () => {
  it("is recognized and removed recursively", () => {
    const wrapped = { [LITERAL_KEY]: { path: "/x", inner: [{ [LITERAL_KEY]: { "@call": "f" } }] } }
    expect(isLiteralWrapper(wrapped)).toBe(true)
    expect(isLiteralWrapper({ [LITERAL_KEY]: 1, other: 2 })).toBe(false)
    expect(unwrapLiterals(wrapped)).toEqual({ path: "/x", inner: [{ "@call": "f" }] })
  })

  it("returns the same reference when there is nothing to unwrap", () => {
    const value = { a: [1, { b: 2 }] }
    expect(unwrapLiterals(value)).toBe(value)
  })
})

describe("toBoolean", () => {
  it.each([
    [true, true],
    [false, false],
    [{ valid: true }, true],
    [{ valid: false, code: "X" }, false],
    ["true", true],
    ["TRUE", true],
    ["False", false],
    ["", false],
    ["hello", false],
    [0, false],
    [1, true],
    [-2.5, true],
    [null, false],
    [undefined, false],
    [{}, false],
    [{ valid: "yes" }, false],
    [[], false],
    [[1], false],
  ])("%j → %s", (value, expected) => {
    expect(toBoolean(value)).toBe(expected)
  })
})
