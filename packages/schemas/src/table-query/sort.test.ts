import { describe, expect, it } from "vitest"
import { compareCellValues, sortRows } from "./sort"
import type { TableQueryColumn } from "./types"

const text: TableQueryColumn[] = [{ key: "v" }]
const rowsOf = (values: unknown[]) => values.map((v) => ({ v }))
const valuesOf = (rows: { v: unknown }[]) => rows.map((r) => r.v)

describe("sortRows", () => {
  it("sorts Czech text: c < č < d", () => {
    const sorted = sortRows(rowsOf(["d", "č", "c"]), text, [{ key: "v", dir: "asc" }], "cs-CZ")
    expect(valuesOf(sorted)).toEqual(["c", "č", "d"])
  })

  it("sorts Czech ch after h", () => {
    const sorted = valuesOf(
      sortRows(rowsOf(["i", "ch", "h", "c"]), text, [{ key: "v", dir: "asc" }], "cs-CZ")
    )
    expect(sorted).toEqual(["c", "h", "ch", "i"])
    expect(sorted.indexOf("ch")).toBeGreaterThan(sorted.indexOf("h"))
  })

  it("sorts English with ch before d and accents next to the base letter", () => {
    const sorted = sortRows(
      rowsOf(["d", "ch", "é", "e"]),
      text,
      [{ key: "v", dir: "asc" }],
      "en-GB"
    )
    expect(valuesOf(sorted)).toEqual(["ch", "d", "e", "é"])
  })

  it("treats case as equal (accent sensitivity) and stays stable", () => {
    const rows = [
      { v: "a", i: 1 },
      { v: "A", i: 2 },
      { v: "a", i: 3 },
    ]
    expect(sortRows(rows, text, [{ key: "v", dir: "asc" }], "cs-CZ").map((r) => r.i)).toEqual([
      1, 2, 3,
    ])
  })

  it("sorts numbers including string numbers, empties first", () => {
    const columns: TableQueryColumn[] = [{ key: "v", type: "number" }]
    const rows = rowsOf([10, "9", null, "1 234,5", 2, "x"])
    expect(valuesOf(sortRows(rows, columns, [{ key: "v", dir: "asc" }], "cs-CZ"))).toEqual([
      null,
      "x",
      2,
      "9",
      10,
      "1 234,5",
    ])
    expect(valuesOf(sortRows(rows, columns, [{ key: "v", dir: "desc" }], "cs-CZ"))).toEqual([
      "1 234,5",
      10,
      "9",
      2,
      null,
      "x",
    ])
  })

  it("sorts dates and booleans", () => {
    const dates = rowsOf(["2024-05-01", "2023-12-31T10:00", null, "2024-01-01"])
    expect(
      valuesOf(sortRows(dates, [{ key: "v", type: "date" }], [{ key: "v", dir: "asc" }], "cs-CZ"))
    ).toEqual([null, "2023-12-31T10:00", "2024-01-01", "2024-05-01"])
    const bools = rowsOf([true, "ne", null, "ano", false])
    expect(
      valuesOf(
        sortRows(bools, [{ key: "v", type: "boolean" }], [{ key: "v", dir: "asc" }], "cs-CZ")
      )
    ).toEqual([null, "ne", false, true, "ano"])
  })

  it("sorts empty text first ascending", () => {
    expect(
      valuesOf(sortRows(rowsOf(["b", null, "a", ""]), text, [{ key: "v", dir: "asc" }], "cs-CZ"))
    ).toEqual([null, "", "a", "b"])
  })

  it("applies several keys in order and skips unknown or non-sortable keys", () => {
    const columns: TableQueryColumn[] = [
      { key: "group" },
      { key: "n", type: "number" },
      { key: "fixed", sortable: false },
    ]
    const rows = [
      { group: "b", n: 1, fixed: "z" },
      { group: "a", n: 2, fixed: "y" },
      { group: "b", n: 3, fixed: "x" },
      { group: "a", n: 1, fixed: "w" },
    ]
    const sorted = sortRows(
      rows,
      columns,
      [
        { key: "fixed", dir: "asc" },
        { key: "missing", dir: "asc" },
        { key: "group", dir: "asc" },
        { key: "n", dir: "desc" },
      ],
      "cs-CZ"
    )
    expect(sorted.map((r) => `${r.group}${r.n}`)).toEqual(["a2", "a1", "b3", "b1"])
    expect(sortRows(rows, columns, [{ key: "fixed", dir: "asc" }], "cs-CZ")).toEqual(rows)
  })

  it("does not mutate the input", () => {
    const rows = rowsOf(["b", "a"])
    const result = sortRows(rows, text, [{ key: "v", dir: "asc" }], "cs-CZ")
    expect(valuesOf(rows)).toEqual(["b", "a"])
    expect(result).not.toBe(rows)
    expect(sortRows(rows, text, [], "cs-CZ")).not.toBe(rows)
  })
})

describe("compareCellValues", () => {
  it("compares per column type", () => {
    expect(compareCellValues("č", "d", { key: "v" }, "cs-CZ")).toBeLessThan(0)
    expect(compareCellValues("ch", "h", { key: "v" }, "cs-CZ")).toBeGreaterThan(0)
    expect(compareCellValues("10", 9, { key: "v", type: "number" }, "cs-CZ")).toBeGreaterThan(0)
    expect(compareCellValues(null, 9, { key: "v", type: "number" }, "cs-CZ")).toBeLessThan(0)
    expect(compareCellValues(null, null, { key: "v", type: "date" }, "cs-CZ")).toBe(0)
    expect(compareCellValues(true, false, { key: "v", type: "boolean" }, "cs-CZ")).toBeGreaterThan(
      0
    )
    expect(
      compareCellValues(10, 9, { key: "v", type: "number", filterWidget: "combobox" }, "cs-CZ")
    ).toBeLessThan(0)
  })
})
