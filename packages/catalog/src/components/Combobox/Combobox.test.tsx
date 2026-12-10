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
import { schema } from "@tswebui/schemas/components/Combobox/schema"
import { ComponentId, componentSchema } from "@tswebui/schemas/schema/common"
import { compileComponentSchema } from "@tswebui/schemas/schema/testing"
import type { ReactNode } from "react"
import { type Static, Type } from "typebox"
import { describe, expect, onTestFinished, vi } from "vitest"
import { axe } from "vitest-axe"
import { createCatalogClientState } from "../../functions/clientState"
import { createCatalogFunctionRegistry } from "../../functions/impl"
import {
  getLanguage,
  type Language,
  LOCALE_STORAGE_KEY,
  setLocale,
  toLocaleTag,
} from "../../runtime/locale"
import { OverlayProvider } from "../../runtime/overlay"
import { examplePath } from "../../testing/examplePath"
import { componentHarness, renderComponent } from "../../testing/renderComponent"
import { it } from "../../testing/testGuard"
import ComboboxDefinition from "./index"

// Combobox (C27). architecture.md §10.2 mapping: (1) schema and both examples below; (2) bound
// read of value, options, loading, disabled and readOnly; (3) 2W write of the typed value on
// select, custom values, clear writes null, a literal value writes nothing; (4) exact
// changeAction, enterAction, escapeAction and searchAction payloads; (5) the implicit required
// check, an explicit numeric check, Form submit gated by the checks; (6) keyboard (Enter, Space,
// arrows, Escape two-stage, Tab to the clear button) and ARIA (role=combobox, aria-expanded,
// aria-controls, aria-required, aria-invalid, aria-readonly); (7) vitest-axe closed, open, with
// the clear button and the loading indicator; (8) cs and en texts.
//
// searchAction's coalesceKey is an option of the client queue and never reaches the wire messages
// in `view.dispatched`; its forwarding is covered by the renderer's widgetApi.test.tsx.

type Message = Record<string, unknown>

// JSON files are outside the tsconfig file list, so the examples are read with fs.
const loadExample = (name: string): Message[] =>
  JSON.parse(readFileSync(examplePath("Combobox", name), "utf8")) as Message[]

const full = loadExample("full")

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
const SURFACE = "combobox"
const LABEL = "City"
const BOUND = { "@path": "/choice" }
const OPTIONS = [
  { label: "One", value: 1 },
  { label: "Two", value: 2 },
  { label: "Yes", value: true },
  { label: "No", value: false },
  { label: "Text", value: "text", description: "A string value" },
  { label: "Retired", value: "old", disabled: true },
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

/** A Combobox root labelled "City" over OPTIONS, bound to /choice unless overridden. */
const field = (
  props: Record<string, unknown> = {},
  data: Record<string, unknown> = { choice: null }
) =>
  surface(
    [
      {
        id: "root",
        component: "Combobox",
        label: LABEL,
        options: OPTIONS,
        value: BOUND,
        ...props,
      },
    ],
    data
  )

/** The trigger button (the cmdk search input is a combobox too, and while the modal popover is
 * open the rest of the page is aria-hidden). */
const control = (): HTMLElement => {
  const el = document.querySelector<HTMLElement>('button[role="combobox"][aria-haspopup="listbox"]')
  if (el === null) throw new Error("trigger not found")
  return el
}
const popover = (): HTMLElement | null =>
  document.querySelector<HTMLElement>('[data-slot="popover-content"]')
const searchBox = (): HTMLInputElement =>
  within(popover() as HTMLElement).getByRole("combobox") as HTMLInputElement
/** The option item labelled `label` (its accessible name may include the description). */
const option = (label: string): HTMLElement =>
  screen.getByRole("option", { name: new RegExp(`^${label}`) })
/** The text shown in the trigger. */
const shown = (): string => document.getElementById(`${control().id}-value`)?.textContent ?? ""
/** Labels of the listed options, in order. */
const optionLabels = (): string[] =>
  screen
    .queryAllByRole("option")
    .map((o) => o.querySelector("span > span")?.textContent ?? o.textContent ?? "")
const clearButton = (): HTMLElement | null => document.querySelector<HTMLElement>("[data-clear]")

async function openList(view: RenderA2UIResult): Promise<void> {
  await view.user.click(control())
  expect(popover()).not.toBeNull()
}

async function closeList(view: RenderA2UIResult): Promise<void> {
  await view.user.keyboard("{Escape}")
  expect(popover()).toBeNull()
}

// --- Test-local Form stub (RF4) ---------------------------------------------------------------

const FORM = "_ComboboxTestForm"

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

type StubHarness = {
  readonly registry: ReturnType<typeof createRegistry>
  readonly catalog: ReturnType<typeof buildCatalog>
  readonly bindingMap: ReturnType<typeof buildBindingMap>
}
let stubHarness: StubHarness | undefined

function getStubHarness(): StubHarness {
  if (stubHarness !== undefined) return stubHarness
  const h = componentHarness()
  const schemas = [...h.schemas, { name: FORM, schema: formStubSchema }]
  stubHarness = {
    registry: createRegistry([...h.components, defineComponent({ name: FORM, impl: FormStub })]),
    catalog: buildCatalog(schemas),
    bindingMap: buildBindingMap(schemas),
  }
  return stubHarness
}

/** Like `renderComponent`, with the Form stub registered. */
async function renderWithForm(
  messages: readonly unknown[],
  locale: Language = "cs"
): Promise<RenderA2UIResult> {
  const { registry, catalog, bindingMap } = getStubHarness()
  const previous = getLanguage()
  setLocale(locale)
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
    locale: toLocaleTag(locale),
    wrapper,
  })
}

