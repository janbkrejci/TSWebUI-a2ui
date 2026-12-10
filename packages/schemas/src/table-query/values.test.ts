import { describe, expect, it } from "vitest"
import { isEmptyCellValue, parseBooleanCellValue, parseNumberCellValue } from "./values"

describe("isEmptyCellValue", () => {
  it.each<[unknown, boolean]>([
    [null, true],
    [undefined, true],
    ["", true],
    ["  ", true],
    [0, false],
    [false, false],
    ["0", false],
  ])("%j -> %s", (value, expected) => {
    expect(isEmptyCellValue(value)).toBe(expected)
  })
})

describe("parseNumberCellValue", () => {
  it.each<[unknown, number | null]>([
    [12, 12],
    [-1.5, -1.5],
    [Number.NaN, null],
    [Number.POSITIVE_INFINITY, null],
    ["1 234,5", 1234.5],
    ["1,234.5", 1234.5],
    ["1.234,5", 1234.5],
    ["1,5", 1.5],
    ["1,234", 1234],
    ["1.234", 1234],
    ["1.23", 1.23],
    ["1 234 567", 1234567],
    ["-3,25", -3.25],
    ["abc", null],
    ["", null],
    ["  ", null],
    [null, null],
    [true, null],
  ])("%j -> %j", (value, expected) => {
    expect(parseNumberCellValue(value)).toBe(expected)
  })
})

describe("parseBooleanCellValue", () => {
  it.each<[unknown, boolean]>([
    [true, true],
    [false, false],
    [1, true],
    [0, false],
    ["true", true],
    ["YES", true],
    ["y", true],
    ["on", true],
    ["ano", true],
    ["1", true],
    ["false", false],
    ["no", false],
    ["n", false],
    ["off", false],
    ["ne", false],
    ["0", false],
    ["", false],
    ["whatever", true],
    [null, false],
    [{}, true],
  ])("%j -> %s", (value, expected) => {
    expect(parseBooleanCellValue(value)).toBe(expected)
  })
})
