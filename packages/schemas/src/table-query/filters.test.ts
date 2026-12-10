import { describe, expect, it } from "vitest"

import {
  booleanFilter,
  comboboxFilter,
  compileColumnFilter,
  compileTextPattern,
  dateFilter,
  datetimeFilter,
  globalTextFilter,
  matchTextPattern,
  numberFilter,
  textFilter,
} from "./filters"

// Ported from TSWebUI `ts-table/filters.test.ts` (origin/main); `filter(row, id, value)` is
// now the per-value call `filter(cell, value)`.
describe("TsTable column filters", () => {
  it.each([
    ["text", textFilter],
    ["number", numberFilter],
    ["date", dateFilter],
    ["boolean", booleanFilter],
  ])("treats !* as an empty-value filter for %s columns", (_type, filter) => {
    expect(filter(null, "!*")).toBe(true)
    expect(filter(undefined, "!*")).toBe(true)
    expect(filter("", "!*")).toBe(true)
    expect(filter("   ", "!*")).toBe(true)
  })

  it.each([
    ["text", textFilter, "hello"],
    ["number", numberFilter, 0],
    ["date", dateFilter, "2026-05-31"],
    ["boolean", booleanFilter, false],
  ])("treats * as a not-empty filter for %s columns", (_type, filter, nonEmptyValue) => {
    expect(filter(nonEmptyValue, "*")).toBe(true)
    expect(filter(null, "*")).toBe(false)
    expect(filter(undefined, "*")).toBe(false)
    expect(filter("", "*")).toBe(false)
    expect(filter("   ", "*")).toBe(false)
  })

  it("does not treat falsy non-empty values as empty", () => {
    expect(numberFilter(0, "!*")).toBe(false)
    expect(booleanFilter(false, "!*")).toBe(false)
    expect(textFilter("0", "!*")).toBe(false)
    expect(dateFilter("2026-05-31", "!*", "cs-CZ")).toBe(false)
  })

  it("keeps wildcard matching for text patterns beyond standalone *", () => {
    expect(textFilter("alice", "a*")).toBe(true)
    expect(textFilter("alice", "b*")).toBe(false)
  })

  it("supports leading ! negation for text, number, date and boolean filters", () => {
    expect(textFilter("test value", "!test")).toBe(false)
    expect(textFilter("hello", "!test")).toBe(true)

    expect(numberFilter(75, "!50..")).toBe(false)
    expect(numberFilter(49, "!50..")).toBe(true)

    expect(dateFilter("2024-12-31", "!..2024", "cs-CZ")).toBe(false)
    expect(dateFilter("2025-01-01", "!..2024", "cs-CZ")).toBe(true)

    expect(booleanFilter(true, "!true")).toBe(false)
    expect(booleanFilter(false, "!true")).toBe(true)
  })

  it("supports ^ and $ anchors in text search, including negation", () => {
    expect(textFilter("alice", "^a")).toBe(true)
    expect(textFilter("alice", "^b")).toBe(false)
    expect(textFilter("oko", "ko$")).toBe(true)
    expect(textFilter("kolo", "ko$")).toBe(false)
    expect(textFilter("queen", "!^q")).toBe(false)
    expect(textFilter("alice", "!^q")).toBe(true)
  })
})

describe("text filter tokens", () => {
  it.each<[unknown, string, boolean]>([
    ["Hello World", "lo wo", true],
    ["Hello World", "LO WO", true],
    ["Hello World", "xyz", false],
    ["Hello World", "h*d", true],
    ["Hello World", "h*x", false],
    ["Hello World", "*world", true],
    ["cat", "c?t", true],
    ["cart", "c?t", false],
    ["alice", "^ali", true],
    ["malice", "^ali", false],
    ["alice", "ice$", true],
    ["alices", "ice$", false],
    ["alice", "^alice$", true],
    ["alice2", "^alice$", false],
    ["apple", "^a*e$", true],
    ["apples", "^a*e$", false],
    ["xapple", "a*e$", true],
    ["a.c", "a.c", true],
    ["abc", "a.c", false],
    ["abc", "a.c*", false],
    ["a.cd", "a.c*", true],
    ["f(x)", "(x)", true],
    ["f(x)", "*(x)", true],
    ["fx", "*(x)", false],
    ["alice", "!bob", true],
    ["bob", "!bob", false],
    ["alice", "!^a", false],
    ["alice", "! ^b", true],
    ["alice", "*", true],
    ["", "*", false],
    ["alice", "!*", false],
    [null, "!*", true],
    [null, "a", false],
    [null, "!a", true],
    [42, "4", true],
    ["  alice  ", "  ali  ", true],
  ])("text %j with %j -> %s", (cell, filter, expected) => {
    expect(textFilter(cell, filter)).toBe(expected)
  })

  it("matchTextPattern and compileTextPattern agree", () => {
    const match = compileTextPattern("^a?c")
    expect(match("ABCD")).toBe(true)
    expect(matchTextPattern("ABCD", "^a?c")).toBe(true)
    expect(match("xabc")).toBe(false)
  })
})

