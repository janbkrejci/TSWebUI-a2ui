import type { FunctionCall, JsonValue } from "@tswebui/protocol/types"
import { afterEach, describe, expect, it, vi } from "vitest"
import { Surface } from "../../surface"
import {
  evaluateFunctionCall,
  type FunctionContext,
  type FunctionError,
  FunctionRegistry,
} from "../registry"
import { FORMAT_FUNCTIONS } from "./format"
import { BASIC_FUNCTIONS } from "./index"

const NBSP = " "

function setup(locale: string) {
  const errors: FunctionError[] = []
  const ctx: FunctionContext = {
    registry: new FunctionRegistry(BASIC_FUNCTIONS),
    surface: new Surface({ id: "s", catalogId: "basic" }),
    locale,
    scope: "/",
    reportError: (error) => {
      errors.push(error)
    },
  }
  const run = (name: string, args: Readonly<Record<string, JsonValue>>): JsonValue | undefined =>
    evaluateFunctionCall({ "@call": name, args: args as FunctionCall["args"] }, ctx)
  return { run, errors }
}

const cs = () => setup("cs-CZ")
const en = () => setup("en-GB")

afterEach(() => {
  vi.restoreAllMocks()
})

describe("formatNumber", () => {
  it("uses the locale separators", () => {
    expect(cs().run("formatNumber", { value: 1234.5 })).toBe(`1${NBSP}234,5`)
    expect(en().run("formatNumber", { value: 1234.5 })).toBe("1,234.5")
  })

  it("applies decimals and grouping", () => {
    const { run, errors } = en()
    expect(run("formatNumber", { value: 1234.567, decimals: 2 })).toBe("1,234.57")
    expect(run("formatNumber", { value: 1234.567 })).toBe("1,234.57")
    expect(run("formatNumber", { value: 3, decimals: 2 })).toBe("3.00")
    expect(run("formatNumber", { value: 1234.567, decimals: 0, grouping: false })).toBe("1235")
    expect(cs().run("formatNumber", { value: 1234.5, grouping: false })).toBe("1234,5")
    expect(errors).toEqual([])
  })

  it("renders a missing value as an empty string", () => {
    const { run, errors } = en()
    expect(run("formatNumber", { value: null })).toBe("")
    expect(run("formatNumber", { value: { "@path": "/missing" } })).toBe("")
    expect(errors).toEqual([])
  })

  it("reports invalid arguments", () => {
    const { run, errors } = en()
    expect(run("formatNumber", { value: 1, decimals: -1 })).toBeUndefined()
    expect(run("formatNumber", { value: 1, decimals: 1.5 })).toBeUndefined()
    expect(run("formatNumber", { value: 1, decimals: "2" })).toBeUndefined()
    expect(run("formatNumber", { value: 1, decimals: 21 })).toBeUndefined()
    expect(run("formatNumber", { value: "12" })).toBeUndefined()
    expect(errors).toHaveLength(5)
    expect(errors.every((e) => e.code === "FUNCTION_ERROR")).toBe(true)
  })
})

describe("formatCurrency (D34, catalog.md F4)", () => {
  it("shows the ISO code in both locales", () => {
    expect(cs().run("formatCurrency", { value: 1234, currency: "CZK" })).toBe(
      `1${NBSP}234,00${NBSP}CZK`
    )
    expect(en().run("formatCurrency", { value: 1234, currency: "CZK" })).toBe(`CZK${NBSP}1,234.00`)
    expect(cs().run("formatCurrency", { value: 4890, currency: "EUR" })).toBe(
      `4${NBSP}890,00${NBSP}EUR`
    )
    expect(en().run("formatCurrency", { value: 4890, currency: "EUR" })).toBe(`EUR${NBSP}4,890.00`)
    expect(en().run("formatCurrency", { value: 99.99, currency: "USD", decimals: 2 })).toBe(
      `USD${NBSP}99.99`
    )
  })

  it("defaults to CZK, upper-cases the code and honours decimals", () => {
    const { run, errors } = en()
    expect(run("formatCurrency", { value: 1234 })).toBe(`CZK${NBSP}1,234.00`)
    expect(run("formatCurrency", { value: 1, currency: "eur" })).toBe(`EUR${NBSP}1.00`)
    expect(run("formatCurrency", { value: 1234, currency: "CZK", decimals: 0 })).toBe(
      `CZK${NBSP}1,234`
    )
    expect(run("formatCurrency", { value: 1234, grouping: false })).toBe(`CZK${NBSP}1234.00`)
    expect(run("formatCurrency", { value: null, currency: "EUR" })).toBe("")
    expect(errors).toEqual([])
  })

  it("reports an invalid currency code", () => {
    const { run, errors } = en()
    expect(run("formatCurrency", { value: 1, currency: "EURO" })).toBeUndefined()
    expect(run("formatCurrency", { value: 1, currency: 978 })).toBeUndefined()
    expect(errors).toHaveLength(2)
    expect(errors[0]?.message).toContain("ISO 4217")
  })
})

