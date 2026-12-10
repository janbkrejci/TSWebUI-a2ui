import type { Row, RowModel, Table, TableFeatures } from "@tanstack/react-table"
import { describe, expect, it } from "vitest"
import { computeRowIds } from "./rowIds"
import {
  mergeSelection,
  nextSelectionViewMode,
  selectionViewTitleKey,
  toRowSelection,
  withSelectionView,
} from "./selection"

type Data = Record<string, unknown>

describe("selection view mode", () => {
  it("cycles all → selected → unselected → all", () => {
    expect(nextSelectionViewMode("all")).toBe("selected")
    expect(nextSelectionViewMode("selected")).toBe("unselected")
    expect(nextSelectionViewMode("unselected")).toBe("all")
  })

  it("maps each mode to its title key", () => {
    expect(selectionViewTitleKey("all")).toBe("table.showAllRows")
    expect(selectionViewTitleKey("selected")).toBe("table.showSelectedOnly")
    expect(selectionViewTitleKey("unselected")).toBe("table.showUnselectedOnly")
  })
})

describe("toRowSelection and mergeSelection", () => {
  const identity = computeRowIds([{ id: 1 }, { id: "x" }, { name: "no key" }], "id", "test")

  it("matches exact keys first, then their string form", () => {
    expect(identity.ids).toEqual(["1", "x", "2"])
    expect(identity.keys).toEqual([1, "x", 2])
    expect(toRowSelection([1, "x"], identity)).toEqual({ "1": true, x: true })
    expect(toRowSelection(["1"], identity)).toEqual({ "1": true })
    expect(toRowSelection([2], identity)).toEqual({ "2": true })
    expect(toRowSelection([999], identity)).toEqual({})
  })

  it("keeps absent keys and the order, appends new rows and drops deselected ones", () => {
    expect(mergeSelection([999, "x"], { x: true, "1": true }, identity)).toEqual([999, "x", 1])
    expect(mergeSelection([999, "x", 1], { "1": true }, identity)).toEqual([999, 1])
    expect(mergeSelection([], { "2": true }, identity)).toEqual([2])
    expect(mergeSelection(["1"], { "1": true }, identity)).toEqual(["1"])
  })
})

describe("withSelectionView", () => {
  const row = (id: string) => ({ id }) as unknown as Row<TableFeatures, Data>
  const rows = [row("a"), row("b"), row("c")]
  const model: RowModel<TableFeatures, Data> = {
    rows,
    flatRows: rows,
    rowsById: Object.fromEntries(rows.map((r) => [r.id, r])),
  }

  function setup(meta: Record<string, unknown>) {
    const table = { options: { meta } } as unknown as Table<TableFeatures, Data>
    const get = withSelectionView<TableFeatures, Data>(() => () => model)(table)
    return { table, get, meta }
  }

  it("returns the source model in all and without meta", () => {
    expect(setup({}).get()).toBe(model)
    expect(setup({ selectionView: "all", rowSelection: { a: true } }).get()).toBe(model)
    expect(setup({ selectionView: "bogus" }).get()).toBe(model)
  })

  it("filters selected and unselected rows and reuses the result", () => {
    const selection = { b: true }
    const selected = setup({ selectionView: "selected", rowSelection: selection })
    const first = selected.get()
    expect(first.rows.map((r) => r.id)).toEqual(["b"])
    expect(first.flatRows).toBe(first.rows)
    expect(first.rowsById).toBe(model.rowsById)
    expect(selected.get()).toBe(first)
    const unselected = setup({ selectionView: "unselected", rowSelection: selection })
    expect(unselected.get().rows.map((r) => r.id)).toEqual(["a", "c"])
  })

  it("recomputes when the selection identity changes", () => {
    const meta: { selectionView: string; rowSelection: Record<string, boolean> } = {
      selectionView: "selected",
      rowSelection: { a: true },
    }
    const { get } = setup(meta)
    const first = get()
    meta.rowSelection = { a: true, c: true }
    const second = get()
    expect(second).not.toBe(first)
    expect(second.rows.map((r) => r.id)).toEqual(["a", "c"])
  })
})
