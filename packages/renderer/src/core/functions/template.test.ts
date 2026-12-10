import { ERROR_CODES } from "@tswebui/protocol/errors"
import type { FunctionCall, JsonValue } from "@tswebui/protocol/types"
import { describe, expect, it } from "vitest"
import { Surface } from "../surface"
import { BASIC_FUNCTIONS } from "./basic/index"
import {
  evaluateFunctionCall,
  type FunctionContext,
  type FunctionError,
  FunctionRegistry,
} from "./registry"
import { MAX_TEMPLATE_DEPTH, parseTemplate, TemplateParseError } from "./template"

function parseError(template: string): TemplateParseError {
  try {
    parseTemplate(template)
  } catch (error) {
    if (error instanceof TemplateParseError) return error
    throw error
  }
  throw new Error(`expected a parse error for ${template}`)
}

const nested = (n: number, inner: string): string => "${".repeat(n) + inner + "}".repeat(n)

describe("parseTemplate", () => {
  it("parses bindings, literals and calls", () => {
    expect(parseTemplate("")).toEqual([])
    expect(parseTemplate("plain")).toEqual(["plain"])
    expect(parseTemplate("${rel} ${/abs/0}")).toEqual([
      { "@path": "rel" },
      " ",
      { "@path": "/abs/0" },
    ])
    expect(parseTemplate("${f(a: /x, b: 'y', c: g(), d: -1.5e1, e: true)}")).toEqual([
      {
        "@call": "f",
        args: {
          a: { "@path": "/x" },
          b: "y",
          c: { "@call": "g", args: {} },
          d: -15,
          e: true,
        },
      },
    ])
    expect(parseTemplate("${${'hi'}} ${${p}}")).toEqual(["hi ", { "@path": "p" }])
  })

  it("handles escapes, literal backslashes, joining and null", () => {
    expect(parseTemplate("a \\${x} b")).toEqual(["a ${x} b"])
    expect(parseTemplate("C:\\dir ${x}")).toEqual(["C:\\dir ", { "@path": "x" }])
    expect(parseTemplate("a${null}b${'c'}d")).toEqual(["abcd"])
    expect(parseTemplate("${'a\\nb\\t\\\"\\'\\\\\\z'}")).toEqual(["a\nb\t\"'\\z"])
    expect(parseTemplate("${f(a: null)}")).toEqual([{ "@call": "f", args: { a: "" } }])
  })

  it.each([
    ["x ${y", "Unclosed interpolation"],
    ["${f(a: 1", "Unclosed interpolation"],
    ["${f(a", "Unclosed interpolation"],
    ["${", "Unclosed interpolation"],
    ["${f(a: 1}", "after function arguments"],
    ["${f(a 1)}", "after argument name"],
    ["${f(1)}", "after argument name"],
    ["${f(:1)}", "Expected argument name"],
    ["${a b}", "Unexpected characters"],
    ["${1.2.3}", "Invalid number literal"],
    ["${1e}", "Invalid number literal"],
    ["${1e999}", "out of range"],
    ["${'abc}", "Unterminated string literal"],
    ["${}", "Expected expression"],
    ["${ }", "Expected expression"],
    ["${f(x: 1, x: 2)}", "Duplicate argument name: x"],
    ["${f(x: null, x: 2)}", "Duplicate argument name: x"],
  ])("rejects %s with %s", (template, message) => {
    const error = parseError(template)
    expect(error.category).toBe("ParseError")
    expect(error.name).toBe("TemplateParseError")
    expect(error.message).toContain(message)
    expect(error.position).toBeGreaterThanOrEqual(0)
  })

  it("limits the nesting depth", () => {
    expect(parseTemplate(nested(MAX_TEMPLATE_DEPTH, "x"))).toEqual([{ "@path": "x" }])
    expect(parseError(nested(MAX_TEMPLATE_DEPTH + 1, "x")).message).toContain(
      "Max recursion depth of 100 exceeded"
    )
    const calls = (n: number): string => "f(a: ".repeat(n) + "1" + ")".repeat(n)
    expect(parseError(`\${${calls(MAX_TEMPLATE_DEPTH + 1)}}`).message).toContain(
      "Max recursion depth"
    )
  })

  it("keeps __proto__ an own argument without touching Object.prototype", () => {
    const [part] = parseTemplate("${f(__proto__: 1)}")
    const call = part as FunctionCall
    expect(Object.hasOwn(call.args ?? {}, "__proto__")).toBe(true)
    expect(Object.getPrototypeOf(call.args)).toBe(Object.prototype)
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  })
})

