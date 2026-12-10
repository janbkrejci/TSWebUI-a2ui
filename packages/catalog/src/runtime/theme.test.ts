/**
 * Theme preference (light | dark | system) vs effective theme (light | dark):
 * the cycle, persistence under `tswebui-a2ui:theme`, `system` following the OS
 * media query live, the D15 storage whitelist, the default store and hooks,
 * and the pre-paint script for index.html.
 */

import { act, renderHook } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { PREPAINT_SCRIPT } from "./prepaint"
import {
  appStorage,
  createAppStorage,
  LOCALE_STORAGE_KEY,
  SIDEBAR_STORAGE_KEY,
  STORAGE_KEYS,
  type StorageBackend,
  type StorageKey,
} from "./storage"
import {
  createThemeStore,
  cycleTheme,
  getTheme,
  getThemePreference,
  nextPreference,
  parsePreference,
  setThemePreference,
  subscribeTheme,
  THEME_STORAGE_KEY,
  type ThemePreference,
  useTheme,
  useThemePreference,
} from "./theme"

const PREFS: ThemePreference[] = ["light", "dark", "system"]

function fakeBackend(init?: Record<string, string>) {
  const map = new Map(Object.entries(init ?? {}))
  let writes = 0
  const backend: StorageBackend = {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      writes++
      map.set(k, v)
    },
    removeItem: (k) => {
      writes++
      map.delete(k)
    },
  }
  return { backend, map, writes: () => writes }
}

const throwingBackend = (): StorageBackend => ({
  getItem: () => {
    throw new Error("denied")
  },
  setItem: () => {
    throw new Error("denied")
  },
  removeItem: () => {
    throw new Error("denied")
  },
})

function fakeMedia(initial: boolean) {
  const listeners = new Set<() => void>()
  return {
    matches: initial,
    addEventListener: (_: "change", cb: () => void) => void listeners.add(cb),
    removeEventListener: (_: "change", cb: () => void) => void listeners.delete(cb),
    flip(m: boolean) {
      this.matches = m
      for (const cb of listeners) cb()
    },
    listeners,
  }
}

function fakeRoot() {
  const classes = new Set<string>()
  const set = (token: string, on: boolean): boolean => {
    if (on) classes.add(token)
    else classes.delete(token)
    return on
  }
  return {
    classes,
    classList: {
      toggle: (token: string, force?: boolean) => set(token, force ?? !classes.has(token)),
      add: (token: string) => void set(token, true),
      remove: (token: string) => void set(token, false),
    },
    style: { colorScheme: "" },
  }
}

type FakeRoot = ReturnType<typeof fakeRoot>

const rootTheme = (root: FakeRoot): string => (root.classes.has("dark") ? "dark" : "light")

function expectRoot(root: FakeRoot, theme: "light" | "dark") {
  expect(rootTheme(root)).toBe(theme)
  expect(root.style.colorScheme).toBe(theme)
}

function setup(stored: string | undefined, systemDark: boolean) {
  const fake = fakeBackend(stored === undefined ? {} : { [THEME_STORAGE_KEY]: stored })
  const storage = createAppStorage(fake.backend)
  const media = fakeMedia(systemDark)
  const root = fakeRoot()
  const store = createThemeStore({ storage, media, root })
  let calls = 0
  store.subscribe(() => calls++)
  return { fake, storage, media, root, store, calls: () => calls }
}

describe("theme cycle", () => {
  it("nextPreference goes light → dark → system → light", () => {
    expect(nextPreference("light")).toBe("dark")
    expect(nextPreference("dark")).toBe("system")
    expect(nextPreference("system")).toBe("light")
  })

  it("cycle() visits dark, system, light and persists each step", () => {
    const { store, fake } = setup("light", false)
    for (const expected of ["dark", "system", "light"] as const) {
      store.cycle()
      expect(store.getPreference()).toBe(expected)
      expect(fake.map.get(THEME_STORAGE_KEY)).toBe(expected)
    }
  })
})