describe("number filter tokens", () => {
  it.each<[unknown, string, boolean]>([
    [42, "42", true],
    [42, "43", false],
    [42, "4", true],
    [450, "4", true],
    [54, "4", false],
    [10, "10..20", true],
    [20, "10..20", true],
    [15, "10..20", true],
    [9, "10..20", false],
    [21, "10..20", false],
    [-5, "..20", true],
    [21, "..20", false],
    [10, "10..", true],
    [9, "10..", false],
    [15, "!10..20", false],
    [25, "!10..20", true],
    [1.75, "1.5..2", true],
    [2.5, "1.5..2", false],
    ["abc", "1..", false],
    ["abc", "!1..", true],
    ["1 234,5", "1234..1235", true],
    ["1,234.5", "1234..1235", true],
    ["1 234,5", "1234.5", true],
    [12, "abc", false],
    // An unparsable filter falls back to a text match on the number.
    [12, "*2", true],
    [13, "*2", false],
    [12, "*", true],
    [0, "*", true],
    [null, "*", false],
    [null, "!*", true],
    [0, "!*", false],
    [5, "x..10", true],
    [11, "x..10", false],
  ])("number %j with %j -> %s", (cell, filter, expected) => {
    expect(numberFilter(cell, filter)).toBe(expected)
  })
})

describe("date filter tokens", () => {
  it.each<[unknown, string, boolean]>([
    ["2024-05-31", "31.5.2024", true],
    ["2024-05-31", "30.5.2024", false],
    ["2024-01-01", "1.1.24", true],
    ["1975-01-01", "1.1.75", true],
    ["2075-01-01", "1.1.75", false],
    ["2024-05-31", "2024-05-31", true],
    ["2024-05-31", "2024-5-31", true],
    ["2024-05-31", "2024-06-01", false],
    ["2024-12-31", "2024", true],
    ["2024-01-01", "2024", true],
    ["2025-01-01", "2024", false],
    ["2024-02-29", "2.2024", true],
    ["2024-02-01", "2.2024", true],
    ["2024-03-01", "2.2024", false],
    ["2024-01-15", "1.1.2024..31.1.2024", true],
    ["2024-01-31", "1.1.2024..31.1.2024", true],
    ["2024-02-01", "1.1.2024..31.1.2024", false],
    ["2023-12-31", "1.1.2024..31.1.2024", false],
    ["2024-12-31", "..2024", true],
    ["2025-01-01", "..2024", false],
    ["2025-01-01", "2025..", true],
    ["2024-12-31", "2025..", false],
    ["2024-04-30", "3.2024..4.2024", true],
    ["2024-03-01", "3.2024..4.2024", true],
    ["2024-05-01", "3.2024..4.2024", false],
    ["2024-01-15", "!1.1.2024..31.1.2024", false],
    ["2024-02-15", "!1.1.2024..31.1.2024", true],
    ["2024-05-31", "!2024", false],
    ["not a date", "2024", false],
    ["not a date", "!2024", false],
    ["2024-02-31", "2024", false],
    [null, "2024", false],
    ["2024-05-31", "*", true],
    ["", "*", false],
    ["2024-05-31", "!*", false],
    [null, "!*", true],
    ["2024-05-31", "!", false],
  ])("date %j with %j -> %s", (cell, filter, expected) => {
    expect(dateFilter(cell, filter, "cs-CZ")).toBe(expected)
  })

  it("falls back to the date formatted in the client locale (B41)", () => {
    expect(dateFilter("2024-12-31", "31. 12.", "cs-CZ")).toBe(true)
    expect(dateFilter("2024-12-31", "31/12", "cs-CZ")).toBe(false)
    expect(dateFilter("2024-12-31", "31/12", "en-GB")).toBe(true)
    expect(dateFilter("2024-12-31", "31. 12.", "en-GB")).toBe(false)
    expect(dateFilter("2024-12-31", "!31/12", "en-GB")).toBe(false)
  })

  it("treats YYYY-MM-DD cells as calendar days and accepts Date and epoch cells", () => {
    expect(dateFilter(new Date(2024, 4, 31, 23, 59), "31.5.2024")).toBe(true)
    expect(dateFilter(new Date(2024, 4, 31).getTime(), "31.5.2024")).toBe(true)
    expect(dateFilter(new Date(Number.NaN), "2024")).toBe(false)
  })

  it("uses the date language for datetime columns", () => {
    expect(datetimeFilter("2024-05-31T23:30:00", "31.5.2024")).toBe(true)
    expect(datetimeFilter("2024-05-31T23:30:00", "1.6.2024")).toBe(false)
    expect(datetimeFilter("2024-05-31T23:30:00", "5.2024")).toBe(true)
    expect(datetimeFilter("2024-05-31T23:30:00", "23:30", "cs-CZ")).toBe(true)
    expect(
      compileColumnFilter(
        { key: "at", type: "datetime" },
        "31.5.2024",
        "cs-CZ"
      )?.("2024-05-31 08:00")
    ).toBe(true)
  })

  it("TZ4: compares an instant cell on its calendar day in the given zone", () => {
    const at = { key: "at", type: "datetime" } as const
    const instant = Date.UTC(2026, 10, 20, 15, 0, 0)
    const tokyo = { timeZone: "Asia/Tokyo" }
    expect(compileColumnFilter(at, "21.11.2026", "cs-CZ", tokyo)?.(instant)).toBe(true)
    expect(compileColumnFilter(at, "20.11.2026", "cs-CZ", tokyo)?.(instant)).toBe(false)
    expect(
      compileColumnFilter(at, "20.11.2026", "cs-CZ", { timeZone: "America/New_York" })?.(
        "2026-11-20T15:00:00Z"
      )
    ).toBe(true)
    expect(
      compileColumnFilter(at, "10:00", "cs-CZ", { timeZone: "America/New_York" })?.(instant)
    ).toBe(true)
    // A wall time never moves.
    expect(compileColumnFilter(at, "20.11.2026", "cs-CZ", tokyo)?.("2026-11-20T15:00:00")).toBe(
      true
    )
  })
})

