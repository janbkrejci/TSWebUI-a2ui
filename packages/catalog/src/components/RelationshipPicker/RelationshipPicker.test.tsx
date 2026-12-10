/// <reference types="node" />
import { readFileSync } from "node:fs"
import { act, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import {
  createRegistry,
  defineComponent,
  FormProvider,
  type RendererConfig,
  RendererProvider,
  type WidgetProps,
} from "@tswebui/renderer/react"
import {
  expectNoRenderErrors,
  type RenderA2UIResult,
  renderA2UI,
} from "@tswebui/renderer/react/testing"
import { buildBindingMap, buildCatalog } from "@tswebui/schemas/build/browser"
import {
  PickerTableColumn,
  PickerTableMenuItem,
  schema,
} from "@tswebui/schemas/components/RelationshipPicker/schema"
import { TableColumn, TableMenuItem } from "@tswebui/schemas/components/Table/schema"
import { ComponentId, componentSchema } from "@tswebui/schemas/schema/common"
import { compileComponentSchema } from "@tswebui/schemas/schema/testing"
import type { ReactNode } from "react"
import { type Static, Type } from "typebox"
import { describe, expect, onTestFinished, vi } from "vitest"
import { axe } from "vitest-axe"
import { createCatalogClientState } from "../../functions/clientState"
import { createCatalogFunctionRegistry } from "../../functions/impl"
import { getLanguage, LOCALE_STORAGE_KEY, setLocale, toLocaleTag } from "../../runtime/locale"
import { OverlayProvider } from "../../runtime/overlay"
import { examplePath } from "../../testing/examplePath"
import { componentHarness, renderComponent } from "../../testing/renderComponent"
import { it } from "../../testing/testGuard"
import RelationshipPickerDefinition from "./index"
import { displayText, SEARCH_DEBOUNCE_MS, selectedIds } from "./RelationshipPicker"

// RelationshipPicker (C33). architecture.md §10.2 mapping: (1) schema and the full example;
// (2) bound read of value, options, loading, readOnly and disabled; (3) 2W write of the picked id
// with its type, the multiple-mode id array (checkboxes from the value, no-change guard, ids
// missing from options kept), chip remove, clear all (null or []), a literal value writes
// nothing; (4) exact changeAction, searchAction (debounced {query}), createAction and
// rowMenuAction payloads; (5) the implicit required check after blur or close and Form submit
// gated by it; (6) keyboard (Tab, Enter, Space, Escape, chip remove and clear by keyboard) and
// ARIA (role=combobox, aria-haspopup dialog/listbox, aria-expanded, aria-controls,
// aria-readonly, dialog title and description, dropdown label); (7) vitest-axe closed with chips,
// with the dialog and with the dropdown open; (8) cs and en texts. Dialog vs dropdown and the
// chip label cache have their own groups.

type Message = Record<string, unknown>

// JSON files are outside the tsconfig file list, so the examples are read with fs.
const loadExample = (name: string): Message[] =>
  JSON.parse(readFileSync(examplePath("RelationshipPicker", name), "utf8")) as Message[]

const full = loadExample("full")

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
const SURFACE = "relationship-picker"
const LABEL = "Customer"
const BOUND = { "@path": "/v" }
const CHANGED = { event: { name: "changed" } }
const RECORDS = [
  { id: 1, name: "Alice", email: "alice@example.com" },
  { id: 2, name: "Bob", email: "bob@example.com" },
  { id: 3, name: "Carol", email: "carol@example.com" },
  { id: 4, name: "Dan", email: "dan@example.com" },
  { id: 5, name: "Eva", email: "eva@example.com" },
]

const dataModel = (path: string, value: unknown) => ({
  version: "1.0",
  updateDataModel: { surfaceId: SURFACE, path, value },
})

function surface(components: readonly Record<string, unknown>[], data?: Record<string, unknown>) {
  const messages: unknown[] = [
    { version: "1.0", createSurface: { surfaceId: SURFACE, catalogId: CATALOG_ID } },
    { version: "1.0", updateComponents: { surfaceId: SURFACE, components } },
  ]
  if (data !== undefined) messages.push(dataModel("/", data))
  return messages
}

/** A RelationshipPicker root labelled "Customer" over RECORDS, bound to /v unless overridden. */
const field = (props: Record<string, unknown> = {}, data: Record<string, unknown> = { v: null }) =>
  surface(
    [
      {
        id: "root",
        component: "RelationshipPicker",
        label: LABEL,
        options: RECORDS,
        value: BOUND,
        targetEntity: "customer",
        changeAction: CHANGED,
        ...props,
      },
    ],
    data
  )

const control = (): HTMLElement => {
  const el = document.querySelector<HTMLElement>('[data-slot="relationship-trigger"]')
  if (el === null) throw new Error("trigger not found")
  return el
}
const dialog = (): HTMLElement | null =>
  document.querySelector<HTMLElement>('[data-slot="relationship-dialog"]')
const chips = (): string[] =>
  [...control().querySelectorAll<HTMLElement>("[data-chip]")].map((c) => c.textContent ?? "")
const more = (): string | null =>
  control().querySelector<HTMLElement>("[data-more]")?.textContent ?? null
const clearButton = (): HTMLElement | null =>
  document.querySelector<HTMLElement>('[data-slot="relationship-clear"]')
const dropdown = (): HTMLElement | null =>
  document.querySelector<HTMLElement>('[data-slot="relationship-dropdown"]')
const overlay = (): HTMLElement | null => dialog() ?? dropdown()
const doneButton = (): HTMLElement | null =>
  document.querySelector<HTMLElement>('[data-slot="relationship-done"]')
const row = (key: number | string): HTMLElement => {
  const el = overlay()?.querySelector<HTMLElement>(`tbody tr[data-row-key="${key}"]`)
  if (el === null || el === undefined) throw new Error(`no row ${key}`)
  return el
}

async function openDialog(view: RenderA2UIResult): Promise<HTMLElement> {
  await view.user.click(control())
  const el = dialog()
  expect(el).not.toBeNull()
  return el as HTMLElement
}

const rowCheckbox = (key: number | string): HTMLElement => within(row(key)).getByRole("checkbox")
const checkedKeys = (): string[] =>
  [...(overlay()?.querySelectorAll<HTMLElement>("tbody tr[data-row-key]") ?? [])]
    .filter((tr) => (within(tr).getByRole("checkbox") as HTMLInputElement).checked)
    .map((tr) => tr.getAttribute("data-row-key") ?? "")

async function openOverlay(view: RenderA2UIResult): Promise<HTMLElement> {
  await view.user.click(control())
  const el = overlay()
  expect(el).not.toBeNull()
  return el as HTMLElement
}

const actions = (view: RenderA2UIResult) =>
  view.dispatched.map((d) => d.action as { name: string; context: unknown })
const searches = (view: RenderA2UIResult) => actions(view).filter((a) => a.name === "search")
const SEARCH = { event: { name: "search" } }

/**
 * Fakes only the timeouts (the debounce), after the overlay opened. The clock still follows real
 * time, so "not yet" assertions keep a margin of 100 ms below the debounce (as in Combobox).
 */
function useFakeClock(): void {
  vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["setTimeout", "clearTimeout"] })
  onTestFinished(() => {
    vi.useRealTimers()
  })
}

