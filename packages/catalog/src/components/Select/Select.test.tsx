/// <reference types="node" />
import { readFileSync } from "node:fs"
import { fireEvent, screen } from "@testing-library/react"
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
import { schema } from "@tswebui/schemas/components/Select/schema"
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
import SelectDefinition from "./index"
import { normalizeOptions } from "./Select"

// Select (C25). architecture.md §10.2 mapping: (1) schema and both examples below; (2) bound read
// of value, options, disabled and readOnly; (3) 2W write of the typed option value (number,
// boolean, string, null via clear), a literal value writes nothing; (4) exact changeAction,
// enterAction and escapeAction payloads with `value`; (5) the implicit required check, explicit
// checks, Form submit gated by the checks; (6) keyboard (Arrow, Enter, Space, Escape, Tab) and ARIA
// (role=combobox, aria-expanded, aria-required, aria-invalid, aria-describedby, aria-readonly,
// aria-label); (7) vitest-axe closed and open; (8) cs and en placeholder, clear and required texts.

type Message = Record<string, unknown>

// JSON files are outside the tsconfig file list, so the examples are read with fs.
const loadExample = (name: string): Message[] =>
  JSON.parse(readFileSync(examplePath("Select", name), "utf8")) as Message[]

const full = loadExample("full")

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
const SURFACE = "select"
const LABEL = "Choice"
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

/** A Select root labelled "Choice" over OPTIONS, bound to /choice unless overridden. */
const field = (
  props: Record<string, unknown> = {},
  data: Record<string, unknown> = { choice: null }
) =>
  surface(
    [{ id: "root", component: "Select", label: LABEL, options: OPTIONS, value: BOUND, ...props }],
    data
  )

const control = (): HTMLElement => screen.getByRole("combobox")
const listbox = (): HTMLElement | null => screen.queryByRole("listbox")

/** Opens the list with the mouse and clicks the option labelled `name`. */
async function choose(view: RenderA2UIResult, name: string): Promise<void> {
  await view.user.click(control())
  await view.user.click(screen.getByRole("option", { name }))
}

// --- Test-local Form stub (RF4) ---------------------------------------------------------------

const FORM = "_SelectTestForm"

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

