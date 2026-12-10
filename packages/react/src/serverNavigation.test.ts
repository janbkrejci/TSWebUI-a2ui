import {
  createLocationStore,
  isLoadablePath,
  type LocationEnv,
} from "@tswebui/catalog/runtime/location"
import { TSWEBUI_CATALOG_ID } from "@tswebui/protocol/constants"
import type { JsonValue } from "@tswebui/protocol/types"
import { SurfaceStore } from "@tswebui/renderer/core/surfaceStore"
import { LOAD_POINTER, NAVIGATE_POINTER } from "@tswebui/schemas/runtime/pointers"
import { afterEach, describe, expect, it, vi } from "vitest"
import { watchServerNavigation } from "./serverNavigation"

const V = "1.0"

const create = (surfaceId: string) => ({
  version: V,
  createSurface: { surfaceId, catalogId: TSWEBUI_CATALOG_ID },
})

const write = (surfaceId: string, value: JsonValue, path = NAVIGATE_POINTER) => ({
  version: V,
  updateDataModel: { surfaceId, path, value },
})

const del = (surfaceId: string) => ({ version: V, deleteSurface: { surfaceId } })

function fakeEnv(pathname = "/") {
  const env = {
    location: { pathname, search: "", hash: "" },
    history: {
      pushState: vi.fn((_data: unknown, _unused: string, url: string) => {
        env.location.pathname = url
      }),
    },
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  } satisfies LocationEnv
  return env
}

function setup(pathname = "/") {
  const store = new SurfaceStore({ supportedCatalogIds: [TSWEBUI_CATALOG_ID] })
  const env = fakeEnv(pathname)
  const location = createLocationStore(env)
  const listener = vi.fn()
  location.subscribe(listener)
  return { store, env, location, listener }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe("watchServerNavigation", () => {
  it("follows a written path without notifying and deletes the pointer", () => {
    const { store, env, location, listener } = setup()
    store.apply(create("main"))
    const dispose = watchServerNavigation(store, location)
    store.apply(write("main", "/orders"))
    expect(env.history.pushState).toHaveBeenCalledWith(null, "", "/orders")
    expect(location.getPath()).toBe("/orders")
    expect(listener).not.toHaveBeenCalled()
    expect(store.get("main")?.data.get(NAVIGATE_POINTER)).toBeUndefined()
    dispose()
  })

  it("follows the same path again after a client navigation elsewhere", () => {
    const { store, env, location } = setup()
    store.apply(create("main"))
    const dispose = watchServerNavigation(store, location)
    store.apply(write("main", "/orders"))
    location.navigate("/kanban")
    store.apply(write("main", "/orders"))
    expect(env.history.pushState).toHaveBeenCalledTimes(3)
    expect(location.getPath()).toBe("/orders")
    dispose()
  })

  it("pushes nothing for the current path", () => {
    const { store, env, location } = setup("/orders")
    store.apply(create("main"))
    const dispose = watchServerNavigation(store, location)
    store.apply(write("main", "/orders"))
    expect(env.history.pushState).not.toHaveBeenCalled()
    expect(store.get("main")?.data.get(NAVIGATE_POINTER)).toBeUndefined()
    dispose()
  })

  it("follows a value present before watching at start", () => {
    const { store, env, location } = setup()
    store.apply(create("main"))
    store.apply(write("main", "/orders"))
    const dispose = watchServerNavigation(store, location)
    expect(env.history.pushState).toHaveBeenCalledWith(null, "", "/orders")
    expect(store.get("main")?.data.get(NAVIGATE_POINTER)).toBeUndefined()
    dispose()
  })

  it("warns once per value for a non-path, deletes it and pushes nothing", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined)
    const { store, env, location } = setup()
    store.apply(create("main"))
    const dispose = watchServerNavigation(store, location)
    store.apply(write("main", "orders"))
    store.apply(write("main", "orders"))
    store.apply(write("main", 42))
    store.apply(write("main", false))
    expect(env.history.pushState).not.toHaveBeenCalled()
    expect(store.get("main")?.data.get(NAVIGATE_POINTER)).toBeUndefined()
    expect(warn).toHaveBeenCalledTimes(3)
    expect(warn).toHaveBeenCalledWith(
      `[a2ui] surface #main: ${NAVIGATE_POINTER} "orders" is not a path starting with "/", ignored`
    )
    dispose()
  })

  it("ignores other data writes", () => {
    const { store, env, location } = setup()
    store.apply(create("main"))
    const dispose = watchServerNavigation(store, location)
    store.apply(write("main", "/orders", "/path"))
    expect(env.history.pushState).not.toHaveBeenCalled()
    dispose()
  })

  it("watches a surface added later", () => {
    const { store, env, location } = setup()
    const dispose = watchServerNavigation(store, location)
    store.apply(create("later"))
    store.apply(write("later", "/later"))
    expect(env.history.pushState).toHaveBeenCalledWith(null, "", "/later")
    dispose()
  })

  it("stops watching a deleted surface and everything after dispose", () => {
    const { store, env, location } = setup()
    store.apply(create("gone"))
    store.apply(create("main"))
    const dispose = watchServerNavigation(store, location)
    const gone = store.get("gone")
    store.apply(del("gone"))
    gone?.data.set(NAVIGATE_POINTER, "/gone")
    expect(env.history.pushState).not.toHaveBeenCalled()
    dispose()
    store.apply(write("main", "/orders"))
    store.apply(create("after"))
    store.apply(write("after", "/after"))
    expect(env.history.pushState).not.toHaveBeenCalled()
    expect(store.get("main")?.data.get(NAVIGATE_POINTER)).toBe("/orders")
  })
})