function setup(scope = "/") {
  const errors: FunctionError[] = []
  const surface = new Surface({ id: "s", catalogId: "basic" })
  surface.data.set("/", {
    user: { name: "Alice", unreadCount: 5 },
    isActive: true,
    score: 98.5,
    empty: null,
    obj: { a: 1 },
    list: [1, "two"],
    amount: 100,
    flag: true,
    template: "Hi ${/user/name}",
    users: [{ name: "Bob" }],
  })
  const ctx: FunctionContext = {
    registry: new FunctionRegistry(BASIC_FUNCTIONS),
    surface,
    locale: "en-GB",
    scope,
    reportError: (error) => {
      errors.push(error)
    },
  }
  const format = (value: JsonValue | undefined): JsonValue | undefined =>
    evaluateFunctionCall(
      {
        "@call": "formatString",
        args: (value === undefined ? {} : { value }) as FunctionCall["args"],
      },
      ctx
    )
  return { format, errors }
}

describe("formatString", () => {
  it("interpolates bindings", () => {
    const { format, errors } = setup()
    expect(format("Hello, ${/user/name}! You have ${/user/unreadCount} unread.")).toBe(
      "Hello, Alice! You have 5 unread."
    )
    expect(errors).toHaveLength(0)
  })

  it("converts values to text (§1.6)", () => {
    const { format, errors } = setup()
    expect(format("${/isActive}|${/score}|${/missing}|${/empty}|${/obj}|${/list}")).toBe(
      'true|98.5|||{"a":1}|[1,"two"]'
    )
    expect(format("${1.5} ${false}")).toBe("1.5 false")
    expect(errors).toHaveLength(0)
  })

  it("resolves relative paths against the scope", () => {
    const { format } = setup("/users/0")
    expect(format("Name: ${name}")).toBe("Name: Bob")
  })

  it("keeps an escaped marker literal", () => {
    const { format } = setup()
    expect(format("Price is \\${/amount} USD")).toBe("Price is ${/amount} USD")
  })

  it("evaluates nested calls through the registry", () => {
    const { format, errors } = setup()
    expect(format("${not(value: /flag)}")).toBe("false")
    expect(format("${not(value: not(value: /flag))}")).toBe("true")
    expect(errors).toHaveLength(0)
  })

  it("renders ${now()} as empty and reports FUNCTION_ERROR (D30)", () => {
    const { format, errors } = setup()
    expect(format("${now()}")).toBe("")
    expect(errors).toHaveLength(1)
    const [error] = errors
    expect(error?.code).toBe(ERROR_CODES.FUNCTION_ERROR)
    expect(error?.functionName).toBe("now")
    expect(error?.unknownFunction).toBe(true)
    expect(format("a ${now()} b")).toBe("a  b")
    expect(errors).toHaveLength(1)
  })

  it("reports a parse error as FUNCTION_ERROR", () => {
    const { format, errors } = setup()
    expect(format("Hello ${/unclosed")).toBeUndefined()
    expect(errors).toHaveLength(1)
    expect(errors[0]?.code).toBe(ERROR_CODES.FUNCTION_ERROR)
    expect(errors[0]?.functionName).toBe("formatString")
    expect(errors[0]?.message).toContain("Unclosed interpolation")
    expect(errors[0]?.cause).toBeInstanceOf(TemplateParseError)
  })

  it("resolves a bound template and converts non-strings without parsing", () => {
    const { format, errors } = setup()
    expect(format({ "@path": "/template" })).toBe("Hi Alice")
    expect(format(42)).toBe("42")
    expect(format(undefined)).toBe("")
    expect(format({ "@path": "/empty" })).toBe("")
    expect(errors).toHaveLength(0)
  })
})
