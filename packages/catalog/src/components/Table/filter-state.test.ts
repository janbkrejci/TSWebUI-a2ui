import { describe, expect, it, vi } from "vitest"
import {
  clearAllFilters,
  hasClearableFilters,
  initialFilters,
  markTouched,
  predefinedFrom,
} from "./filter-state"

const columns = [
  { key: "a", filterable: true },
  { key: "b", filterable: true },
  { key: "off", filterable: false },
]

describe("predefinedFrom", () => {
  it("keeps known filterable columns and reports the rest", () => {
    const ignored = vi.fn()
    expect(predefinedFrom({ a: "x", off: "y", nope: "z", b: "true" }, columns, ignored)).toEqual({
      a: "x",
      b: "true",
    })
    expect(ignored.mock.calls.map(([key]) => key)).toEqual(["off", "nope"])
    expect(predefinedFrom(null, columns)).toEqual({})
    expect(predefinedFrom(["a"], columns)).toEqual({})
  })

  it("initialFilters drops blank values", () => {
    expect(initialFilters({ a: "x", b: " " })).toEqual([{ id: "a", value: "x" }])
  })
})

describe("markTouched", () => {
  const predefined = { a: "x", b: "y" }

  it("marks a changed predefined key and keeps the others untouched", () => {
    const prev = [
      { id: "a", value: "x" },
      { id: "b", value: "y" },
    ]
    const touched = markTouched(predefined, new Set(), prev, [
      { id: "a", value: "xz" },
      { id: "b", value: "y" },
    ])
    expect([...touched]).toEqual(["a"])
  })

  it("marks a removed predefined filter and keeps touched keys touched", () => {
    const touched = markTouched(predefined, new Set(["a"]), [{ id: "b", value: "y" }], [])
    expect([...touched].sort()).toEqual(["a", "b"])
  })

  it("ignores user filters and returns the same set when nothing changed", () => {
    const before = new Set<string>()
    const after = markTouched(predefined, before, [], [{ id: "c", value: "1" }])
    expect(after).toBe(before)
  })
})

describe("clearAllFilters and hasClearableFilters", () => {
  const predefined = { a: "x", b: "y" }

  it("keeps only untouched predefined filters", () => {
    expect(clearAllFilters(predefined, new Set(["b"]))).toEqual([{ id: "a", value: "x" }])
    expect(clearAllFilters(predefined, new Set())).toEqual([
      { id: "a", value: "x" },
      { id: "b", value: "y" },
    ])
  })

  it("is false for untouched predefined filters only", () => {
    const filters = [
      { id: "a", value: "x" },
      { id: "b", value: "y" },
    ]
    expect(hasClearableFilters(filters, "", predefined, new Set())).toBe(false)
    expect(hasClearableFilters([], "", predefined, new Set())).toBe(false)
  })

  it("is true for search, user filters and touched predefined filters", () => {
    expect(hasClearableFilters([], "q", predefined, new Set())).toBe(true)
    expect(hasClearableFilters([{ id: "c", value: "1" }], "", predefined, new Set())).toBe(true)
    expect(hasClearableFilters([{ id: "a", value: "x" }], "", predefined, new Set(["a"]))).toBe(
      true
    )
    expect(hasClearableFilters([{ id: "c", value: "" }], " ", predefined, new Set())).toBe(false)
  })
})