describe("persistence under tswebui-a2ui:theme", () => {
  it("uses the tswebui-a2ui:theme key", () => {
    expect(THEME_STORAGE_KEY).toBe("tswebui-a2ui:theme")
  })

  it("each preference is written verbatim and read back by a new store", () => {
    for (const p of PREFS) {
      // Start from a different preference so setPreference actually writes.
      const { store, storage, fake } = setup(nextPreference(p), false)
      store.setPreference(p)
      expect(fake.map.get(THEME_STORAGE_KEY)).toBe(p)
      const again = createThemeStore({ storage, media: fakeMedia(false), root: fakeRoot() })
      expect(again.getPreference()).toBe(p)
    }
  })

  it("stored light / dark keep working whatever the OS says", () => {
    for (const dark of [true, false]) {
      expect(setup("light", dark).store.getTheme()).toBe("light")
      expect(setup("dark", dark).store.getTheme()).toBe("dark")
    }
  })
})

describe("absent or unknown → system", () => {
  it("parsePreference maps absent and unknown values to system", () => {
    expect(parsePreference(null)).toBe("system")
    expect(parsePreference(undefined)).toBe("system")
    expect(parsePreference("")).toBe("system")
    expect(parsePreference("blue")).toBe("system")
    expect(parsePreference("light")).toBe("light")
    expect(parsePreference("dark")).toBe("dark")
    expect(parsePreference("system")).toBe("system")
  })

  it("a store on empty storage reads system and does not write on init", () => {
    const { store, fake } = setup(undefined, true)
    expect(store.getPreference()).toBe("system")
    expect(store.getTheme()).toBe("dark")
    expect(fake.writes()).toBe(0)
    expect(fake.map.has(THEME_STORAGE_KEY)).toBe(false)
  })

  it("an unknown stored value reads as system", () => {
    const { store } = setup("blue", false)
    expect(store.getPreference()).toBe("system")
    expect(store.getTheme()).toBe("light")
  })

  it("a backend whose getItem throws reads as system", () => {
    let writes = 0
    const backend: StorageBackend = {
      getItem: () => {
        throw new Error("denied")
      },
      setItem: () => void writes++,
      removeItem: () => void writes++,
    }
    const store = createThemeStore({
      storage: createAppStorage(backend),
      media: fakeMedia(true),
      root: fakeRoot(),
    })
    expect(store.getPreference()).toBe("system")
    expect(store.getTheme()).toBe("dark")
    expect(writes).toBe(0)
  })

  it("an injected storage that throws cannot crash the store", () => {
    const storage = {
      get: (): string | null => {
        throw new Error("denied")
      },
      set: (): boolean => {
        throw new Error("denied")
      },
    }
    const root = fakeRoot()
    const store = createThemeStore({ storage, media: fakeMedia(false), root })
    expect(store.getPreference()).toBe("system")
    expect(() => store.setPreference("dark")).not.toThrow()
    expectRoot(root, "dark")
  })
})

describe("system follows the media query live", () => {
  it("re-applies the .dark class and color-scheme and notifies on change", () => {
    const { store, media, root, calls } = setup("system", false)
    expect(store.getTheme()).toBe("light")
    expectRoot(root, "light")

    media.flip(true)
    expect(store.getTheme()).toBe("dark")
    expectRoot(root, "dark")
    expect(calls()).toBe(1)

    media.flip(false)
    expect(store.getTheme()).toBe("light")
    expectRoot(root, "light")
    expect(calls()).toBe(2)

    media.flip(false) // same value: nothing to do
    expect(calls()).toBe(2)
  })

  it("light and dark ignore the media query", () => {
    const light = setup("light", false)
    light.media.flip(true)
    expect(light.store.getTheme()).toBe("light")
    expectRoot(light.root, "light")
    expect(light.calls()).toBe(0)

    const dark = setup("dark", true)
    dark.media.flip(false)
    expect(dark.store.getTheme()).toBe("dark")
    expectRoot(dark.root, "dark")
    expect(dark.calls()).toBe(0)

    // Switching to system picks up the current OS value immediately.
    dark.store.setPreference("system")
    expect(dark.store.getTheme()).toBe("light")
    expectRoot(dark.root, "light")
  })

  it("dispose removes the media listener", () => {
    const { store, media } = setup("system", false)
    expect(media.listeners.size).toBe(1)
    store.dispose()
    expect(media.listeners.size).toBe(0)
  })
})

