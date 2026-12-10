/**
 * Icon registry (RF6): every IconName maps to a lucide component that renders
 * an <svg>, the map and the schema enum hold the same names, options reach the
 * svg, and an unknown name renders nothing and warns once.
 */

import { readFileSync } from "node:fs"
import { join } from "node:path"
import { render } from "@testing-library/react"
import { BASIC_ICON_NAMES, EXTENSION_ICON_NAMES, ICON_NAMES } from "@tswebui/schemas/schema/common"
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest"
import { getIcon, ICON_COMPONENTS, isIconName, renderIcon } from "./icons"

let warn: MockInstance<typeof console.warn>

beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => {})
})

afterEach(() => {
  warn.mockRestore()
})

describe("ICON_COMPONENTS", () => {
  it("has exactly the names of the IconName enum", () => {
    expect(Object.keys(ICON_COMPONENTS).sort()).toEqual([...ICON_NAMES].sort())
    expect(Object.keys(ICON_COMPONENTS)).toHaveLength(
      BASIC_ICON_NAMES.length + EXTENSION_ICON_NAMES.length
    )
    expect(BASIC_ICON_NAMES).toHaveLength(59)
    for (const name of BASIC_ICON_NAMES) {
      expect(Object.hasOwn(ICON_COMPONENTS, name)).toBe(true)
    }
  })

  it.each([...ICON_NAMES])("%s renders an svg", (name) => {
    expect(getIcon(name)).not.toBeNull()
    const { container } = render(<>{renderIcon(name)}</>)
    const svg = container.querySelector("svg")
    expect(svg).not.toBeNull()
    expect(svg?.getAttribute("aria-hidden")).toBe("true")
    expect(warn).not.toHaveBeenCalled()
  })
})

describe("renderIcon", () => {
  it("passes size and className to the svg", () => {
    const { container } = render(
      <>{renderIcon("search", { size: 16, className: "text-muted-foreground" })}</>
    )
    const svg = container.querySelector("svg")
    expect(svg?.getAttribute("width")).toBe("16")
    expect(svg?.getAttribute("height")).toBe("16")
    expect(svg?.getAttribute("class")).toContain("text-muted-foreground")
  })

  it("defaults to size 24", () => {
    const { container } = render(<>{renderIcon("add")}</>)
    const svg = container.querySelector("svg")
    expect(svg?.getAttribute("width")).toBe("24")
    expect(svg?.getAttribute("height")).toBe("24")
  })

  it("returns null for an unknown name and warns once per name", () => {
    // The catalog project runs without isolation, so the warn-once memo is shared with other
    // test files in the worker (Button.test renders "noSuchIcon"): use names only this test uses.
    expect(renderIcon("iconsTestMissingA")).toBeNull()
    expect(renderIcon("iconsTestMissingA")).toBeNull()
    expect(warn).toHaveBeenCalledTimes(1)
    expect(String(warn.mock.calls[0]?.[0])).toContain("iconsTestMissingA")
    expect(renderIcon("iconsTestMissingB")).toBeNull()
    expect(warn).toHaveBeenCalledTimes(2)
    expect(String(warn.mock.calls[1]?.[0])).toContain("iconsTestMissingB")
  })
})

describe("isIconName and getIcon", () => {
  it("rejects prototype keys and non-strings", () => {
    expect(isIconName("constructor")).toBe(false)
    expect(isIconName("toString")).toBe(false)
    expect(isIconName(42)).toBe(false)
    expect(isIconName(undefined)).toBe(false)
    expect(getIcon("constructor")).toBeNull()
    expect(renderIcon("constructor")).toBeNull()
  })

  it("accepts known names", () => {
    expect(isIconName("home")).toBe(true)
    expect(getIcon("home")).toBe(ICON_COMPONENTS.home)
  })
})

describe("imports (B20)", () => {
  it("uses named lucide imports only", () => {
    const source = readFileSync(join(import.meta.dirname, "icons.tsx"), "utf8")
    expect(source).not.toMatch(/import\s+\*\s+as/)
    const lucideImport = source.match(/import\s*\{([^}]*)\}\s*from\s*"lucide-react"/)
    expect(lucideImport).not.toBeNull()
    expect(lucideImport?.[1]).not.toMatch(/\bicons\b/)
  })
})
