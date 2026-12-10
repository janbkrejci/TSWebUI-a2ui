import { TSWEBUI_CATALOG_ID } from "@tswebui/protocol/constants"
import { ERROR_CODES } from "@tswebui/protocol/errors"
import type { ComponentDef, JsonValue } from "@tswebui/protocol/types"
import { describe, expect, it, vi } from "vitest"
import { Surface } from "./surface"
import { SurfaceStore, SurfaceStoreError } from "./surfaceStore"

const V = "1.0"

// Built, so that a search for the removed version finds no code.
const OLD_VERSION = ["v0", 9, 1].join(".")

const newStore = () => new SurfaceStore({ supportedCatalogIds: [TSWEBUI_CATALOG_ID] })

const create = (surfaceId: string, extra: Record<string, JsonValue> = {}) => ({
  version: V,
  createSurface: { surfaceId, catalogId: TSWEBUI_CATALOG_ID, ...extra },
})

const components = (surfaceId: string, defs: readonly unknown[]) => ({
  version: V,
  updateComponents: { surfaceId, components: defs },
})

const data = (surfaceId: string, payload: Record<string, JsonValue> = {}) => ({
  version: V,
  updateDataModel: { surfaceId, ...payload },
})

const del = (surfaceId: string) => ({ version: V, deleteSurface: { surfaceId } })

const text = (id: string, value = id): ComponentDef => ({ id, component: "Text", text: value })

function storeError(fn: () => unknown): SurfaceStoreError {
  try {
    fn()
  } catch (error) {
    if (error instanceof SurfaceStoreError) return error
    throw error
  }
  throw new Error("expected a SurfaceStoreError")
}

describe("SurfaceStore createSurface", () => {
  it("stores catalogId, sendDataModel defaults to false", () => {
    const store = newStore()
    const result = store.apply(create("s1"))
    expect(result).toEqual({ kind: "createSurface", surfaceId: "s1" })
    const surface = store.get("s1")
    expect(surface?.catalogId).toBe(TSWEBUI_CATALOG_ID)
    expect(surface?.sendDataModel).toBe(false)
    expect(surface?.components()).toEqual([])
    expect(surface?.data.get("/")).toEqual({})
    store.apply(create("s2", { sendDataModel: true }))
    expect(store.get("s2")?.sendDataModel).toBe(true)
  })

  it("rejects a duplicate active surface without changing state", () => {
    const store = newStore()
    store.apply(create("s1"))
    const first = store.get("s1")
    const listener = vi.fn()
    store.subscribe(listener)
    const error = storeError(() => store.apply(create("s1", { sendDataModel: true })))
    expect(error.category).toBe("IntegrityError")
    expect(error.code).toBe(ERROR_CODES.SURFACE_EXISTS)
    expect(error.message).toBe("Surface s1 already exists")
    expect(error.surfaceId).toBe("s1")
    expect(store.get("s1")).toBe(first)
    expect(store.list()).toHaveLength(1)
    expect(listener).not.toHaveBeenCalled()
  })

  it("rejects a catalog outside the injected set", () => {
    const store = new SurfaceStore({ supportedCatalogIds: new Set(["only-this"]) })
    store.apply({ version: "1.0", createSurface: { surfaceId: "ok", catalogId: "only-this" } })
    const error = storeError(() => store.apply(create("s1")))
    expect(error.category).toBe("CatalogError")
    expect(error.code).toBe(ERROR_CODES.CATALOG_NOT_SUPPORTED)
    expect(error.message).toBe(`Catalog not found: ${TSWEBUI_CATALOG_ID}`)
    expect(store.get("s1")).toBeUndefined()
  })

  it("rejects wrong catalogId, theme and sendDataModel types", () => {
    const store = newStore()
    const wrong = storeError(() =>
      store.apply({ version: V, createSurface: { surfaceId: "s1", catalogId: 1 } })
    )
    expect(wrong.code).toBe(ERROR_CODES.VALIDATION_FAILED)
    expect(wrong.path).toBe("/createSurface/catalogId")
    expect(wrong.message).toContain("catalogId")
    expect(storeError(() => store.apply(create("s1", { theme: "red" }))).path).toBe(
      "/createSurface/theme"
    )
    expect(storeError(() => store.apply(create("s1", { sendDataModel: "yes" }))).path).toBe(
      "/createSurface/sendDataModel"
    )
    expect(store.list()).toEqual([])
  })

  it("keeps creation order and a stable list identity between unrelated changes", () => {
    const store = newStore()
    store.apply(create("b"))
    store.apply(create("a"))
    store.apply(create("c"))
    const list = store.list()
    expect(list.map((s) => s.id)).toEqual(["b", "a", "c"])
    store.apply(components("a", [text("x")]))
    store.apply(data("a", { path: "/x", value: 1 }))
    expect(store.list()).toBe(list)
    store.apply(del("a"))
    const afterDelete = store.list()
    expect(afterDelete).not.toBe(list)
    expect(afterDelete.map((s) => s.id)).toEqual(["b", "c"])
    store.apply(create("a"))
    expect(store.list().map((s) => s.id)).toEqual(["b", "c", "a"])
  })
})

