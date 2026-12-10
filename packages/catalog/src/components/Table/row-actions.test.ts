import { describe, expect, it, vi } from "vitest"
import {
  clickFilterUpdate,
  itemScope,
  menuItemsOf,
  rowActionItemsOf,
  rowsPathOf,
  selectedRowsOf,
} from "./row-actions"
import { computeRowIds } from "./rowIds"

describe("itemScope", () => {
  it("appends the original index to the rows path", () => {
    expect(itemScope("/rows", 3)).toBe("/rows/3")
    expect(itemScope("/rows/", 3)).toBe("/rows/3")
    expect(itemScope("rows", 0)).toBe("rows/0")
    expect(itemScope("/", 2)).toBe("/2")
    expect(itemScope(undefined, 2)).toBeUndefined()
  })

  it("reads the rows binding path", () => {
    expect(rowsPathOf({ rows: { "@path": "/orders" } })).toBe("/orders")
    expect(rowsPathOf({ rows: [] })).toBeUndefined()
    expect(rowsPathOf(null)).toBeUndefined()
  })
})

describe("clickFilterUpdate", () => {
  it("replaces the column filter and keeps the others", () => {
    const prev = [
      { id: "a", value: "x" },
      { id: "customer.name", value: "Old" },
    ]
    expect(clickFilterUpdate(prev, "customer.name", "Acme")).toEqual([
      { id: "a", value: "x" },
      { id: "customer.name", value: "Acme" },
    ])
    expect(clickFilterUpdate([], "n", 42)).toEqual([{ id: "n", value: "42" }])
  })

  it("removes the column filter on an empty value", () => {
    const prev = [
      { id: "a", value: "x" },
      { id: "b", value: "y" },
    ]
    expect(clickFilterUpdate(prev, "b", "")).toEqual([{ id: "a", value: "x" }])
    expect(clickFilterUpdate(prev, "b", null)).toEqual([{ id: "a", value: "x" }])
    expect(clickFilterUpdate(prev, "b", undefined)).toEqual([{ id: "a", value: "x" }])
  })
})

describe("selectedRowsOf", () => {
  it("returns the selected rows in data order", () => {
    const rows = [{ id: 1 }, { id: 2 }, { id: 3 }]
    const identity = computeRowIds(rows, "id", "test")
    expect(selectedRowsOf(rows, identity, { "3": true, "1": true })).toEqual([{ id: 1 }, { id: 3 }])
    expect(selectedRowsOf(rows, identity, {})).toEqual([])
  })
})

describe("menuItemsOf", () => {
  it("keeps valid items and drops invalid ones with a warning", () => {
    const warn = vi.fn()
    const items = menuItemsOf(
      [
        { id: "edit", label: "Edit", icon: "edit" },
        { id: "", label: "Empty" },
        { label: "No id" },
        "junk",
        { id: "edit", label: "Duplicate" },
        { id: "del", label: "Delete", tone: "danger" },
        { id: "odd", label: { "@path": "/x" }, tone: "loud" },
      ],
      "Table#t",
      "rowMenu",
      warn
    )
    expect(items).toEqual([
      { id: "edit", label: "Edit", icon: "edit", tone: undefined },
      { id: "del", label: "Delete", icon: undefined, tone: "danger" },
      { id: "odd", label: "odd", icon: undefined, tone: undefined },
    ])
    expect(warn).toHaveBeenCalledTimes(5)
  })

  it("keeps an object confirmation and ignores another value with a warning", () => {
    const warn = vi.fn()
    const confirmation = { title: "Delete?", text: "Sure?" }
    const items = menuItemsOf(
      [
        { id: "del", label: "Delete", confirmation },
        { id: "bad", label: "Bad", confirmation: "yes" },
        { id: "plain", label: "Plain" },
      ],
      "Table#t",
      "rowMenu",
      warn
    )
    expect(items.map((i) => i.confirmation)).toEqual([confirmation, undefined, undefined])
    expect(items[1]).toHaveProperty("confirmation", undefined)
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn).toHaveBeenCalledWith(
      "Table#t:rowMenu.1.confirmation",
      "[Table#t] rowMenu item confirmation is not an object, ignored"
    )
  })

  it("returns no items for a missing or non-array value", () => {
    const warn = vi.fn()
    expect(menuItemsOf(undefined, "Table#t", "bulkMenu", warn)).toEqual([])
    expect(warn).not.toHaveBeenCalled()
    expect(menuItemsOf({}, "Table#t", "bulkMenu", warn)).toEqual([])
    expect(warn).toHaveBeenCalledTimes(1)
  })
})

describe("rowActionItemsOf", () => {
  it("keeps valid items and drops invalid ones with a warning", () => {
    const warn = vi.fn()
    const edit = { event: { name: "edit" } }
    const del = { event: { name: "del" } }
    const items = rowActionItemsOf(
      [
        { icon: "edit", label: "Edit", action: edit },
        { label: "No icon", action: edit },
        { icon: "", label: "Empty icon", action: edit },
        { icon: "edit", label: "No action" },
        { icon: "edit", label: "Bad action", action: "edit" },
        "junk",
        { icon: "delete", label: "Delete", tone: "danger", action: del },
        { icon: "info", label: { "@path": "/x" }, tone: "loud", action: edit },
      ],
      "Table#t",
      warn
    )
    expect(items).toEqual([
      { icon: "edit", label: "Edit", tone: undefined, action: edit },
      { icon: "delete", label: "Delete", tone: "danger", action: del },
      { icon: "info", label: "info", tone: undefined, action: edit },
    ])
    expect(warn).toHaveBeenCalledTimes(6)
    expect(warn).toHaveBeenCalledWith(
      "Table#t:rowActions.1",
      "[Table#t] invalid rowActions item at 1, ignored"
    )
    expect(warn).toHaveBeenCalledWith(
      "Table#t:rowActions.7.tone",
      "[Table#t] unknown rowActions item tone, ignored"
    )
  })

  it("returns no items for a missing or non-array value", () => {
    const warn = vi.fn()
    expect(rowActionItemsOf(undefined, "Table#t", warn)).toEqual([])
    expect(warn).not.toHaveBeenCalled()
    expect(rowActionItemsOf({}, "Table#t", warn)).toEqual([])
    expect(warn).toHaveBeenCalledWith(
      "Table#t:rowActions",
      "[Table#t] rowActions is not an array, ignored"
    )
    expect(rowActionItemsOf([], "Table#t", warn)).toEqual([])
    expect(warn).toHaveBeenCalledTimes(1)
  })
})
