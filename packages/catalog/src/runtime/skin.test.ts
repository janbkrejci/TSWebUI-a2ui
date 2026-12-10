/** The skin store: CSS variables on `<html>` per theme, the stored skin and the pre-paint script. */
import { act, renderHook } from "@testing-library/react"
import type { Skin } from "@tswebui/schemas/skin/types"
import { skinVariables } from "@tswebui/schemas/skin/variables"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { PREPAINT_SCRIPT } from "./prepaint"
import { createSkinStore, getSkin, setSkin, useSkin } from "./skin"
import { createAppStorage, SKIN_STORAGE_KEY, THEME_STORAGE_KEY } from "./storage"
import type { AppTheme } from "./theme"

const BRAND: Skin = {
  id: "brand",
  name: "Brand",
  light: { ring: "#112233", border: "#445566" },
  dark: { ring: "#aabbcc" },
  fonts: { sans: ["Trebuchet MS", "sans-serif"] },
  shape: { radius: 0, shadow: "none", headingWeight: 800 },
}
const OTHER: Skin = { id: "other", name: "Other", light: { ring: "#010203" } }

let warn: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => undefined)
})
afterEach(() => {
  vi.restoreAllMocks()
})

const variablesOf = (element: HTMLElement): Record<string, string> =>
  Object.fromEntries(
    [...element.style]
      .filter((name) => name.startsWith("--"))
      .map((name) => [name, element.style.getPropertyValue(name)])
  )

function setup(stored?: string, theme: AppTheme = "light") {
  const values = new Map<string, string>(stored === undefined ? [] : [[SKIN_STORAGE_KEY, stored]])
  const root = document.createElement("div")
  const listeners = new Set<() => void>()
  let current = theme
  const env = {
    storage: createAppStorage({
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => void values.set(key, value),
      removeItem: (key) => void values.delete(key),
    }),
    root,
    theme: {
      getTheme: () => current,
      subscribe: (cb: () => void) => {
        listeners.add(cb)
        return () => listeners.delete(cb)
      },
    },
  }
  return {
    env,
    root,
    store: createSkinStore(env),
    stored: () => values.get(SKIN_STORAGE_KEY),
    switchTheme(next: AppTheme) {
      current = next
      for (const cb of listeners) cb()
    },
  }
}

describe("createSkinStore", () => {
  it("sets the variables of the skin and follows the theme", () => {
    const { root, store, switchTheme } = setup()
    store.setSkin(BRAND)
    expect(variablesOf(root)).toEqual({
      "--ring": "#112233",
      "--border": "#445566",
      "--font-sans": '"Trebuchet MS", sans-serif',
      "--radius": "0rem",
      "--font-weight-heading": "800",
      "--shadow-xs": "0 0 #0000",
      "--shadow-sm": "0 0 #0000",
      "--shadow-md": "0 0 #0000",
      "--shadow-lg": "0 0 #0000",
    })
    switchTheme("dark")
    expect(variablesOf(root)).toMatchObject({ "--ring": "#aabbcc", "--radius": "0rem" })
    expect(variablesOf(root)).not.toHaveProperty("--border")
  })

  it("leaves the system font unquoted and sets the floating shadows", () => {
    const { root, store } = setup()
    store.setSkin({
      ...OTHER,
      fonts: { sans: ["-apple-system", "Segoe UI"] },
      shape: { shadow: "floating" },
    })
    const variables = variablesOf(root)
    expect(variables["--font-sans"]).toBe('-apple-system, "Segoe UI"')
    for (const size of ["xs", "sm", "md", "lg"]) {
      expect(variables[`--shadow-${size}`]).toMatch(/^0 \d+px \d+px 0 rgb/)
    }
  })

  it("cleans up the previous skin and returns to the default look with null", () => {
    const { root, store, stored } = setup()
    const changes = vi.fn()
    store.subscribe(changes)
    root.style.setProperty("--own", "1px")
    store.setSkin(BRAND)
    store.setSkin(OTHER)
    expect(variablesOf(root)).toEqual({ "--own": "1px", "--ring": "#010203" })
    store.setSkin({ ...OTHER })
    expect(changes).toHaveBeenCalledTimes(2)
    store.setSkin(null)
    expect(variablesOf(root)).toEqual({ "--own": "1px" })
    expect(store.getSkin()).toBeNull()
    expect(stored()).toBeUndefined()
    expect(changes).toHaveBeenCalledTimes(3)
  })

  it("ignores an invalid skin with one warning", () => {
    const { root, store, stored } = setup()
    store.setSkin(BRAND)
    const before = [variablesOf(root), stored()]
    const bad = { ...OTHER, light: { ring: "red; } body { display: none" }, css: "x" }
    store.setSkin(bad)
    store.setSkin(bad)
    expect(store.getSkin()).toBe(BRAND)
    expect([variablesOf(root), stored()]).toEqual(before)
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/light\.ring: [\s\S]*css: unknown key/))
  })

  it("restores the stored skin", () => {
    const { store, stored } = setup()
    store.setSkin(BRAND)
    const again = setup(stored(), "dark")
    expect(again.store.getSkin()).toEqual(BRAND)
    expect(variablesOf(again.root)).toEqual(skinVariables(BRAND).dark)
  })

  it.each(["not json", "null", '{"skin":{"id":"x"},"css":{}}'])(
    "drops an unusable stored skin with its variables: %s",
    (raw) => {
      const { env } = setup()
      env.storage.set(SKIN_STORAGE_KEY, raw)
      env.root.style.setProperty("--radius", "9rem") // the pre-paint script
      const store = createSkinStore(env)
      expect(store.getSkin()).toBeNull()
      expect(variablesOf(env.root)).toEqual({})
      expect(env.storage.get(SKIN_STORAGE_KEY)).toBeNull()
      expect(warn).toHaveBeenCalledTimes(1)
    }
  )

  it("does not touch the root when nothing is stored", () => {
    const { env } = setup()
    const root = { style: { setProperty: vi.fn(), removeProperty: vi.fn() } }
    createSkinStore({ ...env, root })
    expect(root.style.removeProperty).not.toHaveBeenCalled()
  })
})

describe("the pre-paint script", () => {
  it.each(["light", "dark"] as const)("sets the variables of the stored skin (%s)", (theme) => {
    const { root, store, stored, switchTheme } = setup()
    store.setSkin(BRAND)
    switchTheme(theme)
    const html = document.createElement("div")
    const items: Record<string, string | undefined> = {
      [THEME_STORAGE_KEY]: theme,
      [SKIN_STORAGE_KEY]: stored(),
    }
    new Function("localStorage", "matchMedia", "document", PREPAINT_SCRIPT)(
      { getItem: (key: string) => items[key] ?? null },
      () => ({ matches: false }),
      { documentElement: html }
    )
    expect(variablesOf(html)).toEqual(variablesOf(root))
    expect(variablesOf(html)).not.toEqual({})
  })
})

describe("the page's store", () => {
  it("works on <html> and tells the hook", () => {
    const { result } = renderHook(() => useSkin())
    expect(result.current).toBeNull()
    act(() => setSkin(BRAND))
    expect(result.current).toBe(BRAND)
    expect(document.documentElement.style.getPropertyValue("--radius")).toBe("0rem")
    act(() => setSkin(null))
    expect(getSkin()).toBeNull()
    expect(variablesOf(document.documentElement)).toEqual({})
  })
})