describe("effective theme", () => {
  it("is always light or dark and matches the root", () => {
    for (const p of PREFS) {
      for (const dark of [true, false]) {
        const { store, root } = setup(p, dark)
        expect(["light", "dark"]).toContain(store.getTheme())
        expectRoot(root, store.getTheme())
        store.cycle()
        expect(["light", "dark"]).toContain(store.getTheme())
        expectRoot(root, store.getTheme())
      }
    }
  })

  it("a preference-only change still notifies (dark → system with the OS dark)", () => {
    const { store, calls } = setup("dark", true)
    store.setPreference("system")
    expect(store.getTheme()).toBe("dark")
    expect(calls()).toBe(1)
  })

  it("works without matchMedia (system resolves to light)", () => {
    const store = createThemeStore({
      storage: createAppStorage(fakeBackend().backend),
      media: null,
      root: fakeRoot(),
    })
    expect(store.getPreference()).toBe("system")
    expect(store.getTheme()).toBe("light")
    expect(() => store.dispose()).not.toThrow()
  })
})

describe("storage.ts whitelist (D15)", () => {
  afterEach(() => {
    localStorage.clear()
  })

  it("allows exactly the theme, locale, sidebar and skin keys", () => {
    expect([...STORAGE_KEYS]).toEqual([
      "tswebui-a2ui:theme",
      "tswebui-a2ui:locale",
      "tswebui-a2ui:sidebar",
      "tswebui-a2ui:skin",
    ])
  })

  it("an unknown key throws and leaves the backend untouched", () => {
    const fake = fakeBackend()
    const storage = createAppStorage(fake.backend)
    const bad = "foo" as StorageKey
    expect(() => storage.set(bad, "x")).toThrow(/not allowed/)
    expect(() => storage.get(bad)).toThrow(/not allowed/)
    expect(() => storage.remove(bad)).toThrow(/not allowed/)
    expect(fake.writes()).toBe(0)
    expect(fake.map.size).toBe(0)
    expect(() => appStorage.set("tswebui-a2ui:other" as StorageKey, "x")).toThrow(/not allowed/)
    expect(localStorage.getItem("tswebui-a2ui:other")).toBeNull()
  })

  it("an unknown key throws even when the backend is missing", () => {
    expect(() => createAppStorage(null).set("foo" as StorageKey, "x")).toThrow(/D15/)
  })

  it("all allowed keys round-trip", () => {
    const storage = createAppStorage(fakeBackend().backend)
    for (const key of [THEME_STORAGE_KEY, LOCALE_STORAGE_KEY, SIDEBAR_STORAGE_KEY] as const) {
      expect(storage.set(key, "v")).toBe(true)
      expect(storage.get(key)).toBe("v")
      expect(storage.remove(key)).toBe(true)
      expect(storage.get(key)).toBeNull()
    }
  })

  it("a throwing backend, a missing backend and a throwing getter never throw", () => {
    const sources = [
      throwingBackend(),
      null,
      (): StorageBackend | null => {
        throw new Error("SecurityError")
      },
    ]
    for (const source of sources) {
      const storage = createAppStorage(source)
      expect(storage.get(THEME_STORAGE_KEY)).toBeNull()
      expect(storage.set(THEME_STORAGE_KEY, "dark")).toBe(false)
      expect(storage.remove(THEME_STORAGE_KEY)).toBe(false)
    }
  })

  it("a theme store on a throwing backend still switches the theme", () => {
    const root = fakeRoot()
    const store = createThemeStore({
      storage: createAppStorage(throwingBackend()),
      media: fakeMedia(false),
      root,
    })
    expect(() => store.setPreference("dark")).not.toThrow()
    expect(store.getTheme()).toBe("dark")
    expectRoot(root, "dark")
  })

  it("the default appStorage writes to localStorage", () => {
    expect(appStorage.set(THEME_STORAGE_KEY, "dark")).toBe(true)
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark")
    expect(appStorage.get(THEME_STORAGE_KEY)).toBe("dark")
    expect(appStorage.remove(THEME_STORAGE_KEY)).toBe(true)
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull()
  })
})

