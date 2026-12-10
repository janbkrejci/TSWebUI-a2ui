import { act, renderHook } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import {
  createTimeZoneStore,
  getTimeZone,
  setTimeZone,
  subscribeTimeZone,
  useTimeZone,
} from "./timeZone"

describe("createTimeZoneStore", () => {
  it("is the browser zone until set", () => {
    const store = createTimeZoneStore({ browserZone: () => "Asia/Tokyo" })
    expect(store.getTimeZone()).toBe("Asia/Tokyo")
    store.setTimeZone("America/New_York")
    expect(store.getTimeZone()).toBe("America/New_York")
  })

  it("notifies on a change only", () => {
    const store = createTimeZoneStore({ browserZone: () => "Asia/Tokyo" })
    const cb = vi.fn()
    const off = store.subscribe(cb)
    store.setTimeZone("Asia/Tokyo")
    expect(cb).not.toHaveBeenCalled()
    store.setTimeZone("Europe/Prague")
    store.setTimeZone("Europe/Prague")
    expect(cb).toHaveBeenCalledTimes(1)
    off()
    store.setTimeZone("UTC")
    expect(cb).toHaveBeenCalledTimes(1)
  })

  it("ignores an invalid zone with one warning per value", () => {
    const warn = vi.fn()
    const store = createTimeZoneStore({ browserZone: () => "UTC", warn })
    const cb = vi.fn()
    store.subscribe(cb)
    store.setTimeZone("Mars/Base")
    store.setTimeZone("Mars/Base")
    store.setTimeZone(42 as unknown as string)
    expect(store.getTimeZone()).toBe("UTC")
    expect(cb).not.toHaveBeenCalled()
    expect(warn).toHaveBeenCalledTimes(2)
    expect(warn.mock.calls[0]?.[0]).toContain("Mars/Base")
  })
})

describe("the app-wide store and useTimeZone", () => {
  it("follows setTimeZone", () => {
    // The catalog project shares module state across files (isolate: false), and other files
    // stub TZ, so the app-wide zone here need not be this process's browserTimeZone().
    const initial = getTimeZone()
    const zone = initial === "Asia/Tokyo" ? "America/New_York" : "Asia/Tokyo"
    const cb = vi.fn()
    const off = subscribeTimeZone(cb)
    const { result } = renderHook(() => useTimeZone())
    act(() => setTimeZone(zone))
    expect(result.current).toBe(zone)
    expect(cb).toHaveBeenCalledTimes(1)
    act(() => setTimeZone(initial))
    expect(result.current).toBe(initial)
    off()
  })
})