/** A user-event instance that drives the fake clock. */
const fastUser = () => userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) })

async function advance(ms: number): Promise<void> {
  await act(async () => {
    vi.advanceTimersByTime(ms)
  })
}

const searchInput = (): HTMLElement => {
  const el = overlay()?.querySelector<HTMLElement>('[data-slot="relationship-search"] input')
  if (el === null || el === undefined) throw new Error("search input not found")
  return el
}

// --- Test-local Form stub (RF4) ---------------------------------------------------------------

const FORM = "_RelationshipPickerTestForm"
const FormStubProps = Type.Object({
  component: Type.Literal(FORM),
  child: ComponentId({ description: "Form body." }),
})
type FormStubDef = Static<typeof FormStubProps>
const formStubSchema = componentSchema(FormStubProps)

function FormStub({ props, api }: WidgetProps<FormStubDef>): ReactNode {
  const child: unknown = props.child
  return (
    <FormProvider componentId={api.componentId}>
      <div data-a2ui-form={api.componentId}>
        {typeof child === "string" ? api.renderChild(child) : null}
      </div>
    </FormProvider>
  )
}

async function renderWithForm(messages: readonly unknown[]): Promise<RenderA2UIResult> {
  const h = componentHarness()
  const schemas = [...h.schemas, { name: FORM, schema: formStubSchema }]
  const registry = createRegistry([
    ...h.components,
    defineComponent({ name: FORM, impl: FormStub }),
  ])
  const catalog = buildCatalog(schemas)
  const bindingMap = buildBindingMap(schemas)
  const previous = getLanguage()
  setLocale("en")
  onTestFinished(() => {
    setLocale(previous)
    localStorage.removeItem(LOCALE_STORAGE_KEY)
  })
  const functions = createCatalogFunctionRegistry()
  const config: RendererConfig = {
    registry,
    bindingMap,
    functions,
    clientState: createCatalogClientState(),
  }
  const wrapper = ({ children }: { children?: ReactNode }) => (
    <RendererProvider config={config}>
      <OverlayProvider>{children}</OverlayProvider>
    </RendererProvider>
  )
  return renderA2UI(messages, {
    registry,
    catalog,
    bindingMap,
    functions,
    locale: toLocaleTag("en"),
    wrapper,
  })
}

type PropJson = { description?: string; default?: unknown; type?: unknown; $ref?: string }
type PropsPart = { required?: string[]; properties?: Record<string, PropJson> }

/** Finds the object part of a component schema that declares `options`. */
function propsPart(node: unknown): PropsPart {
  const queue: unknown[] = [node]
  while (queue.length > 0) {
    const current = queue.shift()
    if (current === null || typeof current !== "object") continue
    const obj = current as PropsPart & { allOf?: unknown[] }
    if (obj.properties?.options !== undefined) return obj
    if (Array.isArray(obj.allOf)) queue.push(...obj.allOf)
  }
  throw new Error("RelationshipPicker props not found in schema")
}