describe("formatDate", () => {
  it("formats TR35 patterns", () => {
    const { run, errors } = en()
    expect(run("formatDate", { value: "2026-08-26T12:00:00Z", format: "yyyy-MM-dd" })).toBe(
      "2026-08-26"
    )
    expect(cs().run("formatDate", { value: "2026-10-16", format: "d. M. yyyy" })).toBe(
      "16. 10. 2026"
    )
    expect(cs().run("formatDate", { value: "2026-10-16", format: "d. MMMM yyyy" })).toBe(
      "16. října 2026"
    )
    expect(errors).toEqual([])
  })

  it("does not throw on the F6 spec example with YYYY", () => {
    const english = en()
    expect(
      english.run("formatDate", { value: "2026-01-16T14:30:00", format: "E MMM d, YYYY h:mm a" })
    ).toBe("Fri Jan 16, 2026 2:30 PM")
    expect(english.errors).toEqual([])
    const czech = cs()
    const result = czech.run("formatDate", {
      value: "2026-01-16T14:30:00",
      format: "E MMM d, YYYY h:mm a",
    })
    expect(czech.errors).toEqual([])
    expect(result).toContain("2026")
  })

  it("supports week-year and day-of-year tokens", () => {
    const { run, errors } = en()
    expect(run("formatDate", { value: "2025-12-29T10:00:00", format: "YYYY" })).toBe("2026")
    expect(run("formatDate", { value: "2025-12-29T10:00:00", format: "yyyy" })).toBe("2025")
    expect(run("formatDate", { value: "2026-02-01", format: "D" })).toBe("32")
    expect(errors).toEqual([])
  })

  it("normalises ISO output to UTC", () => {
    const { run, errors } = en()
    expect(run("formatDate", { value: "2026-08-26T12:00:00.000Z", format: "ISO" })).toBe(
      "2026-08-26T12:00:00.000Z"
    )
    expect(run("formatDate", { value: "2026-10-16T14:30:00+02:00", format: "ISO" })).toBe(
      "2026-10-16T12:30:00.000Z"
    )
    expect(run("formatDate", { value: "2026-10-16T14:30:00-0130", format: "ISO" })).toBe(
      "2026-10-16T16:00:00.000Z"
    )
    expect(run("formatDate", { value: "2026-08-26", format: "ISO" })).toBe(
      "2026-08-26T00:00:00.000Z"
    )
    expect(run("formatDate", { value: Date.UTC(2026, 0, 2), format: "ISO" })).toBe(
      "2026-01-02T00:00:00.000Z"
    )
    expect(errors).toEqual([])
  })

  it("returns an empty string for missing or impossible dates", () => {
    const { run, errors } = en()
    for (const value of [
      "2026-02-30",
      "2026-13-01",
      "2026-00-10",
      "2026-01-01T24:00:00",
      "2026-01-01T10:00:00+24:00",
      "not a date",
      null,
      true,
    ]) {
      expect(run("formatDate", { value, format: "yyyy-MM-dd" }), String(value)).toBe("")
    }
    expect(errors).toEqual([])
  })

  it("reports an invalid pattern or format", () => {
    const { run, errors } = en()
    expect(run("formatDate", { value: "2026-01-01", format: "yyyy-MM-dd j" })).toBeUndefined()
    expect(run("formatDate", { value: "2026-01-01", format: "" })).toBeUndefined()
    expect(run("formatDate", { value: "2026-01-01" })).toBeUndefined()
    expect(errors).toHaveLength(3)
    expect(errors.every((e) => e.code === "FUNCTION_ERROR")).toBe(true)
  })
})

