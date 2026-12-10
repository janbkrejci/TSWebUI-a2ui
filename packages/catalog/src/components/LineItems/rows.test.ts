import { describe, expect, it } from "vitest"
import {
  createRow,
  dropTarget,
  insertRow,
  movePointer,
  moveRow,
  readRows,
  removeRow,
  setCell,
} from "./rows"

describe("LineItems row model", () => {
  it("reads rows from an array and nothing from anything else", () => {
    expect(readRows([{ a: 1 }, null, 3])).toEqual([{ a: 1 }, {}, {}])
    expect(readRows(null)).toEqual([])
    expect(readRows({ a: 1 })).toEqual([])
  })

  it("copies the new row template deeply", () => {
    const template = { qty: 1, price: { amount: "0.00", currency: "CZK" } }
    const row = createRow(template)
    expect(row).toEqual(template)
    expect(row.price).not.toBe(template.price)
    expect(createRow(undefined)).toEqual({})
  })

  it("inserts, removes, moves and sets without mutating the input", () => {
    const rows = Object.freeze([{ n: "a" }, { n: "b" }, { n: "c" }])
    expect(insertRow(rows, 3, { n: "d" }).map((r) => r.n)).toEqual(["a", "b", "c", "d"])
    expect(insertRow(rows, -1, { n: "z" }).map((r) => r.n)).toEqual(["z", "a", "b", "c"])
    expect(removeRow(rows, 1).map((r) => r.n)).toEqual(["a", "c"])
    expect(removeRow(rows, 7)).toEqual(rows)
    expect(moveRow(rows, 0, 2).map((r) => r.n)).toEqual(["b", "c", "a"])
    expect(moveRow(rows, 2, 0).map((r) => r.n)).toEqual(["c", "a", "b"])
    expect(moveRow(rows, 1, 9).map((r) => r.n)).toEqual(["a", "c", "b"])
    const set = setCell(rows, 1, "q", 5)
    expect(set[1]).toEqual({ n: "b", q: 5 })
    expect(set[0]).toBe(rows[0])
    expect(rows[1]).toEqual({ n: "b" })
  })

  it("maps an insertion slot to the target index", () => {
    expect(dropTarget(0, 0)).toBe(0)
    expect(dropTarget(0, 1)).toBe(0)
    expect(dropTarget(0, 3)).toBe(2)
    expect(dropTarget(2, 0)).toBe(0)
    expect(dropTarget(2, 3)).toBe(2)
  })
})

describe("movePointer", () => {
  const removed = (at: number) => (index: number) =>
    index === at ? undefined : index > at ? index - 1 : index
  const swapped = (index: number) => (index === 0 ? 1 : index === 1 ? 0 : index)

  it("drops the pointers of a removed row and moves the later ones up", () => {
    const move = (pointer: string) => movePointer(pointer, "/form/lines", removed(1))
    expect(move("/form/lines/1/qty")).toBeUndefined()
    expect(move("/form/lines/1")).toBeUndefined()
    expect(move("/form/lines/0/qty")).toBe("/form/lines/0/qty")
    expect(move("/form/lines/2/qty")).toBe("/form/lines/1/qty")
    expect(move("/form/lines/10/price/amount")).toBe("/form/lines/9/price/amount")
  })

  it("follows a moved row both ways", () => {
    expect(movePointer("/lines/0/qty", "/lines", swapped)).toBe("/lines/1/qty")
    expect(movePointer("/lines/1/qty", "/lines", swapped)).toBe("/lines/0/qty")
    expect(movePointer("/lines/10/qty", "/lines", swapped)).toBe("/lines/10/qty")
  })

  it("keeps every other pointer and escaped segments", () => {
    const move = (pointer: string) => movePointer(pointer, "/a~1b/lines", removed(0))
    for (const other of ["/a~1b/lines", "/a~1b/lines2/0/x", "/a~1b/name", "/a/b/lines/0", "name"])
      expect(move(other)).toBe(other)
    expect(move("/a~1b/lines/1/x~0y~1z")).toBe("/a~1b/lines/0/x~0y~1z")
  })
})