describe("RelationshipPicker schema and examples", () => {
  it("registers under the name RelationshipPicker", () => {
    expect(RelationshipPickerDefinition.name).toBe("RelationshipPicker")
  })

  it("the full example shows the bound records' chips in a dropdown picker", async () => {
    const view = await renderComponent(full)
    expect(chips()).toEqual(["Bob Dvorak", "Carol Svoboda"])
    expect(control()).toHaveAttribute("aria-haspopup", "listbox")
    await openOverlay(view)
    expect(dropdown()).not.toBeNull()
    expect(checkedKeys()).toEqual(["2", "3"])
  })

  it("matches the C33 props table", () => {
    const part = propsPart(schema)
    const props = part.properties ?? {}
    expect(part.required).toEqual(["component", "options"])
    expect(props.value?.$ref).toContain("DynamicValue")
    expect(props.value?.default).toBeNull()
    expect(props.mode?.default).toBe("single")
    expect(props.variant?.default).toBe("dialog")
    expect(props.targetEntity?.$ref).toContain("DynamicString")
    expect(props.targetEntity?.default).toBe("")
    expect(props.placeholder?.$ref).toContain("DynamicString")
    expect(props.valueField?.default).toBe("id")
    expect(props.displayFields?.default).toEqual(["name"])
    expect(props.chipDisplayFields?.type).toBe("array")
    expect(props.columns?.type).toBe("array")
    expect(props.maxChips?.default).toBe(3)
    expect(props.dialogWidth?.default).toBe("98vw")
    expect(props.table?.type).toBe("object")
    expect(props.loading?.$ref).toContain("DynamicBoolean")
    expect(props.loading?.default).toBe(false)
    for (const name of [
      "searchAction",
      "createAction",
      "rowMenu",
      "rowMenuAction",
      "label",
      "required",
      "disabled",
      "readOnly",
      "hint",
      "error",
      "hideLabel",
      "autofocus",
      "changeAction",
      "enterBehavior",
      "enterAction",
      "escapeAction",
      "excludeFromSubmit",
    ]) {
      expect(props[name], name).toBeDefined()
    }
    for (const [name, prop] of Object.entries(props)) {
      if (name === "component") continue
      expect(prop.description, name).toBeTruthy()
    }
  })

  it("mirrors the Table column and menu item schemas", () => {
    expect(JSON.parse(JSON.stringify(PickerTableColumn))).toEqual(
      JSON.parse(JSON.stringify(TableColumn))
    )
    expect(JSON.parse(JSON.stringify(PickerTableMenuItem))).toEqual(
      JSON.parse(JSON.stringify(TableMenuItem))
    )
  })

  it("validates props", () => {
    const validate = compileComponentSchema(schema)
    const base = { id: "c", component: "RelationshipPicker", options: RECORDS }
    expect(validate(base)).toBe(true)
    expect(validate({ id: "c", component: "RelationshipPicker" })).toBe(false)
    expect(validate({ ...base, options: { "@path": "/records" } })).toBe(true)
    expect(validate({ ...base, mode: "many" })).toBe(false)
    expect(validate({ ...base, maxChips: -1 })).toBe(false)
    expect(validate({ ...base, table: { unknownFlag: true } })).toBe(false)
    expect(validate({ ...base, columns: [{ key: "name" }] })).toBe(false)
    expect(validate({ ...base, unknownProp: 1 })).toBe(false)
  })
})

describe("RelationshipPicker helpers", () => {
  it("displayText skips missing, null and empty fields (B26)", () => {
    expect(displayText({ id: 1, name: "Ann" }, ["name", "surname"])).toBe("Ann")
    expect(displayText({ a: "", b: null, c: "C", d: 4 }, ["a", "b", "c", "d"])).toBe("C 4")
    expect(displayText(undefined, ["name"])).toBe("")
  })

  it("selectedIds normalises the value", () => {
    expect(selectedIds(null)).toEqual([])
    expect(selectedIds(undefined)).toEqual([])
    expect(selectedIds(3)).toEqual([3])
    expect(selectedIds("a")).toEqual(["a"])
    expect(selectedIds([1, "b", null, {}])).toEqual([1, "b"])
  })
})

describe("RelationshipPicker binding and writes", () => {
  it("reads the bound value and options and follows updates", async () => {
    const view = await renderComponent(
      field({ options: { "@path": "/records" } }, { v: 2, records: RECORDS })
    )
    expect(chips()).toEqual(["Bob"])
    await view.push([dataModel("/v", 3)])
    expect(chips()).toEqual(["Carol"])
    await view.push([dataModel("/records/2/name", "Caroline")])
    expect(chips()).toEqual(["Caroline"])
    await view.push([dataModel("/v", null)])
    expect(chips()).toEqual([])
    expect(control()).toHaveTextContent("Vybrat customer...")
    expectNoRenderErrors(view)
  })

  it("single select writes the typed id, closes and fires changeAction", async () => {
    const view = await renderComponent(field())
    await openDialog(view)
    await view.user.click(within(row(1)).getByText("Alice"))
    expect(view.data("/v")).toBe(1)
    expect(dialog()).toBeNull()
    expect(chips()).toEqual(["Alice"])
    expect(control()).toHaveFocus()
    expect(actions(view)).toEqual([expect.objectContaining({ name: "changed" })])
    expect(actions(view)[0]?.context).toEqual({ value: 1 })
  })

  it("writes string ids as strings and uses valueField", async () => {
    const records = [
      { code: "a1", name: "Alpha" },
      { code: "b2", name: "Beta" },
    ]
    const view = await renderComponent(field({ options: records, valueField: "code" }))
    await openDialog(view)
    await view.user.click(within(dialog() as HTMLElement).getByText("Beta"))
    expect(view.data("/v")).toBe("b2")
    expect(chips()).toEqual(["Beta"])
  })

  it("a literal value changes locally and writes nothing", async () => {
    const view = await renderComponent(field({ value: 2 }, {}))
    expect(chips()).toEqual(["Bob"])
    await openDialog(view)
    await view.user.click(within(row(1)).getByText("Alice"))
    expect(chips()).toEqual(["Alice"])
    expect(view.data("/v")).toBeUndefined()
  })

  it("the Table keeps no selection column and never writes the picker value", async () => {
    const view = await renderComponent(field({}, { v: 2 }))
    const el = await openDialog(view)
    expect(within(el).queryAllByRole("checkbox")).toEqual([])
    expect(view.data("/v")).toBe(2)
  })
})

