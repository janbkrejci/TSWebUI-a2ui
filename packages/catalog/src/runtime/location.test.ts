import { describe, expect, it, vi } from "vitest"
import {
  createLocationStore,
  type LocationEnv,
  normalizeBase,
  normalizePath,
  pathBelow,
  pathnameOf,
} from "./location"

/** Splits `url` into the pathname and the search the way `window.location` does. */
function split(url: string): { pathname: string; search: string } {
  const at = url.indexOf("?")
  return at === -1
    ? { pathname: url, search: "" }
    : { pathname: url.slice(0, at), search: url.slice(at) }
}

function fakeEnv(url = "/") {
  const listeners = new Set<() => void>()
  const env = {
    location: { ...split(url), hash: "" },
    history: {
      pushState: vi.fn((_data: unknown, _unused: string, url: string) => {
        Object.assign(env.location, split(url))
      }),
    },
    addEventListener: vi.fn((_type: "popstate", listener: () => void) => listeners.add(listener)),
    removeEventListener: vi.fn((_type: "popstate", listener: () => void) =>
      listeners.delete(listener)
    ),
    back(to: string) {
      Object.assign(env.location, split(to))
      for (const listener of listeners) listener()
    },
  } satisfies LocationEnv & { back(to: string): void }
  return env
}

describe("location helpers", () => {
  it("normalizes the base and the path", () => {
    expect(normalizeBase("")).toBe("/")
    expect(normalizeBase("/")).toBe("/")
    expect(normalizeBase("admin")).toBe("/admin/")
    expect(normalizeBase("/admin//")).toBe("/admin/")
    expect(normalizePath("kanban?x=1#y")).toBe("/kanban?x=1")
    expect(normalizePath("/kanban#y")).toBe("/kanban")
    expect(normalizePath("//a/b")).toBe("/a/b")
  })

  it("maps pathnames below the base and back", () => {
    expect(pathBelow("/kanban", "/")).toBe("/kanban")
    expect(pathBelow("/admin", "/admin")).toBe("/")
    expect(pathBelow("/admin/", "/admin")).toBe("/")
    expect(pathBelow("/admin/orders/1", "/admin/")).toBe("/orders/1")
    expect(pathBelow("/other", "/admin")).toBe("/")
    expect(pathBelow("/administrator", "/admin")).toBe("/")
    expect(pathnameOf("/orders", "/admin")).toBe("/admin/orders")
    expect(pathnameOf("/", "/")).toBe("/")
  })

  it("keeps the query string and matches the base on the pathname", () => {
    expect(pathBelow("/orders?f=3", "/")).toBe("/orders?f=3")
    expect(pathBelow("/admin?x=1", "/admin/")).toBe("/?x=1")
    expect(pathBelow("/admin/?x=1", "/admin")).toBe("/?x=1")
    expect(pathBelow("/admin/orders?f=3#top", "/admin")).toBe("/orders?f=3")
    expect(pathBelow("/administrator?x=1", "/admin")).toBe("/")
    expect(pathBelow("/other?admin/", "/admin")).toBe("/")
    expect(pathnameOf("/orders?f=3#top", "/admin")).toBe("/admin/orders?f=3")
  })
})

describe("createLocationStore", () => {
  it("reads the path below the base", () => {
    const store = createLocationStore(fakeEnv("/admin/orders"))
    expect(store.getPath()).toBe("/admin/orders")
    store.setBase("/admin")
    expect(store.getBase()).toBe("/admin/")
    expect(store.getPath()).toBe("/orders")
  })

  it("navigate pushes one entry and notifies; the same path does nothing", () => {
    const env = fakeEnv("/")
    const store = createLocationStore(env)
    const listener = vi.fn()
    store.subscribe(listener)
    store.navigate("/kanban")
    store.navigate("/kanban")
    expect(env.history.pushState).toHaveBeenCalledTimes(1)
    expect(env.history.pushState).toHaveBeenCalledWith(null, "", "/kanban")
    expect(listener).toHaveBeenCalledWith("/kanban")
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it("reports back and forward; the listener is removed with the last subscriber", () => {
    const env = fakeEnv("/kanban")
    const store = createLocationStore(env)
    const listener = vi.fn()
    const unsubscribe = store.subscribe(listener)
    env.back("/")
    expect(listener).toHaveBeenCalledWith("/")
    unsubscribe()
    expect(env.removeEventListener).toHaveBeenCalledTimes(1)
    env.back("/kanban")
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it("follow pushes below the base without notifying; back still notifies", () => {
    const env = fakeEnv("/admin/")
    const store = createLocationStore(env)
    store.setBase("/admin")
    const listener = vi.fn()
    store.subscribe(listener)
    store.follow("/orders")
    store.follow("/orders")
    expect(env.history.pushState).toHaveBeenCalledTimes(1)
    expect(env.history.pushState).toHaveBeenCalledWith(null, "", pathnameOf("/orders", "/admin"))
    expect(store.getPath()).toBe("/orders")
    expect(listener).not.toHaveBeenCalled()
    env.back("/admin/")
    expect(listener).toHaveBeenCalledWith("/")
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it("getPath, navigate and follow keep the query string; the hash is dropped", () => {
    const env = fakeEnv("/admin/orders?f=3")
    const store = createLocationStore(env)
    store.setBase("/admin")
    expect(store.getPath()).toBe("/orders?f=3")
    const listener = vi.fn()
    store.subscribe(listener)
    store.navigate("/orders?f=3")
    expect(env.history.pushState).not.toHaveBeenCalled()
    store.navigate("/orders?f=4#x")
    expect(env.history.pushState).toHaveBeenLastCalledWith(null, "", "/admin/orders?f=4")
    expect(listener).toHaveBeenLastCalledWith("/orders?f=4")
    store.follow("/orders?f=4")
    expect(env.history.pushState).toHaveBeenCalledTimes(1)
    store.follow("/orders")
    expect(env.history.pushState).toHaveBeenLastCalledWith(null, "", "/admin/orders")
    expect(store.getPath()).toBe("/orders")
    env.back("/admin/orders?f=4")
    expect(listener).toHaveBeenLastCalledWith("/orders?f=4")
    expect(listener).toHaveBeenCalledTimes(2)
  })

  it("is inert without a window", () => {
    const store = createLocationStore(undefined)
    const listener = vi.fn()
    store.subscribe(listener)
    store.navigate("/x")
    store.follow("/y")
    expect(store.getPath()).toBe("/")
    expect(listener).not.toHaveBeenCalled()
  })
})