const AT_MOST_ONE = {
  condition: { "@call": "numeric", args: { value: { "@path": "/form/choice" }, max: 1 } },
  message: "At most one.",
}

/** A Form stub with a Combobox "City" and a submit Button "Send". */
function formDef(fieldProps: Record<string, unknown> = {}) {
  return surface(
    [
      { id: "root", component: FORM, child: "body" },
      { id: "body", component: "Column", children: ["choice", "send"] },
      {
        id: "choice",
        component: "Combobox",
        label: LABEL,
        options: OPTIONS,
        value: { "@path": "/form/choice" },
        ...fieldProps,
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
    { form: { choice: null } }
  )
}

const dispatchedNames = (view: RenderA2UIResult): string[] =>
  view.dispatched.map((message) => message.action.name)

type PropJson = { description?: string; default?: unknown; enum?: unknown[]; type?: unknown }
type PropsPart = {
  required?: string[]
  properties?: Record<string, PropJson & { $ref?: string; anyOf?: unknown[] }>
}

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
  throw new Error("Combobox props not found in schema")
}

const SEARCH = { event: { name: "searchCities", context: { field: "city" } } }

/** A server-search Combobox: options bound to /cities, searchAction SEARCH. */
const serverField = (props: Record<string, unknown> = {}, data: Record<string, unknown> = {}) =>
  field(
    { options: { "@path": "/cities" }, searchAction: SEARCH, ...props },
    { choice: null, cities: OPTIONS, ...data }
  )

const searches = (view: RenderA2UIResult) =>
  view.dispatched.filter((message) => message.action.name === "searchCities")

/**
 * Fakes only the timeouts (the debounce), after the list opened. The clock still follows real
 * time (Testing Library's async wrapper waits on a 0 ms timeout), so "not yet" assertions keep a
 * margin of 100 ms below the 300 ms debounce.
 */
function useFakeClock(): void {
  vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["setTimeout", "clearTimeout"] })
  onTestFinished(() => {
    vi.useRealTimers()
  })
}

/** A user-event instance that drives the fake clock (0 ms between keys). */
const fastUser = () => userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) })

async function advance(ms: number): Promise<void> {
  await act(async () => {
    vi.advanceTimersByTime(ms)
  })
}

