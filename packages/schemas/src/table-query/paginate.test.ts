import { describe, expect, it } from "vitest"
import { paginateRows } from "./paginate"

const rows = Array.from({ length: 25 }, (_, i) => i + 1)

describe("paginateRows", () => {
  it("returns 1-based pages", () => {
    expect(paginateRows(rows, 1, 10)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    expect(paginateRows(rows, 2, 10)[0]).toBe(11)
    expect(paginateRows(rows, 3, 10)).toEqual([21, 22, 23, 24, 25])
  })

  it("returns an empty page past the end", () => {
    expect(paginateRows(rows, 4, 10)).toEqual([])
  })

  it("normalises invalid input", () => {
    expect(paginateRows(rows, 0, 10)[0]).toBe(1)
    expect(paginateRows(rows, Number.NaN, 10)[0]).toBe(1)
    expect(paginateRows(rows, 2.7, 10)[0]).toBe(11)
    expect(paginateRows(rows, 1, 0)).toEqual([1])
    expect(paginateRows(rows, 2, Number.POSITIVE_INFINITY)).toEqual([2])
    expect(paginateRows(rows, 1, 2.9)).toEqual([1, 2])
  })

  it("does not mutate the input", () => {
    const copy = rows.slice()
    paginateRows(rows, 2, 5)
    expect(rows).toEqual(copy)
  })
})
