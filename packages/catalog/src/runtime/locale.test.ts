/**
 * The client locale (ported from the Omnibus client's locale tests, adapted to D15/D16):
 * cs (default) or en, the first cs/en navigator language, persistence under
 * `tswebui-a2ui:locale`, the fixed `cs-CZ` / `en-GB` tags, the default store and hooks.
 *
 * jsdom's navigator is `en-US`, so the default store's initial language is never asserted.
 */

import { act, renderHook } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import {
  byLanguage,
  createLocaleStore,
  getLanguage,
  getLocale,
  initialLanguage,
  LOCALE_STORAGE_KEY,
  type LocaleRoot,
  localeLanguage,
  resolveLanguage,
  setLocale,
  subscribeLocale,
  toggleLocale,
  toLanguage,
  toLocaleTag,
  useLanguage,
  useLocale,
} from "./locale"
import { appStorage, type StorageKey } from "./storage"

function fakeStorage(init?: Record<string, string>) {
  const map = new Map<string, string>(Object.entries(init ?? {}))
  const writes: Array<[string, string]> = []
  return {
    map,
    writes,
    get: (key: StorageKey) => map.get(key) ?? null,
    set: (key: StorageKey, value: string) => {
      writes.push([key, value])
      map.set(key, value)
      return true
    },
  }
}

describe("resolveLanguage", () => {
  it("takes the first cs/en entry of navigator.languages, then navigator.language", () => {
    expect(resolveLanguage({ languages: ["en-US"], language: "cs-CZ" })).toBe("en")
    expect(resolveLanguage({ languages: [], language: "en-GB" })).toBe("en")
    expect(resolveLanguage({ language: "cs" })).toBe("cs")
    expect(resolveLanguage({ languages: ["de-DE", "en-US"] })).toBe("en")
  })

  it("falls back to cs for another language, an invalid tag or no navigator", () => {
    expect(resolveLanguage({ languages: ["de-DE"] })).toBe("cs")
    expect(resolveLanguage({ language: "de-DE" })).toBe("cs")
    expect(resolveLanguage({ language: "not a tag!!" })).toBe("cs")
    expect(resolveLanguage(undefined)).toBe("cs")
    expect(resolveLanguage({})).toBe("cs")
  })
})

describe("localeLanguage / toLanguage / toLocaleTag", () => {
  it("maps tags to cs or en", () => {
    expect(localeLanguage("cs-CZ")).toBe("cs")
    expect(localeLanguage("not a tag!!")).toBe("")
    expect(localeLanguage(undefined)).toBe("")
    expect(toLanguage("cs-CZ")).toBe("cs")
    expect(toLanguage("EN-us")).toBe("en")
    expect(toLanguage("de")).toBeNull()
    expect(toLanguage(42)).toBeNull()
  })

  it("gives the fixed D16 tags", () => {
    expect(toLocaleTag("cs")).toBe("cs-CZ")
    expect(toLocaleTag("en")).toBe("en-GB")
  })
})

describe("initialLanguage", () => {
  it("prefers an exact stored cs/en over the navigator", () => {
    expect(initialLanguage("en", { languages: ["cs-CZ"] })).toBe("en")
    expect(initialLanguage("cs", { languages: ["en-US"] })).toBe("cs")
  })

  it("falls back to the navigator for garbage, a tag or nothing stored", () => {
    expect(initialLanguage("garbage", { languages: ["en-US"] })).toBe("en")
    expect(initialLanguage("en-GB", { languages: ["cs-CZ"] })).toBe("cs")
    expect(initialLanguage(null, { languages: ["en-US"] })).toBe("en")
    expect(initialLanguage(undefined, undefined)).toBe("cs")
  })
})

describe("byLanguage", () => {
  it("picks the cs or en entry", () => {
    const table = { cs: "ahoj", en: "hello" }
    expect(byLanguage(table, "cs")).toBe("ahoj")
    expect(byLanguage(table, "en")).toBe("hello")
  })
})

