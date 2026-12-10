/// <reference types="node" />
import { readFileSync } from "node:fs"
import { act, screen } from "@testing-library/react"
import { expectNoRenderErrors } from "@tswebui/renderer/react/testing"
import { schema } from "@tswebui/schemas/components/AsideLayout/schema"
import { compileComponentSchema } from "@tswebui/schemas/schema/testing"
import { describe, expect, it, onTestFinished } from "vitest"
import { axeSerial } from "../../testing/axe"
import { examplePath } from "../../testing/examplePath"
import { renderComponent } from "../../testing/renderComponent"
import AsideLayoutDefinition from "./index"

// architecture.md §10.2 mapping: (1) examples and schema; (2) bound read of `collapsed`; (3) 2W
// write of `collapsed` by the collapse and expand buttons; (4) no action; (5) not Checkable, the
// schema rejects `checks`; (6) both placements from the window width, live on resize, a hidden
// aside, no overflow on the wrapper or the main area (a sticky Form footer keeps sticking); (7)
// axe; (8) cs and en button names.

type Message = Record<string, unknown>
const loadExample = (name: string): Message[] =>
  JSON.parse(readFileSync(examplePath("AsideLayout", name), "utf8")) as Message[]

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
const SURFACE = "aside"

type Listener = () => void

/**
 * Stubs window.matchMedia with a window `width` px wide; `resize` changes it and notifies the
 * `change` listeners of every query, as a browser does when the window is resized.
 */
function stubWindowWidth(initial: number): { resize: (width: number) => void } {
  let width = initial
  const listeners = new Set<Listener>()
  const matches = (query: string): boolean => {
    const found = /min-width:\s*(\d+)px/.exec(query)
    return found === null ? false : width >= Number(found[1])
  }
  const previous = Object.getOwnPropertyDescriptor(window, "matchMedia")
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      get matches() {
        return matches(query)
      },
      media: query,
      onchange: null,
      addEventListener: (_: string, listener: Listener) => listeners.add(listener),
      removeEventListener: (_: string, listener: Listener) => listeners.delete(listener),
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    }),
  })
  onTestFinished(() => {
    if (previous === undefined) Reflect.deleteProperty(window, "matchMedia")
    else Object.defineProperty(window, "matchMedia", previous)
  })
  return {
    resize: (next: number) => {
      width = next
      act(() => {
        for (const listener of [...listeners]) listener()
      })
    },
  }
}

function surface(props: Record<string, unknown>, data: Record<string, unknown> = {}): unknown[] {
  return [
    { version: "1.0", createSurface: { surfaceId: SURFACE, catalogId: CATALOG_ID } },
    {
      version: "1.0",
      updateComponents: {
        surfaceId: SURFACE,
        components: [
          {
            id: "root",
            component: "AsideLayout",
            child: "main",
            aside: "panel",
            collapsed: { "@path": "/collapsed" },
            ...props,
          },
          { id: "main", component: "Text", text: "Main area" },
          {
            id: "panel",
            component: "Text",
            text: "Panel",
            visible: { "@path": "/showPanel" },
          },
        ],
      },
    },
    {
      version: "1.0",
      updateDataModel: {
        surfaceId: SURFACE,
        path: "/",
        value: { collapsed: false, showPanel: true, ...data },
      },
    },
  ]
}

const slot = (name: string): HTMLElement | null =>
  document.querySelector<HTMLElement>(`[data-slot="${name}"]`)
const layout = (): HTMLElement => slot("aside-layout") as HTMLElement

describe("AsideLayout definition and schema", () => {
  it("is a valid definition named after its folder", () => {
    expect(AsideLayoutDefinition.name).toBe("AsideLayout")
    expect(typeof AsideLayoutDefinition.impl).toBe("function")
  })

  it("requires child and aside; checks the widths", () => {
    const validate = compileComponentSchema(schema)
    const base = { id: "a", component: "AsideLayout", child: "m", aside: "p" }
    expect(validate(base)).toBe(true)
    expect(
      validate({ ...base, asideWidth: 320, breakpoint: 1024, collapsed: true, collapsible: false })
    ).toBe(true)
    expect(validate({ ...base, collapsed: { "@path": "/c" } })).toBe(true)
    expect(validate({ id: "a", component: "AsideLayout", child: "m" })).toBe(false)
    expect(validate({ ...base, asideWidth: 50 })).toBe(false)
    expect(validate({ ...base, breakpoint: -1 })).toBe(false)
    expect(validate({ ...base, checks: [] })).toBe(false)
  })
})

