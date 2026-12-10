import { describe, expect, it } from "vitest"
import {
  deleteAtPath,
  FORBIDDEN_SEGMENTS,
  formatPointer,
  getAtPath,
  isAncestorPath,
  MAX_ARRAY_INDEX,
  PointerError,
  parsePointer,
  resolvePath,
  setAtPath,
} from "./pointer"
import type { JsonObject, JsonValue } from "./types"

function fixture(): JsonObject {
  return { user: { name: "Alice", settings: { theme: "dark" } }, items: ["a", "b", "c"] }
}

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    for (const child of Object.values(value as object)) deepFreeze(child)
    Object.freeze(value)
  }
  return value
}

function catchError(fn: () => unknown): PointerError {
  try {
    fn()
  } catch (error) {
    if (error instanceof PointerError) return error
    throw error
  }
  throw new Error("expected a PointerError")
}

describe("parsePointer", () => {
  it.each<[string, string[]]>([
    ["", []],
    ["/", []],
    ["///", []],
    ["/a/b", ["a", "b"]],
    ["a/b", ["a", "b"]],
    ["/foo/", ["foo"]],
    ["//a///b//", ["a", "b"]],
    ["/a~1b/c~0d", ["a/b", "c~d"]],
    ["/m~00", ["m~0"]],
    ["/m~01", ["m~1"]],
    ["/m~10", ["m/0"]],
    ["/m~11", ["m/1"]],
    ["/a~01b", ["a~1b"]],
    ["/a~2", ["a~2"]],
    ["/a~", ["a~"]],
  ])("parses %j", (path, expected) => {
    expect(parsePointer(path)).toEqual(expected)
  })
})

describe("formatPointer", () => {
  it.each<[string[], string]>([
    [[], "/"],
    [["a/b", "c~d"], "/a~1b/c~0d"],
    [["a~1b"], "/a~01b"],
  ])("formats %j", (segments, expected) => {
    expect(formatPointer(segments)).toBe(expected)
  })

  it.each(["/", "/a", "/a/b/0", "/a~1b/c~0d", "/m~00", "/m~01", "/m~10", "/m~11"])(
    "round-trips %s",
    (path) => {
      expect(formatPointer(parsePointer(path))).toBe(path)
    }
  )
})

describe("getAtPath", () => {
  const data = fixture()

  it.each<[string, JsonValue]>([
    ["", data],
    ["/", data],
    ["/user/name", "Alice"],
    ["/user/settings/theme", "dark"],
    ["/user/settings", { theme: "dark" }],
    ["/items/0", "a"],
    ["/items/1", "b"],
    ["/user/", { name: "Alice", settings: { theme: "dark" } }],
    ["//user//name/", "Alice"],
  ])("reads %j", (path, expected) => {
    expect(getAtPath(data, path)).toEqual(expected)
  })

  it.each([
    "/user/age",
    "/unknown/path",
    "/items/99",
    "/items/3",
    "/items/-1",
    "/items/invalid",
    "/items/01",
    "/items/-",
    "/items/1/x",
    "/user/name/first",
  ])("reads %s as absent", (path) => {
    expect(getAtPath(data, path)).toBeUndefined()
  })

  it("treats /foo/ like /foo", () => {
    expect(getAtPath({ foo: 1 }, "/foo/")).toBe(getAtPath({ foo: 1 }, "/foo"))
  })

  it("reads undefined from an undefined root and through null", () => {
    expect(getAtPath(undefined, "/a")).toBeUndefined()
    expect(getAtPath({ a: null }, "/a")).toBeNull()
    expect(getAtPath({ a: null }, "/a/b")).toBeUndefined()
  })

  it.each(["/toString", "/valueOf", "/hasOwnProperty"])("reads inherited %s as absent", (path) => {
    expect(getAtPath({}, path)).toBeUndefined()
  })
})