describe("createLocaleStore", () => {
  it("starts from the navigator and applies the tag on the root", () => {
    const root: LocaleRoot = { lang: "" }
    const store = createLocaleStore({
      storage: fakeStorage(),
      navigator: { languages: ["en-US"] },
      root,
    })
    expect(store.getLanguage()).toBe("en")
    expect(store.getLocale()).toBe("en-GB")
    expect(root.lang).toBe("en-GB")
  })

  it("starts from the stored value", () => {
    const store = createLocaleStore({
      storage: fakeStorage({ [LOCALE_STORAGE_KEY]: "en" }),
      navigator: { languages: ["cs-CZ"] },
    })
    expect(store.getLanguage()).toBe("en")
  })

  it("persists, applies and notifies on a change, and nothing when unchanged", () => {
    const storage = fakeStorage()
    const root: LocaleRoot = { lang: "" }
    const store = createLocaleStore({ storage, navigator: null, root })
    expect(store.getLanguage()).toBe("cs")
    expect(root.lang).toBe("cs-CZ")

    const cb = vi.fn()
    const unsubscribe = store.subscribe(cb)
    store.setLanguage("en")
    expect(store.getLocale()).toBe("en-GB")
    expect(storage.map.get("tswebui-a2ui:locale")).toBe("en")
    expect(root.lang).toBe("en-GB")
    expect(cb).toHaveBeenCalledTimes(1)

    store.setLanguage("en")
    expect(cb).toHaveBeenCalledTimes(1)
    expect(storage.writes).toHaveLength(1)

    store.setLanguage("de" as never)
    expect(store.getLanguage()).toBe("en")
    expect(cb).toHaveBeenCalledTimes(1)

    unsubscribe()
    store.setLanguage("cs")
    expect(cb).toHaveBeenCalledTimes(1)
    expect(store.getLanguage()).toBe("cs")
  })

  it("toggles cs -> en -> cs", () => {
    const store = createLocaleStore({ navigator: { language: "cs" } })
    store.toggle()
    expect(store.getLanguage()).toBe("en")
    store.toggle()
    expect(store.getLanguage()).toBe("cs")
  })

  it("works in memory when the storage throws", () => {
    const storage = {
      get: (): string | null => {
        throw new Error("blocked")
      },
      set: (): boolean => {
        throw new Error("blocked")
      },
    }
    const store = createLocaleStore({ storage, navigator: { languages: ["en-US"] } })
    expect(store.getLanguage()).toBe("en")
    store.setLanguage("cs")
    expect(store.getLanguage()).toBe("cs")
  })
})

describe("default store and hooks", () => {
  afterEach(() => {
    setLocale("cs")
    appStorage.remove(LOCALE_STORAGE_KEY)
  })

  it("setLocale notifies and changes the language and tag", () => {
    setLocale("cs")
    const cb = vi.fn()
    const unsubscribe = subscribeLocale(cb)
    setLocale("en")
    expect(cb).toHaveBeenCalledTimes(1)
    expect(getLocale()).toBe("en-GB")
    expect(getLanguage()).toBe("en")
    expect(localStorage.getItem("tswebui-a2ui:locale")).toBe("en")
    expect(document.documentElement.lang).toBe("en-GB")
    unsubscribe()
  })

  it("toggleLocale switches the language", () => {
    setLocale("cs")
    toggleLocale()
    expect(getLanguage()).toBe("en")
    toggleLocale()
    expect(getLanguage()).toBe("cs")
    expect(localStorage.getItem("tswebui-a2ui:locale")).toBe("cs")
  })

  it("useLocale and useLanguage follow setLocale", () => {
    setLocale("cs")
    const locale = renderHook(() => useLocale())
    const language = renderHook(() => useLanguage())
    expect(locale.result.current).toBe("cs-CZ")
    expect(language.result.current).toBe("cs")
    act(() => setLocale("en"))
    expect(locale.result.current).toBe("en-GB")
    expect(language.result.current).toBe("en")
  })
})
