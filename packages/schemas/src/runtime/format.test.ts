import { afterEach, describe, expect, it, vi } from "vitest"
import {
  compareText,
  DEFAULT_CURRENCY,
  formatCurrency,
  formatFileSize,
  formatNumber,
  formatNumberInput,
  formatPercent,
  getCollator,
  parseNumberInput,
} from "./format"

const LOCALES = ["cs-CZ", "en-GB"] as const

describe("F2 numbers", () => {
  it.each([
    ["cs-CZ", 1234.56, "1 234,56"],
    ["en-GB", 1234.56, "1,234.56"],
    ["cs-CZ", 0, "0"],
    ["en-GB", 0, "0"],
  ])("formatNumber %s %d", (locale, value, expected) => {
    expect(formatNumber(value, locale)).toBe(expected)
  })

  it.each([
    ["cs-CZ", "1,00"],
    ["en-GB", "1.00"],
  ])("formatNumber with decimals %s", (locale, expected) => {
    expect(formatNumber(1, locale, 2)).toBe(expected)
  })

  it.each(LOCALES)("negative display round-trips in %s", (locale) => {
    expect(parseNumberInput(formatNumber(-1234.5, locale), locale)).toBe(-1234.5)
  })

  it.each([
    ["cs-CZ", 1234.56, "1234,56"],
    ["en-GB", 1234.56, "1234.56"],
    ["cs-CZ", 0.1 + 0.2, "0,30000000000000004"],
    ["en-GB", 0.1 + 0.2, "0.30000000000000004"],
  ])("formatNumberInput %s %d (no grouping, no rounding)", (locale, value, expected) => {
    expect(formatNumberInput(value, locale)).toBe(expected)
  })

  it.each([
    ["1234,56", 1234.56],
    ["1 234,56", 1234.56],
    ["1 234,56", 1234.56],
    ["1 234,56", 1234.56],
    ["1234.56", 1234.56],
    ["-12,5", -12.5],
    ["−12,5", -12.5],
    ["  ", ""],
    ["12 34", "12 34"],
    ["abc", "abc"],
  ])("parseNumberInput cs %j", (text, expected) => {
    expect(parseNumberInput(text, "cs-CZ")).toBe(expected)
  })

  it.each([
    ["1,234.56", 1234.56],
    ["1234.56", 1234.56],
    ["1,23", "1,23"],
    ["12,34,567", "12,34,567"],
  ])("parseNumberInput en %j", (text, expected) => {
    expect(parseNumberInput(text, "en-GB")).toBe(expected)
  })

  it.each(LOCALES)("display and input forms round-trip in %s", (locale) => {
    for (const x of [0, 1, 12.5, 1234.56, 1234567.25, -98765.4]) {
      expect(parseNumberInput(formatNumber(x, locale), locale)).toBe(x)
      expect(parseNumberInput(formatNumberInput(x, locale), locale)).toBe(x)
    }
  })
})

describe("F3 percent", () => {
  it.each([
    ["cs-CZ", 0.12, undefined, "12 %"],
    ["en-GB", 0.12, undefined, "12%"],
    ["cs-CZ", 0.125, 1, "12,5 %"],
    ["en-GB", 0.125, 1, "12.5%"],
    ["cs-CZ", 0.5, undefined, "50 %"],
    ["en-GB", 0.5, undefined, "50%"],
  ])("formatPercent %s %d (max %s)", (locale, value, digits, expected) => {
    expect(formatPercent(value, locale, digits)).toBe(expected)
  })
})

describe("F4 currency (D34)", () => {
  const rows = [
    ["cs-CZ", 1234, "CZK", "1 234,00 CZK"],
    ["en-GB", 1234, "CZK", "CZK 1,234.00"],
    ["cs-CZ", 4890, "EUR", "4 890,00 EUR"],
    ["en-GB", 4890, "EUR", "EUR 4,890.00"],
  ] as const

  it.each(rows)("formatCurrency %s %d %s", (locale, value, code, expected) => {
    const out = formatCurrency(value, locale, code)
    expect(out).toBe(expected)
    expect(out).toContain(code)
    expect(out).not.toMatch(/Kč|€/)
  })

  it.each(LOCALES)("defaults to CZK in %s", (locale) => {
    expect(DEFAULT_CURRENCY).toBe("CZK")
    expect(formatCurrency(1234, locale)).toBe(formatCurrency(1234, locale, "CZK"))
  })

  it.each(LOCALES)("falls back to CZK for an invalid code in %s", (locale) => {
    expect(formatCurrency(1234, locale, "XX")).toBe(formatCurrency(1234, locale, "CZK"))
  })

  it.each([
    ["cs-CZ", "1 234 CZK"],
    ["en-GB", "CZK 1,234"],
  ])("decimals 0 in %s", (locale, expected) => {
    expect(formatCurrency(1234, locale, "CZK", 0)).toBe(expected)
  })
})

describe("F7 file sizes", () => {
  it.each([
    [0, "0 B", "0 byte"],
    [512, "512 B", "512 byte"],
    [1024, "1 kB", "1 kB"],
    [1536, "1,5 kB", "1.5 kB"],
    [1572864, "1,5 MB", "1.5 MB"],
    [2 * 1024 ** 3, "2 GB", "2 GB"],
    [5 * 1024 ** 4, "5 120 GB", "5,120 GB"],
  ])("formatFileSize %d", (bytes, cs, en) => {
    expect(formatFileSize(bytes, "cs-CZ")).toBe(cs)
    expect(formatFileSize(bytes, "en-GB")).toBe(en)
  })

  it.each(LOCALES)("negative and non-finite sizes are empty in %s", (locale) => {
    expect(formatFileSize(-1, locale)).toBe("")
    expect(formatFileSize(Number.NaN, locale)).toBe("")
    expect(formatFileSize(Number.POSITIVE_INFINITY, locale)).toBe("")
  })
})

describe("F10 collation", () => {
  it("sorts Czech with ch after h and á after a", () => {
    const words = ["ch", "h", "i", "a", "á", "b"]
    expect(words.sort((a, b) => compareText(a, b, "cs-CZ"))).toEqual([
      "a",
      "á",
      "b",
      "h",
      "ch",
      "i",
    ])
  })

  it.each(LOCALES)("ignores case but not accents in %s", (locale) => {
    expect(compareText("a", "A", locale)).toBe(0)
    expect(compareText("a", "á", locale)).not.toBe(0)
  })

  it.each(LOCALES)("caches the collator in %s", (locale) => {
    expect(getCollator(locale)).toBe(getCollator(locale))
  })
})

describe("formatter cache", () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("builds one Intl.NumberFormat per (locale, key)", () => {
    const spy = vi.spyOn(Intl, "NumberFormat")
    const first = formatNumber(42.5, "en-GB", 3)
    const constructed = spy.mock.calls.length
    expect(formatNumber(42.5, "en-GB", 3)).toBe(first)
    expect(formatNumber(7, "en-GB", 3)).toBe("7.000")
    expect(spy.mock.calls.length).toBe(constructed)
  })
})
