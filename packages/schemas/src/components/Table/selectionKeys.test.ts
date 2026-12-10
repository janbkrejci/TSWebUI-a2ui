import { describe, expect, it } from "vitest"
import { readSelectionKeys } from "./selectionKeys"

describe("readSelectionKeys", () => {
  it("keeps strings and finite numbers once", () => {
    expect(readSelectionKeys(undefined)).toEqual({ keys: [], invalid: false })
    expect(readSelectionKeys(["a", 1, "a", 2])).toEqual({ keys: ["a", 1, 2], invalid: true })
    expect(readSelectionKeys(["a", 1])).toEqual({ keys: ["a", 1], invalid: false })
    expect(readSelectionKeys([null, {}, Number.NaN, true, "x"])).toEqual({
      keys: ["x"],
      invalid: true,
    })
    expect(readSelectionKeys("a")).toEqual({ keys: [], invalid: true })
  })
})