describe("default store and hooks", () => {
  afterEach(() => {
    setThemePreference("system")
    localStorage.clear()
  })

  it("applies the preference on <html> and persists it", () => {
    setThemePreference("dark")
    expect(getThemePreference()).toBe("dark")
    expect(getTheme()).toBe("dark")
    expect(document.documentElement.classList.contains("dark")).toBe(true)
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark")

    setThemePreference("light")
    expect(getTheme()).toBe("light")
    expect(document.documentElement.classList.contains("dark")).toBe(false)
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("light")
  })

  it("cycleTheme advances and subscribeTheme notifies until unsubscribed", () => {
    setThemePreference("light")
    let calls = 0
    const off = subscribeTheme(() => calls++)
    cycleTheme()
    expect(getThemePreference()).toBe("dark")
    expect(calls).toBe(1)
    off()
    cycleTheme()
    expect(getThemePreference()).toBe("system")
    expect(calls).toBe(1)
  })

  it("useTheme and useThemePreference follow the store", () => {
    setThemePreference("light")
    const theme = renderHook(() => useTheme())
    const pref = renderHook(() => useThemePreference())
    expect(theme.result.current).toBe("light")
    expect(pref.result.current).toBe("light")
    act(() => setThemePreference("dark"))
    expect(theme.result.current).toBe("dark")
    expect(pref.result.current).toBe("dark")
  })
})

describe("pre-paint script", () => {
  const run = (getItem: () => string | null, matchMedia: () => { matches: boolean }) => {
    const root = fakeRoot()
    new Function("localStorage", "matchMedia", "document", PREPAINT_SCRIPT)(
      { getItem },
      matchMedia,
      { documentElement: root }
    )
    return root
  }
  const runOs = (getItem: () => string | null, systemDark: boolean): string => {
    const root = run(getItem, () => ({ matches: systemDark }))
    expect(root.style.colorScheme).toBe(rootTheme(root))
    return rootTheme(root)
  }

  it("parses and reads the tswebui-a2ui:theme key", () => {
    expect(() => new Function(PREPAINT_SCRIPT)).not.toThrow()
    expect(PREPAINT_SCRIPT).toContain('"tswebui-a2ui:theme"')
  })

  it("stored light / dark win whatever the OS says", () => {
    for (const dark of [true, false]) {
      expect(runOs(() => "light", dark)).toBe("light")
      expect(runOs(() => "dark", dark)).toBe("dark")
    }
  })

  it("system, absent and unknown follow the OS", () => {
    for (const stored of ["system", null, "blue"]) {
      expect(runOs(() => stored, true)).toBe("dark")
      expect(runOs(() => stored, false)).toBe("light")
    }
  })

  it("unreadable storage falls back to the OS", () => {
    const boom = (): string | null => {
      throw new Error("denied")
    }
    expect(runOs(boom, true)).toBe("dark")
    expect(runOs(boom, false)).toBe("light")
  })

  it("a throwing matchMedia falls back to light", () => {
    const root = run(
      () => null,
      () => {
        throw new Error("no matchMedia")
      }
    )
    expectRoot(root, "light")
  })

  it("agrees with createThemeStore for every stored value and OS", () => {
    for (const stored of ["light", "dark", "system", null, "blue"]) {
      for (const dark of [true, false]) {
        const init: Record<string, string> = stored === null ? {} : { [THEME_STORAGE_KEY]: stored }
        const store = createThemeStore({
          storage: createAppStorage(fakeBackend(init).backend),
          media: fakeMedia(dark),
          root: fakeRoot(),
        })
        expect(runOs(() => stored, dark)).toBe(store.getTheme())
      }
    }
  })
})
