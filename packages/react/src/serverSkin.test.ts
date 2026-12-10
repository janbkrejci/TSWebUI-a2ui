import { getSkin, setSkin } from "@tswebui/catalog/runtime/skin"
import { TSWEBUI_CATALOG_ID } from "@tswebui/protocol/constants"
import type { JsonObject, JsonValue } from "@tswebui/protocol/types"
import { SurfaceStore } from "@tswebui/renderer/core/surfaceStore"
import { DEFAULT_SKIN, SKIN_POINTER } from "@tswebui/schemas/skin/tokens"
import { afterEach, describe, expect, it, vi } from "vitest"
import { watchServerSkin } from "./serverSkin"

const A = { id: "a", name: "A", shape: { radius: 2 } }
const B = { id: "b", name: "B", shape: { radius: 4 } }

// Surfaces without any component: the binding needs no TopBar.
const create = (surfaceId: string, dataModel: JsonObject = {}) => ({
  version: "1.0",
  createSurface: { surfaceId, catalogId: TSWEBUI_CATALOG_ID, dataModel },
})
const write = (surfaceId: string, value: JsonValue) => ({
  version: "1.0",
  updateDataModel: { surfaceId, path: SKIN_POINTER, value },
})

let dispose = (): void => undefined
function setup(): SurfaceStore {
  const store = new SurfaceStore({ supportedCatalogIds: [TSWEBUI_CATALOG_ID] })
  dispose = watchServerSkin(store)
  return store
}

afterEach(() => {
  dispose()
  setSkin(null)
  vi.restoreAllMocks()
})

describe("watchServerSkin", () => {
  it("applies the skin of a new surface's data model and deletes the value", () => {
    const store = setup()
    store.apply(create("login", { $skin: A, user: "jan" }))
    expect(getSkin()).toEqual(A)
    expect(store.get("login")?.data.get("/")).toEqual({ user: "jan" })
  })

  it("follows later writes of any surface; deleting a surface keeps the skin", () => {
    const store = setup()
    store.apply(create("login"))
    store.apply(create("main"))
    store.apply(write("login", A))
    store.apply(write("main", B))
    expect(getSkin()).toEqual(B)
    store.apply(write("login", A))
    store.apply({ version: "1.0", deleteSurface: { surfaceId: "login" } })
    expect(getSkin()).toEqual(A)
  })

  it("returns to the default look", () => {
    const store = setup()
    store.apply(create("main", { $skin: A }))
    store.apply(write("main", DEFAULT_SKIN))
    expect(getSkin()).toBeNull()
    store.apply(write("main", A))
    store.apply(create("second", { $skin: null }))
    expect(getSkin()).toBeNull()
  })

  it("ignores an invalid skin and everything after dispose", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined)
    const store = setup()
    store.apply(create("main", { $skin: A }))
    store.apply(write("main", { ...B, logo: "https://evil.example/logo.png" }))
    expect(getSkin()).toEqual(A)
    expect(store.get("main")?.data.get(SKIN_POINTER)).toBeUndefined()
    expect(warn).toHaveBeenCalledTimes(1)
    dispose()
    store.apply(write("main", B))
    expect(getSkin()).toEqual(A)
  })
})