describe("pluralize", () => {
  const forms = { one: "one", few: "few", many: "many", other: "other" }

  it("uses the en CLDR categories", () => {
    const { run } = en()
    expect(run("pluralize", { value: 1, ...forms })).toBe("one")
    expect(run("pluralize", { value: 5, ...forms })).toBe("other")
  })

  it("uses the cs CLDR categories few and many", () => {
    const { run, errors } = cs()
    expect(run("pluralize", { value: 1, ...forms })).toBe("one")
    expect(run("pluralize", { value: 3, ...forms })).toBe("few")
    expect(run("pluralize", { value: 1.5, ...forms })).toBe("many")
    expect(run("pluralize", { value: 5, ...forms })).toBe("other")
    expect(run("pluralize", { value: 3, one: "one", other: "other" })).toBe("other")
    expect(errors).toEqual([])
  })

  it("prefers explicit zero/one/two and keeps an explicit empty string", () => {
    const { run } = en()
    expect(run("pluralize", { value: 0, zero: "none", other: "other" })).toBe("none")
    expect(run("pluralize", { value: 2, two: "pair", other: "other" })).toBe("pair")
    expect(run("pluralize", { value: 0, zero: "", other: "default" })).toBe("")
  })

  it("falls back to other, or an empty string without it", () => {
    const { run, errors } = en()
    expect(run("pluralize", { value: 5, one: "one" })).toBe("")
    expect(run("pluralize", { value: "many", one: "one", other: "other" })).toBe("other")
    expect(run("pluralize", { value: null, other: "other" })).toBe("other")
    expect(errors).toEqual([])
  })
})

describe("FORMAT_FUNCTIONS", () => {
  it("declare a string result and the locale dependency", () => {
    expect(FORMAT_FUNCTIONS.map((fn) => fn.name)).toEqual([
      "formatNumber",
      "formatCurrency",
      "formatDate",
      "pluralize",
    ])
    for (const fn of FORMAT_FUNCTIONS) {
      expect(fn.returnType, fn.name).toBe("string")
      expect(fn.deps, fn.name).toEqual(["locale"])
    }
  })

  it("cache formatters per locale and options", () => {
    const { run } = en()
    // Prime the cache, then count constructions of further identical calls.
    expect(run("formatNumber", { value: 7.25, decimals: 3 })).toBe("7.250")
    const spy = vi.spyOn(Intl, "NumberFormat")
    expect(run("formatNumber", { value: 7.25, decimals: 3 })).toBe("7.250")
    expect(run("formatNumber", { value: 8, decimals: 3 })).toBe("8.000")
    expect(spy).not.toHaveBeenCalled()
    expect(cs().run("formatNumber", { value: 7.25, decimals: 3 })).toBe("7,250")
    expect(spy).toHaveBeenCalledTimes(1)
  })
})

describe("formatDate of an offset timestamp", () => {
  it("keeps the written wall clock of a timestamp with an offset", () => {
    const ctx: FunctionContext = {
      registry: new FunctionRegistry(BASIC_FUNCTIONS),
      surface: new Surface({ id: "s", catalogId: "basic" }),
      locale: "en-GB",
      scope: "/",
    }
    const call = (value: string): JsonValue | undefined =>
      evaluateFunctionCall(
        { "@call": "formatDate", args: { value, format: "yyyy-MM-dd HH:mm" } },
        ctx
      )
    expect(call("2026-09-04T23:30:00-05:00")).toBe("2026-09-04 23:30")
    expect(call("2026-09-04T23:30:00+09:00")).toBe("2026-09-04 23:30")
  })
})
