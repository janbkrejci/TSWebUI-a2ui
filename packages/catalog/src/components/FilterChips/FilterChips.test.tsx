/// <reference types="node" />
import { readFileSync } from "node:fs"
import { fireEvent, screen, waitFor, within } from "@testing-library/react"
import { expectNoRenderErrors } from "@tswebui/renderer/react/testing"
import { schema } from "@tswebui/schemas/components/FilterChips/schema"
import { compileComponentSchema } from "@tswebui/schemas/schema/testing"
import { describe, expect, it } from "vitest"
import { axeSerial } from "../../testing/axe"
import { examplePath } from "../../testing/examplePath"
import { renderComponent } from "../../testing/renderComponent"
import { BADGE_CLASSES } from "../Badge/Badge"
import { chipsOf } from "./FilterChips"
import FilterChipsDefinition from "./index"

// architecture.md §10.2 mapping: (1) examples and schema; (2) bound read of `items`; (3) no
// two-way prop (the chips are the agent's; a removed chip hides until `items` change); (4)
// `removeAction` with `value`, `clearAction`; (5) not Checkable, the schema rejects `checks`; (6)
// a list with a name, remove buttons named "Remove filter {label}", Backspace/Delete remove and
// the focus moves on; (7) axe; (8) cs and en names and the clear-all text.

type Message = Record<string, unknown>
const loadExample = (name: string): Message[] =>
  JSON.parse(readFileSync(examplePath("FilterChips", name), "utf8")) as Message[]

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
const SURFACE = "chips"

const ITEMS = [
  { value: "state", label: "State: Draft", tone: "info" },
  { value: 7, label: "Customer: ACME" },
  { value: "late", label: "Overdue", tone: "danger" },
]

function surface(props: Record<string, unknown>, items: unknown): unknown[] {
  return [
    { version: "1.0", createSurface: { surfaceId: SURFACE, catalogId: CATALOG_ID } },
    {
      version: "1.0",
      updateComponents: {
        surfaceId: SURFACE,
        components: [
          {
            id: "root",
            component: "Column",
            children: ["before", "chips", "after"],
          },
          { id: "before", component: "Text", text: "before" },
          {
            id: "chips",
            component: "FilterChips",
            items: { "@path": "/filters" },
            removeAction: { event: { name: "remove", context: { list: "orders" } } },
            ...props,
          },
          { id: "after", component: "Text", text: "after" },
        ],
      },
    },
    {
      version: "1.0",
      updateDataModel: { surfaceId: SURFACE, path: "/", value: { filters: items } },
    },
  ]
}

const actions = (view: { dispatched: readonly { action: unknown }[] }) =>
  view.dispatched.map((d) => d.action as { name: string; context: Record<string, unknown> })
const chipTexts = (): string[] =>
  [...document.querySelectorAll('[data-slot="filter-chip"]')].map((el) => el.textContent ?? "")

describe("FilterChips definition and schema", () => {
  it("is a valid definition named after its folder", () => {
    expect(FilterChipsDefinition.name).toBe("FilterChips")
    expect(typeof FilterChipsDefinition.impl).toBe("function")
  })

  it("requires items and removeAction and rejects checks", () => {
    const validate = compileComponentSchema(schema)
    const removeAction = { event: { name: "r" } }
    expect(
      validate({ id: "c", component: "FilterChips", items: { "@path": "/f" }, removeAction })
    ).toBe(true)
    expect(validate({ id: "c", component: "FilterChips", items: { "@path": "/f" } })).toBe(false)
    expect(validate({ id: "c", component: "FilterChips", items: [], removeAction })).toBe(false)
    expect(
      validate({
        id: "c",
        component: "FilterChips",
        items: { "@path": "/f" },
        removeAction,
        checks: [],
      })
    ).toBe(false)
  })

  it("keeps only chips with a string or number value and a label", () => {
    expect(
      chipsOf([
        { value: 1, label: "a", tone: "nope" },
        { value: true, label: "b" },
        { value: "c" },
        null,
        { value: "d", label: "D", tone: "success" },
      ])
    ).toEqual([
      { value: 1, label: "a", tone: "neutral" },
      { value: "d", label: "D", tone: "success" },
    ])
    expect(chipsOf("x")).toEqual([])
  })
})

