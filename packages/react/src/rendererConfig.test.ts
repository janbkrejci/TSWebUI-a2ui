import { getLocale } from "@tswebui/catalog/runtime/locale"
import {
  getTheme,
  getThemePreference,
  setThemePreference,
  THEME_STORAGE_KEY,
} from "@tswebui/catalog/runtime/theme"
import { openInNewWindow } from "@tswebui/renderer/core/functions/basic/openUrl"
import { createRegistry } from "@tswebui/renderer/react"
import { buildBindingMap } from "@tswebui/schemas/build/bindingMap"
import { discoverSchemas } from "@tswebui/schemas/discover"
import { afterEach, describe, expect, it, vi } from "vitest"
import { createAppRendererConfig } from "./rendererConfig"

const initialPreference = getThemePreference()

afterEach(() => {
  setThemePreference(initialPreference)
  localStorage.removeItem(THEME_STORAGE_KEY)
})

describe("createAppRendererConfig", () => {
  it("wires the openUrl opener", () => {
    expect(createAppRendererConfig().openUrl).toBe(openInNewWindow)
  })

  it("wires the catalog function registry", () => {
    const { functions } = createAppRendererConfig()
    for (const name of ["setTheme", "getTheme", "setLocale", "getLocale", "formatString"]) {
      expect(functions.has(name), name).toBe(true)
    }
  })

  it("wires the live theme and locale client state", () => {
    const { clientState } = createAppRendererConfig()
    expect(clientState).toBeDefined()
    expect(clientState?.getSnapshot("theme")).toBe(getTheme())
    expect(clientState?.getSnapshot("locale")).toBe(getLocale())
  })

  it("notifies theme subscribers when the theme changes", () => {
    setThemePreference("light")
    const { clientState } = createAppRendererConfig()
    const listener = vi.fn()
    const unsubscribe = clientState?.subscribe("theme", listener)
    setThemePreference("dark")
    expect(listener).toHaveBeenCalled()
    expect(clientState?.getSnapshot("theme")).toBe("dark")
    unsubscribe?.()
  })

  it("registers only production components by default", () => {
    const { registry } = createAppRendererConfig()
    expect(registry.has("_Probe")).toBe(false)
  })

  it("binds the props as the production schemas do", () => {
    expect(createAppRendererConfig().bindingMap).toEqual(buildBindingMap(discoverSchemas()))
  })

  it("returns passed registry and binding map overrides unchanged", () => {
    const registry = createRegistry()
    const bindingMap = createAppRendererConfig().bindingMap
    const config = createAppRendererConfig({ registry, bindingMap })
    expect(config.registry).toBe(registry)
    expect(config.bindingMap).toBe(bindingMap)
  })
})