describe("AsideLayout examples", () => {
  it("renders the minimal example beside on a wide window", async () => {
    stubWindowWidth(1680)
    const view = await renderComponent(loadExample("minimal"))
    expect(layout()).toHaveAttribute("data-placement", "side")
    expect(screen.getByText("Order OBJ-2026-0012")).toBeInTheDocument()
    expect(screen.getByText("Activity")).toBeInTheDocument()
    expect((slot("aside-layout-aside") as HTMLElement).style.width).toBe("360px")
    expectNoRenderErrors(view)
  })

  it("renders the full example below its breakpoint and passes axe", async () => {
    stubWindowWidth(900)
    const view = await renderComponent(loadExample("full"), { locale: "en" })
    expect(layout()).toHaveAttribute("data-placement", "below")
    expect(screen.getByRole("group", { name: "Order and its activity" })).toBe(layout())
    expect(screen.getByText("Jana Nováková commented: ship on Monday.")).toBeInTheDocument()
    expectNoRenderErrors(view)
    expect(await axeSerial(view.container)).toHaveNoViolations()
  })
})

describe("AsideLayout placement", () => {
  it("stands beside from the breakpoint on and moves below on a resize", async () => {
    const window = stubWindowWidth(1280)
    await renderComponent(surface({}))
    const aside = slot("aside-layout-aside") as HTMLElement
    expect(layout()).toHaveAttribute("data-placement", "side")
    expect(layout().className).toContain("flex-row")
    expect(aside.className).toContain("sticky")
    expect(aside.className).toContain("overflow-y-auto")
    expect(aside.className).toContain("shrink-0")

    window.resize(1279)
    expect(layout()).toHaveAttribute("data-placement", "below")
    expect(layout().className).toContain("flex-col")
    expect(slot("aside-layout-aside")?.className).not.toContain("sticky")
    // The main area comes first in both placements.
    const [first, second] = [...layout().children]
    expect(first).toHaveAttribute("data-slot", "aside-layout-main")
    expect(second).toHaveAttribute("data-slot", "aside-layout-aside")

    window.resize(1600)
    expect(layout()).toHaveAttribute("data-placement", "side")
  })

  it("follows its own breakpoint and asideWidth", async () => {
    stubWindowWidth(1100)
    await renderComponent(surface({ breakpoint: 1024, asideWidth: 300 }))
    expect(layout()).toHaveAttribute("data-placement", "side")
    expect((slot("aside-layout-aside") as HTMLElement).style.width).toBe("300px")
  })

  it("sets no overflow on the wrapper or the main area (a sticky footer keeps sticking)", async () => {
    for (const width of [1680, 900]) {
      const window = stubWindowWidth(width)
      const view = await renderComponent(surface({}))
      for (const el of [layout(), slot("aside-layout-main") as HTMLElement]) {
        expect(el.className).not.toMatch(/overflow/)
        expect(el.style.overflow).toBe("")
      }
      window.resize(width)
      view.unmount()
    }
  })

  it("shows the main area alone when the aside is hidden", async () => {
    stubWindowWidth(1680)
    const view = await renderComponent(surface({}, { showPanel: false }))
    expect(slot("aside-layout-aside")).toBeNull()
    expect(screen.queryByText("Panel")).toBeNull()
    expect(screen.queryByRole("button")).toBeNull()
    await view.push([
      { version: "1.0", updateDataModel: { surfaceId: SURFACE, path: "/showPanel", value: true } },
    ])
    expect(slot("aside-layout-aside")).not.toBeNull()
    expect(screen.getByText("Panel")).toBeInTheDocument()
  })
})