describe("forbidden segments", () => {
  it("lists the prototype pollution segments", () => {
    expect(FORBIDDEN_SEGMENTS).toEqual(["__proto__", "constructor", "prototype"])
  })

  const operations: [string, (path: string) => unknown][] = [
    ["get", (path) => getAtPath(fixture(), path)],
    ["set", (path) => setAtPath(fixture(), path, true)],
    ["delete", (path) => deleteAtPath(fixture(), path)],
  ]
  const paths = [
    "/__proto__/polluted",
    "/constructor/prototype/polluted",
    "/user/prototype/polluted",
  ]

  it.each(operations.flatMap(([name, op]) => paths.map((path) => [name, path, op] as const)))(
    "%s %s throws",
    (_name, path, op) => {
      const error = catchError(() => op(path))
      expect(error.category).toBe("DataError")
      expect(error.message).toMatch(/Forbidden path segment/)
      expect(error.path).toBe(path)
      expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    }
  )
})

describe("setAtPath", () => {
  it.each<[JsonValue | undefined, string, JsonValue, JsonValue]>([
    [{ a: 1 }, "/a", 2, { a: 2 }],
    [{ a: 1 }, "/b", 2, { a: 1, b: 2 }],
    [{}, "/a/b/c", "x", { a: { b: { c: "x" } } }],
    [undefined, "/a", 1, { a: 1 }],
    [{}, "/list/0", "hello", { list: ["hello"] }],
    [{ list: ["hello"] }, "/list/1", "world", { list: ["hello", "world"] }],
    [{}, "/a/b/0/c", 1, { a: { b: [{ c: 1 }] } }],
    [{}, "/nestedList/0/0", 1, { nestedList: [[1]] }],
    [{}, "/detailed~1info", 1, { "detailed/info": 1 }],
    [{}, "/profile~0name", 1, { "profile~name": 1 }],
    [{}, "/a~0b~1c", 1, { "a~b/c": 1 }],
    [{}, "/a~01b", 1, { "a~1b": 1 }],
    [{}, "/m~00", 1, { "m~0": 1 }],
    [{}, "/m~11", 1, { "m/1": 1 }],
    [{}, "/m~01", 1, { "m~1": 1 }],
    [{}, "/m~10", 1, { "m/0": 1 }],
    [{ a: 1 }, "/", { b: 2 }, { b: 2 }],
    [{ a: 1 }, "", "root", "root"],
    [{}, "/foo/", 1, { foo: 1 }],
    [{}, "//a///b//", "val", { a: { b: "val" } }],
  ])("sets %j at %s", (initial, path, value, expected) => {
    expect(setAtPath(initial, path, value)).toEqual(expected)
  })

  it("creates own properties for inherited names", () => {
    const result = setAtPath(setAtPath({}, "/toString", 1), "/valueOf/nested", 2) as JsonObject
    expect(Object.hasOwn(result, "toString")).toBe(true)
    expect(result).toEqual({ toString: 1, valueOf: { nested: 2 } })
  })

  it("vivifies through null placeholders", () => {
    const initial = { user: null, counts: [null] }
    expect(setAtPath(initial, "/user/name", "Bob")).toEqual({
      user: { name: "Bob" },
      counts: [null],
    })
    expect(setAtPath(initial, "/counts/0/total", 3)).toEqual({ user: null, counts: [{ total: 3 }] })
  })

  it("pads sparse writes with null", () => {
    expect(setAtPath({}, "/data/lists/1/value", 42)).toEqual({
      data: { lists: [null, { value: 42 }] },
    })
    expect(setAtPath(["a"], "/5", "x")).toEqual(["a", null, null, null, null, "x"])
  })
})

