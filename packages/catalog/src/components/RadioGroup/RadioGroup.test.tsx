/// <reference types="node" />
import { readFileSync } from "node:fs"
import { screen } from "@testing-library/react"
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
import { schema } from "@tswebui/schemas/components/RadioGroup/schema"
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
import RadioGroupDefinition from "./index"

// RadioGroup (C28). architecture.md §10.2 mapping: (1) schema and both examples below; (2) bound
// read of value, options, disabled and readOnly; (3) 2W write of the typed option value (number,
// boolean, string), a literal value writes nothing; (4) exact changeAction, enterAction and
// escapeAction payloads with `value`; (5) the implicit required check after focus leaves the
// group, explicit checks, Form submit gated by the checks; (6) keyboard (Tab, arrows in both
// orientations, Space, Enter, Escape) and ARIA (role=radiogroup, aria-checked, aria-required,
// aria-invalid, aria-describedby, aria-readonly, aria-orientation, aria-label); (7) vitest-axe;
// (8) cs and en required texts.

type Message = Record<string, unknown>

// JSON files are outside the tsconfig file list, so the examples are read with fs.
const loadExample = (name: string): Message[] =>
  JSON.parse(readFileSync(examplePath("RadioGroup", name), "utf8")) as Message[]

const full = loadExample("full")

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
const SURFACE = "radio-group"
const LABEL = "Choice"
const BOUND = { "@path": "/choice" }
const OPTIONS = [
  { label: "One", value: 1 },
  { label: "Two", value: 2 },
  { label: "Yes", value: true },
  { label: "Text", value: "text", description: "A string value" },
  { label: "Retired", value: "old", disabled: true },
  { label: "Last", value: "last" },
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

/** A RadioGroup root labelled "Choice" over OPTIONS, bound to /choice unless overridden. */
const field = (
  props: Record<string, unknown> = {},
  data: Record<string, unknown> = { choice: null }
) =>
  surface(
    [
      {
        id: "root",
        component: "RadioGroup",
        label: LABEL,
        options: OPTIONS,
        value: BOUND,
        ...props,
      },
    ],
    data
  )

/** The group with a focusable button after it, so focus can leave the group with Tab. */
const fieldWithNext = (
  props: Record<string, unknown> = {},
  data: Record<string, unknown> = { choice: null }
) =>
  surface(
    [
      { id: "root", component: "Column", children: ["choice", "next"] },
      {
        id: "choice",
        component: "RadioGroup",
        label: LABEL,
        options: OPTIONS,
        value: BOUND,
        ...props,
      },
      { id: "next", component: "Button", child: "nextLabel", action: { event: { name: "next" } } },
      { id: "nextLabel", component: "Text", text: "Next" },
    ],
    data
  )

const group = (): HTMLElement => screen.getByRole("radiogroup")
const radio = (name: string): HTMLElement => screen.getByRole("radio", { name })
const checkedNames = (): string[] =>
  screen
    .getAllByRole("radio")
    .filter((r) => r.getAttribute("aria-checked") === "true")
    .map((r) => r.getAttribute("id") ?? "")

/**
 * Presses an arrow key the way a browser does. Radix moves roving focus in a timeout and selects
 * on focus only while the arrow is still held, so the key is released after focus has moved.
 */
async function arrow(view: RenderA2UIResult, key: string): Promise<void> {
  await view.user.keyboard(`{${key}>}`)
  await new Promise((resolve) => setTimeout(resolve, 0))
  await view.user.keyboard(`{/${key}}`)
}

// --- Test-local Form stub (RF4) ---------------------------------------------------------------

const FORM = "_RadioGroupTestForm"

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

/** A Form stub with a RadioGroup "Choice" and a submit Button "Send". */
function formDef(fieldProps: Record<string, unknown> = {}) {
  return surface(
    [
      { id: "root", component: FORM, child: "body" },
      { id: "body", component: "Column", children: ["choice", "send"] },
      {
        id: "choice",
        component: "RadioGroup",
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
  throw new Error("RadioGroup props not found in schema")
}

describe("RadioGroup schema and examples", () => {
  it("registers under the name RadioGroup", () => {
    expect(RadioGroupDefinition.name).toBe("RadioGroup")
  })

  it("the full example checks the bound typed value", async () => {
    await renderComponent(full)
    expect(radio("Courier")).toHaveAttribute("aria-checked", "true")
    expect(group()).toHaveAttribute("aria-orientation", "horizontal")
  })

  it("matches the C28 props table", () => {
    const part = propsPart(schema)
    const props = part.properties ?? {}
    expect(part.required).toEqual(["component", "options"])
    expect(props.value?.$ref).toContain("DynamicValue")
    expect(props.value?.default).toBeNull()
    expect(props.orientation?.enum).toEqual(["vertical", "horizontal"])
    expect(props.orientation?.default).toBe("vertical")
    expect(props.label?.$ref).toContain("DynamicString")
    expect(props.placeholder).toBeUndefined()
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
    const base = { id: "c", component: "RadioGroup", options: ["a", "b"] }
    expect(validate(base)).toBe(true)
    expect(validate({ id: "c", component: "RadioGroup" })).toBe(false)
    expect(validate({ ...base, options: [{ label: "x", value: { a: 1 } }] })).toBe(false)
    expect(validate({ ...base, orientation: "diagonal" })).toBe(false)
    expect(validate({ ...base, orientation: { "@path": "/o" } })).toBe(false)
    expect(validate({ ...base, placeholder: "Pick" })).toBe(false)
    expect(validate({ ...base, unknownProp: 1 })).toBe(false)
    expect(validate({ ...base, options: { "@path": "/opts" } })).toBe(true)
    expect(validate({ ...base, orientation: "horizontal", value: 1 })).toBe(true)
  })
})

describe("RadioGroup binding and writes", () => {
  it("reads the bound value and follows external updates", async () => {
    const view = await renderComponent(field({}, { choice: 2 }))
    expect(radio("Two")).toHaveAttribute("aria-checked", "true")
    expect(radio("One")).toHaveAttribute("aria-checked", "false")
    await view.push([dataModel("/choice", true)])
    expect(radio("Yes")).toHaveAttribute("aria-checked", "true")
    expect(radio("Two")).toHaveAttribute("aria-checked", "false")
    await view.push([dataModel("/choice", null)])
    expect(checkedNames()).toEqual([])
    expectNoRenderErrors(view)
  })

  it("clicking a radio or its label writes the typed value", async () => {
    const view = await renderComponent(field())
    await view.user.click(radio("Yes"))
    expect(view.data("/choice")).toBe(true)
    expect(radio("Yes")).toHaveAttribute("aria-checked", "true")
    await view.user.click(screen.getByText("Two"))
    expect(view.data("/choice")).toBe(2)
    expect(radio("Two")).toHaveAttribute("aria-checked", "true")
  })

  it("typed values: number, string, true and false keep their JSON type", async () => {
    const typed = [
      { label: "Number one", value: 1 },
      { label: "String one", value: "1" },
      { label: "True", value: true },
      { label: "False", value: false },
    ]
    const view = await renderComponent(field({ options: typed }, { choice: "1" }))
    expect(radio("String one")).toHaveAttribute("aria-checked", "true")
    expect(radio("Number one")).toHaveAttribute("aria-checked", "false")

    await view.user.click(radio("Number one"))
    expect(view.data("/choice")).toBe(1)
    await view.user.click(radio("String one"))
    expect(view.data("/choice")).toBe("1")
    await view.user.click(radio("True"))
    expect(view.data("/choice")).toBe(true)
    await view.user.click(radio("False"))
    expect(view.data("/choice")).toBe(false)
    expect(radio("False")).toHaveAttribute("aria-checked", "true")
  })

  it("a value that matches no option checks nothing and writes nothing", async () => {
    const view = await renderComponent(field({}, { choice: 42 }))
    expect(checkedNames()).toEqual([])
    expect(view.data("/choice")).toBe(42)
  })

  it("the string[] shorthand uses each string as label and value", async () => {
    const view = await renderComponent(field({ options: ["Red", "Green"] }))
    expect(screen.getAllByRole("radio")).toHaveLength(2)
    await view.user.click(radio("Green"))
    expect(view.data("/choice")).toBe("Green")
  })

  it("renders bound options and follows their updates", async () => {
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
    await view.user.click(radio("Beta"))
    expect(view.data("/choice")).toBe(20)
    await view.push([dataModel("/opts", [{ label: "Gamma", value: 30 }])])
    expect(screen.getAllByRole("radio")).toHaveLength(1)
    expect(radio("Gamma")).toBeInTheDocument()
  })

  it("an option description describes its radio", async () => {
    await renderComponent(field())
    const description = screen.getByText("A string value")
    expect(description).toHaveClass("text-muted-foreground")
    expect(radio("Text")).toHaveAttribute("aria-describedby", description.id)
  })

  it("a disabled option cannot be chosen and the arrows skip it", async () => {
    const view = await renderComponent(
      field({ changeAction: { event: { name: "changed" } } }, { choice: "text" })
    )
    expect(radio("Retired")).toBeDisabled()
    await view.user.click(radio("Retired"))
    await view.user.click(screen.getByText("Retired"))
    expect(view.data("/choice")).toBe("text")
    expect(view.dispatched).toHaveLength(0)

    radio("Text").focus()
    await arrow(view, "ArrowDown")
    expect(radio("Last")).toHaveFocus()
    expect(view.data("/choice")).toBe("last")
    await arrow(view, "ArrowUp")
    expect(radio("Text")).toHaveFocus()
    expect(view.data("/choice")).toBe("text")
    expect(view.dispatched.map((m) => m.action.context.value)).toEqual(["last", "text"])
  })

  it("a literal value changes locally and writes nothing", async () => {
    const view = await renderComponent(field({ value: 1 }, { other: 1 }))
    expect(radio("One")).toHaveAttribute("aria-checked", "true")
    await view.user.click(radio("Two"))
    expect(radio("Two")).toHaveAttribute("aria-checked", "true")
    expect(view.data("/")).toEqual({ other: 1 })
  })

  it("readOnly ignores clicks and arrows but stays focusable", async () => {
    const view = await renderComponent(
      field({ readOnly: true, changeAction: { event: { name: "changed" } } }, { choice: 1 })
    )
    expect(group()).toHaveAttribute("aria-readonly", "true")
    for (const r of screen.getAllByRole("radio")) {
      if (r.id.endsWith("-4")) continue
      expect(r).not.toBeDisabled()
    }
    await view.user.tab()
    expect(radio("One")).toHaveFocus()
    await view.user.click(radio("Two"))
    await view.user.click(screen.getByText("Yes"))
    radio("One").focus()
    await arrow(view, "ArrowDown")
    await view.user.keyboard(" ")
    expect(view.data("/choice")).toBe(1)
    expect(radio("One")).toHaveAttribute("aria-checked", "true")
    expect(checkedNames()).toHaveLength(1)
    expect(view.dispatched).toHaveLength(0)
  })

  it("bound readOnly applies at runtime", async () => {
    const view = await renderComponent(
      field({ readOnly: { "@path": "/ro" } }, { choice: null, ro: true })
    )
    expect(group()).toHaveAttribute("aria-readonly", "true")
    await view.user.click(radio("Two"))
    expect(view.data("/choice")).toBeNull()
    await view.push([dataModel("/ro", false)])
    expect(group()).not.toHaveAttribute("aria-readonly")
    await view.user.click(radio("Two"))
    expect(view.data("/choice")).toBe(2)
  })

  it("bound disabled disables every radio", async () => {
    const view = await renderComponent(
      field(
        { disabled: { "@path": "/off" }, changeAction: { event: { name: "changed" } } },
        { choice: null, off: true }
      )
    )
    for (const r of screen.getAllByRole("radio")) expect(r).toBeDisabled()
    await view.user.click(radio("Two"))
    expect(view.data("/choice")).toBeNull()
    expect(view.dispatched).toHaveLength(0)
    await view.push([dataModel("/off", false)])
    expect(radio("Two")).not.toBeDisabled()
  })

  it("warns once for non-array options and invalid items", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    onTestFinished(() => warn.mockRestore())
    const view = await renderComponent(field({ options: { "@path": "/opts" } }, { opts: "nope" }))
    expect(screen.queryAllByRole("radio")).toHaveLength(0)
    await view.push([dataModel("/opts", "still")])
    expect(warn.mock.calls.filter((c) => String(c[0]).includes("not an array"))).toHaveLength(1)
    await view.push([dataModel("/opts", ["ok", { label: "bad" }])])
    expect(warn.mock.calls.filter((c) => String(c[0]).includes("option 1"))).toHaveLength(1)
    expect(screen.getAllByRole("radio")).toHaveLength(1)
  })
})

describe("RadioGroup actions", () => {
  const CHANGE = { event: { name: "choiceChanged", context: { field: "choice" } } }

  it("changeAction fires once per selection with the typed value", async () => {
    const view = await renderComponent(field({ changeAction: CHANGE }))
    await view.user.click(radio("Two"))
    await view.user.click(radio("Two"))
    await view.user.click(radio("Yes"))
    expect(view.dispatched).toHaveLength(2)
    const [first, second] = view.dispatched
    expect(first?.action.name).toBe("choiceChanged")
    expect(first?.action.sourceComponentId).toBe("root")
    expect(first?.action.context).toEqual({ field: "choice", value: 2 })
    expect(second?.action.context).toEqual({ field: "choice", value: true })
  })

  it("enterAction on a radio dispatches with the value", async () => {
    const view = await renderComponent(
      field({ enterAction: { event: { name: "choiceEnter" } } }, { choice: true })
    )
    await view.user.tab()
    expect(radio("Yes")).toHaveFocus()
    await view.user.keyboard("{Enter}")
    expect(dispatchedNames(view)).toEqual(["choiceEnter"])
    expect(view.dispatched[0]?.action.context).toEqual({ value: true })
    expect(view.data("/choice")).toBe(true)
  })

  it("escapeAction dispatches with the value and keeps it", async () => {
    const view = await renderComponent(
      field({ escapeAction: { event: { name: "choiceEscape" } } }, { choice: 2 })
    )
    await view.user.tab()
    await view.user.keyboard("{Escape}")
    expect(dispatchedNames(view)).toEqual(["choiceEscape"])
    expect(view.dispatched[0]?.action.context).toEqual({ value: 2 })
    expect(view.data("/choice")).toBe(2)
  })

  it("readOnly fires no key actions", async () => {
    const view = await renderComponent(
      field(
        {
          readOnly: true,
          enterAction: { event: { name: "choiceEnter" } },
          escapeAction: { event: { name: "choiceEscape" } },
        },
        { choice: 2 }
      )
    )
    await view.user.tab()
    await view.user.keyboard("{Enter}{Escape}")
    expect(view.dispatched).toHaveLength(0)
  })
})

describe("RadioGroup keyboard and ARIA", () => {
  it("is a radiogroup named by its label", async () => {
    await renderComponent(field({ required: true }))
    expect(screen.getByRole("radiogroup", { name: /^Choice/ })).toBe(group())
    expect(group()).toHaveAttribute("aria-required", "true")
    expect(group().id).toBe("a2ui-radio-group-root")
  })

  it("item ids are <id>-<index> and each label targets its radio", async () => {
    await renderComponent(field())
    const radios = screen.getAllByRole("radio")
    radios.forEach((r, i) => {
      expect(r.id).toBe(`${group().id}-${i}`)
    })
    expect(screen.getByText("Two").closest("label")).toHaveAttribute("for", `${group().id}-1`)
    expect(screen.getByLabelText("Two")).toBe(radio("Two"))
  })

  it("hideLabel moves the label to aria-label", async () => {
    await renderComponent(field({ hideLabel: true }))
    expect(screen.queryByText(LABEL)).not.toBeInTheDocument()
    expect(group()).toHaveAttribute("aria-label", LABEL)
    expect(group()).not.toHaveAttribute("aria-labelledby")
  })

  it("Tab enters on the checked radio", async () => {
    const view = await renderComponent(field({}, { choice: true }))
    await view.user.tab()
    expect(radio("Yes")).toHaveFocus()
  })

  it("arrow keys move focus and change the value", async () => {
    const view = await renderComponent(
      field({ changeAction: { event: { name: "c" } } }, { choice: 1 })
    )
    await view.user.tab()
    expect(radio("One")).toHaveFocus()
    await arrow(view, "ArrowDown")
    expect(radio("Two")).toHaveFocus()
    expect(radio("Two")).toHaveAttribute("aria-checked", "true")
    expect(view.data("/choice")).toBe(2)
    expect(view.dispatched.at(-1)?.action.context).toEqual({ value: 2 })
    await arrow(view, "ArrowUp")
    expect(radio("One")).toHaveFocus()
    expect(view.data("/choice")).toBe(1)
    expect(view.dispatched).toHaveLength(2)
  })

  it("Space selects the focused radio", async () => {
    const view = await renderComponent(field())
    radio("Two").focus()
    await view.user.keyboard(" ")
    expect(view.data("/choice")).toBe(2)
  })

  it("is vertical by default", async () => {
    await renderComponent(field())
    expect(group()).toHaveAttribute("aria-orientation", "vertical")
    expect(group()).toHaveClass("flex-col")
    expect(group()).not.toHaveClass("flex-row")
  })

  it("horizontal orientation lays out a row and ArrowRight selects the next radio", async () => {
    const view = await renderComponent(field({ orientation: "horizontal" }, { choice: 1 }))
    expect(group()).toHaveAttribute("aria-orientation", "horizontal")
    expect(group()).toHaveClass("flex-row")
    expect(group()).not.toHaveClass("flex-col")
    await view.user.tab()
    await arrow(view, "ArrowRight")
    expect(radio("Two")).toHaveFocus()
    expect(view.data("/choice")).toBe(2)
    await arrow(view, "ArrowLeft")
    expect(view.data("/choice")).toBe(1)
  })

  it("autofocus focuses the checked radio", async () => {
    await renderComponent(field({ autofocus: true }, { choice: 2 }))
    expect(radio("Two")).toHaveFocus()
  })

  it("autofocus without a value focuses the first enabled radio", async () => {
    await renderComponent(field({ autofocus: true }))
    expect(radio("One")).toHaveFocus()
  })

  it("autofocus on a disabled checked option focuses the first enabled radio", async () => {
    await renderComponent(field({ autofocus: true }, { choice: "old" }))
    expect(radio("One")).toHaveFocus()
  })

  it.each([
    ["selected", { value: 1 }],
    ["horizontal", { orientation: "horizontal" }],
    ["hideLabel", { hideLabel: true }],
  ])("%s has no axe violations", async (_name, props) => {
    const view = await renderComponent(field(props))
    expect(await axe(view.container)).toHaveNoViolations()
  })
})

describe("RadioGroup checks", () => {
  it.each([
    ["cs", "(povinné)", "Toto pole je povinné"],
    ["en", "(required)", "This field is required"],
  ] as const)(
    "required shows its message once focus leaves the group (%s)",
    async (locale, sr, message) => {
      const view = await renderComponent(fieldWithNext({ required: true }), { locale })
      expect(screen.getByText("*")).toHaveAttribute("aria-hidden", "true")
      expect(screen.getByText(sr)).toHaveClass("sr-only")
      await view.user.tab()
      expect(radio("One")).toHaveFocus()
      expect(screen.queryByText(message)).toBeNull()
      await view.user.tab()
      expect(screen.getByRole("button", { name: "Next" })).toHaveFocus()
      const shown = screen.getByText(message)
      expect(group()).toHaveAttribute("aria-invalid", "true")
      expect(group()).toHaveAttribute("aria-describedby", shown.id)
      expect(screen.getByText("One")).toHaveClass("text-destructive")
      expect(await axe(view.container)).toHaveNoViolations()

      await view.user.click(radio("Two"))
      expect(view.data("/choice")).toBe(2)
      expect(screen.queryByText(message)).toBeNull()
      expect(group()).not.toHaveAttribute("aria-invalid")
    }
  )

  it("moving between radios does not show the message", async () => {
    const view = await renderComponent(fieldWithNext({ required: true }, { choice: null }))
    radio("One").focus()
    radio("Two").focus()
    expect(screen.queryByText("Toto pole je povinné")).toBeNull()
    await arrow(view, "ArrowDown")
    expect(screen.queryByText("Toto pole je povinné")).toBeNull()
  })

  it("explicit checks show their message after blur", async () => {
    const view = await renderComponent(
      fieldWithNext({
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