describe("RelationshipPicker chips", () => {
  it("shows maxChips chips and a +N badge (default 3)", async () => {
    await renderComponent(field({ mode: "multiple" }, { v: [1, 2, 3, 4, 5] }))
    expect(chips()).toEqual(["Alice", "Bob", "Carol"])
    expect(more()).toBe("+2")
  })

  it("follows maxChips", async () => {
    const view = await renderComponent(field({ mode: "multiple", maxChips: 1 }, { v: [1, 2, 3] }))
    expect(chips()).toEqual(["Alice"])
    expect(more()).toBe("+2")
    await view.push([dataModel("/v", [1])])
    expect(more()).toBeNull()
  })

  it("chip text joins chipDisplayFields and defaults to displayFields", async () => {
    const view = await renderComponent(field({ displayFields: ["name", "email"] }, { v: 1 }))
    expect(chips()).toEqual(["Alice alice@example.com"])
    expect(control().querySelector("[data-chip]")).toHaveAttribute(
      "title",
      "Alice alice@example.com"
    )
    view.unmount()
    await renderComponent(
      field({ displayFields: ["name", "email"], chipDisplayFields: ["email"] }, { v: 1 })
    )
    expect(chips()).toEqual(["alice@example.com"])
  })

  it("display text skips missing fields and falls back to the raw id", async () => {
    const records = [
      { id: 1, name: "Ann" },
      { id: 7, other: "x" },
    ]
    const view = await renderComponent(
      field(
        { mode: "multiple", options: records, chipDisplayFields: ["name", "surname"] },
        {
          v: [1, 7, 9],
        }
      )
    )
    expect(chips()).toEqual(["Ann", "7", "9"])
    expect(control()).not.toHaveTextContent("undefined")
    expectNoRenderErrors(view)
  })

  it("a chip remove button removes that id (click and Enter)", async () => {
    const view = await renderComponent(field({ mode: "multiple" }, { v: [1, 2, 3] }))
    await view.user.click(screen.getByRole("button", { name: "Odebrat Alice" }))
    expect(view.data("/v")).toEqual([2, 3])
    expect(dialog()).toBeNull()
    expect(control()).toHaveFocus()
    await view.user.tab()
    expect(screen.getByRole("button", { name: "Odebrat Bob" })).toHaveFocus()
    await view.user.keyboard("{Enter}")
    expect(view.data("/v")).toEqual([3])
    expect(dialog()).toBeNull()
    expect(actions(view).map((a) => a.context)).toEqual([{ value: [2, 3] }, { value: [3] }])
  })

  it("in single mode the chip remove writes null", async () => {
    const view = await renderComponent(field({}, { v: 2 }))
    await view.user.click(screen.getByRole("button", { name: "Odebrat Bob" }))
    expect(view.data("/v")).toBeNull()
    expect(chips()).toEqual([])
  })
})

describe("RelationshipPicker clear all", () => {
  it("is a named button that writes null in single mode (B27)", async () => {
    const view = await renderComponent(field({}, { v: 2 }))
    const button = screen.getByRole("button", { name: "Vymazat" })
    expect(button).toBe(clearButton())
    expect(button.tagName).toBe("BUTTON")
    expect(button).toHaveAttribute("type", "button")
    await view.user.click(button)
    expect(view.data("/v")).toBeNull()
    expect(dialog()).toBeNull()
    expect(clearButton()).toBeNull()
    expect(control()).toHaveFocus()
    expect(actions(view)[0]?.context).toEqual({ value: null })
  })

  it("writes [] in multiple mode and works by keyboard", async () => {
    const view = await renderComponent(field({ mode: "multiple", maxChips: 0 }, { v: [1, 2] }))
    expect(chips()).toEqual([])
    expect(more()).toBe("+2")
    control().focus()
    await view.user.tab()
    expect(clearButton()).toHaveFocus()
    await view.user.keyboard(" ")
    expect(view.data("/v")).toEqual([])
    expect(dialog()).toBeNull()
    expect(actions(view)[0]?.context).toEqual({ value: [] })
  })

  it("is not rendered without a value", async () => {
    await renderComponent(field())
    expect(clearButton()).toBeNull()
  })
})