describe("sparse writes", () => {
  it("pads an array with null and leaves no holes", () => {
    const result = setAtPath({ items: ["a"] }, "/items/5", "x") as JsonObject
    const items = result.items as JsonValue[]
    expect(items).toEqual(["a", null, null, null, null, "x"])
    for (let i = 0; i < items.length; i++) expect(i in items).toBe(true)
    const lists = (setAtPath({}, "/data/lists/1/value", 42) as { data: { lists: JsonValue[] } })
      .data.lists
    expect(0 in lists).toBe(true)
  })
})

describe("copy-on-write", () => {
  it("setAtPath never mutates the input and keeps sibling identity", () => {
    const input = deepFreeze(fixture())
    const snapshot = structuredClone(input)
    const result = setAtPath(input, "/user/settings/theme", "light") as JsonObject
    expect(input).toEqual(snapshot)
    expect(result).not.toBe(input)
    expect(result.user).not.toBe(input.user)
    expect(result.items).toBe(input.items)
    expect(getAtPath(result, "/user/settings/theme")).toBe("light")
  })

  it("setAtPath copies arrays on the changed branch", () => {
    const input = deepFreeze<{ items: JsonObject[] }>({ items: [{ a: 1 }, { b: 2 }] })
    const result = setAtPath(input, "/items/0/a", 5) as { items: JsonObject[] }
    expect(result.items).not.toBe(input.items)
    expect(result.items[1]).toBe(input.items[1])
    expect(input.items[0]).toEqual({ a: 1 })
  })

  it("deleteAtPath never mutates the input and keeps sibling identity", () => {
    const input = deepFreeze(fixture())
    const snapshot = structuredClone(input)
    const result = deleteAtPath(input, "/user/name") as JsonObject
    expect(input).toEqual(snapshot)
    expect(result).not.toBe(input)
    expect(result.user).not.toBe(input.user)
    expect(result.items).toBe(input.items)
    expect((result.user as JsonObject).settings).toBe((input.user as JsonObject).settings)
  })

  it("deleteAtPath copies arrays on the changed branch", () => {
    const input = deepFreeze<{ items: JsonObject[] }>({ items: [{ a: 1 }, { b: 2 }] })
    const result = deleteAtPath(input, "/items/0/a") as { items: JsonObject[] }
    expect(result).toEqual({ items: [{}, { b: 2 }] })
    expect(result.items).not.toBe(input.items)
    expect(result.items[1]).toBe(input.items[1])
  })
})

describe("setAtPath errors", () => {
  it.each<[JsonValue, string, RegExp]>([
    [{ user: { name: "Alice" } }, "/user/name/first", /Cannot set path/],
    [{ items: ["a"] }, "/items/0/foo", /Cannot set path/],
    [1, "/a", /Cannot set path/],
    [false, "/a", /Cannot set path/],
    [0, "/a", /Cannot set path/],
    ["", "/a", /Cannot set path/],
    [{ items: ["a"] }, "/items/foo", /non-numeric segment/],
    [{ items: ["a"] }, "/items/foo/bar", /non-numeric segment/],
    [{ items: ["a"] }, "/items/01", /non-numeric segment/],
    [{ items: ["a"] }, "/items/01/nested", /non-numeric segment/],
    [{ items: ["a"] }, "/items/-", /non-numeric segment/],
  ])("%j at %s throws %s", (initial, path, message) => {
    const error = catchError(() => setAtPath(initial, path, 1))
    expect(error).toBeInstanceOf(PointerError)
    expect(error.name).toBe("PointerError")
    expect(error.category).toBe("DataError")
    expect(error.message).toMatch(message)
    expect(error.path).toBe(path)
  })
})