describe("Combobox schema and examples", () => {
  it("registers under the name Combobox", () => {
    expect(ComboboxDefinition.name).toBe("Combobox")
  })

  it("the full example shows the bound typed value's label", async () => {
    await renderComponent(full)
    expect(shown()).toBe("Prague")
  })

  it("matches the C27 props table", () => {
    const part = propsPart(schema)
    const props = part.properties ?? {}
    expect(part.required).toEqual(["component", "options"])
    expect(props.options).toBeDefined()
    expect(props.value?.$ref).toContain("DynamicValue")
    expect(props.value?.default).toBeNull()
    expect(props.placeholder?.$ref).toContain("DynamicString")
    expect(props.notFoundMessage?.$ref).toContain("DynamicString")
    expect(props.allowCustom?.type).toBe("boolean")
    expect(props.allowCustom?.default).toBe(false)
    expect(props.clearable?.type).toBe("boolean")
    expect(props.clearable?.default).toBe(false)
    expect(props.searchAction).toBeDefined()
    expect(props.loading?.$ref).toContain("DynamicBoolean")
    expect(props.loading?.default).toBe(false)
    expect(props.minQueryLength?.type).toBe("number")
    expect(props.minQueryLength?.default).toBe(1)
    expect(props.label?.$ref).toContain("DynamicString")
    for (const name of [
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

  it("validates props", () => {
    const validate = compileComponentSchema(schema)
    const base = { id: "c", component: "Combobox", options: ["a", "b"] }
    expect(validate(base)).toBe(true)
    expect(validate({ id: "c", component: "Combobox" })).toBe(false)
    expect(validate({ ...base, clearable: "yes" })).toBe(false)
    expect(validate({ ...base, minQueryLength: -1 })).toBe(false)
    expect(validate({ ...base, unknownProp: 1 })).toBe(false)
    expect(validate({ ...base, options: { "@path": "/opts" } })).toBe(true)
    expect(
      validate({
        ...base,
        label: LABEL,
        options: OPTIONS,
        value: BOUND,
        placeholder: "Pick",
        notFoundMessage: "None",
        allowCustom: true,
        clearable: true,
        searchAction: SEARCH,
        loading: { "@path": "/loading" },
        minQueryLength: 2,
        required: true,
        disabled: { "@path": "/d" },
        readOnly: false,
        hint: "h",
        error: { "@path": "/e" },
        hideLabel: false,
        autofocus: false,
        "@checks": [{ condition: BOUND, message: "m" }],
        changeAction: { event: { name: "c" } },
        enterBehavior: "none",
        enterAction: { event: { name: "e" } },
        escapeAction: { event: { name: "x" } },
        excludeFromSubmit: true,
        visible: true,
      })
    ).toBe(true)
  })
})

describe("Combobox binding and writes", () => {
  it("reads the bound value and follows external updates", async () => {
    const view = await renderComponent(field({}, { choice: 2 }))
    expect(shown()).toBe("Two")
    await view.push([dataModel("/choice", "text")])
    expect(shown()).toBe("Text")
    await view.push([dataModel("/choice", null)])
    expect(shown()).toBe("Vyberte...")
    expectNoRenderErrors(view)
  })

  it.each([
    [false, "No"],
    [true, "Yes"],
    [0, "0"],
    ["unknown", "unknown"],
    [42, "42"],
  ])("shows %s as %s, not as the placeholder", async (value, label) => {
    await renderComponent(field({}, { choice: value }))
    expect(shown()).toBe(label)
    expect(control()).not.toHaveTextContent("Vyberte...")
  })

  it("selection writes the typed value, closes and clears the search", async () => {
    const view = await renderComponent(field())
    await openList(view)
    expect(searchBox()).toHaveFocus()
    await view.user.keyboard("on")
    await view.user.click(option("One"))
    expect(view.data("/choice")).toBe(1)
    expect(popover()).toBeNull()
    expect(shown()).toBe("One")
    expect(control()).toHaveFocus()

    await openList(view)
    expect(searchBox()).toHaveValue("")
    expect(option("One")).toHaveAttribute("data-checked")
    await view.user.click(option("Yes"))
    expect(view.data("/choice")).toBe(true)
    await openList(view)
    await view.user.click(option("No"))
    expect(view.data("/choice")).toBe(false)
    expect(shown()).toBe("No")
    await openList(view)
    await view.user.click(option("Text"))
    expect(view.data("/choice")).toBe("text")
  })

  it("matches values strictly: the string '1' is not the number 1", async () => {
    const view = await renderComponent(field({}, { choice: "1" }))
    expect(shown()).toBe("1")
    await openList(view)
    expect(option("One")).not.toHaveAttribute("data-checked")
  })

  it("options with duplicate labels are selectable independently", async () => {
    const view = await renderComponent(
      field({
        options: [
          { label: "Same", value: 1 },
          { label: "Same", value: 2 },
        ],
      })
    )
    await openList(view)
    const [, second] = screen.getAllByRole("option", { name: "Same" })
    await view.user.click(second as HTMLElement)
    expect(view.data("/choice")).toBe(2)
    await openList(view)
    const [first, again] = screen.getAllByRole("option", { name: "Same" })
    expect(first).not.toHaveAttribute("data-checked")
    expect(again).toHaveAttribute("data-checked")
  })

  it("search filters options case-insensitively by label", async () => {
    const view = await renderComponent(field())
    await openList(view)
    await view.user.keyboard("TE")
    expect(optionLabels()).toEqual(["Text"])
  })

  it("adds a custom value with allowCustom (click and Enter)", async () => {
    const view = await renderComponent(field({ allowCustom: true }))
    await openList(view)
    await view.user.keyboard("  Zlín ")
    const custom = screen.getByRole("option", { name: 'Použít: "Zlín"' })
    await view.user.click(custom)
    expect(view.data("/choice")).toBe("Zlín")
    expect(popover()).toBeNull()
    expect(shown()).toBe("Zlín")

    await openList(view)
    expect(searchBox()).toHaveValue("")
    await view.user.keyboard("Kolín{Enter}")
    expect(view.data("/choice")).toBe("Kolín")
    expect(popover()).toBeNull()
  })

  it("offers no custom item when the search equals an option label", async () => {
    const view = await renderComponent(field({ allowCustom: true }))
    await openList(view)
    await view.user.keyboard("one")
    expect(optionLabels()).toEqual(["One"])
    expect(screen.queryByRole("option", { name: /Použít/ })).toBeNull()
    // A partial match still offers the custom item next to the matches.
    await view.user.keyboard("{Backspace}")
    expect(screen.getByRole("option", { name: 'Použít: "on"' })).toBeInTheDocument()
  })

  it("without allowCustom an unmatched search shows the not-found text", async () => {
    const view = await renderComponent(field())
    await openList(view)
    await view.user.keyboard("Zlín")
    expect(screen.queryByRole("option")).toBeNull()
    expect(screen.getByText("Nenalezeno.")).toBeInTheDocument()
  })

  it("notFoundMessage overrides the not-found text", async () => {
    const view = await renderComponent(field({ notFoundMessage: "No such city." }))
    await openList(view)
    await view.user.keyboard("zzz")
    expect(screen.getByText("No such city.")).toBeInTheDocument()
  })

  it("renders bound options and follows their updates", async () => {
    const view = await renderComponent(
      field(
        { options: { "@path": "/opts" } },
        { choice: null, opts: [{ label: "Alpha", value: 10 }] }
      )
    )
    await view.push([
      dataModel("/opts", [
        { label: "Alpha", value: 10 },
        { label: "Beta", value: 20 },
      ]),
    ])
    await openList(view)
    expect(optionLabels()).toEqual(["Alpha", "Beta"])
    await view.user.click(option("Beta"))
    expect(view.data("/choice")).toBe(20)
  })

  it("a disabled option cannot be chosen", async () => {
    const view = await renderComponent(field({ changeAction: { event: { name: "changed" } } }))
    await openList(view)
    const retired = option("Retired")
    expect(retired).toHaveAttribute("aria-disabled", "true")
    await view.user.click(retired)
    expect(view.data("/choice")).toBeNull()
    expect(view.dispatched).toHaveLength(0)
  })

  it("a literal value changes locally and writes nothing", async () => {
    const view = await renderComponent(field({ value: 1 }, { other: 1 }))
    expect(shown()).toBe("One")
    await openList(view)
    await view.user.click(option("Two"))
    expect(shown()).toBe("Two")
    expect(view.data("/")).toEqual({ other: 1 })
  })

  it("readOnly does not open, has no clear button or chevron, stays focusable", async () => {
    const view = await renderComponent(
      field(
        { readOnly: true, clearable: true, changeAction: { event: { name: "changed" } } },
        { choice: 1 }
      )
    )
    expect(control()).toHaveAttribute("aria-readonly", "true")
    expect(control()).toHaveClass("pr-3")
    expect(clearButton()).toBeNull()
    expect(control().querySelector("svg")).toBeNull()
    await view.user.tab()
    expect(control()).toHaveFocus()
    await view.user.click(control())
    expect(popover()).toBeNull()
    for (const key of ["{Enter}", " "]) {
      await view.user.keyboard(key)
      expect(popover(), key).toBeNull()
    }
    expect(control()).toHaveAttribute("aria-expanded", "false")
    expect(view.data("/choice")).toBe(1)
    expect(view.dispatched).toHaveLength(0)
  })

  it("bound readOnly applies at runtime", async () => {
    const view = await renderComponent(
      field({ readOnly: { "@path": "/ro" } }, { choice: null, ro: true })
    )
    expect(control()).toHaveAttribute("aria-readonly", "true")
    await view.push([dataModel("/ro", false)])
    expect(control()).not.toHaveAttribute("aria-readonly")
    await openList(view)
    await view.user.click(option("Two"))
    expect(view.data("/choice")).toBe(2)
  })

  it("bound disabled is not focusable and does not open", async () => {
    const view = await renderComponent(
      field({ disabled: { "@path": "/off" }, clearable: true }, { choice: 1, off: true })
    )
    expect(control()).toBeDisabled()
    expect(clearButton()).toBeNull()
    await view.user.tab()
    expect(control()).not.toHaveFocus()
    await view.user.click(control())
    expect(popover()).toBeNull()
    await view.push([dataModel("/off", false)])
    expect(control()).toBeEnabled()
    expect(clearButton()).not.toBeNull()
  })

  it("warns once for non-array options", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    onTestFinished(() => warn.mockRestore())
    const view = await renderComponent(field({ options: { "@path": "/opts" } }, { opts: "nope" }))
    await view.push([dataModel("/opts", "still")])
    expect(warn.mock.calls.filter((c) => String(c[0]).includes("not an array"))).toHaveLength(1)
  })
})

describe("Combobox clear", () => {
  const CHANGE = { event: { name: "cityChanged", context: { field: "city" } } }

  it("the clear button writes null and fires changeAction", async () => {
    const view = await renderComponent(
      field({ clearable: true, changeAction: CHANGE }, { choice: 2 })
    )
    const button = screen.getByRole("button", { name: "Vymazat" })
    expect(button).toBe(clearButton())
    expect(control().contains(button)).toBe(false)
    await view.user.click(button)
    expect(view.data("/choice")).toBeNull()
    expect(shown()).toBe("Vyberte...")
    expect(clearButton()).toBeNull()
    expect(popover()).toBeNull()
    expect(view.dispatched).toHaveLength(1)
    expect(view.dispatched[0]?.action.context).toEqual({ field: "city", value: null })
  })

  it("is reachable by keyboard: Tab from the trigger, Enter clears, focus returns", async () => {
    const view = await renderComponent(field({ clearable: true }, { choice: false }))
    await view.user.tab()
    expect(control()).toHaveFocus()
    await view.user.tab()
    expect(clearButton()).toHaveFocus()
    await view.user.keyboard("{Enter}")
    expect(view.data("/choice")).toBeNull()
    expect(control()).toHaveFocus()
    expect(popover()).toBeNull()
  })

  it("is not rendered without a value or without clearable", async () => {
    const view = await renderComponent(field({ clearable: true }))
    expect(clearButton()).toBeNull()
    await view.push([dataModel("/choice", 0)])
    expect(clearButton()).not.toBeNull()
  })

  it("is not rendered when clearable is off", async () => {
    await renderComponent(field({}, { choice: 1 }))
    expect(clearButton()).toBeNull()
  })
})

describe("Combobox actions", () => {
  const CHANGE = { event: { name: "cityChanged", context: { field: "city" } } }

  it("changeAction fires on select with the typed value", async () => {
    const view = await renderComponent(field({ changeAction: CHANGE }))
    await openList(view)
    await view.user.click(option("One"))
    await openList(view)
    await view.user.click(option("No"))
    expect(view.dispatched).toHaveLength(2)
    const [first, second] = view.dispatched
    expect(first?.action.name).toBe("cityChanged")
    expect(first?.action.sourceComponentId).toBe("root")
    expect(first?.action.surfaceId).toBe(SURFACE)
    expect(first?.action.context).toEqual({ field: "city", value: 1 })
    expect(second?.action.context).toEqual({ field: "city", value: false })
  })

  it("enterAction dispatches with the value and does not open the list", async () => {
    const view = await renderComponent(
      field({ enterAction: { event: { name: "cityEnter" } } }, { choice: true })
    )
    await view.user.tab()
    await view.user.keyboard("{Enter}")
    expect(popover()).toBeNull()
    expect(dispatchedNames(view)).toEqual(["cityEnter"])
    expect(view.dispatched[0]?.action.context).toEqual({ value: true })
    // Space still opens the list.
    await view.user.keyboard(" ")
    expect(popover()).not.toBeNull()
  })

  it("escapeAction on the closed trigger dispatches with the value", async () => {
    const view = await renderComponent(
      field({ escapeAction: { event: { name: "cityEscape" } } }, { choice: 2 })
    )
    await view.user.tab()
    await view.user.keyboard("{Escape}")
    expect(dispatchedNames(view)).toEqual(["cityEscape"])
    expect(view.dispatched[0]?.action.context).toEqual({ value: 2 })
    expect(view.data("/choice")).toBe(2)
  })

  it("Escape is two-stage: the first clears the search, the second closes", async () => {
    const view = await renderComponent(
      field({ escapeAction: { event: { name: "cityEscape" } } }, { choice: null })
    )
    await openList(view)
    await view.user.keyboard("xy")
    expect(searchBox()).toHaveValue("xy")
    await view.user.keyboard("{Escape}")
    expect(searchBox()).toHaveValue("")
    expect(popover()).not.toBeNull()
    expect(optionLabels()).toHaveLength(OPTIONS.length)
    await view.user.keyboard("{Escape}")
    expect(popover()).toBeNull()
    expect(control()).toHaveFocus()
    expect(view.dispatched).toHaveLength(0)
  })
})

describe("Combobox server search", () => {
  it("fires searchAction once, 300 ms after typing, with the latest query", async () => {
    const view = await renderComponent(serverField())
    await openList(view)
    useFakeClock()
    const user = fastUser()
    await user.keyboard("pra")
    await advance(200)
    expect(searches(view)).toHaveLength(0)
    await advance(100)
    await vi.waitFor(() => expect(searches(view)).toHaveLength(1))
    const [message] = searches(view)
    expect(message?.action.context).toEqual({ field: "city", query: "pra" })
    expect(message?.action.sourceComponentId).toBe("root")
    await advance(1000)
    expect(searches(view)).toHaveLength(1)
  })

  it("restarts the debounce on every key", async () => {
    const view = await renderComponent(serverField())
    await openList(view)
    useFakeClock()
    const user = fastUser()
    await user.keyboard("p")
    await advance(200)
    await user.keyboard("r")
    await advance(200)
    expect(searches(view)).toHaveLength(0)
    await advance(100)
    await vi.waitFor(() => expect(searches(view)).toHaveLength(1))
    expect(searches(view)[0]?.action.context).toEqual({ field: "city", query: "pr" })
  })

  it("does not fire below minQueryLength", async () => {
    const view = await renderComponent(serverField({ minQueryLength: 3 }))
    await openList(view)
    useFakeClock()
    const user = fastUser()
    await user.keyboard("pr")
    await advance(1000)
    expect(searches(view)).toHaveLength(0)
    await user.keyboard("a")
    await advance(300)
    await vi.waitFor(() => expect(searches(view)).toHaveLength(1))
    expect(searches(view)[0]?.action.context).toEqual({ field: "city", query: "pra" })
  })

  it("deleting below minQueryLength cancels the pending search", async () => {
    const view = await renderComponent(serverField({ minQueryLength: 2 }))
    await openList(view)
    useFakeClock()
    const user = fastUser()
    await user.keyboard("pra{Backspace}{Backspace}")
    expect(searchBox()).toHaveValue("p")
    await advance(1000)
    expect(searches(view)).toHaveLength(0)
  })

  it("defaults minQueryLength to 1: clearing the search fires nothing", async () => {
    const view = await renderComponent(serverField())
    await openList(view)
    useFakeClock()
    const user = fastUser()
    await user.keyboard("p{Backspace}")
    await advance(1000)
    expect(searches(view)).toHaveLength(0)
  })

  it("closing the list cancels the pending search", async () => {
    const view = await renderComponent(serverField())
    await openList(view)
    useFakeClock()
    const user = fastUser()
    await user.keyboard("pra")
    await user.keyboard("{Escape}{Escape}")
    expect(popover()).toBeNull()
    await advance(1000)
    expect(searches(view)).toHaveLength(0)
  })

  it("unmounting clears the pending search", async () => {
    const view = await renderComponent(serverField())
    await openList(view)
    useFakeClock()
    const user = fastUser()
    await user.keyboard("pra")
    view.unmount()
    await advance(1000)
    expect(searches(view)).toHaveLength(0)
  })

  it("does not filter locally and keeps the typed text when the server updates options", async () => {
    const view = await renderComponent(serverField())
    await openList(view)
    useFakeClock()
    const user = fastUser()
    await user.keyboard("br")
    // No local filtering: every bound option stays listed.
    expect(optionLabels()).toEqual(OPTIONS.map((o) => o.label))
    await advance(300)
    await vi.waitFor(() => expect(searches(view)).toHaveLength(1))
    await view.push([
      dataModel("/cities", [
        { label: "Brno", value: 2 },
        { label: "Bratislava", value: 3 },
        { label: "Kroměříž", value: 4 },
      ]),
    ])
    expect(searchBox()).toHaveValue("br")
    expect(popover()).not.toBeNull()
    expect(optionLabels()).toEqual(["Brno", "Bratislava", "Kroměříž"])
    await view.push([dataModel("/choice", 4)])
    expect(searchBox()).toHaveValue("br")
    expect(shown()).toBe("Kroměříž")
    await user.click(option("Bratislava"))
    expect(view.data("/choice")).toBe(3)
  })

  it("shows the loading indicator while loading and hides the not-found text", async () => {
    const view = await renderComponent(
      serverField({ loading: { "@path": "/loading" } }, { cities: [], loading: true })
    )
    await openList(view)
    const status = screen.getByRole("status")
    expect(status).toHaveTextContent("Načítání…")
    expect(status.querySelector("svg")).not.toBeNull()
    expect(screen.queryByText("Nenalezeno.")).toBeNull()
    expect(await axe(popover() as HTMLElement)).toHaveNoViolations()
    await view.push([dataModel("/loading", false)])
    expect(screen.queryByRole("status")).toBeNull()
    expect(screen.getByText("Nenalezeno.")).toBeInTheDocument()
  })
})

describe("Combobox keyboard and ARIA", () => {
  it("is a combobox button reflecting the open state", async () => {
    const view = await renderComponent(field())
    expect(screen.getByRole("combobox")).toBe(control())
    expect(control().tagName).toBe("BUTTON")
    expect(control()).toHaveAttribute("aria-expanded", "false")
    expect(control()).not.toHaveAttribute("aria-controls")
    expect(control()).toHaveAttribute("aria-haspopup", "listbox")
    await openList(view)
    expect(control()).toHaveAttribute("aria-expanded", "true")
    expect(popover()?.id).toBe("a2ui-combobox-root-popover")
    expect(control()).toHaveAttribute("aria-controls", "a2ui-combobox-root-popover")
  })

  it("Enter and Space toggle the list; the search input gets focus", async () => {
    const view = await renderComponent(field())
    await view.user.tab()
    expect(control()).toHaveFocus()
    await view.user.keyboard("{Enter}")
    expect(popover()).not.toBeNull()
    expect(searchBox()).toHaveFocus()
    await closeList(view)
    expect(control()).toHaveFocus()
    await view.user.keyboard(" ")
    expect(popover()).not.toBeNull()
    expect(searchBox()).toHaveFocus()
  })

  it("arrow keys and Enter select from the list", async () => {
    const view = await renderComponent(field())
    await view.user.tab()
    await view.user.keyboard("{Enter}")
    await view.user.keyboard("{ArrowDown}{Enter}")
    expect(view.data("/choice")).toBe(2)
    expect(popover()).toBeNull()
  })

  it("the label names the trigger", async () => {
    await renderComponent(field({ required: true }))
    expect(screen.getByRole("combobox", { name: /^City/ })).toBe(control())
    expect(control().id).toBe("a2ui-combobox-root")
    expect(control()).toHaveAttribute("aria-required", "true")
  })

  it("hideLabel moves the label to aria-label", async () => {
    await renderComponent(field({ hideLabel: true }))
    expect(screen.queryByText(LABEL)).not.toBeInTheDocument()
    expect(control()).toHaveAttribute("aria-label", LABEL)
    expect(screen.getByRole("combobox", { name: LABEL })).toBe(control())
  })

  it("without a label the trigger is named by its shown text", async () => {
    const view = await renderComponent(field({ label: undefined }))
    expect(screen.getByRole("combobox", { name: "Vyberte..." })).toBe(control())
    expect(await axe(view.container)).toHaveNoViolations()
  })

  it.each([
    ["selected", { value: 1 }],
    ["clearable", { value: 1, clearable: true }],
    ["unknown value", { value: 42 }],
    ["hideLabel", { hideLabel: true }],
  ])("%s has no axe violations", async (_name, props) => {
    const view = await renderComponent(field(props))
    expect(await axe(view.container)).toHaveNoViolations()
  })

  it("the open list has no axe violations", async () => {
    const view = await renderComponent(field({ allowCustom: true }, { choice: 1 }))
    await openList(view)
    expect(popover()).toHaveAttribute("aria-label", LABEL)
    expect(await axe(popover() as HTMLElement)).toHaveNoViolations()
    await view.user.keyboard("o")
    expect(await axe(popover() as HTMLElement)).toHaveNoViolations()
  })
})

describe("Combobox checks", () => {
  it("an explicit check shows after closing and clears when satisfied", async () => {
    const view = await renderComponent(
      field({
        "@checks": [
          {
            condition: { "@call": "numeric", args: { value: BOUND, max: 1 } },
            message: "At most one.",
          },
        ],
      })
    )
    await openList(view)
    await view.user.click(option("Two"))
    expect(screen.getByText("At most one.")).toBeInTheDocument()
    expect(control()).toHaveAttribute("aria-invalid", "true")

    await openList(view)
    await view.user.click(option("One"))
    expect(screen.queryByText("At most one.")).toBeNull()
    expect(control()).not.toHaveAttribute("aria-invalid")
  })

  it.each([
    ["cs", "Toto pole je povinné"],
    ["en", "This field is required"],
  ] as const)(
    "required with no value shows its message after blur (%s)",
    async (locale, message) => {
      const view = await renderComponent(field({ required: true }), { locale })
      await view.user.tab()
      expect(screen.queryByText(message)).toBeNull()
      await view.user.tab()
      const shownMessage = screen.getByText(message)
      expect(control()).toHaveAttribute("aria-invalid", "true")
      expect(control()).toHaveAttribute("aria-describedby", shownMessage.id)
      expect(await axe(view.container)).toHaveNoViolations()
    }
  )

  it("in a Form, submit is blocked and the message appears", async () => {
    const view = await renderWithForm(formDef({ required: true, "@checks": [AT_MOST_ONE] }))
    await view.user.click(screen.getByRole("button", { name: "Send" }))
    expect(view.dispatched).toHaveLength(0)

    await view.user.click(control())
    await view.user.click(option("Two"))
    expect(view.data("/form/choice")).toBe(2)
    await view.user.click(screen.getByRole("button", { name: "Send" }))
    expect(view.dispatched).toHaveLength(0)
    expect(screen.getByText("At most one.")).toBeInTheDocument()
  })
})

describe("Combobox locale", () => {
  it.each([
    ["cs", "Vyberte...", "Vymazat", "Hledat...", "Nenalezeno."],
    ["en", "Select...", "Clear", "Search...", "Not found."],
  ] as const)("uses %s texts", async (locale, placeholder, clearLabel, search, notFound) => {
    const view = await renderComponent(field({ clearable: true }), { locale })
    expect(control()).toHaveTextContent(placeholder)
    await view.push([dataModel("/choice", 1)])
    expect(screen.getByRole("button", { name: clearLabel })).toBe(clearButton())
    await openList(view)
    expect(within(popover() as HTMLElement).getByRole("combobox", { name: search })).toBe(
      searchBox()
    )
    expect(searchBox()).toHaveAttribute("placeholder", search)
    await view.user.keyboard("Zlín")
    expect(screen.getByText(notFound)).toBeInTheDocument()
  })

  it.each([
    ["cs", 'Použít: "Zlín"', "Načítání…"],
    ["en", 'Use: "Zlín"', "Loading…"],
  ] as const)("uses %s custom item and loading texts", async (locale, custom, loading) => {
    const view = await renderComponent(
      field(
        { allowCustom: true, loading: { "@path": "/loading" } },
        { choice: null, loading: false }
      ),
      { locale }
    )
    await openList(view)
    await view.user.keyboard("Zlín")
    expect(screen.getByRole("option", { name: custom })).toBeInTheDocument()
    await view.push([dataModel("/loading", true)])
    expect(screen.getByRole("status")).toHaveTextContent(loading)
    expect(searchBox()).toHaveValue("Zlín")
  })

  it("a custom placeholder replaces the default", async () => {
    await renderComponent(field({ placeholder: "Pick a city" }))
    expect(control()).toHaveTextContent("Pick a city")
  })
})

describe("Combobox openAction", () => {
  const OPEN = { event: { name: "openRecord", context: { attribute: "city" } } }
  const openButton = (): HTMLElement | null =>
    document.querySelector<HTMLElement>('[data-slot="combobox-open"]')

  it("shows the open button only while a value is selected", async () => {
    const view = await renderComponent(field({ openAction: OPEN }), { locale: "en" })
    expect(openButton()).toBeNull()
    await view.push([dataModel("/choice", 2)])
    expect(screen.getByRole("button", { name: "Open" })).toBe(openButton())
    expect(openButton()?.querySelector("svg")).not.toBeNull()
    await view.push([dataModel("/choice", null)])
    expect(openButton()).toBeNull()
    expectNoRenderErrors(view)
  })

  it("fires openAction with the selected value merged into its context", async () => {
    const view = await renderComponent(field({ openAction: OPEN }, { choice: 2 }))
    await view.user.click(screen.getByRole("button", { name: "Otevřít" }))
    expect(view.dispatched.map((d) => d.action)).toEqual([
      expect.objectContaining({ name: "openRecord", context: { attribute: "city", value: 2 } }),
    ])
    // The list did not open.
    expect(popover()).toBeNull()
    expect(await axe(view.container)).toHaveNoViolations()
  })

  it("renders a read-only selection as a link that fires openAction", async () => {
    const view = await renderComponent(
      field({ openAction: OPEN, readOnly: true }, { choice: true }),
      { locale: "en" }
    )
    expect(document.querySelector('button[role="combobox"]')).toBeNull()
    expect(openButton()).toBeNull()
    const link = screen.getByRole("button", { name: "City Yes" })
    expect(link).toHaveAttribute("data-slot", "combobox-open-link")
    await view.user.click(link)
    expect(view.dispatched.map((d) => d.action)).toEqual([
      expect.objectContaining({ name: "openRecord", context: { attribute: "city", value: true } }),
    ])
    expect(await axe(view.container)).toHaveNoViolations()
  })

  it("renders a link inside a read-only Form", async () => {
    const view = await renderComponent(
      surface(
        [
          {
            id: "root",
            component: "Form",
            readOnly: true,
            rows: [{ items: [{ child: "city" }] }],
          },
          {
            id: "city",
            component: "Combobox",
            label: LABEL,
            options: OPTIONS,
            value: BOUND,
            openAction: OPEN,
          },
        ],
        { choice: 1 }
      )
    )
    await view.user.click(screen.getByRole("button", { name: "City One" }))
    expect(view.dispatched.map((d) => d.action.name)).toEqual(["openRecord"])
  })

  it("puts the open button inside the field, beside the trigger, with room reserved", async () => {
    await renderComponent(field({ openAction: OPEN, clearable: true }, { choice: 2 }))
    const button = openButton() as HTMLElement
    const anchor = control().parentElement as HTMLElement
    expect(anchor).toHaveClass("group/combobox", "relative")
    expect(button.parentElement).toBe(anchor)
    expect(button).toHaveClass("absolute", "right-14")
    // The trigger reserves room for both the clear and the open button.
    expect(control().querySelectorAll('span[aria-hidden="true"].w-6')).toHaveLength(2)
    // No flex wrapper beside the field any more: the field is as wide as its neighbours.
    expect(anchor.parentElement).not.toHaveClass("flex")
  })

  it("keeps the read-only trigger without a value, and nothing extra without openAction", async () => {
    await renderComponent(field({ openAction: OPEN, readOnly: true }))
    expect(control()).toHaveAttribute("aria-readonly", "true")
    expect(document.querySelector('[data-slot="combobox-open-link"]')).toBeNull()
    await renderComponent(field({}, { choice: 1 }))
    expect(openButton()).toBeNull()
  })
})
