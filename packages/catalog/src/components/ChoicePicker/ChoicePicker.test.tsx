/// <reference types="node" />
import { readFileSync } from "node:fs"
import { screen, within } from "@testing-library/react"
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
import { schema } from "@tswebui/schemas/components/ChoicePicker/schema"
import { ComponentId, componentSchema } from "@tswebui/schemas/schema/common"
import { compileComponentSchema } from "@tswebui/schemas/schema/testing"
import type { ReactNode } from "react"
import { type Static, Type } from "typebox"
import { describe, expect, it, onTestFinished } from "vitest"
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
import ChoicePickerDefinition from "./index"

// ChoicePicker (C24). architecture.md §10.2 mapping: (1) schema and the full example; (2) bound
// read of value, option labels (DynamicString), readOnly and disabled; (3) 2W write of the string
// array in every variant × displayStyle, mutuallyExclusive writes [v], a literal value writes
// nothing; (4) exact changeAction, enterAction and escapeAction payloads with `value`; (5) the
// implicit required check, the `length min 1` check, Form submit gated by the checks;
// (6) keyboard (radio arrows, toggle Space, dropdown Enter/Space/Escape, cmdk arrows) and ARIA
// (combobox, radiogroup/radio with aria-checked, group of aria-pressed toggles, aria-required,
// aria-invalid, aria-describedby, hideLabel); (7) vitest-axe for each view, closed and open;
// (8) cs and en placeholder, search, not-found, remove and required texts.

type Message = Record<string, unknown>

// JSON files are outside the tsconfig file list, so the examples are read with fs.
const loadExample = (name: string): Message[] =>
  JSON.parse(readFileSync(examplePath("ChoicePicker", name), "utf8")) as Message[]