describe("RelationshipPicker readOnly and disabled", () => {
  it("readOnly stays focusable, does not open and offers no remove or clear", async () => {
    const view = await renderComponent(field({ readOnly: true, mode: "multiple" }, { v: [1, 2] }))
    expect(control()).toHaveAttribute("aria-readonly", "true")
    expect(control()).toHaveAttribute("tabindex", "0")
    expect(chips()).toEqual(["Alice", "Bob"])
    expect(screen.queryByRole("button", { name: /Odebrat/ })).toBeNull()
    expect(clearButton()).toBeNull()
    await view.user.click(control())
    expect(dialog()).toBeNull()
    expect(control()).toHaveFocus()
    await view.user.keyboard("{Enter}")
    await view.user.keyboard(" ")
    expect(dialog()).toBeNull()
    expect(view.data("/v")).toEqual([1, 2])
    expect(view.dispatched).toEqual([])
  })

  it("bound readOnly and disabled apply at runtime", async () => {
    const view = await renderComponent(
      field(
        { readOnly: { "@path": "/ro" }, disabled: { "@path": "/off" } },
        { v: 1, ro: false, off: false }
      )
    )
    expect(clearButton()).not.toBeNull()
    await view.push([dataModel("/ro", true)])
    expect(clearButton()).toBeNull()
    expect(control()).toHaveAttribute("aria-readonly", "true")
    await view.push([dataModel("/ro", false), dataModel("/off", true)])
    expect(control()).toHaveAttribute("aria-disabled", "true")
    expect(control()).toHaveAttribute("tabindex", "-1")
    expect(clearButton()).toBeNull()
  })
})

describe("RelationshipPicker dialog, keyboard and ARIA", () => {
  it("opens a titled, described dialog the trigger controls", async () => {
    const view = await renderComponent(field(), { locale: "en" })
    expect(control()).toHaveAttribute("aria-expanded", "false")
    expect(control()).not.toHaveAttribute("aria-controls")
    const el = await openDialog(view)
    expect(el).toHaveAttribute("role", "dialog")
    expect(control()).toHaveAttribute("aria-expanded", "true")
    expect(control()).toHaveAttribute("aria-controls", el.id)
    expect(screen.getByRole("dialog", { name: "Select customer..." })).toBe(el)
    const description = document.getElementById(el.getAttribute("aria-describedby") ?? "")
    expect(description).toHaveTextContent("Choose one or more items from the list below.")
    expect(description).toHaveClass("sr-only")
    expect(el.style.maxWidth).toBe("98vw")
  })

  it("dialogWidth sets the dialog width", async () => {
    const view = await renderComponent(field({ dialogWidth: "800px" }))
    expect((await openDialog(view)).style.maxWidth).toBe("800px")
  })

  it("Tab focuses the trigger, Enter and Space open, Escape closes and returns focus", async () => {
    const view = await renderComponent(field())
    await view.user.tab()
    expect(control()).toHaveFocus()
    await view.user.keyboard("{Enter}")
    expect(dialog()).not.toBeNull()
    await view.user.keyboard("{Escape}")
    expect(dialog()).toBeNull()
    expect(control()).toHaveFocus()
    expect(control()).toHaveAttribute("aria-expanded", "false")
    await view.user.keyboard(" ")
    expect(dialog()).not.toBeNull()
    await view.user.click(screen.getByRole("button", { name: "Zavřít" }))
    expect(dialog()).toBeNull()
    expect(control()).toHaveFocus()
    expect(view.data("/v")).toBeNull()
  })

  it("the label names the trigger", async () => {
    await renderComponent(field())
    expect(screen.getByRole("combobox", { name: LABEL })).toBe(control())
  })

  it("has no axe violations closed with chips and with the dialog open", async () => {
    const view = await renderComponent(field({ mode: "multiple" }, { v: [1, 2, 3, 4] }))
    expect(await axe(view.container)).toHaveNoViolations()
    const el = await openDialog(view)
    expect(await axe(el)).toHaveNoViolations()
  })
})

describe("RelationshipPicker table pass-through", () => {
  it("defaults the columns to displayFields with capitalised titles", async () => {
    const view = await renderComponent(field({ displayFields: ["name", "email"] }))
    const el = await openDialog(view)
    const headers = within(el)
      .getAllByRole("columnheader")
      .map((h) => h.textContent ?? "")
    expect(headers.some((h) => h.includes("Name"))).toBe(true)
    expect(headers.some((h) => h.includes("Email"))).toBe(true)
  })

  it("renders custom columns", async () => {
    const view = await renderComponent(
      field({ columns: [{ key: "email", title: "Mail address" }] })
    )
    const el = await openDialog(view)
    const headers = within(el)
      .getAllByRole("columnheader")
      .map((h) => h.textContent ?? "")
    expect(headers.some((h) => h.includes("Mail address"))).toBe(true)
    expect(within(el).getByText("bob@example.com")).toBeInTheDocument()
  })

  it("passes the table flags", async () => {
    const view = await renderComponent(field())
    let el = await openDialog(view)
    expect(el.querySelector('[data-slot="table-search"]')).not.toBeNull()
    expect(el.querySelector('[data-slot="table-pagination"]')).not.toBeNull()
    view.unmount()
    const next = await renderComponent(field({ table: { showSearch: false, paginated: false } }))
    el = await openDialog(next)
    expect(el.querySelector('[data-slot="table-search"]')).toBeNull()
    expect(el.querySelector('[data-slot="table-pagination"]')).toBeNull()
  })

  it("createAction shows the create button and dispatches with no added context", async () => {
    const view = await renderComponent(
      field({ createAction: { event: { name: "create", context: { k: "v" } } } })
    )
    const el = await openDialog(view)
    const button = el.querySelector<HTMLElement>('[data-slot="table-create"]')
    expect(button).not.toBeNull()
    await view.user.click(button as HTMLElement)
    expect(actions(view)).toEqual([
      expect.objectContaining({ name: "create", context: { k: "v" } }),
    ])
    expect(view.data("/v")).toBeNull()
  })

  it("rowMenu dispatches rowMenuAction with actionId, rowKey and row, without picking", async () => {
    const view = await renderComponent(
      field({
        rowMenu: [{ id: "edit", label: "Edit" }],
        rowMenuAction: { event: { name: "menu" } },
      })
    )
    await openDialog(view)
    await view.user.click(within(row(2)).getByRole("button", { name: "Otevřít menu" }))
    await view.user.click(screen.getByRole("menuitem", { name: "Edit" }))
    expect(actions(view)).toEqual([
      expect.objectContaining({
        name: "menu",
        context: { actionId: "edit", rowKey: 2, row: RECORDS[1] },
      }),
    ])
    expect(view.data("/v")).toBeNull()
    expect(dialog()).not.toBeNull()
  })

  it("loading shows the table busy state", async () => {
    const view = await renderComponent(field({ loading: true }))
    const el = await openDialog(view)
    expect(el.querySelector('[aria-busy="true"]')).not.toBeNull()
  })
})

