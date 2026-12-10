import { describe, expect, it } from "vitest"
import { compileAccessor, getCellValue } from "./accessor"

describe("getCellValue", () => {
  it.each<[unknown, string, unknown]>([
    [{ name: "A" }, "name", "A"],
    [{ customer: { name: "Nováková" } }, "customer.name", "Nováková"],
    [{ a: { b: { c: 3 } } }, "a.b.c", 3],
    [{ customer: null }, "customer.name", undefined],
    [{}, "customer.name", undefined],
    [{ customer: "text" }, "customer.name", undefined],
    [{ items: ["x", "y"] }, "items.1", "y"],
    [null, "name", undefined],
    ["row", "length", undefined],
    [{ "a.b": 1 }, "a.b", undefined],
  ])("%j[%s] -> %j", (row, key, expected) => {
    expect(getCellValue(row, key)).toBe(expected)
    expect(compileAccessor(key)(row)).toBe(expected)
  })
})
