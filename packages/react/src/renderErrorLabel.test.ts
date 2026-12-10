import { getLanguage, setLocale } from "@tswebui/catalog/runtime/locale"
import { afterEach, describe, expect, it } from "vitest"
import { renderErrorLabel } from "./renderErrorLabel"

const initial = getLanguage()

afterEach(() => {
  setLocale(initial)
})

const info = { code: "RENDER_ERROR", component: "Button", componentId: "b", message: "x" } as const

describe("renderErrorLabel", () => {
  it("is localized from errors.renderError", () => {
    setLocale("cs")
    expect(renderErrorLabel(info)).toBe("Chyba komponenty Button #b")
    setLocale("en")
    expect(renderErrorLabel(info)).toBe("Button #b failed")
  })
})