const full = loadExample("full")

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
const SURFACE = "choicepicker"
const LABEL = "Colour"
const BOUND = { "@path": "/color" }
const OPTIONS = [
  { label: "Red", value: "red" },
  { label: "Green", value: "green" },
  { label: "Blue", value: "blue" },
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

/** A ChoicePicker root labelled "Colour" over OPTIONS, bound to /color unless overridden. */
const field = (
  props: Record<string, unknown> = {},
  data: Record<string, unknown> = { color: [] }
) =>
  surface(
    [
      {
        id: "root",
        component: "ChoicePicker",
        label: LABEL,
        options: OPTIONS,
        value: BOUND,
        ...props,
      },
    ],
    data
  )

const SINGLE_CHIPS = { displayStyle: "chips" }
const MULTI_CHIPS = { displayStyle: "chips", variant: "multipleSelection" }
const MULTI_DROPDOWN = { variant: "multipleSelection" }
const FILTER_DROPDOWN = { filterable: true }

/** The dropdown trigger (by attribute: the cmdk search input is a combobox too). */
const trigger = (): HTMLElement => {
  const el =
    document.querySelector<HTMLElement>('[role="combobox"][aria-haspopup="listbox"]') ??
    document.querySelector<HTMLElement>('button[role="combobox"]')
  if (el === null) throw new Error("trigger not found")
  return el
}
const popover = (): HTMLElement | null =>
  document.querySelector<HTMLElement>('[data-slot="popover-content"]')
const searchBox = (): HTMLInputElement =>
  within(popover() as HTMLElement).getByRole("combobox") as HTMLInputElement
const option = (name: string): HTMLElement => screen.getByRole("option", { name })
const optionNames = (): string[] =>
  screen.getAllByRole("option").map((o) => o.textContent?.trim() ?? "")
const chipTexts = (): string[] =>
  Array.from(trigger().querySelectorAll("[data-chip]")).map((c) => c.textContent ?? "")
const radio = (name: string): HTMLElement => screen.getByRole("radio", { name })
const toggle = (name: string): HTMLElement => screen.getByRole("button", { name })

/** Radix checks a radio on the focus that follows an arrow key press (held across a tick). */
async function arrow(view: RenderA2UIResult, key: string): Promise<void> {
  await view.user.keyboard(`{${key}>}`)
  await new Promise((resolve) => setTimeout(resolve, 0))
  await view.user.keyboard(`{/${key}}`)
}

async function openPopover(view: RenderA2UIResult): Promise<void> {
  await view.user.click(trigger())
  expect(popover()).not.toBeNull()
}

// --- Test-local Form stub (RF4) ---------------------------------------------------------------

const FORM = "_ChoicePickerTestForm"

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

const MIN_ONE = {
  condition: { "@call": "length", args: { value: { "@path": "/form/color" }, min: 1 } },
  message: "Pick at least one.",
}

/** A Form stub with a multi-chips ChoicePicker "Colour" and a submit Button "Send". */
function formDef(fieldProps: Record<string, unknown> = {}) {
  return surface(
    [
      { id: "root", component: FORM, child: "body" },
      { id: "body", component: "Column", children: ["color", "send"] },
      {
        id: "color",
        component: "ChoicePicker",
        label: LABEL,
        options: OPTIONS,
        value: { "@path": "/form/color" },
        ...MULTI_CHIPS,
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
    { form: { color: [] } }
  )
}

const dispatchedNames = (view: RenderA2UIResult): string[] =>
  view.dispatched.map((message) => message.action.name)

type PropJson = {
  description?: string
  default?: unknown
  enum?: unknown[]
  type?: unknown
  $ref?: string
  items?: { properties?: Record<string, PropJson>; additionalProperties?: unknown }
}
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
  throw new Error("ChoicePicker props not found in schema")
}

describe("ChoicePicker schema and examples", () => {
  it("registers under the name ChoicePicker", () => {
    expect(ChoicePickerDefinition.name).toBe("ChoicePicker")
  })

  it("the full example shows the bound value and the bound option label", async () => {
    await renderComponent(full)
    expect(toggle("Red")).toHaveAttribute("aria-pressed", "true")
    expect(toggle("Green")).toHaveAttribute("aria-pressed", "false")
  })

  it("matches the C24 props table (basic props exactly as the spec)", () => {
    const part = propsPart(schema)
    const props = part.properties ?? {}
    expect(part.required).toEqual(["component", "options", "value"])
    expect(props.label?.$ref).toContain("DynamicString")
    expect(props.value?.$ref).toContain("DynamicStringList")
    expect(props.variant?.enum).toEqual(["multipleSelection", "mutuallyExclusive"])
    expect(props.variant?.default).toBe("mutuallyExclusive")
    expect(props.displayStyle?.enum).toEqual(["checkbox", "chips"])
    expect(props.displayStyle?.default).toBe("checkbox")
    expect(props.filterable?.type).toBe("boolean")
    expect(props.filterable?.default).toBe(false)
    expect(props.options?.type).toBe("array")
    expect(props.options?.items?.properties?.value?.type).toBe("string")
    expect(props.options?.items?.properties?.label?.$ref).toContain("DynamicString")
    expect(props.options?.items?.additionalProperties).toBe(false)
    for (const name of [
      "placeholder",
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
    const base = { id: "c", component: "ChoicePicker", options: OPTIONS, value: BOUND }
    expect(validate(base)).toBe(true)
    expect(validate({ ...base, value: ["red"] })).toBe(true)
    expect(validate({ id: "c", component: "ChoicePicker", options: OPTIONS })).toBe(false)
    expect(validate({ id: "c", component: "ChoicePicker", value: BOUND })).toBe(false)
    expect(validate({ ...base, options: [{ label: "One", value: 1 }] })).toBe(false)
    expect(validate({ ...base, options: [{ label: "A", value: "a", disabled: true }] })).toBe(false)
    expect(validate({ ...base, options: [{ label: { "@path": "/l" }, value: "a" }] })).toBe(true)
    expect(validate({ ...base, variant: "radio" })).toBe(false)
    expect(validate({ ...base, displayStyle: "list" })).toBe(false)
    expect(validate({ ...base, unknownProp: 1 })).toBe(false)
  })
})

describe("ChoicePicker variant × displayStyle", () => {
  it("checkbox + mutuallyExclusive: a Radix select that writes [v] and closes", async () => {
    const view = await renderComponent(field())
    const button = trigger()
    expect(button.tagName).toBe("BUTTON")
    await view.user.click(button)
    expect(screen.getByRole("listbox")).toBeInTheDocument()
    await view.user.click(option("Green"))
    expect(view.data("/color")).toEqual(["green"])
    expect(screen.queryByRole("listbox")).toBeNull()
    expect(trigger()).toHaveTextContent("Green")
  })

  it("checkbox + mutuallyExclusive + filterable: a searchable list that writes [v] and closes", async () => {
    const view = await renderComponent(field(FILTER_DROPDOWN))
    expect(trigger().tagName).toBe("DIV")
    await openPopover(view)
    expect(searchBox()).toHaveFocus()
    await view.user.click(option("Green"))
    expect(view.data("/color")).toEqual(["green"])
    expect(popover()).toBeNull()
    expect(trigger()).toHaveTextContent("Green")
    expect(trigger()).toHaveFocus()
  })

  it.each([
    ["without filter", MULTI_DROPDOWN],
    ["with filter", { ...MULTI_DROPDOWN, ...FILTER_DROPDOWN }],
  ])(
    "checkbox + multipleSelection (%s): toggles, stays open, shows chips",
    async (_name, props) => {
      const view = await renderComponent(field(props))
      await openPopover(view)
      await view.user.click(option("Red"))
      await view.user.click(option("Green"))
      expect(view.data("/color")).toEqual(["red", "green"])
      expect(popover()).not.toBeNull()
      expect(option("Red")).toHaveAttribute("aria-checked", "true")
      expect(option("Blue")).toHaveAttribute("aria-checked", "false")
      expect(chipTexts()).toEqual(["Red", "Green"])
      await view.user.click(option("Red"))
      expect(view.data("/color")).toEqual(["green"])
    }
  )

  it("checkbox + multipleSelection without filter: no search, arrows and Enter toggle", async () => {
    const view = await renderComponent(field(MULTI_DROPDOWN))
    await view.user.tab()
    await view.user.keyboard("{Enter}")
    expect(popover()).not.toBeNull()
    expect(within(popover() as HTMLElement).queryByRole("combobox")).toBeNull()
    await view.user.keyboard("{ArrowDown}{Enter}")
    expect(view.data("/color")).toEqual(["green"])
    expect(popover()).not.toBeNull()
  })

  it("chips + mutuallyExclusive: a radiogroup of radio chips", async () => {
    const view = await renderComponent(field(SINGLE_CHIPS))
    const group = screen.getByRole("radiogroup", { name: LABEL })
    expect(within(group).getAllByRole("radio")).toHaveLength(3)
    await view.user.click(radio("Green"))
    expect(view.data("/color")).toEqual(["green"])
    expect(radio("Green")).toHaveAttribute("aria-checked", "true")
    expect(radio("Green")).not.toHaveAttribute("aria-pressed")
    await view.user.click(radio("Blue"))
    expect(view.data("/color")).toEqual(["blue"])
    expect(radio("Green")).toHaveAttribute("aria-checked", "false")
    expect(radio("Blue")).toHaveAttribute("aria-checked", "true")
  })

  it("chips + multipleSelection: a group of aria-pressed toggle chips", async () => {
    const view = await renderComponent(field(MULTI_CHIPS))
    const group = screen.getByRole("group", { name: LABEL })
    expect(within(group).getAllByRole("button")).toHaveLength(3)
    await view.user.click(toggle("Red"))
    await view.user.click(toggle("Green"))
    expect(view.data("/color")).toEqual(["red", "green"])
    expect(toggle("Red")).toHaveAttribute("aria-pressed", "true")
    expect(toggle("Blue")).toHaveAttribute("aria-pressed", "false")
    await view.user.click(toggle("Red"))
    expect(view.data("/color")).toEqual(["green"])
    expect(toggle("Red")).toHaveAttribute("aria-pressed", "false")
  })

  it("clicking the selected single option writes nothing", async () => {
    const view = await renderComponent(
      field({ ...SINGLE_CHIPS, changeAction: { event: { name: "changed" } } }, { color: ["red"] })
    )
    await view.user.click(radio("Red"))
    expect(view.dispatched).toHaveLength(0)
    expect(view.data("/color")).toEqual(["red"])
  })
})

describe("ChoicePicker writes arrays", () => {
  it.each([
    ["select", {}],
    ["filterable dropdown", FILTER_DROPDOWN],
    ["chips", SINGLE_CHIPS],
  ])("mutuallyExclusive (%s) writes a one-item array, never a string", async (name, props) => {
    const view = await renderComponent(field(props))
    if (name === "chips") await view.user.click(radio("Blue"))
    else {
      await view.user.click(trigger())
      await view.user.click(option("Blue"))
    }
    const written = view.data("/color")
    expect(Array.isArray(written)).toBe(true)
    expect(written).toEqual(["blue"])
  })

  it("reads the bound value and follows external updates", async () => {
    const view = await renderComponent(field(SINGLE_CHIPS, { color: ["green"] }))
    expect(radio("Green")).toHaveAttribute("aria-checked", "true")
    await view.push([dataModel("/color", ["blue"])])
    expect(radio("Blue")).toHaveAttribute("aria-checked", "true")
    expect(radio("Green")).toHaveAttribute("aria-checked", "false")
    expectNoRenderErrors(view)
  })

  it("the select shows the bound value and follows updates", async () => {
    const view = await renderComponent(field({}, { color: ["green"] }))
    expect(trigger()).toHaveTextContent("Green")
    await view.push([dataModel("/color", ["blue"])])
    expect(trigger()).toHaveTextContent("Blue")
    await view.push([dataModel("/color", [])])
    expect(trigger()).toHaveTextContent("Vyberte...")
  })

  it("a literal value changes locally and writes nothing", async () => {
    const view = await renderComponent(field({ ...MULTI_CHIPS, value: ["red"] }, { other: 1 }))
    expect(toggle("Red")).toHaveAttribute("aria-pressed", "true")
    await view.user.click(toggle("Blue"))
    expect(toggle("Blue")).toHaveAttribute("aria-pressed", "true")
    expect(view.data("/")).toEqual({ other: 1 })
  })

  it("a value matching no option survives a multi toggle and is shown muted", async () => {
    const view = await renderComponent(field(MULTI_CHIPS, { color: ["zzz"] }))
    await view.user.click(toggle("Red"))
    expect(view.data("/color")).toEqual(["zzz", "red"])

    const single = await renderComponent(field({}, { color: ["zzz"] }))
    expect(single.container.querySelector("[data-unknown-value]")).toHaveTextContent("zzz")
  })

  it("removes a chip from the multi dropdown trigger", async () => {
    const view = await renderComponent(field(MULTI_DROPDOWN, { color: ["red", "blue"] }))
    await view.user.click(screen.getByRole("button", { name: "Odebrat Red" }))
    expect(view.data("/color")).toEqual(["blue"])
    expect(popover()).toBeNull()
  })

  it("readOnly writes nothing, opens nothing and stays focusable", async () => {
    const change = { changeAction: { event: { name: "changed" } }, readOnly: true }
    const chips = await renderComponent(field({ ...MULTI_CHIPS, ...change }, { color: ["red"] }))
    await chips.user.tab()
    expect(toggle("Red")).toHaveFocus()
    await chips.user.click(toggle("Blue"))
    expect(toggle("Blue")).toHaveAttribute("aria-pressed", "false")
    expect(chips.data("/color")).toEqual(["red"])
    expect(chips.dispatched).toHaveLength(0)
    chips.unmount()

    const radios = await renderComponent(field({ ...SINGLE_CHIPS, ...change }, { color: ["red"] }))
    expect(screen.getByRole("radiogroup")).toHaveAttribute("aria-readonly", "true")
    await radios.user.click(radio("Blue"))
    expect(radios.data("/color")).toEqual(["red"])
    expect(radios.dispatched).toHaveLength(0)
    radios.unmount()

    const dropdown = await renderComponent(
      field({ ...MULTI_DROPDOWN, ...change }, { color: ["red"] })
    )
    expect(trigger()).toHaveAttribute("aria-readonly", "true")
    await dropdown.user.click(trigger())
    expect(popover()).toBeNull()
    expect(screen.queryByRole("button", { name: "Odebrat Red" })).toBeNull()
    expect(dropdown.dispatched).toHaveLength(0)
  })

  it("disabled chips are not focusable and write nothing", async () => {
    const view = await renderComponent(field({ ...MULTI_CHIPS, disabled: true }))
    expect(toggle("Red")).toBeDisabled()
    await view.user.tab()
    expect(toggle("Red")).not.toHaveFocus()
    expect(view.data("/color")).toEqual([])
  })
})

describe("ChoicePicker filter", () => {
  it("the dropdown filters case-insensitively and shows the not-found text", async () => {
    const view = await renderComponent(field({ ...MULTI_DROPDOWN, ...FILTER_DROPDOWN }))
    await openPopover(view)
    await view.user.keyboard("RE")
    expect(optionNames()).toEqual(["Red", "Green"])
    await view.user.clear(searchBox())
    await view.user.keyboard("zzz")
    expect(screen.queryByRole("option")).toBeNull()
    expect(screen.getByText("Nenalezeno.")).toBeInTheDocument()
  })

  it("Escape in the dropdown is two-stage", async () => {
    const view = await renderComponent(field(FILTER_DROPDOWN))
    await openPopover(view)
    await view.user.keyboard("bl")
    await view.user.keyboard("{Escape}")
    expect(searchBox()).toHaveValue("")
    expect(popover()).not.toBeNull()
    await view.user.keyboard("{Escape}")
    expect(popover()).toBeNull()
    expect(trigger()).toHaveFocus()
  })

  it("chips filter: hidden selected values stay in the array", async () => {
    const view = await renderComponent(
      field({ ...MULTI_CHIPS, filterable: true }, { color: ["red"] })
    )
    const search = screen.getByRole("searchbox", { name: "Hledat..." })
    await view.user.type(search, "bl")
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Blue"])
    await view.user.click(toggle("Blue"))
    expect(view.data("/color")).toEqual(["red", "blue"])
    await view.user.type(search, "x")
    expect(screen.getByText("Nenalezeno.")).toBeInTheDocument()
    search.focus()
    await view.user.keyboard("{Escape}")
    expect(search).toHaveValue("")
    expect(screen.getAllByRole("button")).toHaveLength(3)
  })

  it("single chips filter keeps the radiogroup", async () => {
    const view = await renderComponent(field({ ...SINGLE_CHIPS, filterable: true }))
    await view.user.type(screen.getByRole("searchbox"), "GR")
    expect(screen.getAllByRole("radio").map((r) => r.textContent)).toEqual(["Green"])
    await view.user.click(radio("Green"))
    expect(view.data("/color")).toEqual(["green"])
  })
})

describe("ChoicePicker option labels from DynamicString", () => {
  const bound = [
    { label: { "@path": "/labels/a" }, value: "a" },
    { label: "Plain", value: "b" },
  ]

  it("renders bound labels in chips and follows updates", async () => {
    const view = await renderComponent(
      field({ ...MULTI_CHIPS, options: bound }, { color: [], labels: { a: "Alpha" } })
    )
    expect(toggle("Alpha")).toBeInTheDocument()
    await view.push([dataModel("/labels/a", "Aleph")])
    expect(toggle("Aleph")).toBeInTheDocument()
    expect(screen.queryByText("Alpha")).toBeNull()
    await view.user.click(toggle("Aleph"))
    expect(view.data("/color")).toEqual(["a"])
  })

  it("renders bound labels in the dropdown list", async () => {
    const view = await renderComponent(
      field({ ...MULTI_DROPDOWN, options: bound }, { color: [], labels: { a: "Alpha" } })
    )
    await openPopover(view)
    expect(optionNames()).toEqual(["Alpha", "Plain"])
  })
})

describe("ChoicePicker actions", () => {
  const CHANGE = { event: { name: "colorChanged", context: { field: "color" } } }

  it("changeAction carries the exact payload with the array", async () => {
    const view = await renderComponent(field({ ...SINGLE_CHIPS, changeAction: CHANGE }))
    await view.user.click(radio("Green"))
    expect(view.dispatched).toHaveLength(1)
    const [first] = view.dispatched
    expect(first?.action.name).toBe("colorChanged")
    expect(first?.action.sourceComponentId).toBe("root")
    expect(first?.action.context).toEqual({ field: "color", value: ["green"] })
  })

  it("changeAction fires on every multi toggle with the whole array", async () => {
    const view = await renderComponent(field({ ...MULTI_DROPDOWN, changeAction: CHANGE }))
    await openPopover(view)
    await view.user.click(option("Red"))
    await view.user.click(option("Blue"))
    expect(view.dispatched.map((d) => d.action.context)).toEqual([
      { field: "color", value: ["red"] },
      { field: "color", value: ["red", "blue"] },
    ])
  })

  it("enterAction on a chip dispatches with the value array", async () => {
    const view = await renderComponent(
      field({ ...MULTI_CHIPS, enterAction: { event: { name: "colorEnter" } } }, { color: ["blue"] })
    )
    await view.user.tab()
    await view.user.keyboard("{Enter}")
    expect(dispatchedNames(view)).toEqual(["colorEnter"])
    expect(view.dispatched[0]?.action.context).toEqual({ value: ["blue"] })
    expect(view.data("/color")).toEqual(["blue"])
  })

  it("enterAction on the dropdown trigger dispatches and does not open", async () => {
    const view = await renderComponent(
      field(
        { ...MULTI_DROPDOWN, enterAction: { event: { name: "colorEnter" } } },
        { color: ["red"] }
      )
    )
    await view.user.tab()
    await view.user.keyboard("{Enter}")
    expect(popover()).toBeNull()
    expect(view.dispatched[0]?.action.context).toEqual({ value: ["red"] })
  })

  it("escapeAction on the closed trigger dispatches with the value", async () => {
    const view = await renderComponent(
      field({ escapeAction: { event: { name: "colorEscape" } } }, { color: ["green"] })
    )
    await view.user.tab()
    await view.user.keyboard("{Escape}")
    expect(dispatchedNames(view)).toEqual(["colorEscape"])
    expect(view.dispatched[0]?.action.context).toEqual({ value: ["green"] })
  })

  it("disabled dispatches no action", async () => {
    const view = await renderComponent(
      field({ ...SINGLE_CHIPS, disabled: true, changeAction: CHANGE })
    )
    await view.user.click(radio("Red"))
    expect(view.dispatched).toHaveLength(0)
    expect(view.data("/color")).toEqual([])
  })
})

describe("ChoicePicker keyboard and ARIA", () => {
  it("radio chips: Tab lands on the checked chip, arrows move and select with wraparound", async () => {
    const view = await renderComponent(field(SINGLE_CHIPS, { color: ["blue"] }))
    await view.user.tab()
    expect(radio("Blue")).toHaveFocus()
    await arrow(view, "ArrowRight")
    expect(radio("Red")).toHaveFocus()
    expect(view.data("/color")).toEqual(["red"])
    await arrow(view, "ArrowLeft")
    expect(radio("Blue")).toHaveFocus()
    expect(view.data("/color")).toEqual(["blue"])
    await arrow(view, "ArrowDown")
    expect(view.data("/color")).toEqual(["red"])
  })

  it("toggle chips: Space toggles", async () => {
    const view = await renderComponent(field(MULTI_CHIPS))
    await view.user.tab()
    expect(toggle("Red")).toHaveFocus()
    await view.user.keyboard(" ")
    expect(view.data("/color")).toEqual(["red"])
    await view.user.tab()
    await view.user.keyboard(" ")
    expect(view.data("/color")).toEqual(["red", "green"])
  })

  it("dropdown: Enter and Space open, Escape closes and focus returns", async () => {
    const view = await renderComponent(field(MULTI_DROPDOWN))
    await view.user.tab()
    await view.user.keyboard("{Enter}")
    expect(trigger()).toHaveAttribute("aria-expanded", "true")
    expect(trigger()).toHaveAttribute("aria-controls", popover()?.id)
    await view.user.keyboard("{Escape}")
    expect(popover()).toBeNull()
    expect(trigger()).toHaveFocus()
    await view.user.keyboard(" ")
    expect(popover()).not.toBeNull()
  })

  it("the label names each control and required sets aria-required", async () => {
    const select = await renderComponent(field({ required: true }))
    expect(screen.getByRole("combobox", { name: /^Colour/ })).toHaveAttribute(
      "aria-required",
      "true"
    )
    select.unmount()
    const radios = await renderComponent(field({ ...SINGLE_CHIPS, required: true }))
    expect(screen.getByRole("radiogroup", { name: /^Colour/ })).toHaveAttribute(
      "aria-required",
      "true"
    )
    radios.unmount()
    await renderComponent(field({ ...MULTI_CHIPS, required: true }))
    const group = screen.getByRole("group", { name: /^Colour/ })
    expect(group).not.toHaveAttribute("aria-required")
    expect(group).not.toHaveAttribute("aria-readonly")
  })

  it("hideLabel moves the label to aria-label", async () => {
    await renderComponent(field({ ...MULTI_CHIPS, hideLabel: true }))
    expect(screen.queryByText(LABEL)).not.toBeInTheDocument()
    expect(screen.getByRole("group", { name: LABEL })).toHaveAttribute("aria-label", LABEL)
  })

  it.each([
    ["select", {}],
    ["filterable select", FILTER_DROPDOWN],
    ["multi dropdown", MULTI_DROPDOWN],
    ["radio chips", SINGLE_CHIPS],
    ["toggle chips", MULTI_CHIPS],
    ["filterable chips", { ...MULTI_CHIPS, filterable: true }],
    ["multi chips with error", { ...MULTI_CHIPS, required: true, error: "Server says no" }],
    ["no label", { ...MULTI_DROPDOWN, label: undefined }],
  ])("%s has no axe violations", async (_name, props) => {
    const view = await renderComponent(field(props, { color: ["red"] }))
    expect(await axe(view.container)).toHaveNoViolations()
  })

  it("the open dropdown has no axe violations", async () => {
    const view = await renderComponent(field(MULTI_DROPDOWN, { color: ["red"] }))
    await openPopover(view)
    expect(popover()).toHaveAttribute("aria-label", LABEL)
    expect(await axe(popover() as HTMLElement)).toHaveNoViolations()
  })
})

describe("ChoicePicker checks", () => {
  const LENGTH = {
    "@checks": [
      {
        condition: { "@call": "length", args: { value: BOUND, min: 1 } },
        message: "Pick at least one.",
      },
    ],
  }

  it("the length min 1 check shows after blur", async () => {
    const view = await renderComponent(field({ ...MULTI_CHIPS, ...LENGTH }))
    await view.user.click(toggle("Red"))
    await view.user.click(toggle("Red"))
    expect(view.data("/color")).toEqual([])
    expect(screen.queryByText("Pick at least one.")).toBeNull()
    await view.user.tab()
    await view.user.tab()
    await view.user.tab()
    const shown = screen.getByText("Pick at least one.")
    const group = screen.getByRole("group")
    expect(group).toHaveAttribute("aria-invalid", "true")
    expect(group).toHaveAttribute("aria-describedby", shown.id)
    await view.user.click(toggle("Blue"))
    expect(screen.queryByText("Pick at least one.")).toBeNull()
  })

  it("the length check shows after closing the dropdown", async () => {
    const view = await renderComponent(field({ ...MULTI_DROPDOWN, ...LENGTH }))
    await openPopover(view)
    expect(screen.queryByText("Pick at least one.")).toBeNull()
    await view.user.keyboard("{Escape}")
    expect(screen.getByText("Pick at least one.")).toBeInTheDocument()
    expect(trigger()).toHaveAttribute("aria-invalid", "true")
  })

  it.each([
    ["cs", "Toto pole je povinné"],
    ["en", "This field is required"],
  ] as const)(
    "required with an empty array shows its message after blur (%s)",
    async (locale, message) => {
      const view = await renderComponent(field({ ...SINGLE_CHIPS, required: true }), { locale })
      await view.user.tab()
      expect(screen.queryByText(message)).toBeNull()
      await view.user.tab()
      const shown = screen.getByText(message)
      expect(screen.getByRole("radiogroup")).toHaveAttribute("aria-invalid", "true")
      expect(screen.getByRole("radiogroup")).toHaveAttribute("aria-describedby", shown.id)
      expect(await axe(view.container)).toHaveNoViolations()
    }
  )

  it("a bound error is displayed", async () => {
    await renderComponent(
      field(
        { ...SINGLE_CHIPS, error: { "@path": "/errors/x" } },
        { color: [], errors: { x: "Nope" } }
      )
    )
    expect(screen.getByText("Nope")).toBeInTheDocument()
  })

  it("in a Form, submit is blocked and the message appears", async () => {
    const view = await renderWithForm(formDef({ "@checks": [MIN_ONE] }))
    await view.user.click(screen.getByRole("button", { name: "Send" }))
    expect(view.dispatched).toHaveLength(0)
    expect(screen.getByText("Pick at least one.")).toBeInTheDocument()
  })
})

describe("ChoicePicker locale", () => {
  it.each([
    ["cs", "Vyberte...", "Odebrat Red", "Hledat...", "Nenalezeno.", "(povinné)"],
    ["en", "Select...", "Remove Red", "Search...", "Not found.", "(required)"],
  ] as const)("uses %s texts", async (locale, placeholder, remove, search, notFound, required) => {
    const view = await renderComponent(
      field({ ...MULTI_DROPDOWN, ...FILTER_DROPDOWN, required: true }),
      { locale }
    )
    expect(trigger()).toHaveTextContent(placeholder)
    expect(screen.getByText(required)).toBeInTheDocument()
    await view.push([dataModel("/color", ["red"])])
    expect(screen.getByRole("button", { name: remove })).toBeInTheDocument()
    await openPopover(view)
    expect(searchBox()).toHaveAttribute("placeholder", search)
    await view.user.keyboard("zzz")
    expect(screen.getByText(notFound)).toBeInTheDocument()
  })

  it("a custom placeholder replaces the default", async () => {
    await renderComponent(field({ placeholder: "Pick a colour" }))
    expect(trigger()).toHaveTextContent("Pick a colour")
  })
})