describe("RelationshipPicker checks", () => {
  it.each([
    ["cs", "Toto pole je povinné"],
    ["en", "This field is required"],
  ] as const)("required with no value shows its message after blur (%s)", async (locale, text) => {
    const view = await renderComponent(field({ required: true }), { locale })
    await view.user.tab()
    expect(screen.queryByText(text)).toBeNull()
    await view.user.tab()
    expect(screen.getByText(text)).toBeInTheDocument()
    expect(control()).toHaveAttribute("aria-invalid", "true")
    expect(await axe(view.container)).toHaveNoViolations()
  })

  it("in a Form, submit is blocked and the message appears", async () => {
    const view = await renderWithForm(
      surface(
        [
          { id: "root", component: FORM, child: "body" },
          { id: "body", component: "Column", children: ["picker", "send"] },
          {
            id: "picker",
            component: "RelationshipPicker",
            label: LABEL,
            options: RECORDS,
            value: { "@path": "/form/customer" },
            required: true,
          },
          {
            id: "send",
            component: "Button",
            child: "sendLabel",
            formRole: "submit",
            action: { event: { name: "send" } },
          },
          { id: "sendLabel", component: "Text", text: "Send" },
        ],
        { form: { customer: null } }
      )
    )
    await view.user.click(screen.getByRole("button", { name: "Send" }))
    expect(view.dispatched).toHaveLength(0)
    expect(screen.getByText("This field is required")).toBeInTheDocument()
  })
})

describe("RelationshipPicker locale", () => {
  it.each([
    ["cs", "Vybrat zákazníka...", "Odebrat Alice", "Vymazat"],
    ["en", "Select customer...", "Remove Alice", "Clear"],
  ] as const)("uses %s texts", async (locale, title, remove, clear) => {
    const entity = locale === "cs" ? "zákazníka" : "customer"
    const view = await renderComponent(field({ targetEntity: entity }), { locale })
    expect(control()).toHaveTextContent(title)
    await view.push([dataModel("/v", 1)])
    expect(screen.getByRole("button", { name: remove })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: clear })).toBe(clearButton())
    await openDialog(view)
    expect(screen.getByRole("dialog", { name: title })).toBe(dialog())
  })

  it("a custom placeholder replaces the default", async () => {
    await renderComponent(field({ placeholder: "Pick someone" }))
    expect(control()).toHaveTextContent("Pick someone")
  })
})

