import { PointerError } from "@tswebui/protocol/pointer"
import type { JsonValue } from "@tswebui/protocol/types"
import { describe, expect, it, vi } from "vitest"
import { DataModel } from "./dataModel"
import { sameJson } from "./json"

function fixture(): JsonValue {
  return { user: { name: "Alice", settings: { theme: "dark" } }, items: ["a", "b", "c"] }
}

function watch(model: DataModel, ...paths: string[]) {
  const spies = paths.map((path) => {
    const spy = vi.fn()
    model.subscribe(path, spy)
    return spy
  })
  return spies
}

describe("sameJson", () => {
  it("compares primitives", () => {
    expect(sameJson(1, 1)).toBe(true)
    expect(sameJson("a", "a")).toBe(true)
    expect(sameJson(1, "1")).toBe(false)
    expect(sameJson(true, false)).toBe(false)
    expect(sameJson(0, null)).toBe(false)
  })

  it("treats undefined as null", () => {
    expect(sameJson(undefined, null)).toBe(true)
    expect(sameJson(undefined, undefined)).toBe(true)
    expect(sameJson(undefined, 0)).toBe(false)
    expect(sameJson({}, null)).toBe(false)
  })

  it("ignores key order and undefined-valued keys", () => {
    expect(sameJson({ a: 1, b: 2 }, { b: 2, a: 1 })).toBe(true)
    const withUndefined = { a: 1, b: undefined } as unknown as JsonValue
    expect(sameJson(withUndefined, { a: 1 })).toBe(true)
    expect(sameJson({ a: 1 }, { a: 1, b: 2 })).toBe(false)
    expect(sameJson({ a: 1, c: 2 }, { a: 1, b: 2 })).toBe(false)
  })

  it("compares arrays element-wise", () => {
    expect(sameJson([1, 2], [1, 2])).toBe(true)
    expect(sameJson([1, 2], [2, 1])).toBe(false)
    expect(sameJson([1], [1, 2])).toBe(false)
    expect(sameJson([], {})).toBe(false)
    expect(sameJson({}, [])).toBe(false)
  })

  it("compares nested values", () => {
    expect(sameJson({ a: [{ b: { c: 1 } }] }, { a: [{ b: { c: 1 } }] })).toBe(true)
    expect(sameJson({ a: [{ b: { c: 1 } }] }, { a: [{ b: { c: 2 } }] })).toBe(false)
  })
})

