import { describe, expect, it } from "vitest"
import { compileSearch, formatCellForSearch, matchesSearch } from "./search"
import type { TableQueryColumn } from "./types"

const columns: TableQueryColumn[] = [
  { key: "name" },
  { key: "amount", type: "number" },
  { key: "price", type: "number", currency: "EUR", decimalPlaces: 0 },
  { key: "created", type: "date" },
  { key: "at", type: "datetime" },
  { key: "secret", filterable: false },
  { key: "customer.city" },
]

const row = {
  name: "Alice",
  amount: 1234.5,
  price: 99,
  created: "2026-10-16",
  at: "2026-10-16T14:30:05",
  secret: "hidden",
  customer: { city: "Brno" },
  note: null,
}

describe("global search", () => {
  it.each<[string, string, boolean]>([
    ["cs-CZ", "ali", true],
    ["cs-CZ", "1234.5", true],
    ["cs-CZ", "1 234,50", true],
    ["en-GB", "1,234.50", true],
    ["cs-CZ", "1,234.50", false],
    ["cs-CZ", "99 EUR", true],
    ["en-GB", "EUR 99", true],
    ["cs-CZ", "16. 10. 2026", true],
    ["en-GB", "16/10/2026", true],
    ["cs-CZ", "2026-10-16", true],
    ["cs-CZ", "14:30:05", true],
    ["cs-CZ", "brno", true],
    ["cs-CZ", "hidden", false],
    ["cs-CZ", "!hidden", true],
    ["cs-CZ", "!alice", false],
    ["cs-CZ", "^ali", true],
    ["cs-CZ", "^lice", false],
    ["cs-CZ", "a?ice", true],
    ["cs-CZ", "*", true],
    ["cs-CZ", "!*", false],
    ["cs-CZ", "", true],
  ])("%s %j -> %s", (locale, search, expected) => {
    expect(matchesSearch(row, columns, search, locale)).toBe(expected)
  })

  it("finds rows with an empty filterable cell via !*", () => {
    expect(matchesSearch({ name: "", amount: 1 }, columns, "!*", "cs-CZ")).toBe(true)
  })

  it("is null for a blank search", () => {
    expect(compileSearch(columns, "  ", "cs-CZ")).toBeNull()
  })

  it("TZ4: searches an instant datetime cell in the given zone", () => {
    const at: TableQueryColumn = { key: "at", type: "datetime" }
    const instant = Date.UTC(2026, 10, 20, 15, 0, 0)
    expect(formatCellForSearch(instant, at, "cs-CZ", { timeZone: "America/New_York" })).toBe(
      "20. 11. 2026 10:00:00"
    )
    expect(formatCellForSearch("2026-11-20T15:00", at, "cs-CZ", { timeZone: "Asia/Tokyo" })).toBe(
      "20. 11. 2026 15:00:00"
    )
    expect(
      matchesSearch({ at: instant }, [at], "21. 11.", "cs-CZ", { timeZone: "Asia/Tokyo" })
    ).toBe(true)
    expect(matchesSearch({ at: instant }, [at], "21. 11.", "cs-CZ", { timeZone: "UTC" })).toBe(
      false
    )
  })

  it("formats only number, date and datetime cells", () => {
    expect(formatCellForSearch("x", { key: "a" }, "cs-CZ")).toBeNull()
    expect(formatCellForSearch("x", { key: "a", type: "number" }, "cs-CZ")).toBeNull()
    expect(formatCellForSearch("x", { key: "a", type: "date" }, "cs-CZ")).toBeNull()
    expect(formatCellForSearch("2", { key: "a", type: "number" }, "en-GB")).toBe("2.00")
  })
})
