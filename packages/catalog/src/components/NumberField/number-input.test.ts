import { readFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import {
  compareDecimal,
  decimalBound,
  decimalInRange,
  evaluateDecimal,
  evaluateMath,
  filterNumberInput,
  formatDecimalCurrency,
  formatLocaleDecimal,
  isExpression,
  normalizeDecimal,
  parseDecimalFieldInput,
  parseLocaleDecimal,
  parseLocaleNumber,
  parseNumberFieldInput,
} from "./number-input"

describe("parseLocaleNumber", () => {
  it.each<[string, string, number | undefined]>([
    ["1234,5", "cs-CZ", 1234.5],
    ["1 234,5", "cs-CZ", 1234.5],
    ["1 234,5", "cs-CZ", 1234.5],
    ["1 234,5", "cs-CZ", 1234.5],
    ["1234.5", "cs-CZ", 1234.5],
    ["1,234.5", "en-GB", 1234.5],
    ["1234.5", "en-GB", 1234.5],
    ["-12,5", "cs-CZ", -12.5],
    ["1,23,4", "en-GB", undefined],
    ["1,23,4", "cs-CZ", undefined],
    ["12 34", "cs-CZ", undefined],
    ["1,5", "en-GB", undefined],
    ["", "cs-CZ", undefined],
    ["   ", "en-GB", undefined],
    ["abc", "cs-CZ", undefined],
  ])("%j in %s -> %s", (text, locale, expected) => {
    expect(parseLocaleNumber(text, locale)).toBe(expected)
  })
})

describe("evaluateMath", () => {
  it.each<[string, number | undefined]>([
    // Ported from TSWebUI ts-form/utils.test.ts
    ["1 + 2", 3],
    ["10 - 2.5", 7.5],
    ["2 + 3 * 4", 14],
    ["(2 + 3) * 4", 20],
    ["((10 + 2) / 3) * 2", 8],
    ["1 + 2; alert(1)", undefined],
    ["1 + 2a", undefined],
    ["1 + * 2", undefined],
    ["(1 + 2", undefined],
    ["  1 + 2  ", 3],
    ["1,5 + 2,5", 4],
    ["+10 + 5", 15],
    ["-10 + 5", -5],
    ["5 + (-2 * 3)", -1],
    ["2 ^ 3", 8],
    ["2 + 3 ^ 2", 11],
    ["0.1 + 0.2", 0.3],
    ["100 / 4", 25],
    // Task cases
    ["2*(3+4)", 14],
    ["-3^2", -9],
    ["-2*3", -6],
    ["2^-1", undefined],
    ["2*-3", undefined],
    ["2^(-1)", 0.5],
    ["2*(-3)", -6],
    ["1/0", undefined],
    ["0/0", undefined],
    ["-1/0", undefined],
    ["", undefined],
    ["   ", undefined],
    // Extra edge cases
    ["2^3^2", 64],
    ["1+2)", undefined],
    ["()", undefined],
    ["-", undefined],
    ["1..2+1", undefined],
    [".", undefined],
    ["1 2", 12],
  ])("%j -> %s", (text, expected) => {
    expect(evaluateMath(text)).toBe(expected)
  })

  it("normalizes -0 to 0", () => {
    expect(Object.is(evaluateMath("-0*1"), 0)).toBe(true)
  })

  it.each<[string, string, number | undefined]>([
    ["1,234.5 + 1", "en-GB", 1235.5],
    ["1,5+1", "en-GB", undefined],
    ["1,5 + 1.5", "cs-CZ", 3],
    ["1,23,4+1", "cs-CZ", undefined],
  ])("%j in %s -> %s", (text, locale, expected) => {
    expect(evaluateMath(text, locale)).toBe(expected)
  })

  it("does not use eval or new Function", async () => {
    const source = await readFile(
      join(dirname(fileURLToPath(import.meta.url)), "number-input.ts"),
      "utf8"
    )
    expect(source).not.toMatch(/\beval\s*\(/)
    expect(source).not.toMatch(/new\s+Function/)
  })
})

describe("parseNumberFieldInput", () => {
  it.each<[string, string, number | undefined]>([
    ["1 234,5", "cs-CZ", 1234.5],
    ["1 234,56", "cs-CZ", 1234.56],
    ["123.45", "en-GB", 123.45],
    ["123.45", "cs-CZ", 123.45],
    ["2*(3+4)", "cs-CZ", 14],
    ["1,5*2", "cs-CZ", 3],
    ["+5", "en-GB", 5],
    ["100 / 4", "cs-CZ", 25],
    ["100 / 4", "en-GB", 25],
    ["1,23,4", "en-GB", undefined],
    ["", "cs-CZ", undefined],
    ["1/0", "en-GB", undefined],
  ])("%j in %s -> %s", (text, locale, expected) => {
    expect(parseNumberFieldInput(text, locale)).toBe(expected)
  })
})

describe("isExpression", () => {
  it.each<[string, boolean]>([
    ["-5", false],
    ["+5", false],
    ["1 234,5", false],
    ["", false],
    ["2*3", true],
    ["5-2", true],
    ["(5)", true],
    ["2^2", true],
    ["8/2", true],
  ])("%j -> %s", (text, expected) => {
    expect(isExpression(text)).toBe(expected)
  })
})

describe("filterNumberInput", () => {
  it.each<[string, string]>([
    ["12a,5€", "12,5"],
    ["1e5", "15"],
    ["1 234,5", "1 234,5"],
    ["1 234", "1 234"],
    ["2*(3+4)/1^2-5", "2*(3+4)/1^2-5"],
    ["x=1;", "1"],
  ])("%j -> %j", (text, expected) => {
    expect(filterNumberInput(text)).toBe(expected)
  })
})

/** Intl uses NBSP (U+00A0) and NNBSP (U+202F) in cs grouping and currency; compare with spaces. */
const plain = (text: string): string => text.replace(/[\u00a0\u202f]/g, " ")

const BIG = "1234567890123456789012345"

describe("parseLocaleDecimal", () => {
  it.each<[string, string, number, string | undefined]>([
    ["1 234,5", "cs-CZ", 2, "1234.50"],
    ["1\u00a0234,5", "cs-CZ", 2, "1234.50"],
    ["1\u202f234,5", "cs-CZ", 2, "1234.50"],
    ["1234.5", "cs-CZ", 2, "1234.50"],
    ["1,234.5", "en-GB", 2, "1234.50"],
    ["1234.5", "en-GB", 2, "1234.50"],
    ["-12,345", "cs-CZ", 2, "-12.35"],
    ["-12.345", "en-GB", 2, "-12.35"],
    ["\u22121,5", "cs-CZ", 2, "-1.50"],
    ["-0,001", "cs-CZ", 2, "0.00"],
    ["-0.004", "en-GB", 2, "0.00"],
    ["1.005", "en-GB", 2, "1.01"],
    ["-1.005", "en-GB", 2, "-1.01"],
    ["0.125", "en-GB", 2, "0.13"],
    ["0,125", "cs-CZ", 2, "0.13"],
    ["9.995", "en-GB", 2, "10.00"],
    [BIG, "en-GB", 2, `${BIG}.00`],
    ["1,23,4", "cs-CZ", 2, undefined],
    ["1,23,4", "en-GB", 2, undefined],
    ["1,5", "en-GB", 2, undefined],
    ["", "cs-CZ", 2, undefined],
    ["   ", "en-GB", 2, undefined],
    ["abc", "cs-CZ", 2, undefined],
    ["1+1", "en-GB", 2, undefined],
  ])("%j in %s scale %d -> %s", (text, locale, scale, expected) => {
    expect(parseLocaleDecimal(text, locale, scale)).toBe(expected)
  })

  it.each<[number, string, string, string]>([
    [0, "3", "-3", "1"],
    [1, "2.5", "-2.5", "1.2"],
    [2, "2.50", "-2.50", "1.23"],
    [3, "2.500", "-2.500", "1.235"],
    [4, "2.5000", "-2.5000", "1.2346"],
    [5, "2.50000", "-2.50000", "1.23457"],
    [6, "2.500000", "-2.500000", "1.234568"],
  ])("scale %d: 2.5, -2.5 and 1.2345675 round half-up", (scale, pos, neg, long) => {
    expect(parseLocaleDecimal("2,5", "cs-CZ", scale)).toBe(pos)
    expect(parseLocaleDecimal("-2.5", "en-GB", scale)).toBe(neg)
    expect(parseLocaleDecimal("1.2345675", "en-GB", scale)).toBe(long)
    expect(parseLocaleDecimal("1,2345675", "cs-CZ", scale)).toBe(long)
  })
})

describe("formatLocaleDecimal", () => {
  it.each<[string, string, number, string]>([
    ["1234.50", "cs-CZ", 2, "1 234,50"],
    ["1234.5", "en-GB", 2, "1,234.50"],
    ["-1234.5", "cs-CZ", 2, "-1 234,50"],
    ["-1234.5", "en-GB", 2, "-1,234.50"],
    ["1234.5", "cs-CZ", 0, "1 235"],
    ["1234.5", "en-GB", 0, "1,235"],
    ["0", "cs-CZ", 3, "0,000"],
    ["0", "en-GB", 3, "0.000"],
    ["-0.004", "en-GB", 2, "0.00"],
    ["1.2345675", "cs-CZ", 6, "1,234568"],
    ["7", "en-GB", 1, "7.0"],
    ["7", "en-GB", 4, "7.0000"],
    ["7", "en-GB", 5, "7.00000"],
    [`${BIG}.5`, "en-GB", 1, "1,234,567,890,123,456,789,012,345.5"],
    [`${BIG}.5`, "cs-CZ", 1, "1 234 567 890 123 456 789 012 345,5"],
    ["x", "cs-CZ", 2, ""],
    ["1e5", "en-GB", 2, ""],
  ])("%j in %s scale %d -> %j", (value, locale, scale, expected) => {
    expect(plain(formatLocaleDecimal(value, locale, scale))).toBe(expected)
  })

  it("groups with U+00A0 in cs and drops grouping on request", () => {
    expect(formatLocaleDecimal("1234.5", "cs-CZ", 2)).toBe("1\u00a0234,50")
    expect(formatLocaleDecimal("1234.5", "cs-CZ", 2, false)).toBe("1234,50")
    expect(formatLocaleDecimal("-1234.5", "en-GB", 2, false)).toBe("-1234.50")
  })
})

describe("formatDecimalCurrency", () => {
  it.each<[string, string, "code" | "symbol", string, string, string]>([
    ["cs-CZ", "CZK", "code", "1 234,50 CZK", "-1 234,50 CZK", "12 345 678 901 234 567 890,12 CZK"],
    ["cs-CZ", "CZK", "symbol", "1 234,50 Kč", "-1 234,50 Kč", "12 345 678 901 234 567 890,12 Kč"],
    ["cs-CZ", "EUR", "code", "1 234,50 EUR", "-1 234,50 EUR", "12 345 678 901 234 567 890,12 EUR"],
    ["cs-CZ", "EUR", "symbol", "1 234,50 €", "-1 234,50 €", "12 345 678 901 234 567 890,12 €"],
    ["en-GB", "CZK", "code", "CZK 1,234.50", "-CZK 1,234.50", "CZK 12,345,678,901,234,567,890.12"],
    [
      "en-GB",
      "CZK",
      "symbol",
      "CZK 1,234.50",
      "-CZK 1,234.50",
      "CZK 12,345,678,901,234,567,890.12",
    ],
    ["en-GB", "EUR", "code", "EUR 1,234.50", "-EUR 1,234.50", "EUR 12,345,678,901,234,567,890.12"],
    ["en-GB", "EUR", "symbol", "€1,234.50", "-€1,234.50", "€12,345,678,901,234,567,890.12"],
  ])("%s %s %s", (locale, currency, display, positive, negative, large) => {
    expect(plain(formatDecimalCurrency("1234.5", locale, currency, 2, display))).toBe(positive)
    expect(plain(formatDecimalCurrency("-1234.5", locale, currency, 2, display))).toBe(negative)
    expect(
      plain(formatDecimalCurrency("12345678901234567890.12", locale, currency, 2, display))
    ).toBe(large)
  })

  it("keeps exactly scale digits, falls back to CZK and returns empty text for invalid input", () => {
    expect(plain(formatDecimalCurrency("7", "cs-CZ", "CZK", 0, "symbol"))).toBe("7 Kč")
    expect(plain(formatDecimalCurrency("7", "en-GB", "EUR", 4, "symbol"))).toBe("€7.0000")
    expect(plain(formatDecimalCurrency("7", "en-GB", "XX", 2, "code"))).toBe("CZK 7.00")
    expect(formatDecimalCurrency("abc", "en-GB", "EUR", 2, "code")).toBe("")
  })
})

describe("evaluateDecimal and parseDecimalFieldInput", () => {
  it.each<[string, number, string | undefined]>([
    ["0.1 + 0.2", 2, "0.30"],
    ["0.1+0.2", 6, "0.300000"],
    ["1/3", 6, "0.333333"],
    ["2/3", 2, "0.67"],
    ["-1/8", 2, "-0.13"],
    ["1/8", 2, "0.13"],
    ["-(1/1000)", 2, "0.00"],
    ["2^(-1)", 2, "0.50"],
    ["2^10", 0, "1024"],
    ["2^0.5", 2, undefined],
    ["2^65", 0, undefined],
    ["0^(-1)", 2, undefined],
    ["1/0", 2, undefined],
    ["2*-3", 2, undefined],
    ["2^-1", 2, undefined],
    ["2+3*4", 2, "14.00"],
    ["(2+3)*4", 2, "20.00"],
    ["-3^2", 0, "-9"],
    ["99999999999999999.99 + 0.01", 2, "100000000000000000.00"],
    ["", 2, undefined],
    ["1+", 2, undefined],
    ["(1+2", 2, undefined],
  ])("%j scale %d -> %s", (text, scale, expected) => {
    expect(evaluateDecimal(text, scale)).toBe(expected)
  })

  it("0.1 + 0.2 is exactly 0.30 in cs and en input", () => {
    expect(parseDecimalFieldInput("0,1 + 0,2", "cs-CZ", 2)).toBe("0.30")
    expect(parseDecimalFieldInput("0.1 + 0.2", "en-GB", 2)).toBe("0.30")
    expect(parseDecimalFieldInput("1 234,5", "cs-CZ", 2)).toBe("1234.50")
    expect(parseDecimalFieldInput("1,234.5*2", "en-GB", 2)).toBe("2469.00")
    expect(parseDecimalFieldInput("", "cs-CZ", 2)).toBeUndefined()
    expect(parseDecimalFieldInput("1,23,4", "cs-CZ", 2)).toBeUndefined()
  })
})

describe("normalizeDecimal, compareDecimal and bounds", () => {
  it.each<[unknown, number, string | null]>([
    ["12.5", 2, "12.50"],
    ["007.10", 2, "7.10"],
    [" 3 ", 0, "3"],
    ["-0.001", 2, "0.00"],
    [1.005, 2, "1.01"],
    [-2.5, 0, "-3"],
    [42, 2, "42.00"],
    [1e21, 2, null],
    [Number.NaN, 2, null],
    ["", 2, null],
    [null, 2, null],
    ["1,5", 2, null],
    [".5", 2, null],
  ])("%j scale %d -> %j", (value, scale, expected) => {
    expect(normalizeDecimal(value, scale)).toBe(expected)
  })

  it("compares across scales and signs exactly", () => {
    expect(compareDecimal("1.5", "1.50")).toBe(0)
    expect(compareDecimal("-2", "1.99")).toBe(-1)
    expect(compareDecimal("0.001", "0.01")).toBe(-1)
    expect(compareDecimal("-0.01", "-0.001")).toBe(-1)
    expect(compareDecimal(`${BIG}.01`, BIG)).toBe(1)
  })

  it("decimalBound and decimalInRange", () => {
    expect([0, 0.01, 1000000, -2.5, 0.1 + 0.2].map(decimalBound)).toEqual([
      "0",
      "0.01",
      "1000000",
      "-2.5",
      "0.3",
    ])
    expect(decimalBound(undefined)).toBeUndefined()
    expect(decimalInRange(null, "1", "2")).toBe(true)
    expect(decimalInRange("0.009", "0.01", undefined)).toBe(false)
    expect(decimalInRange("0.01", "0.01", "0.01")).toBe(true)
    expect(decimalInRange("2.001", undefined, "2")).toBe(false)
  })
})
