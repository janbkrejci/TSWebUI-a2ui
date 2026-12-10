import type { JsonValue } from "@tswebui/protocol/types"
import { describe, expect, it } from "vitest"
import { removeExcludedPaths } from "./collectData"

describe("removeExcludedPaths", () => {
  it("removes nested property keys, keeps siblings and does not mutate the source", () => {
    const source = { a: { secret: 1, keep: 2 }, b: 3 }
    expect(removeExcludedPaths(source, "/f", ["/f/a/secret", "/f/b"])).toEqual({ a: { keep: 2 } })
    expect(source).toEqual({ a: { secret: 1, keep: 2 }, b: 3 })
  })

  it("removes array indices from the highest down", () => {
    expect(
      removeExcludedPaths({ items: [0, 1, 2, 3] }, "/f", ["/f/items/0", "/f/items/2"])
    ).toEqual({ items: [1, 3] })
  })

  it("removes properties inside items before splicing indices", () => {
    const value: JsonValue = { items: [{ id: 0 }, { id: 1, secret: "x" }, { id: 2 }] }
    expect(removeExcludedPaths(value, "/f", ["/f/items/0", "/f/items/1/secret"])).toEqual({
      items: [{ id: 1 }, { id: 2 }],
    })
  })

  it("processes inner arrays before outer arrays", () => {
    const value = {
      rows: [
        [0, 1, 2],
        [3, 4],
      ],
    }
    expect(removeExcludedPaths(value, "/f", ["/f/rows/0", "/f/rows/0/1", "/f/rows/1/0"])).toEqual({
      rows: [[4]],
    })
  })

  it("ignores paths outside the root, missing paths and the root itself", () => {
    const value = { a: 1, list: [1] }
    expect(
      removeExcludedPaths(value, "/f", ["/g/a", "/f/missing/x", "/f", "/f/list/5", "/f/list/x"])
    ).toEqual(value)
    expect(removeExcludedPaths(undefined, "/f", ["/f/a"])).toBeUndefined()
  })

  it("works with the root as data path", () => {
    expect(removeExcludedPaths({ a: 1, b: 2 }, "/", ["/a"])).toEqual({ b: 2 })
  })
})