describe("DataModel", () => {
  it("defaults to an empty object and returns the initial value", () => {
    expect(new DataModel().get()).toEqual({})
    const initial = fixture()
    const model = new DataModel(initial)
    expect(model.get()).toBe(initial)
    expect(model.get("/user/name")).toBe("Alice")
    expect(model.get("/missing")).toBeUndefined()
  })

  it("notifies the exact path", () => {
    const model = new DataModel(fixture())
    const [name] = watch(model, "/user/name")
    model.set("/user/name", "Bob")
    expect(name).toHaveBeenCalledTimes(1)
    expect(model.get("/user/name")).toBe("Bob")
  })

  it("notifies ancestors", () => {
    const model = new DataModel(fixture())
    const [user, root] = watch(model, "/user", "/")
    model.set("/user/name", "Bob")
    expect(user).toHaveBeenCalledTimes(1)
    expect(root).toHaveBeenCalledTimes(1)
  })

  it("notifies descendants whose value changed", () => {
    const model = new DataModel(fixture())
    const [theme] = watch(model, "/user/settings/theme")
    model.set("/user/settings", { theme: "light" })
    expect(theme).toHaveBeenCalledTimes(1)
  })

  it("does not notify unrelated paths", () => {
    const model = new DataModel({ a: 1, b: 2 })
    const [b] = watch(model, "/b")
    model.set("/a", 99)
    expect(b).not.toHaveBeenCalled()
  })

  it("does not notify prefix siblings", () => {
    const model = new DataModel({ a: 1, ab: 2, foo: 1, foobar: 2 })
    const [a, ab, foo, foobar] = watch(model, "/a", "/ab", "/foo", "/foobar")
    model.set("/a", 10)
    model.set("/foo", 10)
    expect(a).toHaveBeenCalledTimes(1)
    expect(foo).toHaveBeenCalledTimes(1)
    expect(ab).not.toHaveBeenCalled()
    expect(foobar).not.toHaveBeenCalled()
  })

  it("does not notify on a same-value write and keeps the root reference", () => {
    const model = new DataModel({ k: "v", o: { x: 1 } })
    const before = model.get()
    const [k, o, root] = watch(model, "/k", "/o", "/")
    model.set("/k", "v")
    model.set("/o", { x: 1 })
    model.set("/", { o: { x: 1 }, k: "v" })
    expect(k).not.toHaveBeenCalled()
    expect(o).not.toHaveBeenCalled()
    expect(root).not.toHaveBeenCalled()
    expect(model.get()).toBe(before)
  })

  it("does not notify descendants whose value did not change", () => {
    const model = new DataModel({ a: { b: 1 } })
    const [a, b, c] = watch(model, "/a", "/a/b", "/a/c")
    model.set("/a", { b: 1, c: 2 })
    expect(a).toHaveBeenCalledTimes(1)
    expect(c).toHaveBeenCalledTimes(1)
    expect(b).not.toHaveBeenCalled()

    const empty = new DataModel()
    const [absent] = watch(empty, "/a/b")
    empty.set("/a", { c: 1 })
    expect(absent).not.toHaveBeenCalled()
  })

  it("notifies changed and removed descendants on root replacement", () => {
    const model = new DataModel({ user: { name: "Alice" }, stale: "present", same: 1 })
    const [name, stale, same] = watch(model, "/user/name", "/stale", "/same")
    model.set("/", { user: { name: "Bob" }, same: 1 })
    expect(name).toHaveBeenCalledTimes(1)
    expect(stale).toHaveBeenCalledTimes(1)
    expect(same).not.toHaveBeenCalled()
    expect(model.get("/stale")).toBeUndefined()
  })

  it("notifies parent, deleted path and descendants on delete", () => {
    const model = new DataModel({ user: { settings: { theme: "dark" } }, other: 1 })
    const [user, settings, theme, other] = watch(
      model,
      "/user",
      "/user/settings",
      "/user/settings/theme",
      "/other"
    )
    model.delete("/user/settings")
    expect(user).toHaveBeenCalledTimes(1)
    expect(settings).toHaveBeenCalledTimes(1)
    expect(theme).toHaveBeenCalledTimes(1)
    expect(other).not.toHaveBeenCalled()
    expect(model.get()).toEqual({ user: {}, other: 1 })
  })

  it("treats deleting a missing path as a no-op", () => {
    const model = new DataModel()
    const before = model.get()
    const [root, x] = watch(model, "/", "/x")
    model.delete("/x/y/z")
    expect(root).not.toHaveBeenCalled()
    expect(x).not.toHaveBeenCalled()
    expect(model.get()).toBe(before)
    expect(model.get()).toEqual({})
  })

  it("sets a deleted array item to null and keeps the length", () => {
    const model = new DataModel({ items: ["a", "b", "c"] })
    const [items, item, other] = watch(model, "/items", "/items/1", "/items/0")
    model.delete("/items/1")
    expect(model.get("/items")).toEqual(["a", null, "c"])
    expect(items).toHaveBeenCalledTimes(1)
    expect(item).toHaveBeenCalledTimes(1)
    expect(other).not.toHaveBeenCalled()
  })

  it("resets the model to {} when the root is deleted", () => {
    const model = new DataModel({ a: 1 })
    const [root, a] = watch(model, "/", "/a")
    model.delete("/")
    expect(model.get()).toEqual({})
    expect(root).toHaveBeenCalledTimes(1)
    expect(a).toHaveBeenCalledTimes(1)
    model.delete("")
    expect(root).toHaveBeenCalledTimes(1)
  })

  it("counts null versus absent as a change", () => {
    const model = new DataModel()
    const [n] = watch(model, "/n")
    model.set("/n", null)
    expect(n).toHaveBeenCalledTimes(1)
    expect(model.get("/n")).toBeNull()
    model.delete("/n")
    expect(n).toHaveBeenCalledTimes(2)
    expect(model.get("/n")).toBeUndefined()
  })

  it("stops notifying after unsubscribe; unsubscribe is idempotent", () => {
    const model = new DataModel()
    const spy = vi.fn()
    const off = model.subscribe("/a", spy)
    off()
    off()
    model.set("/a", 1)
    expect(spy).not.toHaveBeenCalled()
  })

  it("fires a listener subscribed twice twice", () => {
    const model = new DataModel()
    const spy = vi.fn()
    model.subscribe("/a", spy)
    model.subscribe("/a", spy)
    model.set("/a", 1)
    expect(spy).toHaveBeenCalledTimes(2)
  })

  it("tolerates unsubscribing during dispatch", () => {
    const model = new DataModel()
    const second = vi.fn()
    let offSecond = () => {}
    const first = vi.fn(() => offSecond())
    const offFirst = model.subscribe("/a", () => {
      first()
      offFirst()
    })
    offSecond = model.subscribe("/a", second)
    const third = vi.fn()
    model.subscribe("/a", third)
    model.set("/a", 1)
    expect(first).toHaveBeenCalledTimes(1)
    expect(second).not.toHaveBeenCalled()
    expect(third).toHaveBeenCalledTimes(1)
    model.set("/a", 2)
    expect(first).toHaveBeenCalledTimes(1)
    expect(third).toHaveBeenCalledTimes(2)
  })

  it("leaves the model untouched when a write throws", () => {
    const model = new DataModel({ p: 1 })
    const before = model.get()
    const [root] = watch(model, "/")
    expect(() => model.set("/p/x", 2)).toThrow(PointerError)
    try {
      model.set("/p/x", 2)
    } catch (error) {
      expect((error as PointerError).category).toBe("DataError")
    }
    expect(model.get()).toBe(before)
    expect(root).not.toHaveBeenCalled()
  })

  it("rejects forbidden segments in get, set, delete and subscribe", () => {
    const model = new DataModel()
    expect(() => model.subscribe("/__proto__", () => {})).toThrow(PointerError)
    expect(() => model.get("/constructor")).toThrow(PointerError)
    expect(() => model.set("/a/prototype", 1)).toThrow(PointerError)
    expect(() => model.delete("/__proto__/x")).toThrow(PointerError)
  })

  it("runs every listener when one throws and rethrows the error", () => {
    const model = new DataModel()
    const boom = new Error("boom")
    model.subscribe("/a", () => {
      throw boom
    })
    const other = vi.fn()
    model.subscribe("/a", other)
    expect(() => model.set("/a", 1)).toThrow(boom)
    expect(other).toHaveBeenCalledTimes(1)
    expect(model.get("/a")).toBe(1)
  })

  it("aggregates several listener errors", () => {
    const model = new DataModel()
    model.subscribe("/a", () => {
      throw new Error("one")
    })
    model.subscribe("/a", () => {
      throw new Error("two")
    })
    let caught: unknown
    try {
      model.set("/a", 1)
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(AggregateError)
    expect((caught as AggregateError).errors).toHaveLength(2)
  })

  it("normalizes paths on read, write and subscribe", () => {
    const model = new DataModel()
    const [foo, ab] = watch(model, "/foo", "//a///b//")
    model.set("/foo/", 1)
    model.set("a/b", "val")
    expect(foo).toHaveBeenCalledTimes(1)
    expect(ab).toHaveBeenCalledTimes(1)
    expect(model.get("//a///b//")).toBe("val")
    expect(model.get("///")).toEqual({ foo: 1, a: { b: "val" } })
  })
})