describe("FilterChips examples", () => {
  it("renders the minimal example", async () => {
    const view = await renderComponent(loadExample("minimal"), { locale: "en" })
    expect(chipTexts()).toEqual(["State: Draft"])
    expect(screen.getByRole("button", { name: "Remove filter State: Draft" })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Clear all" })).toBeNull()
    expectNoRenderErrors(view)
  })

  it("renders the full example with tones and the clear-all button", async () => {
    const view = await renderComponent(loadExample("full"), { locale: "en" })
    expect(screen.getByRole("list", { name: "Active order filters" })).toBeInTheDocument()
    const chips = document.querySelectorAll<HTMLElement>('[data-slot="filter-chip"]')
    expect([...chips].map((c) => c.dataset.tone)).toEqual(["info", "neutral", "danger"])
    expect(chips[0]).toHaveClass(...BADGE_CLASSES.info.soft.split(" "))
    expect(chips[1]).toHaveClass("bg-secondary", "text-secondary-foreground")
    expect(screen.getByRole("button", { name: "Remove all conditions" })).toBeInTheDocument()
    expectNoRenderErrors(view)
    expect(await axeSerial(view.container)).toHaveNoViolations()
  })
})

describe("FilterChips behaviour", () => {
  it("renders nothing for an empty or missing list", async () => {
    const view = await renderComponent(surface({}, []))
    expect(document.querySelector('[data-slot="filter-chips"]')).toBeNull()
    await view.push([
      { version: "1.0", updateDataModel: { surfaceId: SURFACE, path: "/filters", value: ITEMS } },
    ])
    expect(chipTexts()).toEqual(["State: Draft", "Customer: ACME", "Overdue"])
    await view.push([
      { version: "1.0", updateDataModel: { surfaceId: SURFACE, path: "/filters", value: null } },
    ])
    expect(document.querySelector('[data-slot="filter-chips"]')).toBeNull()
  })

  it("fires removeAction with the chip's value and hides it until items change", async () => {
    const view = await renderComponent(surface({}, ITEMS), { locale: "en" })
    await view.user.click(screen.getByRole("button", { name: "Remove filter Customer: ACME" }))
    expect(actions(view)).toEqual([
      expect.objectContaining({ name: "remove", context: { list: "orders", value: 7 } }),
    ])
    expect(chipTexts()).toEqual(["State: Draft", "Overdue"])
    // The agent answers with the new list.
    await view.push([
      {
        version: "1.0",
        updateDataModel: {
          surfaceId: SURFACE,
          path: "/filters",
          value: [ITEMS[0], ITEMS[2]],
        },
      },
    ])
    expect(chipTexts()).toEqual(["State: Draft", "Overdue"])
  })

  it("removes with Backspace and Delete and moves the focus to the next chip", async () => {
    const view = await renderComponent(surface({}, ITEMS))
    const first = screen.getByRole("button", { name: "Odebrat filtr State: Draft" })
    first.focus()
    fireEvent.keyDown(first, { key: "Delete" })
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Odebrat filtr Customer: ACME" })).toHaveFocus()
    )
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Backspace" })
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Odebrat filtr Overdue" })).toHaveFocus()
    )
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Enter" })
    expect(actions(view).map((a) => a.context.value)).toEqual(["state", 7])
  })

  it("offers clear-all from two chips and fires clearAction (cs default text)", async () => {
    const view = await renderComponent(
      surface({ clearAction: { event: { name: "clear" } } }, ITEMS.slice(0, 2))
    )
    await view.user.click(screen.getByRole("button", { name: "Zrušit vše" }))
    expect(actions(view).map((a) => a.name)).toEqual(["clear"])
    expect(document.querySelector('[data-slot="filter-chips"]')).toBeNull()
  })

  it("hides clear-all for a single chip", async () => {
    await renderComponent(surface({ clearAction: { event: { name: "clear" } } }, ITEMS.slice(0, 1)))
    expect(screen.queryByRole("button", { name: "Zrušit vše" })).toBeNull()
    expect(
      within(screen.getByRole("list", { name: "Aktivní filtry" })).getAllByRole("listitem")
    ).toHaveLength(1)
  })
})