describe(`excessive index (MAX_ARRAY_INDEX = ${MAX_ARRAY_INDEX})`, () => {
  it(`accepts index ${MAX_ARRAY_INDEX}`, () => {
    const result = setAtPath({ items: [] }, `/items/${MAX_ARRAY_INDEX}`, "last")
    expect(getAtPath(result, `/items/${MAX_ARRAY_INDEX}`)).toBe("last")
    expect((getAtPath(result, "/items") as JsonValue[]).length).toBe(MAX_ARRAY_INDEX + 1)
  })

  it.each([
    `/items/${MAX_ARRAY_INDEX + 1}`,
    "/items/999999999",
    `/items/${MAX_ARRAY_INDEX + 1}/name`,
    "/newArray/10000000",
    "/newArray/10000000/field",
  ])("rejects %s", (path) => {
    const error = catchError(() => setAtPath({ items: [] }, path, 1))
    expect(error.category).toBe("DataError")
    expect(error.message).toMatch(/exceeds maximum/)
    expect(error.path).toBe(path)
  })
})

describe("deleteAtPath", () => {
  it.each<[string, JsonValue | undefined]>([
    ["/user/name", { user: { settings: { theme: "dark" } }, items: ["a", "b", "c"] }],
    ["/user", { items: ["a", "b", "c"] }],
    ["/items/1", { user: { name: "Alice", settings: { theme: "dark" } }, items: ["a", null, "c"] }],
    ["/", undefined],
    ["", undefined],
  ])("deletes %s", (path, expected) => {
    expect(deleteAtPath(fixture(), path)).toEqual(expected)
  })

  it("keeps the array length", () => {
    const result = deleteAtPath(fixture(), "/items/1")
    expect((getAtPath(result, "/items") as JsonValue[]).length).toBe(3)
  })

  it.each([
    "/items/10",
    "/items/3",
    "/items/foo",
    "/items/01",
    "/items/0/x",
    "/user/name/x",
    "/user/missing",
    "/missing",
    "/missing/child",
    "/user/settings/missing/deep",
  ])("deleting %s is a no-op returning the same reference", (path) => {
    const input = fixture()
    expect(deleteAtPath(input, path)).toBe(input)
  })

  it("does not vivify absent deep paths", () => {
    const input = {}
    const result = deleteAtPath(input, "/nonexistent/child/path")
    expect(result).toBe(input)
    expect(result).toEqual({})
  })

  it("is a no-op on primitive and undefined roots", () => {
    expect(deleteAtPath(5, "/a")).toBe(5)
    expect(deleteAtPath(null, "/a")).toBeNull()
    expect(deleteAtPath(undefined, "/a")).toBeUndefined()
  })
})

describe("resolvePath", () => {
  it.each<[string, string | undefined, string]>([
    ["name", "/user", "/user/name"],
    ["address/city", "/user", "/user/address/city"],
    ["/list/0", "/user", "/list/0"],
    ["user/name", "/", "/user/name"],
    ["foo", undefined, "/foo"],
    ["foo", "/bar/", "/bar/foo"],
    ["", "/user", "/user"],
    ["", "/user/", "/user"],
    [".", "/user", "/user"],
    ["", "/", "/"],
    [".", "/", "/"],
    ["", undefined, "/"],
    ["firstName", "/users/0", "/users/0/firstName"],
    ["a~1b", "/x", "/x/a~1b"],
    ["a//b/", "/s", "/s/a/b"],
    ["//a//", "/s", "/a"],
    ["/a/", "/s", "/a"],
  ])("resolves %j in scope %j to %s", (path, scope, expected) => {
    expect(resolvePath(path, scope)).toBe(expected)
  })
})

describe("isAncestorPath", () => {
  it.each<[string, string, boolean]>([
    ["/", "/a", true],
    ["", "/a/b", true],
    ["/a", "/a/b", true],
    ["/a/", "/a/b", true],
    ["/a", "/a/b/c", true],
    ["/a", "/a", false],
    ["/a", "/ab", false],
    ["/ab", "/a", false],
    ["/a/b", "/a", false],
    ["/a~1b", "/a/b", false],
    ["/", "/", false],
    ["/a", "/b", false],
  ])("isAncestorPath(%j, %j) is %s", (ancestor, path, expected) => {
    expect(isAncestorPath(ancestor, path)).toBe(expected)
  })
})
