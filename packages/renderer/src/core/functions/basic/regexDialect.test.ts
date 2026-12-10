import { describe, expect, it } from "vitest"
import { FunctionError } from "../registry"
import {
  checkRegex,
  compileRegex,
  MAX_PATTERN_CODE_POINTS,
  MAX_VALUE_CODE_POINTS,
} from "./regexDialect"

/** The rule code a rejected pattern names, or "ok". */
function ruleOf(pattern: string): string {
  try {
    checkRegex(pattern)
    return "ok"
  } catch (error) {
    expect(error).toBeInstanceOf(FunctionError)
    const match = /regex: ([A-Z_]+):/.exec((error as Error).message)
    return match?.[1] ?? (error as Error).message
  }
}

const test = (pattern: string, value: string): boolean => {
  checkRegex(pattern)
  return compileRegex(pattern).test(value)
}

describe("checkRegex", () => {
  it.each([
    ["(a)\\1", "UNSUPPORTED_SYNTAX"],
    ["(?<n>a)\\k<n>", "UNSUPPORTED_SYNTAX"],
    ["(?<=a)b", "UNSUPPORTED_SYNTAX"],
    ["(?<!a)b", "UNSUPPORTED_SYNTAX"],
    ["(?<n>a)", "UNSUPPORTED_SYNTAX"],
    ["(?i)a", "UNSUPPORTED_SYNTAX"],
    ["(?i:a)", "UNSUPPORTED_SYNTAX"],
    ["\\p{L}", "UNSUPPORTED_SYNTAX"],
    ["[\\P{L}]", "UNSUPPORTED_SYNTAX"],
    ["(a", "UNSUPPORTED_SYNTAX"],
    ["a)", "UNSUPPORTED_SYNTAX"],
    ["(a+)+$", "NESTED_QUANTIFIER"],
    ["(a*){2,5}", "NESTED_QUANTIFIER"],
    ["(?:a{1,3})*", "NESTED_QUANTIFIER"],
    ["(a|ab)*c", "OVERLAPPING_ALTERNATION"],
    ["(\\d|[0-5])+", "OVERLAPPING_ALTERNATION"],
    ["\\d+\\d+", "ADJACENT_OVERLAP"],
    ["\\d+\\s*\\d+", "ADJACENT_OVERLAP"],
    [".*a*", "ADJACENT_OVERLAP"],
    ["a".repeat(MAX_PATTERN_CODE_POINTS + 1), "PATTERN_TOO_LONG"],
  ])("rejects %s with %s", (pattern, code) => {
    expect(ruleOf(pattern)).toBe(code)
  })

  it.each([
    "(?:ab+)?c",
    "(a|b)*c",
    "\\w+\\s+\\w+",
    "^[a-z]+@[a-z]+\\.com$",
    "^(?=.*\\d).{8,}$",
    "^\\u{1F600}+$",
    "a".repeat(MAX_PATTERN_CODE_POINTS),
    "^[^@\\s]+@[^@\\s]+$",
    "^\\d{3}-\\d{4}$",
    "(?!x)[a-z]",
    "[\\b\\-a]",
  ])("accepts %s", (pattern) => {
    expect(ruleOf(pattern)).toBe("ok")
  })

  it("counts the pattern length in code points", () => {
    expect(ruleOf("😀".repeat(MAX_PATTERN_CODE_POINTS))).toBe("ok")
  })
})

describe("compileRegex", () => {
  it("anchors $ at the very end of the value", () => {
    expect(test("^abc$", "abc\n")).toBe(false)
    expect(test("^abc$", "abc")).toBe(true)
  })

  it("keeps \\d, \\w and \\b ASCII", () => {
    expect(test("^\\d+$", "١٢٣")).toBe(false)
    expect(test("^\\w+$", "café")).toBe(false)
    expect(test("\\b", "é")).toBe(false)
  })

  it("excludes line terminators from . and matches one code point", () => {
    expect(test("^a.b$", "a\nb")).toBe(false)
    expect(test("^.$", "😀")).toBe(true)
  })

  it("is case-sensitive and searches", () => {
    expect(test("^abc$", "ABC")).toBe(false)
    expect(test("abc", "xxabcxx")).toBe(true)
  })

  it("reads braced unicode escapes and lookahead", () => {
    expect(test("^\\u{1F600}+$", "😀😀")).toBe(true)
    expect(test("^(?=.*\\d).{8,}$", "secret42")).toBe(true)
    expect(test("(?:ab+)?c", "abbc")).toBe(true)
  })

  it("returns the same RegExp for the same pattern", () => {
    expect(compileRegex("^a+$")).toBe(compileRegex("^a+$"))
  })

  it("names the value limit", () => {
    expect(MAX_VALUE_CODE_POINTS).toBe(4096)
  })
})
