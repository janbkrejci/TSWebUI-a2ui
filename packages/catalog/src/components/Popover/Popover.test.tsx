/// <reference types="node" />
import { readFileSync } from "node:fs"
import { screen, waitFor, within } from "@testing-library/react"
import { expectNoRenderErrors } from "@tswebui/renderer/react/testing"
import { schema } from "@tswebui/schemas/components/Popover/schema"
import { compileComponentSchema } from "@tswebui/schemas/schema/testing"
import { describe, expect, it } from "vitest"
import { axeSerial } from "../../testing/axe"
import { examplePath } from "../../testing/examplePath"
import { renderComponent } from "../../testing/renderComponent"
import PopoverDefinition from "./index"

// architecture.md §10.2 mapping: (1) examples and schema; (2) bound read of `open`, `label`,
// `count`; (3) 2W write of `open` on the trigger and a user close; (4) `closeAction` after the
// write, not on an agent close; (5) not Checkable, the schema rejects `checks`; (6) Escape, a
// click outside, the focus into the panel and back to the trigger, the trigger's name with the
// count, the panel a named dialog; (7) axe open and closed; (8) cs and en through the fields
// inside. The gotcha: choosing an option in the portalled dropdown of a Select, a Combobox, a
// DateTimeInput and a RelationshipPicker inside the panel keeps it open.

type Message = Record<string, unknown>
const loadExample = (name: string): Message[] =>
  JSON.parse(readFileSync(examplePath("Popover", name), "utf8")) as Message[]

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
const SURFACE = "pop"

function surface(
  props: Record<string, unknown>,
  data: Record<string, unknown> = {},
  omit: readonly string[] = []
): unknown[] {
  const pop: Record<string, unknown> = {
    id: "pop",
    component: "Popover",
    label: "Filter",
    content: "form",
    open: { "@path": "/open" },
    closeAction: { event: { name: "closed", context: { open: { "@path": "/open" } } } },
    ...props,
  }
  for (const key of omit) delete pop[key]
  return [
    { version: "1.0", createSurface: { surfaceId: SURFACE, catalogId: CATALOG_ID } },
    {
      version: "1.0",
      updateComponents: {
        surfaceId: SURFACE,
        components: [
          { id: "root", component: "Column", children: ["outside", "pop"] },
          { id: "outside", component: "Text", text: "Outside" },
          pop,
          {
            id: "form",
            component: "Column",
            children: ["attribute", "condition", "since", "customer", "add"],
          },
          {
            id: "attribute",
            component: "Select",
            label: "Attribute",
            options: ["State", "Customer"],
            value: { "@path": "/attribute" },
          },
          {
            id: "condition",
            component: "Combobox",
            label: "Condition",
            options: ["is", "is not"],
            value: { "@path": "/condition" },
          },
          {
            id: "since",
            component: "DateTimeInput",
            label: "Since",
            value: { "@path": "/since" },
          },
          {
            id: "customer",
            component: "RelationshipPicker",
            label: "Customer",
            options: [
              { id: 1, name: "Alice" },
              { id: 2, name: "Bob" },
            ],
            value: { "@path": "/customer" },
          },
          { id: "add", component: "Button", child: "addText", action: { event: { name: "add" } } },
          { id: "addText", component: "Text", text: "Add" },
        ],
      },
    },
    {
      version: "1.0",
      updateDataModel: {
        surfaceId: SURFACE,
        path: "/",
        value: {
          open: false,
          attribute: null,
          condition: null,
          since: "",
          customer: null,
          ...data,
        },
      },
    },
  ]
}

const trigger = (name: string | RegExp = "Filter"): HTMLElement =>
  screen.getByRole("button", { name })
const panel = (): HTMLElement | null =>
  document.querySelector<HTMLElement>('[data-slot="popover-content"][data-popover-panel]')
const actions = (view: { dispatched: readonly { action: unknown }[] }) =>
  view.dispatched.map((d) => d.action as { name: string; context: Record<string, unknown> })

