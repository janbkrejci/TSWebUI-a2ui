import type { Row, TableFeatures } from "@tanstack/react-table"
import * as search from "@tswebui/schemas/table-query/search"
import type { TableQueryColumn } from "@tswebui/schemas/table-query/types"
import { describe, expect, it, vi } from "vitest"
import {
  compileCached,
  filterFn_tableQuery,
  filterFn_tableSearch,
  isInactiveFilterValue,
  readQueryMeta,
  sortFn_tableQuery,
  type TableQueryMeta,
} from "./query-fns"

type Data = Record<string, unknown>

const columns: TableQueryColumn[] = [
  { key: "name", type: "text" },
  { key: "amount", type: "number" },
  { key: "secret", type: "text", filterable: false },
]

function metaOf(locale = "cs-CZ", cols = columns): TableQueryMeta {
  return { locale, queryColumns: cols, columnsById: new Map(cols.map((c) => [c.key, c])) }
}

/** A minimal row stub: `getValue`, `original` and `table.options.meta`. */
function row(original: Data, meta: unknown): Row<TableFeatures, Data> {
  return {
    original,
    getValue: (id: string) => original[id],
    table: { options: { meta } },
  } as unknown as Row<TableFeatures, Data>
}

describe("readQueryMeta", () => {
  it("accepts only a query meta", () => {
    const meta = metaOf()
    expect(readQueryMeta({ options: { meta } })).toBe(meta)
    expect(readQueryMeta({ options: {} })).toBeNull()
    expect(readQueryMeta({ options: { meta: { locale: "cs" } } })).toBeNull()
  })
})

describe("filterFn_tableQuery", () => {
  it("filters in the dialect of the column", () => {
    const meta = metaOf()
    expect(filterFn_tableQuery(row({ name: "Alice" }, meta), "name", "ali")).toBe(true)
    expect(filterFn_tableQuery(row({ name: "Bob" }, meta), "name", "ali")).toBe(false)
    expect(filterFn_tableQuery(row({ amount: 15 }, meta), "amount", "10..20")).toBe(true)
    expect(filterFn_tableQuery(row({ amount: 25 }, meta), "amount", "10..20")).toBe(false)
  })

  it("matches for an unknown column and without meta", () => {
    expect(filterFn_tableQuery(row({ x: 1 }, metaOf()), "x", "nothing")).toBe(true)
    expect(filterFn_tableQuery(row({ name: "a" }, undefined), "name", "zzz")).toBe(true)
  })

  it("auto-removes blank values", () => {
    expect(filterFn_tableQuery.autoRemove?.("")).toBe(true)
    expect(filterFn_tableQuery.autoRemove?.("  ")).toBe(true)
    expect(filterFn_tableQuery.autoRemove?.(undefined)).toBe(true)
    expect(filterFn_tableQuery.autoRemove?.("x")).toBe(false)
    expect(isInactiveFilterValue(null)).toBe(true)
  })

  it("compiles a filter once per value, kind and locale", () => {
    const column = columns[0] as TableQueryColumn
    const first = compileCached(column, "cache-test", "cs-CZ")
    expect(compileCached(column, "cache-test", "cs-CZ")).toBe(first)
    expect(compileCached(column, "cache-test", "en-GB")).not.toBe(first)
    expect(compileCached(column, "", "cs-CZ")).toBeNull()
  })
})

describe("filterFn_tableSearch", () => {
  it("evaluates the row-wide predicate once per row and value", () => {
    const meta = metaOf("cs-CZ", [...columns])
    const spy = vi.spyOn(search, "compileSearch")
    const r = row({ name: "Alice", amount: 1234.5, secret: "zzz" }, meta)
    expect(filterFn_tableSearch(r, "name", "1 234,50")).toBe(true)
    expect(filterFn_tableSearch(r, "amount", "1 234,50")).toBe(true)
    expect(spy).toHaveBeenCalledTimes(1)
    expect(filterFn_tableSearch(r, "name", "zzz")).toBe(false)
    expect(spy).toHaveBeenCalledTimes(2)
    spy.mockRestore()
  })

  it("keeps !x rows where no cell matches", () => {
    const meta = metaOf("cs-CZ", [...columns])
    expect(filterFn_tableSearch(row({ name: "Alice", amount: 1 }, meta), "name", "!ali")).toBe(
      false
    )
    expect(filterFn_tableSearch(row({ name: "Bob", amount: 1 }, meta), "name", "!ali")).toBe(true)
  })

  it("matches everything for a blank value or without meta", () => {
    expect(filterFn_tableSearch(row({ name: "a" }, metaOf()), "name", " ")).toBe(true)
    expect(filterFn_tableSearch(row({ name: "a" }, null), "name", "zzz")).toBe(true)
  })
})

describe("sortFn_tableQuery", () => {
  it("compares ascending with the column type and locale", () => {
    const meta = metaOf()
    const a = row({ name: "čaj", amount: "12" }, meta)
    const b = row({ name: "cukr", amount: 3 }, meta)
    expect(sortFn_tableQuery(a, b, "name")).toBeGreaterThan(0)
    expect(sortFn_tableQuery(a, b, "amount")).toBeGreaterThan(0)
    expect(sortFn_tableQuery(b, a, "amount")).toBeLessThan(0)
    expect(sortFn_tableQuery(a, b, "unknown")).toBe(0)
  })
})