describe("AsideLayout collapse", () => {
  it("collapses and expands, writing the binding", async () => {
    stubWindowWidth(1680)
    const view = await renderComponent(surface({}), { locale: "en" })
    const collapse = screen.getByRole("button", { name: "Collapse panel" })
    expect(collapse).toHaveAttribute("aria-expanded", "true")
    await view.user.click(collapse)
    expect(view.data("/collapsed")).toBe(true)
    expect(layout()).toHaveAttribute("data-collapsed")
    const aside = slot("aside-layout-aside") as HTMLElement
    expect(aside).toHaveAttribute("data-collapsed")
    expect(aside.style.width).toBe("")
    expect(screen.getByText("Panel")).not.toBeVisible()

    await view.user.click(screen.getByRole("button", { name: "Expand panel" }))
    expect(view.data("/collapsed")).toBe(false)
    expect(layout()).not.toHaveAttribute("data-collapsed")
    expect(screen.getByText("Panel")).toBeVisible()
  })

  it("reads the bound value and names the buttons in Czech", async () => {
    stubWindowWidth(1680)
    const view = await renderComponent(surface({}, { collapsed: true }))
    expect(screen.getByRole("button", { name: "Rozbalit panel" })).toBeInTheDocument()
    await view.push([
      { version: "1.0", updateDataModel: { surfaceId: SURFACE, path: "/collapsed", value: false } },
    ])
    expect(screen.getByRole("button", { name: "Sbalit panel" })).toBeInTheDocument()
  })

  it("never collapses below the main area", async () => {
    stubWindowWidth(900)
    await renderComponent(surface({}, { collapsed: true }))
    expect(layout()).not.toHaveAttribute("data-collapsed")
    expect(screen.getByText("Panel")).toBeVisible()
    expect(screen.queryByRole("button")).toBeNull()
  })

  it("has no collapse button when not collapsible", async () => {
    stubWindowWidth(1680)
    await renderComponent(surface({ collapsible: false }, { collapsed: true }))
    expect(screen.queryByRole("button")).toBeNull()
    expect(screen.getByText("Panel")).toBeVisible()
  })

  it("collapses with local state when unbound", async () => {
    stubWindowWidth(1680)
    const view = await renderComponent(surface({ collapsed: false }), { locale: "en" })
    await view.user.click(screen.getByRole("button", { name: "Collapse panel" }))
    expect(layout()).toHaveAttribute("data-collapsed")
    await view.user.click(screen.getByRole("button", { name: "Expand panel" }))
    expect(layout()).not.toHaveAttribute("data-collapsed")
  })
})

describe("AsideLayout title", () => {
  it("puts the title and the collapse button in one row", async () => {
    stubWindowWidth(1680)
    const view = await renderComponent(surface({ title: "Activity" }), { locale: "en" })
    const title = slot("aside-layout-title") as HTMLElement
    expect(title).toHaveTextContent("Activity")
    const collapse = screen.getByRole("button", { name: "Collapse panel" })
    const head = slot("aside-layout-head") as HTMLElement
    expect(title.parentElement).toBe(head)
    expect(collapse.parentElement).toBe(head)
    expect(head).toHaveClass("items-center", "justify-between")

    await view.user.click(collapse)
    expect(slot("aside-layout-title")).toBeNull()
    expect(screen.getByRole("button", { name: "Expand panel" })).toBeInTheDocument()
  })

  it("shows the title without a button when not collapsible, and below the main area", async () => {
    const { resize } = stubWindowWidth(1680)
    await renderComponent(surface({ title: "Activity", collapsible: false }))
    expect(slot("aside-layout-title")).toHaveTextContent("Activity")
    expect(screen.queryByRole("button")).toBeNull()
    resize(900)
    expect(slot("aside-layout-title")).toHaveTextContent("Activity")
  })

  it("has no title row without a title", async () => {
    stubWindowWidth(1680)
    await renderComponent(surface({}))
    expect(slot("aside-layout-title")).toBeNull()
  })
})