describe("Popover definition and schema", () => {
  it("is a valid definition named after its folder", () => {
    expect(PopoverDefinition.name).toBe("Popover")
    expect(typeof PopoverDefinition.impl).toBe("function")
  })

  it("requires label and content; checks align, width and variant", () => {
    const validate = compileComponentSchema(schema)
    const base = { id: "p", component: "Popover", label: "L", content: "c" }
    expect(validate(base)).toBe(true)
    expect(validate({ ...base, align: "end", width: 300, variant: "ghost" })).toBe(true)
    expect(validate({ id: "p", component: "Popover", label: "L" })).toBe(false)
    expect(validate({ ...base, align: "left" })).toBe(false)
    expect(validate({ ...base, width: 50 })).toBe(false)
    expect(validate({ ...base, variant: "fancy" })).toBe(false)
    expect(validate({ ...base, open: true })).toBe(false)
    expect(validate({ ...base, checks: [] })).toBe(false)
  })
})

describe("Popover examples", () => {
  it("renders the minimal example closed and opens it", async () => {
    const view = await renderComponent(loadExample("minimal"))
    expect(trigger("Details")).toHaveAttribute("data-slot", "popover-trigger")
    expect(trigger("Details")).toHaveAttribute("data-variant", "outline")
    expect(panel()).toBeNull()
    await view.user.click(trigger("Details"))
    expect(within(panel() as HTMLElement).getByText("Order #1024, 3 items")).toBeInTheDocument()
    expectNoRenderErrors(view)
  })

  it("renders the full example with icon and count", async () => {
    const view = await renderComponent(loadExample("full"), { locale: "en" })
    const button = trigger("Filter (2)")
    expect(button.querySelector("svg")).not.toBeNull()
    expect(button.querySelector('[data-slot="popover-count"]')).toHaveTextContent("2")
    await view.user.click(button)
    expect(view.data("/filter/open")).toBe(true)
    const dialog = screen.getByRole("dialog", { name: "Filter conditions" })
    expect(dialog.style.width).toMatch(/^min\(480px, /)
    expectNoRenderErrors(view)
    expect(await axeSerial(view.container)).toHaveNoViolations()
  })
})

describe("Popover open state", () => {
  it("writes open on the trigger and follows the agent's writes without closeAction", async () => {
    const view = await renderComponent(surface({}))
    await view.user.click(trigger())
    expect(view.data("/open")).toBe(true)
    expect(panel()).not.toBeNull()
    expect(trigger()).toHaveAttribute("aria-expanded", "true")
    await view.push([
      { version: "1.0", updateDataModel: { surfaceId: SURFACE, path: "/open", value: false } },
    ])
    await waitFor(() => expect(panel()).toBeNull())
    expect(actions(view)).toEqual([])
    await view.push([
      { version: "1.0", updateDataModel: { surfaceId: SURFACE, path: "/open", value: true } },
    ])
    expect(panel()).not.toBeNull()
  })

  it("closes on Escape: writes false, then fires closeAction, focus back on the trigger", async () => {
    const view = await renderComponent(surface({}))
    await view.user.click(trigger())
    // The focus moves into the panel, to its first focusable element.
    await waitFor(() => expect(panel()?.contains(document.activeElement)).toBe(true))
    await view.user.keyboard("{Escape}")
    await waitFor(() => expect(panel()).toBeNull())
    expect(view.data("/open")).toBe(false)
    expect(actions(view)).toEqual([
      expect.objectContaining({ name: "closed", context: { open: false } }),
    ])
    expect(trigger()).toHaveFocus()
  })

  it("closes on a click outside", async () => {
    const view = await renderComponent(surface({}))
    await view.user.click(trigger())
    await view.user.click(screen.getByText("Outside"))
    await waitFor(() => expect(panel()).toBeNull())
    expect(view.data("/open")).toBe(false)
    expect(actions(view).map((a) => a.name)).toEqual(["closed"])
  })

  it("works unbound with local state", async () => {
    const view = await renderComponent(surface({}, {}, ["open", "closeAction"]))
    await view.user.click(trigger())
    expect(panel()).not.toBeNull()
    await view.user.click(trigger())
    await waitFor(() => expect(panel()).toBeNull())
  })

  it("names the trigger with its count only when it is above 0", async () => {
    const view = await renderComponent(surface({ count: { "@path": "/n" } }, { n: 0 }))
    expect(trigger()).not.toHaveAttribute("aria-label")
    expect(document.querySelector('[data-slot="popover-count"]')).toBeNull()
    await view.push([
      { version: "1.0", updateDataModel: { surfaceId: SURFACE, path: "/n", value: 1234 } },
    ])
    expect(trigger(/^Filter \(1\s234\)$/)).toBeInTheDocument()
  })
})

describe("Popover with dropdown fields inside (the nested-layer gotcha)", () => {
  it("keeps the panel open when an option of a Select is chosen", async () => {
    const view = await renderComponent(surface({}))
    await view.user.click(trigger())
    await view.user.click(
      within(panel() as HTMLElement).getByRole("combobox", { name: "Attribute" })
    )
    await view.user.click(screen.getByRole("option", { name: "Customer" }))
    expect(view.data("/attribute")).toBe("Customer")
    expect(panel()).not.toBeNull()
    expect(view.data("/open")).toBe(true)
    expect(actions(view)).toEqual([])
  })

  it("keeps the panel open when an option of a Combobox is chosen", async () => {
    const view = await renderComponent(surface({}), { locale: "en" })
    await view.user.click(trigger())
    const control = (panel() as HTMLElement).querySelector<HTMLElement>(
      'button[role="combobox"][aria-haspopup="listbox"]'
    )
    await view.user.click(control as HTMLElement)
    await view.user.click(screen.getByRole("option", { name: /^is not/ }))
    expect(view.data("/condition")).toBe("is not")
    expect(panel()).not.toBeNull()
    expect(view.data("/open")).toBe(true)
  })

  it("keeps the panel open when a day of a DateTimeInput is picked", async () => {
    const view = await renderComponent(surface({}, { since: "2026-04-15" }))
    await view.user.click(trigger())
    await view.user.click(
      within(panel() as HTMLElement).getByRole("button", { name: "Otevřít kalendář" })
    )
    await screen.findByRole("grid")
    const day = document.querySelector<HTMLElement>('td[data-day="2026-04-12"] button')
    await view.user.click(day as HTMLElement)
    expect(view.data("/since")).toBe("2026-04-12")
    expect(panel()).not.toBeNull()
    expect(view.data("/open")).toBe(true)
  })

  it("keeps the panel open when a record of a RelationshipPicker is chosen", async () => {
    const view = await renderComponent(surface({}))
    await view.user.click(trigger())
    const picker = (panel() as HTMLElement).querySelector<HTMLElement>(
      '[data-slot="relationship-trigger"]'
    )
    await view.user.click(picker as HTMLElement)
    const dialog = document.querySelector<HTMLElement>('[data-slot="relationship-dialog"]')
    expect(dialog).not.toBeNull()
    await view.user.click(within(dialog as HTMLElement).getByText("Bob"))
    expect(view.data("/customer")).toBe(2)
    expect(panel()).not.toBeNull()
    expect(view.data("/open")).toBe(true)
    expect(actions(view)).toEqual([])
  })

  it("closes an inner dropdown first on Escape, the panel on the next one", async () => {
    const view = await renderComponent(surface({}))
    await view.user.click(trigger())
    await view.user.click(
      within(panel() as HTMLElement).getByRole("combobox", { name: "Attribute" })
    )
    expect(screen.getByRole("listbox")).toBeInTheDocument()
    await view.user.keyboard("{Escape}")
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull())
    expect(panel()).not.toBeNull()
    await view.user.keyboard("{Escape}")
    await waitFor(() => expect(panel()).toBeNull())
  })

  it("passes axe while open", async () => {
    const view = await renderComponent(surface({}), { locale: "en" })
    await view.user.click(trigger())
    expect(await axeSerial(view.container)).toHaveNoViolations()
    expect(screen.getByRole("dialog", { name: "Filter" })).toBeInTheDocument()
  })
})