describe("RelationshipPicker multiple mode", () => {
  it("checkboxes write the typed id array, Done closes and returns focus", async () => {
    const view = await renderComponent(field({ mode: "multiple" }, { v: [] }))
    await openDialog(view)
    await view.user.click(rowCheckbox(1))
    expect(view.data("/v")).toEqual([1])
    await view.user.click(rowCheckbox(2))
    expect(view.data("/v")).toEqual([1, 2])
    await view.user.click(rowCheckbox(1))
    expect(view.data("/v")).toEqual([2])
    expect(chips()).toEqual(["Bob"])
    expect(actions(view).map((a) => a.context)).toEqual([
      { value: [1] },
      { value: [1, 2] },
      { value: [2] },
    ])
    expect(dialog()).not.toBeNull()
    await view.user.click(doneButton() as HTMLElement)
    expect(dialog()).toBeNull()
    expect(control()).toHaveFocus()
  })

  it("checkboxes start from the value", async () => {
    const view = await renderComponent(field({ mode: "multiple" }, { v: [2, 3] }))
    await openDialog(view)
    expect(checkedKeys()).toEqual(["2", "3"])
  })

  it("writes nothing without a change and follows an external update", async () => {
    const view = await renderComponent(field({ mode: "multiple" }, { v: [2, 3] }))
    const before = view.data("/v")
    await openDialog(view)
    await view.push([dataModel("/v", [1])])
    expect(checkedKeys()).toEqual(["1"])
    expect(chips()).toEqual(["Alice"])
    await view.user.click(doneButton() as HTMLElement)
    expect(view.data("/v")).toEqual([1])
    expect(view.dispatched).toEqual([])
    view.unmount()
    const next = await renderComponent(field({ mode: "multiple" }, { v: [2, 3] }))
    await openDialog(next)
    await next.user.click(doneButton() as HTMLElement)
    expect(next.data("/v")).toEqual(before)
    expect(next.dispatched).toEqual([])
  })

  it("a row without a valueField id writes nothing (no-change guard)", async () => {
    const records = [{ id: 1, name: "Alice" }, { name: "Nobody" }]
    const view = await renderComponent(field({ mode: "multiple", options: records }, { v: [1] }))
    const el = await openDialog(view)
    const tr = within(el).getByText("Nobody").closest("tr") as HTMLElement
    await view.user.click(within(tr).getByRole("checkbox"))
    expect(view.data("/v")).toEqual([1])
    expect(view.dispatched).toEqual([])
  })

  it("keeps a selected id missing from options", async () => {
    const view = await renderComponent(field({ mode: "multiple" }, { v: [9] }))
    await openDialog(view)
    await view.user.click(rowCheckbox(1))
    expect(view.data("/v")).toEqual([9, 1])
    expect(chips()).toEqual(["9", "Alice"])
  })

  it("writes string ids as strings", async () => {
    const records = [
      { id: "a", name: "Alpha" },
      { id: "b", name: "Beta" },
    ]
    const view = await renderComponent(field({ mode: "multiple", options: records }, { v: [] }))
    await openDialog(view)
    await view.user.click(rowCheckbox("a"))
    expect(view.data("/v")).toEqual(["a"])
    expect(chips()).toEqual(["Alpha"])
  })

  it("a literal value changes locally and writes nothing", async () => {
    const view = await renderComponent(field({ mode: "multiple", value: [1] }, {}))
    await openDialog(view)
    await view.user.click(rowCheckbox(2))
    expect(chips()).toEqual(["Alice", "Bob"])
    expect(checkedKeys()).toEqual(["1", "2"])
    expect(view.data("/v")).toBeUndefined()
  })

  it("required with an empty array shows its message after the dialog closes", async () => {
    const view = await renderComponent(field({ mode: "multiple", required: true }, { v: [] }), {
      locale: "en",
    })
    await openDialog(view)
    expect(screen.queryByText("This field is required")).toBeNull()
    await view.user.click(doneButton() as HTMLElement)
    expect(screen.getByText("This field is required")).toBeInTheDocument()
    expect(control()).toHaveAttribute("aria-invalid", "true")
  })

  it("has no axe violations with the multiple dialog open", async () => {
    const view = await renderComponent(field({ mode: "multiple" }, { v: [1, 2] }))
    const el = await openDialog(view)
    expect(await axe(el)).toHaveNoViolations()
  })
})

describe("RelationshipPicker dialog vs dropdown", () => {
  it("the default variant opens a dialog", async () => {
    const view = await renderComponent(field({ dialogWidth: "640px" }))
    expect(control()).toHaveAttribute("aria-haspopup", "dialog")
    const el = await openDialog(view)
    expect(dropdown()).toBeNull()
    expect(el.style.maxWidth).toBe("640px")
    expect(control()).toHaveAttribute("aria-controls", el.id)
  })

  it("the dropdown variant opens a sized popover; a row click writes and closes", async () => {
    const view = await renderComponent(field({ variant: "dropdown", dialogWidth: "640px" }))
    expect(control()).toHaveAttribute("aria-haspopup", "listbox")
    const el = await openOverlay(view)
    expect(dialog()).toBeNull()
    expect(el).toBe(dropdown())
    expect(el).toHaveClass("w-[90vw]", "max-w-[800px]")
    expect(el.style.maxWidth).toBe("")
    expect(el.querySelector('[data-slot="relationship-body"]')).toHaveClass("max-h-[400px]")
    expect(control()).toHaveAttribute("aria-expanded", "true")
    expect(control()).toHaveAttribute("aria-controls", el.id)
    expect(doneButton()).toBeNull()
    await view.user.click(within(row(1)).getByText("Alice"))
    expect(view.data("/v")).toBe(1)
    expect(dropdown()).toBeNull()
    expect(control()).toHaveFocus()
    expect(actions(view)[0]?.context).toEqual({ value: 1 })
  })

  it("the dropdown opens with Enter and Space and Escape closes it", async () => {
    const view = await renderComponent(field({ variant: "dropdown" }))
    await view.user.tab()
    await view.user.keyboard("{Enter}")
    expect(dropdown()).not.toBeNull()
    await view.user.keyboard("{Escape}")
    expect(dropdown()).toBeNull()
    expect(control()).toHaveFocus()
    await view.user.keyboard(" ")
    expect(dropdown()).not.toBeNull()
  })

  it("the dropdown in multiple mode writes the array and Done closes it", async () => {
    const view = await renderComponent(field({ variant: "dropdown", mode: "multiple" }, { v: [3] }))
    await openOverlay(view)
    expect(checkedKeys()).toEqual(["3"])
    await view.user.click(rowCheckbox(2))
    expect(view.data("/v")).toEqual([3, 2])
    expect(dropdown()).not.toBeNull()
    await view.user.click(doneButton() as HTMLElement)
    expect(dropdown()).toBeNull()
    expect(control()).toHaveFocus()
  })

  it("a readOnly dropdown does not open", async () => {
    const view = await renderComponent(field({ variant: "dropdown", readOnly: true }, { v: 1 }))
    await view.user.click(control())
    await view.user.keyboard("{Enter}")
    expect(dropdown()).toBeNull()
    expect(view.data("/v")).toBe(1)
  })

  it("has no axe violations with the dropdown open", async () => {
    const view = await renderComponent(field({ variant: "dropdown" }, { v: 1 }))
    const el = await openOverlay(view)
    expect(await axe(el)).toHaveNoViolations()
  })
})