/** A Form stub with a required Select "Choice" and a submit Button "Send". */
function formDef(fieldProps: Record<string, unknown> = {}) {
  return surface(
    [
      { id: "root", component: FORM, child: "body" },
      { id: "body", component: "Column", children: ["choice", "send"] },
      {
        id: "choice",
        component: "Select",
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
  throw new Error("Select props not found in schema")
}

describe("Select schema and examples", () => {
  it("registers under the name Select", () => {
    expect(SelectDefinition.name).toBe("Select")
  })

  it("the full example shows the bound typed value", async () => {
    await renderComponent(full)
    expect(control()).toHaveTextContent("One")
  })

  it("matches the C25 props table", () => {
    const part = propsPart(schema)
    const props = part.properties ?? {}
    expect(part.required).toEqual(["component", "options"])
    expect(props.options).toBeDefined()
    expect(props.value?.$ref).toContain("DynamicValue")
    expect(props.value?.default).toBeNull()
    expect(props.placeholder?.$ref).toContain("DynamicString")
    expect(props.clearable?.type).toBe("boolean")
    expect(props.clearable?.default).toBe(false)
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
    const base = { id: "c", component: "Select", options: ["a", "b"] }
    expect(validate(base)).toBe(true)
    expect(validate({ id: "c", component: "Select" })).toBe(false)
    expect(validate({ ...base, options: [1, 2] })).toBe(false)
    expect(validate({ ...base, options: [{ label: "x", value: { a: 1 } }] })).toBe(false)
    expect(validate({ ...base, options: [{ label: "x", value: 1, extra: true }] })).toBe(false)
    expect(validate({ ...base, clearable: "yes" })).toBe(false)
    expect(validate({ ...base, unknownProp: 1 })).toBe(false)
    expect(validate({ ...base, options: { "@path": "/opts" } })).toBe(true)
    expect(
      validate({
        ...base,
        label: LABEL,
        options: OPTIONS,
        value: BOUND,
        placeholder: "Pick",
        clearable: true,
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

describe("normalizeOptions", () => {
  it("expands strings and keeps typed object values", () => {
    expect(
      normalizeOptions([
        "Red",
        { label: "One", value: 1 },
        { label: "Yes", value: true, disabled: true, description: "d" },
        { value: false },
      ])
    ).toEqual([
      { label: "Red", value: "Red", disabled: false },
      { label: "One", value: 1, disabled: false, description: undefined },
      { label: "Yes", value: true, disabled: true, description: "d" },
      { label: "false", value: false, disabled: false, description: undefined },
    ])
  })

  it("skips invalid items and reports their index", () => {
    const invalid: number[] = []
    const result = normalizeOptions([1, null, { label: "x" }, ["a"], "ok"], (i) => invalid.push(i))
    expect(result).toEqual([{ label: "ok", value: "ok", disabled: false }])
    expect(invalid).toEqual([0, 1, 2, 3])
  })

  it("gives no options for a non-array", () => {
    expect(normalizeOptions(undefined)).toEqual([])
    expect(normalizeOptions({ a: 1 })).toEqual([])
    expect(normalizeOptions("Red")).toEqual([])
  })
})

describe("Select binding and writes", () => {
  it("reads the bound value and follows external updates", async () => {
    const view = await renderComponent(field({}, { choice: 2 }))
    expect(control()).toHaveTextContent("Two")
    await view.push([dataModel("/choice", true)])
    expect(control()).toHaveTextContent("Yes")
    await view.push([dataModel("/choice", "text")])
    expect(control()).toHaveTextContent("Text")
    expectNoRenderErrors(view)
  })

  it("matches values strictly: the string '1' is not the number 1", async () => {
    await renderComponent(field({}, { choice: "1" }))
    expect(control()).not.toHaveTextContent("One")
    expect(screen.getByText("1")).toHaveClass("text-muted-foreground")
  })

  it("choosing writes the typed number and boolean", async () => {
    const view = await renderComponent(
      surface(
        [
          { id: "root", component: "Column", children: ["choice", "echo"] },
          { id: "choice", component: "Select", label: LABEL, options: OPTIONS, value: BOUND },
          {
            id: "echo",
            component: "Text",
            text: { "@call": "formatString", args: { value: "picked ${/choice}" } },
          },
        ],
        { choice: null }
      )
    )
    await choose(view, "One")
    expect(view.data("/choice")).toBe(1)
    expect(typeof view.data("/choice")).toBe("number")
    expect(control()).toHaveTextContent("One")
    expect(screen.getByText("picked 1")).toBeInTheDocument()

    await choose(view, "Yes")
    expect(view.data("/choice")).toBe(true)
    expect(typeof view.data("/choice")).toBe("boolean")
    expect(screen.getByText("picked true")).toBeInTheDocument()

    await choose(view, "No")
    expect(view.data("/choice")).toBe(false)
    expect(control()).toHaveTextContent("No")
  })

  it("the string[] shorthand uses each string as label and value", async () => {
    const view = await renderComponent(field({ options: ["Red", "Green"] }))
    await view.user.click(control())
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["Red", "Green"])
    await view.user.click(screen.getByRole("option", { name: "Green" }))
    expect(view.data("/choice")).toBe("Green")
    expect(control()).toHaveTextContent("Green")
  })

  it("renders bound options from the data model", async () => {
    const view = await renderComponent(
      field(
        { options: { "@path": "/opts" } },
        {
          choice: null,
          opts: [
            { label: "Alpha", value: 10 },
            { label: "Beta", value: 20 },
          ],
        }
      )
    )
    await choose(view, "Beta")
    expect(view.data("/choice")).toBe(20)
  })

  it("shows an option description under its label", async () => {
    const view = await renderComponent(field())
    await view.user.click(control())
    expect(screen.getByText("A string value")).toHaveClass("text-muted-foreground")
  })

  it("a disabled option cannot be chosen", async () => {
    const view = await renderComponent(field({ changeAction: { event: { name: "changed" } } }))
    await view.user.click(control())
    const retired = screen.getByRole("option", { name: "Retired" })
    expect(retired).toHaveAttribute("aria-disabled", "true")
    expect(retired).toHaveAttribute("data-disabled")
    await view.user.click(retired)
    expect(view.data("/choice")).toBeNull()
    expect(view.dispatched).toHaveLength(0)
  })

  it("a literal value changes locally and writes nothing", async () => {
    const view = await renderComponent(field({ value: 1 }, { other: 1 }))
    expect(control()).toHaveTextContent("One")
    await choose(view, "Two")
    expect(control()).toHaveTextContent("Two")
    expect(view.data("/")).toEqual({ other: 1 })
  })

  it("readOnly cannot open but stays focusable", async () => {
    const view = await renderComponent(
      field({ readOnly: true, changeAction: { event: { name: "changed" } } }, { choice: 1 })
    )
    expect(control()).toHaveAttribute("aria-readonly", "true")
    expect(control()).toHaveClass("pointer-events-none")
    expect(control()).not.toHaveAttribute("tabindex", "-1")
    await view.user.tab()
    expect(control()).toHaveFocus()
    for (const key of ["{Enter}", " ", "{ArrowDown}", "{ArrowUp}"]) {
      await view.user.keyboard(key)
      expect(listbox(), key).toBeNull()
    }
    fireEvent.pointerDown(control(), { button: 0, ctrlKey: false, pointerType: "mouse" })
    expect(listbox()).toBeNull()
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
    await choose(view, "Two")
    expect(view.data("/choice")).toBe(2)
  })

  it("disabled is native and does not open", async () => {
    const view = await renderComponent(
      field(
        { disabled: { "@path": "/off" }, changeAction: { event: { name: "changed" } } },
        { choice: null, off: true }
      )
    )
    expect(control()).toBeDisabled()
    await view.user.click(control())
    expect(listbox()).toBeNull()
    await view.user.tab()
    expect(control()).not.toHaveFocus()
    expect(view.dispatched).toHaveLength(0)
  })

  it.each([
    ["cs", "Vyberte..."],
    ["en", "Select..."],
  ] as const)("shows the default placeholder (%s)", async (locale, text) => {
    await renderComponent(field(), { locale })
    expect(control()).toHaveTextContent(text)
    expect(control()).toHaveAttribute("data-placeholder")
  })

  it("shows a custom placeholder while nothing is selected", async () => {
    const view = await renderComponent(field({ placeholder: "Pick one" }, { choice: 1 }))
    expect(control()).toHaveTextContent("One")
    await view.push([dataModel("/choice", null)])
    expect(control()).toHaveTextContent("Pick one")
  })

  it("a value that matches no option is shown muted and nothing is written", async () => {
    const view = await renderComponent(field({}, { choice: 42 }))
    const shown = screen.getByText("42")
    expect(shown).toHaveClass("text-muted-foreground")
    expect(control()).toContainElement(shown)
    expect(view.data("/choice")).toBe(42)
    await view.push([dataModel("/choice", { a: 1 })])
    expect(screen.getByText('{"a":1}')).toHaveClass("text-muted-foreground")
    expect(view.data("/choice")).toEqual({ a: 1 })
  })

  it.each([
    ["cs", "Vymazat"],
    ["en", "Clear"],
  ] as const)("clearable writes null (%s)", async (locale, clear) => {
    const view = await renderComponent(
      field(
        { clearable: true, changeAction: { event: { name: "changed", context: { f: "c" } } } },
        { choice: 1 }
      ),
      { locale }
    )
    await view.user.click(control())
    const items = screen.getAllByRole("option")
    expect(items[0]).toHaveTextContent(clear)
    await view.user.click(items[0] as HTMLElement)
    expect(view.data("/choice")).toBeNull()
    expect(view.dispatched).toHaveLength(1)
    expect(view.dispatched[0]?.action.context).toEqual({ f: "c", value: null })
    expect(control()).toHaveAttribute("data-placeholder")

    // Nothing selected: no clear item.
    await view.user.click(control())
    expect(screen.queryByRole("option", { name: clear })).toBeNull()
  })

  it("without clearable there is no clear item", async () => {
    const view = await renderComponent(field({}, { choice: 1 }))
    await view.user.click(control())
    expect(screen.queryByRole("option", { name: "Vymazat" })).toBeNull()
    expect(screen.getAllByRole("option")).toHaveLength(OPTIONS.length)
  })

  it("without a label the trigger is named by its shown value", async () => {
    const view = await renderComponent(field({ label: undefined }))
    expect(screen.getByRole("combobox", { name: "Vyberte..." })).toBe(control())
    await choose(view, "Two")
    expect(screen.getByRole("combobox", { name: "Two" })).toBe(control())
    expect(await axe(view.container)).toHaveNoViolations()
  })

  it("hideLabel moves the label to aria-label", async () => {
    await renderComponent(field({ hideLabel: true }))
    expect(screen.queryByText(LABEL)).not.toBeInTheDocument()
    expect(control()).toHaveAttribute("aria-label", LABEL)
  })

  it("warns once for non-array options and invalid items", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    onTestFinished(() => warn.mockRestore())
    const view = await renderComponent(field({ options: { "@path": "/opts" } }, { opts: "nope" }))
    await view.push([dataModel("/opts", "still")])
    expect(warn.mock.calls.filter((c) => String(c[0]).includes("not an array"))).toHaveLength(1)
    await view.push([dataModel("/opts", ["ok", { label: "bad" }])])
    expect(warn.mock.calls.filter((c) => String(c[0]).includes("option 1"))).toHaveLength(1)
  })
})

describe("Select actions", () => {
  const CHANGE = { event: { name: "choiceChanged", context: { field: "choice" } } }

  it("changeAction fires once per selection with the typed value", async () => {
    const view = await renderComponent(field({ changeAction: CHANGE }))
    await choose(view, "One")
    await choose(view, "Yes")
    expect(view.dispatched).toHaveLength(2)
    const [first, second] = view.dispatched
    expect(first?.action.name).toBe("choiceChanged")
    expect(first?.action.sourceComponentId).toBe("root")
    expect(first?.action.context).toEqual({ field: "choice", value: 1 })
    expect(second?.action.context).toEqual({ field: "choice", value: true })
  })

  it("enterAction dispatches with the value and does not open the list", async () => {
    const view = await renderComponent(
      field({ enterAction: { event: { name: "choiceEnter" } } }, { choice: true })
    )
    await view.user.tab()
    await view.user.keyboard("{Enter}")
    expect(listbox()).toBeNull()
    expect(dispatchedNames(view)).toEqual(["choiceEnter"])
    expect(view.dispatched[0]?.action.context).toEqual({ value: true })
  })

  it("escapeAction on the closed select dispatches with the value and keeps it", async () => {
    const view = await renderComponent(
      field({ escapeAction: { event: { name: "choiceEscape" } } }, { choice: 2 })
    )
    await view.user.tab()
    await view.user.keyboard("{Escape}")
    expect(dispatchedNames(view)).toEqual(["choiceEscape"])
    expect(view.dispatched[0]?.action.context).toEqual({ value: 2 })
    expect(view.data("/choice")).toBe(2)
  })

  it("Escape on the open list only closes it", async () => {
    const view = await renderComponent(
      field({ escapeAction: { event: { name: "choiceEscape" } } }, { choice: 2 })
    )
    await view.user.click(control())
    expect(listbox()).not.toBeNull()
    await view.user.keyboard("{Escape}")
    expect(listbox()).toBeNull()
    expect(view.dispatched).toHaveLength(0)
    expect(view.data("/choice")).toBe(2)
  })
})

describe("Select keyboard and ARIA", () => {
  it("is a combobox reflecting the open state", async () => {
    const view = await renderComponent(field())
    expect(control()).toHaveAttribute("aria-expanded", "false")
    await view.user.click(control())
    // While open, Radix hides everything outside the list from the accessibility tree.
    expect(screen.getByRole("combobox", { hidden: true })).toHaveAttribute("aria-expanded", "true")
    expect(listbox()).not.toBeNull()
  })

  it("the label is associated with the trigger", async () => {
    await renderComponent(field())
    expect(screen.getByLabelText(LABEL)).toBe(control())
    expect(screen.getByRole("combobox", { name: LABEL })).toBe(control())
    expect(control().id).toBe("a2ui-select-root")
  })

  it("Tab, arrows and Enter select an option", async () => {
    const view = await renderComponent(field())
    await view.user.tab()
    expect(control()).toHaveFocus()
    await view.user.keyboard("{ArrowDown}")
    expect(listbox()).not.toBeNull()
    await view.user.keyboard("{ArrowDown}{Enter}")
    expect(listbox()).toBeNull()
    expect(view.data("/choice")).toBe(2)
    expect(control()).toHaveFocus()
  })

  it.each([
    ["selected", { value: 1 }],
    ["unknown value", { value: 42 }],
    ["hideLabel", { hideLabel: true }],
  ])("%s has no axe violations", async (_name, props) => {
    const view = await renderComponent(field(props))
    expect(await axe(view.container)).toHaveNoViolations()
  })

  it("the open list has no axe violations", async () => {
    const view = await renderComponent(field({ clearable: true }, { choice: 1 }))
    await view.user.click(control())
    expect(await axe(screen.getByRole("listbox"))).toHaveNoViolations()
  })
})

describe("Select checks", () => {
  it.each([
    ["cs", "(povinné)", "Toto pole je povinné"],
    ["en", "(required)", "This field is required"],
  ] as const)("required shows its message after blur (%s)", async (locale, sr, message) => {
    const view = await renderComponent(field({ required: true }), { locale })
    expect(screen.getByText("*")).toHaveAttribute("aria-hidden", "true")
    expect(screen.getByText(sr)).toHaveClass("sr-only")
    expect(control()).toHaveAttribute("aria-required", "true")
    await view.user.tab()
    expect(screen.queryByText(message)).toBeNull()
    await view.user.tab()
    const shown = screen.getByText(message)
    expect(control()).toHaveAttribute("aria-invalid", "true")
    expect(control()).toHaveAttribute("aria-describedby", shown.id)
    expect(await axe(view.container)).toHaveNoViolations()

    await choose(view, "No")
    expect(view.data("/choice")).toBe(false)
    expect(screen.queryByText(message)).toBeNull()
    expect(control()).not.toHaveAttribute("aria-invalid")
  })

  it("opening the list does not show the required message; closing it does", async () => {
    const view = await renderComponent(field({ required: true }))
    await view.user.click(control())
    expect(screen.queryByText("Toto pole je povinné")).toBeNull()
    await view.user.keyboard("{Escape}")
    expect(screen.getByText("Toto pole je povinné")).toBeInTheDocument()
  })

  it("the number 0 satisfies required", async () => {
    const view = await renderComponent(
      field({ required: true, options: [{ label: "Zero", value: 0 }] }, { choice: 0 })
    )
    await view.user.tab()
    await view.user.tab()
    expect(screen.queryByText("Toto pole je povinné")).toBeNull()
  })

  it("explicit checks show their message after blur", async () => {
    const view = await renderComponent(
      field({
        "@checks": [
          {
            condition: { "@call": "required", args: { value: BOUND } },
            message: "Pick a choice",
          },
        ],
      })
    )
    await view.user.tab()
    await view.user.tab()
    expect(screen.getByText("Pick a choice")).toBeInTheDocument()
  })

  it("in a Form, submit is blocked and the message appears", async () => {
    const view = await renderWithForm(formDef({ required: true }))
    await view.user.click(screen.getByRole("button", { name: "Send" }))
    expect(view.dispatched).toHaveLength(0)
    expect(screen.getByText("Toto pole je povinné")).toBeInTheDocument()
  })
})