describe("watchServerNavigation: LOAD_POINTER", () => {
  it("loads a written same-origin path once, deletes it and pushes no history entry", () => {
    const { store, env, location, listener } = setup()
    const load = vi.fn()
    store.apply(create("login"))
    const dispose = watchServerNavigation(store, location, load)
    store.apply(write("login", "/auth/oidc/start?path=%2Forders", LOAD_POINTER))
    expect(load).toHaveBeenCalledTimes(1)
    expect(load).toHaveBeenCalledWith("/auth/oidc/start?path=%2Forders")
    expect(store.get("login")?.data.get(LOAD_POINTER)).toBeUndefined()
    expect(env.history.pushState).not.toHaveBeenCalled()
    expect(listener).not.toHaveBeenCalled()
    store.apply(write("login", "/auth/oidc/start?path=%2Forders", LOAD_POINTER))
    expect(load).toHaveBeenCalledTimes(2)
    dispose()
  })

  it("loads a value present before watching at start", () => {
    const { store, location } = setup()
    const load = vi.fn()
    store.apply(create("login"))
    store.apply(write("login", "/auth/oidc/logout", LOAD_POINTER))
    const dispose = watchServerNavigation(store, location, load)
    expect(load).toHaveBeenCalledWith("/auth/oidc/logout")
    expect(store.get("login")?.data.get(LOAD_POINTER)).toBeUndefined()
    dispose()
  })

  it("ignores another origin and a non-string with one warning per value", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined)
    const { store, location } = setup()
    const load = vi.fn()
    store.apply(create("login"))
    const dispose = watchServerNavigation(store, location, load)
    store.apply(write("login", "//evil.example/x", LOAD_POINTER))
    store.apply(write("login", "//evil.example/x", LOAD_POINTER))
    store.apply(write("login", "https://evil.example/", LOAD_POINTER))
    store.apply(write("login", 42, LOAD_POINTER))
    expect(load).not.toHaveBeenCalled()
    expect(store.get("login")?.data.get(LOAD_POINTER)).toBeUndefined()
    expect(warn).toHaveBeenCalledTimes(3)
    expect(warn).toHaveBeenCalledWith(
      `[a2ui] surface #login: ${LOAD_POINTER} "//evil.example/x" is not a same-origin path, ignored`
    )
    dispose()
  })
})

describe("isLoadablePath", () => {
  it("accepts an absolute same-origin path only", () => {
    expect(isLoadablePath("/auth/oidc/start?path=%2F")).toBe(true)
    expect(isLoadablePath("/")).toBe(true)
    for (const bad of [
      "//evil",
      "/\\evil",
      "https://x/",
      "auth",
      "/a\nb",
      "",
      null,
      1,
      `/${"a".repeat(2048)}`,
    ]) {
      expect(isLoadablePath(bad)).toBe(false)
    }
  })
})
