import { afterEach, describe, expect, it, vi } from "vitest"
import { getLanguage, getLocale, setLocale } from "../runtime/locale"
import { getTheme, getThemePreference, setThemePreference } from "../runtime/theme"
import { getTimeZone, setTimeZone } from "../runtime/timeZone"
import { createCatalogClientState } from "./clientState"

const initialLanguage = getLanguage()
const initialPreference = getThemePreference()
const initialZone = getTimeZone()

afterEach(() => {
  setLocale(initialLanguage)
  setThemePreference(initialPreference)
  setTimeZone(initialZone)
  localStorage.removeItem("tswebui-a2ui:theme")
  localStorage.removeItem("tswebui-a2ui:locale")
})

describe("createCatalogClientState", () => {
  it("follows injected sources", () => {
    const unsubscribe = vi.fn()
    const sources = {
      getLocale: () => "en-GB",
      getTheme: () => "dark",
      subscribeLocale: vi.fn(() => unsubscribe),
      subscribeTheme: vi.fn(() => unsubscribe),
    }
    const state = createCatalogClientState(sources)
    expect(state.getLocale()).toBe("en-GB")
    expect(state.getSnapshot("locale")).toBe("en-GB")
    expect(state.getSnapshot("theme")).toBe("dark")
    expect(state.getSnapshot("time")).toBe(0)
    const listener = () => {}
    expect(state.subscribe("locale", listener)).toBe(unsubscribe)
    expect(sources.subscribeLocale).toHaveBeenCalledWith(listener)
    expect(state.subscribe("theme", listener)).toBe(unsubscribe)
    expect(sources.subscribeTheme).toHaveBeenCalledWith(listener)
    const time = state.subscribe("time", listener)
    expect(time).toBeTypeOf("function")
    time()
    // Sources without a time zone: an empty snapshot and a no-op subscription.
    expect(state.getSnapshot("timeZone")).toBe("")
    const zoneOff = state.subscribe("timeZone", listener)
    expect(zoneOff).toBeTypeOf("function")
    zoneOff()
  })

  it("follows injected time-zone sources", () => {
    const unsubscribe = vi.fn()
    const sources = {
      getLocale: () => "en-GB",
      getTheme: () => "dark",
      subscribeLocale: vi.fn(() => unsubscribe),
      subscribeTheme: vi.fn(() => unsubscribe),
      getTimeZone: () => "Asia/Tokyo",
      subscribeTimeZone: vi.fn(() => unsubscribe),
    }
    const state = createCatalogClientState(sources)
    expect(state.getSnapshot("timeZone")).toBe("Asia/Tokyo")
    const listener = () => {}
    expect(state.subscribe("timeZone", listener)).toBe(unsubscribe)
    expect(sources.subscribeTimeZone).toHaveBeenCalledWith(listener)
  })

  it("follows the app stores by default", () => {
    const state = createCatalogClientState()
    const onTheme = vi.fn()
    const onLocale = vi.fn()
    const offTheme = state.subscribe("theme", onTheme)
    const offLocale = state.subscribe("locale", onLocale)

    setThemePreference("light")
    setThemePreference("dark")
    expect(state.getSnapshot("theme")).toBe("dark")
    expect(state.getSnapshot("theme")).toBe(getTheme())
    expect(onTheme).toHaveBeenCalled()

    setLocale(initialLanguage === "cs" ? "en" : "cs")
    expect(state.getLocale()).toBe(getLocale())
    expect(state.getSnapshot("locale")).toBe(getLocale())
    expect(onLocale).toHaveBeenCalled()

    const onZone = vi.fn()
    const offZone = state.subscribe("timeZone", onZone)
    const zone = initialZone === "Asia/Tokyo" ? "America/New_York" : "Asia/Tokyo"
    setTimeZone(zone)
    expect(state.getSnapshot("timeZone")).toBe(zone)
    expect(onZone).toHaveBeenCalledTimes(1)
    offZone()

    offTheme()
    offLocale()
    onTheme.mockClear()
    setThemePreference("light")
    expect(onTheme).not.toHaveBeenCalled()
  })
})