describe("boolean filter tokens", () => {
  it.each<[unknown, unknown, boolean]>([
    [true, true, true],
    [false, true, false],
    [false, false, true],
    [true, false, false],
    [true, "true", true],
    [false, "true", false],
    [false, "false", true],
    [true, "false", false],
    [true, "!true", false],
    [false, "!true", true],
    [true, "!false", true],
    [false, "!false", false],
    [true, "all", true],
    [false, "all", true],
    [true, "", true],
    ["ano", "true", true],
    ["ne", "false", true],
    [1, "true", true],
    [null, "false", false],
    ["", "false", false],
    [null, true, false],
    [false, "*", true],
    [null, "*", false],
    [null, "!*", true],
    [false, "!*", false],
  ])("boolean %j with %j -> %s", (cell, filter, expected) => {
    expect(booleanFilter(cell, filter)).toBe(expected)
  })
})

describe("combobox filter", () => {
  it.each<[unknown, unknown, boolean]>([
    ["Praha", "Praha", true],
    ["praha", "Praha", false],
    ["Praha ", "Praha", false],
    ["Brno", "Praha", false],
    ["Brno", "", true],
    [null, "", true],
    [null, "x", false],
    [3, "3", true],
  ])("combobox %j with %j -> %s", (cell, filter, expected) => {
    expect(comboboxFilter(cell, filter)).toBe(expected)
  })
})

describe("compileColumnFilter", () => {
  it.each([[""], ["   "], [undefined], [null]])("is inactive for %j", (value) => {
    expect(compileColumnFilter({ key: "a" }, value, "cs-CZ")).toBeNull()
    expect(compileColumnFilter({ key: "a", type: "number" }, value, "cs-CZ")).toBeNull()
  })

  it("keeps boolean values active", () => {
    expect(compileColumnFilter({ key: "a", type: "boolean" }, false, "cs-CZ")?.(false)).toBe(true)
  })

  it("dispatches by type, filterWidget wins", () => {
    const text = compileColumnFilter({ key: "a" }, "4", "cs-CZ")
    const number = compileColumnFilter({ key: "a", type: "number" }, "4", "cs-CZ")
    const combo = compileColumnFilter(
      { key: "a", type: "number", filterWidget: "combobox" },
      "4",
      "cs-CZ"
    )
    expect(text?.("x4x")).toBe(true)
    expect(number?.("x4x")).toBe(false)
    expect(number?.(42)).toBe(true)
    expect(combo?.(42)).toBe(false)
    expect(combo?.(4)).toBe(true)
  })
})

describe("globalTextFilter", () => {
  it.each<[unknown[], string, boolean]>([
    [["alice", 42], "ali", true],
    [["alice", 42], "42", true],
    [["alice", 42], "bob", false],
    [["alice", 42], "!bob", true],
    [["alice", 42], "!ali", false],
    [["alice", null], "*", true],
    [[null, ""], "*", false],
    [["alice", null], "!*", true],
    [["alice", 0], "!*", false],
    [["alice"], "", true],
    [["alice"], "!", false],
    [[null], "a", false],
    [["alice", "bob"], "^b*b$", true],
  ])("values %j with %j -> %s", (values, filter, expected) => {
    expect(globalTextFilter(values, filter)).toBe(expected)
  })
})