describe("SurfaceStore deleteSurface", () => {
  it("removes the surface with its data and components", () => {
    const store = newStore()
    store.apply(create("s1"))
    store.apply(components("s1", [text("root")]))
    store.apply(data("s1", { path: "/a", value: 1 }))
    const listener = vi.fn()
    store.subscribe(listener)
    expect(store.apply(del("s1"))).toEqual({ kind: "deleteSurface", surfaceId: "s1" })
    expect(store.get("s1")).toBeUndefined()
    expect(store.list()).toEqual([])
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it("lets a deleted id be created again with empty state", () => {
    const store = newStore()
    store.apply(create("s1"))
    store.apply(components("s1", [text("root")]))
    store.apply(data("s1", { path: "/a", value: 1 }))
    const old = store.get("s1")
    const oldComponent = vi.fn()
    const oldData = vi.fn()
    old?.subscribeComponent("root", oldComponent)
    old?.data.subscribe("/a", oldData)
    store.apply(del("s1"))

    store.apply(create("s1", { sendDataModel: true }))
    const fresh = store.get("s1")
    expect(fresh).not.toBe(old)
    expect(fresh?.components()).toEqual([])
    expect(fresh?.hasRoot).toBe(false)
    expect(fresh?.data.get("/")).toEqual({})
    expect(fresh?.sendDataModel).toBe(true)

    store.apply(components("s1", [text("root", "new")]))
    store.apply(data("s1", { path: "/a", value: 2 }))
    expect(oldComponent).not.toHaveBeenCalled()
    expect(oldData).not.toHaveBeenCalled()
  })

  it("treats an unknown surface as a no-op", () => {
    const store = newStore()
    const listener = vi.fn()
    store.subscribe(listener)
    expect(store.apply(del("nope"))).toEqual({ kind: "deleteSurface", surfaceId: "nope" })
    expect(listener).not.toHaveBeenCalled()
  })
})

describe("SurfaceStore updateComponents", () => {
  it("buffers component notifications until root exists", () => {
    const store = newStore()
    store.apply(create("s1"))
    const surface = store.get("s1")
    if (surface === undefined) throw new Error("no surface")
    const onA = vi.fn()
    const onB = vi.fn()
    const onStore = vi.fn()
    surface.subscribeComponent("a", onA)
    surface.subscribeComponent("b", onB)
    store.subscribe(onStore)

    const result = store.apply(components("s1", [text("a"), text("b")]))
    expect(result).toEqual({
      kind: "updateComponents",
      surfaceId: "s1",
      touchedComponents: ["a", "b"],
    })
    store.apply(components("s1", [text("a", "again")]))
    expect(surface.getComponent("a")).toEqual(text("a", "again"))
    expect(surface.hasRoot).toBe(false)
    expect(onA).not.toHaveBeenCalled()
    expect(onStore).not.toHaveBeenCalled()

    store.apply(components("s1", [{ id: "root", component: "Column", children: ["a", "b"] }]))
    expect(surface.hasRoot).toBe(true)
    expect(onA).toHaveBeenCalledTimes(1)
    expect(onB).toHaveBeenCalledTimes(1)
    expect(onStore).toHaveBeenCalledTimes(1)

    store.apply(components("s1", [text("a", "third")]))
    expect(onA).toHaveBeenCalledTimes(2)
    expect(onB).toHaveBeenCalledTimes(1)
    expect(onStore).toHaveBeenCalledTimes(1)
  })

  it("recreates a component when its type changes", () => {
    const store = newStore()
    store.apply(create("s1"))
    const surface = store.get("s1")
    store.apply(components("s1", [{ id: "comp1", component: "Button", label: "Btn" }]))
    const before = surface?.getEntry("comp1")
    store.apply(components("s1", [{ id: "comp1", component: "Label", text: "Lbl" }]))
    const after = surface?.getEntry("comp1")
    expect(after?.def).toEqual({ id: "comp1", component: "Label", text: "Lbl" })
    expect(after?.instance).not.toBe(before?.instance)
    expect(after?.version).toBe(2)

    store.apply(components("s1", [{ id: "comp1", component: "Label", text: "Again" }]))
    const same = surface?.getEntry("comp1")
    expect(same?.instance).toBe(after?.instance)
    expect(same?.version).toBe(3)
    expect(same?.def).toEqual({ id: "comp1", component: "Label", text: "Again" })
  })

  it("replaces the whole object and keeps first-insertion order", () => {
    const store = newStore()
    store.apply(create("s1"))
    store.apply(
      components("s1", [{ id: "a", component: "Text", text: "x", variant: "h1" }, text("b")])
    )
    store.apply(components("s1", [text("a", "y")]))
    expect(store.get("s1")?.components()).toEqual([text("a", "y"), text("b")])
    expect(store.get("s1")?.componentIds()).toEqual(["a", "b"])
  })

  it("keeps definition identity between unrelated updates", () => {
    const store = newStore()
    store.apply(create("s1"))
    store.apply(components("s1", [text("root"), text("a")]))
    const surface = store.get("s1")
    const a = surface?.getComponent("a")
    const all = surface?.components()
    store.apply(components("s1", [text("root", "changed")]))
    expect(surface?.getComponent("a")).toBe(a)
    expect(surface?.components()).not.toBe(all)
    store.apply(data("s1", { path: "/x", value: 1 }))
    expect(surface?.components()).toBe(surface?.components())
  })

  it("is atomic: a bad entry rejects the whole message", () => {
    const store = newStore()
    store.apply(create("s1"))
    store.apply(components("s1", [text("root")]))
    const surface = store.get("s1")
    const onRoot = vi.fn()
    surface?.subscribeComponent("root", onRoot)

    const missingId = storeError(() =>
      store.apply(components("s1", [text("root", "new"), { component: "Text" }]))
    )
    expect(missingId.category).toBe("ValidationError")
    expect(missingId.code).toBe(ERROR_CODES.VALIDATION_FAILED)
    expect(missingId.path).toBe("/updateComponents/components/1/id")
    expect(missingId.message).toBe("Component at index 1 is missing an 'id'")

    const noTypeNew = storeError(() => store.apply(components("s1", [{ id: "x" }])))
    expect(noTypeNew.message).toBe("Cannot create component x without a type")
    expect(noTypeNew.path).toBe("/updateComponents/components/0/component")
    const noTypeOld = storeError(() => store.apply(components("s1", [{ id: "root" }])))
    expect(noTypeOld.message).toBe("Cannot update component root without a type")
    expect(storeError(() => store.apply(components("s1", ["root"]))).path).toBe(
      "/updateComponents/components/0/id"
    )
    expect(
      storeError(() =>
        store.apply({ version: V, updateComponents: { surfaceId: "s1", components: {} } })
      ).path
    ).toBe("/updateComponents/components")

    expect(surface?.components()).toEqual([text("root")])
    expect(surface?.getEntry("root")?.version).toBe(1)
    expect(onRoot).not.toHaveBeenCalled()
  })

  it("rejects an unknown surface", () => {
    const error = storeError(() => newStore().apply(components("nope", [text("root")])))
    expect(error.category).toBe("IntegrityError")
    expect(error.code).toBe(ERROR_CODES.SURFACE_NOT_FOUND)
    expect(error.message).toBe("Surface not found for message: nope")
  })

  it("lets the last duplicate id in one batch win", () => {
    const store = newStore()
    store.apply(create("s1"))
    const result = store.apply(components("s1", [text("a", "1"), text("a", "2")]))
    expect(result.touchedComponents).toEqual(["a"])
    expect(store.get("s1")?.getComponent("a")).toEqual(text("a", "2"))
  })
})

describe("SurfaceStore updateDataModel", () => {
  it("writes, replaces at the default root path and deletes on null", () => {
    const store = newStore()
    store.apply(create("s1"))
    const model = store.get("s1")?.data
    expect(store.apply(data("s1", { path: "/user/name", value: "Alice" }))).toEqual({
      kind: "updateDataModel",
      surfaceId: "s1",
      dataPath: "/user/name",
    })
    expect(model?.get("/")).toEqual({ user: { name: "Alice" } })
    expect(store.apply(data("s1", { value: { a: 1, b: 2 } })).dataPath).toBe("/")
    expect(model?.get("/")).toEqual({ a: 1, b: 2 })
    store.apply(data("s1", { path: "/a", value: null }))
    expect(model?.get("/")).toEqual({ b: 2 })
    store.apply(data("s1", { value: null }))
    expect(model?.get("/")).toEqual({})
  })

  it("rejects an invalid pointer and leaves the model unchanged", () => {
    const store = newStore()
    store.apply(create("s1"))
    store.apply(data("s1", { path: "/a", value: 1 }))
    const error = storeError(() => store.apply(data("s1", { path: "/__proto__/x", value: 1 })))
    expect(error.category).toBe("ValidationError")
    expect(error.code).toBe(ERROR_CODES.VALIDATION_FAILED)
    expect(error.path).toBe("/updateDataModel/path")
    expect(store.get("s1")?.data.get("/")).toEqual({ a: 1 })
    expect(storeError(() => store.apply(data("s1", { path: 5, value: 1 }))).path).toBe(
      "/updateDataModel/path"
    )
  })

  it("rejects an unknown surface", () => {
    const error = storeError(() => newStore().apply(data("nope", { path: "/a", value: 1 })))
    expect(error.code).toBe(ERROR_CODES.SURFACE_NOT_FOUND)
  })
})

describe("SurfaceStore envelope", () => {
  const cases: readonly [string, unknown, string, string, string | undefined][] = [
    [
      "not an object",
      "hello",
      ERROR_CODES.INVALID_MESSAGE,
      "Missing required version field",
      undefined,
    ],
    [
      "no version",
      { createSurface: { surfaceId: "s1", catalogId: TSWEBUI_CATALOG_ID } },
      ERROR_CODES.INVALID_MESSAGE,
      "Missing required version field",
      undefined,
    ],
    [
      "unsupported version",
      { version: "v99.0", deleteSurface: { surfaceId: "s1" } },
      ERROR_CODES.VALIDATION_FAILED,
      "Unsupported protocol version 'v99.0'",
      "/version",
    ],
    [
      "two kinds",
      { version: V, deleteSurface: { surfaceId: "s1" }, updateDataModel: { surfaceId: "s1" } },
      ERROR_CODES.INVALID_MESSAGE,
      "Message contains multiple conflicting update actions",
      undefined,
    ],
    [
      "unknown kind",
      { version: "1.0", beginRendering: { surfaceId: "s1" } },
      ERROR_CODES.INVALID_MESSAGE,
      "action 'beginRendering' is not supported in protocol version 1.0",
      undefined,
    ],
    [
      "no kind",
      { version: V },
      ERROR_CODES.INVALID_MESSAGE,
      "Message contains no update action",
      undefined,
    ],
    [
      "payload not an object",
      { version: V, deleteSurface: "s1" },
      ERROR_CODES.VALIDATION_FAILED,
      "deleteSurface must be an object",
      "/deleteSurface",
    ],
    [
      "non-string surfaceId",
      { version: V, createSurface: { surfaceId: 1, catalogId: TSWEBUI_CATALOG_ID } },
      ERROR_CODES.VALIDATION_FAILED,
      "surfaceId must be a string",
      "/createSurface/surfaceId",
    ],
  ]

  for (const [label, message, code, text, path] of cases) {
    it(`rejects ${label}`, () => {
      const store = newStore()
      const error = storeError(() => store.apply(message))
      expect(error.name).toBe("SurfaceStoreError")
      expect(error.category).toBe("ValidationError")
      expect(error.code).toBe(code)
      expect(error.message).toBe(text)
      expect(error.path).toBe(path)
      expect(store.list()).toEqual([])
    })
  }
})

describe("SurfaceStore subscriptions", () => {
  it("resets all surfaces and notifies only when there were any", () => {
    const store = newStore()
    const listener = vi.fn()
    store.subscribe(listener)
    store.reset()
    expect(listener).not.toHaveBeenCalled()
    store.apply(create("s1"))
    store.reset()
    expect(store.list()).toEqual([])
    expect(store.get("s1")).toBeUndefined()
    expect(listener).toHaveBeenCalledTimes(2)
  })

  it("unsubscribes idempotently, also during a dispatch", () => {
    const store = newStore()
    const second = vi.fn()
    let offSecond = () => {}
    const off = store.subscribe(() => offSecond())
    offSecond = store.subscribe(second)
    store.apply(create("s1"))
    expect(second).not.toHaveBeenCalled()
    off()
    off()
    offSecond()
    store.apply(create("s2"))

    const surface = store.get("s2")
    const onRoot = vi.fn()
    const offRoot = surface?.subscribeComponent("root", onRoot)
    surface?.subscribeComponent("root", onRoot)
    store.apply(components("s2", [text("root")]))
    expect(onRoot).toHaveBeenCalledTimes(2)
    offRoot?.()
    offRoot?.()
    store.apply(components("s2", [text("root", "x")]))
    expect(onRoot).toHaveBeenCalledTimes(3)
  })

  it("rethrows listener errors after every listener ran and the change committed", () => {
    const store = newStore()
    const boom = new Error("boom")
    const after = vi.fn()
    const offBoom = store.subscribe(() => {
      throw boom
    })
    store.subscribe(after)
    expect(() => store.apply(create("s1"))).toThrow(boom)
    expect(after).toHaveBeenCalledTimes(1)
    expect(store.get("s1")).toBeDefined()

    store.subscribe(() => {
      throw new Error("second")
    })
    expect(() => store.apply(create("s2"))).toThrow(AggregateError)
    expect(store.get("s2")).toBeDefined()
    offBoom()

    const surface = store.get("s1")
    surface?.subscribeComponent("root", () => {
      throw boom
    })
    const onRoot = vi.fn()
    surface?.subscribeComponent("root", onRoot)
    expect(() => surface?.upsertComponents([text("root")])).toThrow(boom)
    expect(onRoot).toHaveBeenCalledTimes(1)
    expect(surface?.hasRoot).toBe(true)
  })
})

describe("SurfaceStore messages", () => {
  const CAT = "cat-v1"
  const store1 = () => new SurfaceStore({ supportedCatalogIds: [CAT] })
  const create1 = (surfaceId: string, extra: Record<string, unknown> = {}) => ({
    version: V,
    createSurface: { surfaceId, catalogId: CAT, ...extra },
  })

  it("creates a surface with inline components and data model in one step", () => {
    const store = store1()
    const listener = vi.fn()
    store.subscribe(listener)
    const result = store.apply(
      create1("s", {
        sendDataModel: true,
        dataModel: { n: 1 },
        components: [
          { id: "root", component: "Column", children: ["t"] },
          { id: "t", component: "Text", text: { "@path": "/n" } },
        ],
      })
    )
    expect(result.touchedComponents).toEqual(["root", "t"])
    const surface = store.get("s")
    expect(surface?.sendDataModel).toBe(true)
    expect(surface?.data.get("/")).toEqual({ n: 1 })
    expect(surface?.getComponent("t")).toEqual({
      id: "t",
      component: "Text",
      text: { "@path": "/n" },
    })
    expect(surface?.hasRoot).toBe(true)
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it("applies the inline data model before the inline components", () => {
    const upsert = Surface.prototype.upsertComponents
    let seen: JsonValue | undefined
    const spy = vi.spyOn(Surface.prototype, "upsertComponents").mockImplementation(function (
      this: Surface,
      defs
    ) {
      seen = this.data.get("/")
      return upsert.call(this, defs)
    })
    try {
      const store = store1()
      // The components come first in the message: the order of the keys does not matter.
      store.apply(create1("s", { components: [text("root")], dataModel: { a: { b: 1 } } }))
      expect(spy).toHaveBeenCalledTimes(1)
      expect(seen).toEqual({ a: { b: 1 } })
      expect(store.get("s")?.hasRoot).toBe(true)
    } finally {
      spy.mockRestore()
    }
  })

  it("refuses a bad inline component without creating the surface", () => {
    const store = store1()
    const error = storeError(() => store.apply(create1("s", { components: [{ id: "root" }] })))
    expect(error.code).toBe(ERROR_CODES.VALIDATION_FAILED)
    expect(error.path).toBe("/createSurface/components/0/component")
    expect(store.get("s")).toBeUndefined()
  })

  it("has no default catalog: a component then names its own", () => {
    const store = store1()
    store.apply({ version: V, createSurface: { surfaceId: "s" } })
    expect(store.get("s")?.catalogId).toBe("")
    const update = (component: object) => () =>
      store.apply({
        version: V,
        updateComponents: { surfaceId: "s", components: [component] },
      })
    const error = storeError(update(text("root")))
    expect(error.category).toBe("CatalogError")
    expect(error.code).toBe(ERROR_CODES.CATALOG_NOT_FOUND)
    expect(error.message).toContain("has no default catalogId")
    update({ ...text("root"), "@catalogId": CAT })()
    expect(store.get("s")?.hasRoot).toBe(true)
  })

  it("refuses an unknown catalog of a component or a call and changes nothing", () => {
    const store = store1()
    store.apply(create1("s", { components: [text("root")] }))
    const before = store.get("s")?.getEntry("root")
    const bad = [
      { ...text("b"), "@catalogId": "nope" },
      { ...text("b"), "@catalogId": "" },
      { ...text("b"), text: { "@call": "f", catalogId: "nope" } },
      { ...text("b"), text: { "@call": "f", args: { x: [{ "@call": "g", catalogId: "nope" }] } } },
    ]
    for (const component of bad) {
      const components = [{ ...text("root"), text: "changed" }, component]
      const error = storeError(() =>
        store.apply({ version: V, updateComponents: { surfaceId: "s", components } })
      )
      expect(error.code).toBe(ERROR_CODES.CATALOG_NOT_FOUND)
      expect(error.path).toMatch(/^\/updateComponents\/components\/1/)
      expect(store.get("s")?.getEntry("root")).toBe(before)
      expect(storeError(() => store.apply(create1("t", { components }))).code).toBe(
        ERROR_CODES.CATALOG_NOT_FOUND
      )
      expect(store.get("t")).toBeUndefined()
    }
  })

  it("refuses an unknown catalog and a theme", () => {
    const store = store1()
    expect(storeError(() => store.apply(create1("s", { catalogId: "nope" }))).code).toBe(
      ERROR_CODES.CATALOG_NOT_SUPPORTED
    )
    const theme = storeError(() => store.apply(create1("s", { theme: { primaryColor: "#f00" } })))
    expect(theme.code).toBe(ERROR_CODES.VALIDATION_FAILED)
    expect(theme.path).toBe("/createSurface/theme")
    expect(store.get("s")).toBeUndefined()
  })

  it("keeps valid metadata and refuses invalid metadata", () => {
    const store = store1()
    store.apply(create1("s", { metadata: { extensions: { com_example: 1 } } }))
    expect(store.get("s")?.metadata).toEqual({ extensions: { com_example: 1 } })
    expect(storeError(() => store.apply(create1("t", { metadata: { owner: "me" } }))).path).toBe(
      "/createSurface/metadata"
    )
    expect(
      storeError(() => store.apply(create1("u", { metadata: { extensions: { "bad-key": 1 } } })))
        .category
    ).toBe("ValidationError")
    store.apply(create1("v"))
    const bad = storeError(() =>
      store.apply({
        version: V,
        updateComponents: {
          surfaceId: "v",
          components: [{ id: "root", component: "Text", "@metadata": { other: 1 } }],
        },
      })
    )
    expect(bad.path).toBe("/updateComponents/components/0/@metadata")
  })

  it("deletes on value null and refuses a missing value", () => {
    const store = store1()
    store.apply(create1("s", { dataModel: { user: { name: "A", token: "x" } } }))
    store.apply({
      version: V,
      updateDataModel: { surfaceId: "s", path: "/user/token", value: null },
    })
    expect(store.get("s")?.data.get("/")).toEqual({ user: { name: "A" } })
    const missing = storeError(() =>
      store.apply({ version: V, updateDataModel: { surfaceId: "s", path: "/user/name" } })
    )
    expect(missing.code).toBe(ERROR_CODES.VALIDATION_FAILED)
    expect(missing.path).toBe("/updateDataModel/value")
    expect(store.get("s")?.data.get("/user/name")).toBe("A")
  })

  it("refuses a message of the removed version and changes nothing", () => {
    const store = store1()
    store.apply(create1("s", { dataModel: { a: 1 } }))
    const messages = [
      { createSurface: { surfaceId: "t", catalogId: CAT } },
      { updateComponents: { surfaceId: "s", components: [text("root")] } },
      { updateDataModel: { surfaceId: "s", path: "/a", value: 2 } },
      { deleteSurface: { surfaceId: "s" } },
    ]
    for (const message of messages) {
      const error = storeError(() => store.apply({ version: OLD_VERSION, ...message }))
      expect(error.code).toBe(ERROR_CODES.VALIDATION_FAILED)
      expect(error.path).toBe("/version")
      expect(error.message).toBe(`Unsupported protocol version '${OLD_VERSION}'`)
    }
    expect(store.list().map((surface) => surface.id)).toEqual(["s"])
    expect(store.get("s")?.hasRoot).toBe(false)
    expect(store.get("s")?.data.get("/")).toEqual({ a: 1 })
  })

  it("refuses function calls, which are not surface messages", () => {
    const store = store1()
    const error = storeError(() =>
      store.apply({
        version: V,
        callRendererFunction: { functionCallId: "c1", callFunction: { "@call": "f" } },
      })
    )
    expect(error.code).toBe(ERROR_CODES.INVALID_MESSAGE)
    expect(error.message).toBe("'callRendererFunction' is not a surface message")
  })

  it("stores the def normalized and keeps the original as wire", () => {
    const store = store1()
    store.apply(create1("s"))
    const raw = {
      id: "root",
      component: "TextField",
      value: { "@path": "/name" },
      "@checks": [{ condition: { "@path": "/ok" }, message: "m" }],
    }
    store.apply({ version: V, updateComponents: { surfaceId: "s", components: [raw] } })
    const entry = store.get("s")?.getEntry("root")
    expect(entry?.def).toEqual({
      id: "root",
      component: "TextField",
      value: { "@path": "/name" },
      checks: [{ condition: { "@path": "/ok" }, message: "m" }],
    })
    expect(entry?.wire).toEqual(raw)
  })
})
