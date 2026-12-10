import { describe, expect, it } from "vitest"
import {
  ACTIONS_COLUMN_ID,
  FIXED_COLUMN_IDS,
  minColumnWidthPx,
  moveColumn,
  orderedIds,
  pinnedOffsets,
  ROW_ACTIONS_COLUMN_ID,
  SELECT_COLUMN_ID,
  selectorColumns,
} from "./column-layout"

describe("minColumnWidthPx", () => {
  it("never goes below 60 px", () => {
    expect(minColumnWidthPx("A", false, false)).toBe(60)
    expect(minColumnWidthPx("", true, false)).toBe(60)
  })

  it("adds the label, the sort icon, the arrows and the padding", () => {
    // ceil(10 × 8.5) = 85, + 24 padding.
    expect(minColumnWidthPx("Long title", false, false)).toBe(109)
    expect(minColumnWidthPx("Long title", true, false)).toBe(131)
    expect(minColumnWidthPx("Long title", true, true)).toBe(167)
    // ceil(3 × 8.5) = 26 rounds up.
    expect(minColumnWidthPx("abc", true, true)).toBe(108)
  })
})

describe("orderedIds", () => {
  it("keeps the declared order without an order state", () => {
    expect(orderedIds([], ["a", "b", "c"])).toEqual(["a", "b", "c"])
  })

  it("drops stale ids and appends missing ones in declared order", () => {
    expect(orderedIds(["c", "gone", "a", "c"], ["a", "b", "c", "d"])).toEqual(["c", "a", "b", "d"])
  })
})

describe("moveColumn", () => {
  const all = [SELECT_COLUMN_ID, ACTIONS_COLUMN_ID, "a", "b", "c"]
  const visible = new Set(all)

  it("swaps with the neighbour", () => {
    expect(moveColumn(all, visible, "a", "right", FIXED_COLUMN_IDS)).toEqual([
      SELECT_COLUMN_ID,
      ACTIONS_COLUMN_ID,
      "b",
      "a",
      "c",
    ])
    expect(moveColumn(all, visible, "c", "left", FIXED_COLUMN_IDS)).toEqual([
      SELECT_COLUMN_ID,
      ACTIONS_COLUMN_ID,
      "a",
      "c",
      "b",
    ])
  })

  it("keeps the fixed prefix and cannot move past the edges", () => {
    expect(moveColumn(all, visible, "a", "left", FIXED_COLUMN_IDS)).toBeNull()
    expect(moveColumn(all, visible, "c", "right", FIXED_COLUMN_IDS)).toBeNull()
    expect(moveColumn(all, visible, SELECT_COLUMN_ID, "right", FIXED_COLUMN_IDS)).toBeNull()
    expect(moveColumn(all, visible, "missing", "right", FIXED_COLUMN_IDS)).toBeNull()
  })

  it("treats only the leading run as fixed", () => {
    const fixed = new Set(["x"])
    expect(
      moveColumn(["x", "a", "x2", "b"], new Set(["x", "a", "x2", "b"]), "b", "left", fixed)
    ).toEqual(["x", "a", "b", "x2"])
    // A fixed id after a data column is not part of the prefix and moves like any column.
    expect(moveColumn(["a", "x", "b"], new Set(["a", "x", "b"]), "x", "left", fixed)).toEqual([
      "x",
      "a",
      "b",
    ])
  })

  it("keeps the trailing row actions column in place (G7)", () => {
    const ids = [SELECT_COLUMN_ID, "a", "b", ROW_ACTIONS_COLUMN_ID]
    const shown = new Set(ids)
    expect(moveColumn(ids, shown, "b", "right", FIXED_COLUMN_IDS)).toBeNull()
    expect(moveColumn(ids, shown, "a", "right", FIXED_COLUMN_IDS)).toEqual([
      SELECT_COLUMN_ID,
      "b",
      "a",
      ROW_ACTIONS_COLUMN_ID,
    ])
    expect(moveColumn(ids, shown, ROW_ACTIONS_COLUMN_ID, "left", FIXED_COLUMN_IDS)).toBeNull()
  })

  it("skips hidden columns, which keep their slots", () => {
    const shown = new Set(["a", "c", "d"])
    expect(moveColumn(["a", "b", "c", "d"], shown, "a", "right", FIXED_COLUMN_IDS)).toEqual([
      "c",
      "b",
      "a",
      "d",
    ])
    expect(moveColumn(["b", "a", "c"], new Set(["a", "c"]), "a", "left", FIXED_COLUMN_IDS)).toBe(
      null
    )
  })
})

describe("selectorColumns", () => {
  const columns = [
    { key: "a", title: "Číslo" },
    { key: "b", title: "Name" },
    { key: "c", title: "City" },
  ]

  it("follows the order state", () => {
    expect(selectorColumns(columns, ["c", "a"], "", "cs").map((c) => c.key)).toEqual([
      "c",
      "a",
      "b",
    ])
  })

  it("filters by a case-insensitive substring of the title", () => {
    expect(selectorColumns(columns, [], "  čís ", "cs").map((c) => c.key)).toEqual(["a"])
    expect(selectorColumns(columns, [], "C", "en").map((c) => c.key)).toEqual(["c"])
    expect(selectorColumns(columns, [], "zzz", "en")).toEqual([])
  })
})

describe("pinnedOffsets", () => {
  const withFixed = [
    { id: SELECT_COLUMN_ID, width: 40 },
    { id: ACTIONS_COLUMN_ID, width: 40 },
    { id: "a", width: 120 },
    { id: "b", width: 150 },
    { id: "c", width: 100 },
  ]

  it("freezes the fixed prefix plus count data columns with accumulated widths", () => {
    expect(pinnedOffsets(withFixed, 2)).toEqual([
      { left: 0, last: false },
      { left: 40, last: false },
      { left: 80, last: false },
      { left: 200, last: true },
    ])
  })

  it("returns no offsets for count 0 or an invalid count", () => {
    expect(pinnedOffsets(withFixed, 0)).toEqual([])
    expect(pinnedOffsets(withFixed, -1)).toEqual([])
    expect(pinnedOffsets(withFixed, Number.NaN)).toEqual([])
  })

  it("pins every column when count exceeds the data columns", () => {
    const out = pinnedOffsets(withFixed, 99)
    expect(out.map((p) => p?.left)).toEqual([0, 40, 80, 200, 350])
    expect(out.map((p) => p?.last)).toEqual([false, false, false, false, true])
  })

  it("starts at 0 without fixed columns", () => {
    expect(pinnedOffsets(withFixed.slice(2), 1)).toEqual([{ left: 0, last: true }])
  })
})