describe("RelationshipPicker searchAction", () => {
  it("uses a 300 ms debounce", () => {
    expect(SEARCH_DEBOUNCE_MS).toBe(300)
  })

  it("dispatches {query} once, 300 ms after the last key", async () => {
    const view = await renderComponent(field({ searchAction: SEARCH }))
    await openDialog(view)
    useFakeClock()
    const user = fastUser()
    await user.click(searchInput())
    await user.keyboard("a")
    await advance(200)
    await user.keyboard("l")
    await advance(200)
    expect(searches(view)).toHaveLength(0)
    await advance(100)
    await vi.waitFor(() => expect(searches(view)).toHaveLength(1))
    expect(searches(view)[0]?.context).toEqual({ query: "al" })
    await advance(1000)
    expect(searches(view)).toHaveLength(1)
  })

  it("hides the table search and does not filter rows locally", async () => {
    const view = await renderComponent(field({ searchAction: SEARCH }))
    const el = await openDialog(view)
    expect(el.querySelectorAll('[data-slot="table-search"]')).toHaveLength(1)
    await view.user.type(searchInput(), "Alice")
    expect(searchInput()).toHaveValue("Alice")
    expect(row(2)).toBeInTheDocument()
  })

  it("sends nothing after an unmount within the debounce", async () => {
    const view = await renderComponent(field({ searchAction: SEARCH }))
    await openDialog(view)
    useFakeClock()
    const user = fastUser()
    await user.click(searchInput())
    await user.keyboard("al")
    view.unmount()
    await advance(1000)
    expect(searches(view)).toHaveLength(0)
  })

  it("without searchAction the table search filters locally", async () => {
    const view = await renderComponent(field())
    const el = await openDialog(view)
    const input = el.querySelector<HTMLElement>('[data-slot="table-search"] input')
    await view.user.type(input as HTMLElement, "Alice")
    await vi.waitFor(() => expect(el.querySelector('tbody tr[data-row-key="2"]')).toBeNull())
    expect(row(1)).toBeInTheDocument()
    expect(view.dispatched).toEqual([])
  })
})

describe("RelationshipPicker record cache", () => {
  it("a multiple chip keeps its label after options change", async () => {
    const view = await renderComponent(
      field({ mode: "multiple", options: { "@path": "/opts" } }, { opts: RECORDS, v: [1] })
    )
    expect(chips()).toEqual(["Alice"])
    await view.push([dataModel("/opts", [{ id: 7, name: "Zed" }])])
    expect(chips()).toEqual(["Alice"])
    await openDialog(view)
    await view.user.click(rowCheckbox(7))
    expect(view.data("/v")).toEqual([1, 7])
    expect(chips()).toEqual(["Alice", "Zed"])
  })

  it("a single chip keeps its label after options change", async () => {
    const view = await renderComponent(
      field({ options: { "@path": "/opts" } }, { opts: RECORDS, v: 1 })
    )
    await view.push([dataModel("/opts", [{ id: 7, name: "Zed" }])])
    expect(chips()).toEqual(["Alice"])
  })

  it("a valueField change resets the cache", async () => {
    const messages = field({ options: { "@path": "/opts" } }, { opts: RECORDS, v: 1 })
    const view = await renderComponent(messages)
    expect(chips()).toEqual(["Alice"])
    const update = messages[1] as { updateComponents: { components: Record<string, unknown>[] } }
    const [root] = update.updateComponents.components
    await view.push([
      {
        version: "1.0",
        updateComponents: { surfaceId: SURFACE, components: [{ ...root, valueField: "code" }] },
      },
      dataModel("/opts", []),
    ])
    expect(chips()).toEqual(["1"])
  })
})

describe("RelationshipPicker loading", () => {
  it("follows a bound loading flag", async () => {
    const view = await renderComponent(
      field({ loading: { "@path": "/busy" } }, { v: null, busy: false })
    )
    const el = await openDialog(view)
    expect(el.querySelector('[aria-busy="true"]')).toBeNull()
    await view.push([dataModel("/busy", true)])
    expect(el.querySelector('[aria-busy="true"]')).not.toBeNull()
    await view.push([dataModel("/busy", false)])
    expect(el.querySelector('[aria-busy="true"]')).toBeNull()
  })
})

describe("RelationshipPicker part 2 locale", () => {
  it.each([
    ["cs", "zákazníka", "Vybrat zákazníka...", "Hotovo", "Hledat..."],
    ["en", "customer", "Select customer...", "Done", "Search..."],
  ] as const)("uses %s texts", async (locale, entity, title, done, search) => {
    const view = await renderComponent(
      field({
        targetEntity: entity,
        variant: "dropdown",
        mode: "multiple",
        searchAction: SEARCH,
      }),
      { locale }
    )
    const el = await openOverlay(view)
    expect(el).toHaveAttribute("aria-label", title)
    expect(doneButton()).toHaveTextContent(done)
    expect(searchInput()).toHaveAttribute("placeholder", search)
    expect(searchInput()).toHaveAttribute("aria-label", search)
  })
})
