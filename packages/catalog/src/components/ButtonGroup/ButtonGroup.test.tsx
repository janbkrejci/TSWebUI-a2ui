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
import { schema } from "@tswebui/schemas/components/ButtonGroup/schema"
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
import { ACTIVE_CLASSES, INACTIVE_SOFT_CLASSES, PROCESS_CLIP_PATH } from "./ButtonGroup"
import ButtonGroupDefinition from "./index"

// ButtonGroup (C29). architecture.md §10.2 mapping: (1) schema and both examples below; (2) bound
// read of value, options, disabled and readOnly; (3) 2W write of the typed option value (number,
// boolean, string), a click on the active option and a literal value write nothing; (4) exact
// changeAction, enterAction and escapeAction payloads with `value`; (5) the implicit required
// check after focus leaves the group, explicit checks, Form submit gated by the checks;
// (6) keyboard (Tab, arrows with wrap-around, Space, Enter, Escape) and ARIA (role=radiogroup,
// role=radio, aria-checked, aria-required, aria-invalid, aria-describedby, aria-readonly,
// aria-orientation, aria-label); (7) vitest-axe for both variants; (8) cs and en required texts.
// C29 AT: click writes, active styling, disabled, process clip-path and z-order, arrows, readOnly.

type Message = Record<string, unknown>

// JSON files are outside the tsconfig file list, so the examples are read with fs.
const loadExample = (name: string): Message[] =>
  JSON.parse(readFileSync(examplePath("ButtonGroup", name), "utf8")) as Message[]

const full = loadExample("full")

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
const SURFACE = "button-group"
const LABEL = "Choice"
const BOUND = { "@path": "/choice" }
// Indices: 0 One, 1 Two, 2 Yes, 3 Done (success), 4 Retired (disabled), 5 Last.
const OPTIONS = [
  { label: "One", value: 1 },
  { label: "Two", value: 2 },
  { label: "Yes", value: true },
  { label: "Done", value: "done", tone: "success" },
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

/** A ButtonGroup root labelled "Choice" over OPTIONS, bound to /choice unless overridden. */
const field = (
  props: Record<string, unknown> = {},
  data: Record<string, unknown> = { choice: null }
) =>
  surface(
    [
      {
        id: "root",
        component: "ButtonGroup",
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
        component: "ButtonGroup",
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
const radios = (): HTMLElement[] => screen.getAllByRole("radio")
const checkedNames = (): string[] =>
  radios()
    .filter((r) => r.getAttribute("aria-checked") === "true")
    .map((r) => r.textContent ?? "")

/** Every class of `classes` (a space separated list) is on `element`. */
const expectClasses = (element: HTMLElement, classes: string): void => {
  for (const name of classes.split(" ")) expect(element).toHaveClass(name)
}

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

const FORM = "_ButtonGroupTestForm"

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

/** A Form stub with a ButtonGroup "Choice" and a submit Button "Send". */
function formDef(fieldProps: Record<string, unknown> = {}) {
  return surface(
    [
      { id: "root", component: FORM, child: "body" },
      { id: "body", component: "Column", children: ["choice", "send"] },
      {
        id: "choice",
        component: "ButtonGroup",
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
  throw new Error("ButtonGroup props not found in schema")
}

describe("ButtonGroup schema and examples", () => {
  it("registers under the name ButtonGroup", () => {
    expect(ButtonGroupDefinition.name).toBe("ButtonGroup")
  })

  it("the full example is a process group with the bound typed value active", async () => {
    await renderComponent(full)
    expect(radio("Paid")).toHaveAttribute("aria-checked", "true")
    expect(radio("Paid")).toHaveClass("bg-info")
    expect(radio("New").style.clipPath).toBe(PROCESS_CLIP_PATH)
    expect(radio("Cancelled")).toBeDisabled()
  })

  it("matches the C29 props table", () => {
    const part = propsPart(schema)
    const props = part.properties ?? {}
    expect(part.required).toEqual(["component", "options"])
    expect(props.value?.$ref).toContain("DynamicValue")
    expect(props.value?.default).toBeNull()
    expect(props.variant?.enum).toEqual(["segmented", "process"])
    expect(props.variant?.default).toBe("segmented")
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
    const base = { id: "c", component: "ButtonGroup", options: ["a", "b"] }
    expect(validate(base)).toBe(true)
    expect(validate({ ...base, options: { "@path": "/opts" } })).toBe(true)
    expect(validate({ ...base, options: [{ label: "x", value: 1, tone: "info" }] })).toBe(true)
    expect(validate({ ...base, variant: "process", value: true })).toBe(true)
    expect(validate({ id: "c", component: "ButtonGroup" })).toBe(false)
    expect(validate({ ...base, options: [{ label: "x", value: 1, tone: "purple" }] })).toBe(false)
    expect(validate({ ...base, options: [{ label: "x", value: 1, variant: "success" }] })).toBe(
      false
    )
    expect(validate({ ...base, options: [{ label: "x", value: { a: 1 } }] })).toBe(false)
    expect(validate({ ...base, variant: "pill" })).toBe(false)
    expect(validate({ ...base, variant: { "@path": "/v" } })).toBe(false)
    expect(validate({ ...base, placeholder: "Pick" })).toBe(false)
    expect(validate({ ...base, unknownProp: 1 })).toBe(false)
  })
})

describe("ButtonGroup binding and writes", () => {
  it("reads the bound value and follows external updates", async () => {
    const view = await renderComponent(field({}, { choice: 2 }))
    expect(radio("Two")).toHaveAttribute("aria-checked", "true")
    expect(radio("One")).toHaveAttribute("aria-checked", "false")
    await view.push([dataModel("/choice", true)])
    expect(checkedNames()).toEqual(["Yes"])
    await view.push([dataModel("/choice", null)])
    expect(checkedNames()).toEqual([])
    expectNoRenderErrors(view)
  })

  it("a click writes the typed value", async () => {
    const view = await renderComponent(field())
    await view.user.click(radio("Two"))
    expect(view.data("/choice")).toBe(2)
    expect(radio("Two")).toHaveAttribute("aria-checked", "true")
    await view.user.click(radio("Yes"))
    expect(view.data("/choice")).toBe(true)
    await view.user.click(radio("Done"))
    expect(view.data("/choice")).toBe("done")
    expect(checkedNames()).toEqual(["Done"])
  })

  it("clicking the active option does nothing", async () => {
    const view = await renderComponent(
      field({ changeAction: { event: { name: "changed" } } }, { choice: 2 })
    )
    await view.user.click(radio("Two"))
    expect(view.data("/choice")).toBe(2)
    expect(radio("Two")).toHaveAttribute("aria-checked", "true")
    expect(view.dispatched).toHaveLength(0)
  })

  it("a string option is taken literally, never parsed as the TS DSL (B17)", async () => {
    const view = await renderComponent(field({ options: ["a/false/success/Label"] }))
    expect(radios()).toHaveLength(1)
    const only = radio("a/false/success/Label")
    expect(only).not.toBeDisabled()
    expect(only).not.toHaveClass("bg-success/15")
    await view.user.click(only)
    expect(view.data("/choice")).toBe("a/false/success/Label")
  })

  it("renders bound options and follows their updates", async () => {
    const view = await renderComponent(
      field(
        { options: { "@path": "/opts" } },
        {
          choice: null,
          opts: [
            { label: "Alpha", value: 10, tone: "warning" },
            { label: "Beta", value: 20 },
          ],
        }
      )
    )
    expect(radio("Alpha")).toHaveClass("bg-warning/15")
    await view.user.click(radio("Beta"))
    expect(view.data("/choice")).toBe(20)
    await view.push([dataModel("/opts", [{ label: "Gamma", value: 30 }])])
    expect(radios()).toHaveLength(1)
    expect(radio("Gamma")).toBeInTheDocument()
  })

  it("a literal value changes locally and writes nothing", async () => {
    const view = await renderComponent(field({ value: 1 }, { other: 1 }))
    expect(radio("One")).toHaveAttribute("aria-checked", "true")
    await view.user.click(radio("Two"))
    expect(radio("Two")).toHaveAttribute("aria-checked", "true")
    expect(view.data("/")).toEqual({ other: 1 })
  })

  it("a disabled option cannot be chosen and the arrows skip it", async () => {
    const view = await renderComponent(
      field({ changeAction: { event: { name: "changed" } } }, { choice: "done" })
    )
    const retired = radio("Retired")
    expect(retired).toBeDisabled()
    expect(retired).toHaveClass("opacity-50", "cursor-not-allowed")
    expect(radio("Done")).not.toHaveClass("opacity-50")
    await view.user.click(retired)
    expect(view.data("/choice")).toBe("done")
    expect(view.dispatched).toHaveLength(0)

    radio("Done").focus()
    await arrow(view, "ArrowRight")
    expect(radio("Last")).toHaveFocus()
    expect(view.data("/choice")).toBe("last")
    await arrow(view, "ArrowLeft")
    expect(radio("Done")).toHaveFocus()
    expect(view.data("/choice")).toBe("done")
    expect(view.dispatched.map((m) => m.action.context.value)).toEqual(["last", "done"])
  })

  it("bound disabled disables every button", async () => {
    const view = await renderComponent(
      field(
        { disabled: { "@path": "/off" }, changeAction: { event: { name: "changed" } } },
        { choice: null, off: true }
      )
    )
    for (const r of radios()) {
      expect(r).toBeDisabled()
      expect(r).toHaveClass("opacity-50")
    }
    await view.user.click(radio("Two"))
    expect(view.data("/choice")).toBeNull()
    expect(view.dispatched).toHaveLength(0)
    await view.push([dataModel("/off", false)])
    expect(radio("Two")).not.toBeDisabled()
    expect(radio("Two")).not.toHaveClass("opacity-50")
  })

  it("readOnly ignores clicks and arrows but stays focusable and not dimmed", async () => {
    const view = await renderComponent(
      field({ readOnly: true, changeAction: { event: { name: "changed" } } }, { choice: 1 })
    )
    expect(group()).toHaveAttribute("aria-readonly", "true")
    for (const r of radios()) {
      if (r.id.endsWith("-4")) continue
      expect(r).not.toBeDisabled()
      expect(r).not.toHaveClass("opacity-50")
      expect(r).toHaveClass("cursor-default")
    }
    await view.user.tab()
    expect(radio("One")).toHaveFocus()
    await view.user.click(radio("Two"))
    radio("One").focus()
    await arrow(view, "ArrowRight")
    await view.user.keyboard(" ")
    expect(view.data("/choice")).toBe(1)
    expect(checkedNames()).toEqual(["One"])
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

  it("warns once for non-array options and invalid items", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    onTestFinished(() => warn.mockRestore())
    const view = await renderComponent(field({ options: { "@path": "/opts" } }, { opts: "nope" }))
    expect(screen.queryAllByRole("radio")).toHaveLength(0)
    await view.push([dataModel("/opts", "still")])
    expect(warn.mock.calls.filter((c) => String(c[0]).includes("not an array"))).toHaveLength(1)
    await view.push([dataModel("/opts", ["ok", { label: "bad" }])])
    expect(warn.mock.calls.filter((c) => String(c[0]).includes("option 1"))).toHaveLength(1)
    expect(radios()).toHaveLength(1)
  })
})

describe("ButtonGroup styles", () => {
  const FORBIDDEN = /(green|amber|red|emerald|yellow|blue)-\d|text-white|bg-white/

  it("segmented: the active option is filled and raised, inactive ones are outlined", async () => {
    await renderComponent(field({}, { choice: 2 }))
    expect(group()).toHaveClass("inline-flex")
    const two = radio("Two")
    expectClasses(two, ACTIVE_CLASSES.default)
    expect(two).toHaveClass("z-10", "border-transparent")
    expect(two).toHaveAttribute("data-active", "true")
    expect(radio("One")).toHaveClass("border-input", "bg-background")
    expect(radio("One")).not.toHaveClass("bg-primary", "z-10")
    expect(radio("One")).not.toHaveAttribute("data-active")
    for (const r of radios()) {
      expect(r.className).not.toMatch(FORBIDDEN)
      expect(r.style.clipPath).toBe("")
    }
  })

  it("segmented: buttons are joined with only the outer corners rounded", async () => {
    await renderComponent(field())
    const all = radios()
    expect(all[0]).toHaveClass("rounded-l-md", "rounded-r-none")
    expect(all[0]).not.toHaveClass("-ml-px")
    for (const middle of all.slice(1, -1)) expect(middle).toHaveClass("rounded-none", "-ml-px")
    expect(all.at(-1)).toHaveClass("rounded-r-md", "rounded-l-none", "-ml-px")
  })

  it("a single segmented button is fully rounded", async () => {
    await renderComponent(field({ options: ["Only"] }))
    expect(radio("Only")).toHaveClass("rounded-md")
    expect(radio("Only")).not.toHaveClass("-ml-px")
  })

  it("an option tone colours the active fill and the inactive tint", async () => {
    const view = await renderComponent(field({}, { choice: 1 }))
    expectClasses(radio("Done"), INACTIVE_SOFT_CLASSES.success)
    expect(radio("Done")).toHaveClass("border-transparent")
    await view.user.click(radio("Done"))
    expectClasses(radio("Done"), ACTIVE_CLASSES.success)
    expect(radio("Done")).not.toHaveClass("bg-success/15")
    expect(radio("One")).toHaveClass("border-input")
  })

  it.each([
    ["neutral", "bg-secondary"],
    ["info", "bg-info"],
    ["success", "bg-success"],
    ["warning", "bg-warning"],
    ["danger", "bg-destructive"],
  ])("tone %s uses its token classes", async (tone, fill) => {
    await renderComponent(
      field(
        {
          options: [
            { label: "On", value: "on", tone },
            { label: "Off", value: "off", tone },
          ],
        },
        { choice: "on" }
      )
    )
    expect(radio("On")).toHaveClass(fill)
    expect(radio("Off").className).toContain(`${fill}/`)
    for (const r of radios()) expect(r.className).not.toMatch(FORBIDDEN)
  })

  it("an invalid group outlines inactive buttons in the destructive colour", async () => {
    await renderComponent(field({ error: "Server says no" }, { choice: 1 }))
    expect(radio("Two")).toHaveClass("border-destructive")
    expect(radio("One")).not.toHaveClass("border-destructive")
  })

  it("process: chevron clip-path, 12px overlap and z-order with the active step on top", async () => {
    const view = await renderComponent(field({ variant: "process" }, { choice: true }))
    expect(group()).toHaveClass("flex", "items-stretch")
    expect(group()).not.toHaveClass("inline-flex")
    const all = radios()
    const count = all.length
    all.forEach((r, i) => {
      expect(r.style.clipPath).toBe(PROCESS_CLIP_PATH)
      expect(r.style.marginLeft).toBe(i > 0 ? "-12px" : "")
      expect(r.style.zIndex).toBe(i === 2 ? "10" : String(count - i))
      expect(r).toHaveClass("h-control-lg", "px-10")
      expect(r).not.toHaveClass("-ml-px", "rounded-none")
      expect(r.className).not.toMatch(FORBIDDEN)
    })
    expectClasses(radio("Yes"), ACTIVE_CLASSES.default)
    expect(radio("One")).toHaveClass("bg-muted", "text-muted-foreground")
    expectClasses(radio("Done"), INACTIVE_SOFT_CLASSES.success)

    await view.user.click(radio("One"))
    expect(radio("One").style.zIndex).toBe("10")
    expect(radio("Yes").style.zIndex).toBe(String(count - 2))
    expect(radio("One")).toHaveClass("bg-primary")
    expect(radio("Yes")).toHaveClass("bg-muted")
  })

  it("process: a disabled step is dimmed", async () => {
    await renderComponent(field({ variant: "process" }))
    expect(radio("Retired")).toHaveClass("opacity-50", "cursor-not-allowed")
  })
})

describe("ButtonGroup actions", () => {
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

  it("enterAction on a button dispatches with the value", async () => {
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

describe("ButtonGroup keyboard and ARIA", () => {
  it("is a horizontal radiogroup of radio buttons named by its label", async () => {
    await renderComponent(field({ required: true }, { choice: 1 }))
    expect(screen.getByRole("radiogroup", { name: /^Choice/ })).toBe(group())
    expect(group()).toHaveAttribute("aria-required", "true")
    expect(group()).toHaveAttribute("aria-orientation", "horizontal")
    expect(group().id).toBe("a2ui-button-group-root")
    radios().forEach((r, i) => {
      expect(r.tagName).toBe("BUTTON")
      expect(r).toHaveAttribute("type", "button")
      expect(r).toHaveAttribute("aria-checked", i === 0 ? "true" : "false")
      expect(r.id).toBe(`${group().id}-${i}`)
    })
  })

  it("hideLabel moves the label to aria-label", async () => {
    await renderComponent(field({ hideLabel: true }))
    expect(screen.queryByText(LABEL)).not.toBeInTheDocument()
    expect(group()).toHaveAttribute("aria-label", LABEL)
    expect(group()).not.toHaveAttribute("aria-labelledby")
  })

  it("the hint describes the group", async () => {
    await renderComponent(field({ hint: "Pick one" }))
    expect(group()).toHaveAttribute("aria-describedby", screen.getByText("Pick one").id)
  })

  it("Tab enters on the checked button", async () => {
    const view = await renderComponent(field({}, { choice: true }))
    await view.user.tab()
    expect(radio("Yes")).toHaveFocus()
  })

  it("arrow keys move focus and select, both directions", async () => {
    const view = await renderComponent(
      field({ changeAction: { event: { name: "c" } } }, { choice: 1 })
    )
    await view.user.tab()
    expect(radio("One")).toHaveFocus()
    await arrow(view, "ArrowRight")
    expect(radio("Two")).toHaveFocus()
    expect(radio("Two")).toHaveAttribute("aria-checked", "true")
    expect(view.data("/choice")).toBe(2)
    await arrow(view, "ArrowDown")
    expect(radio("Yes")).toHaveFocus()
    expect(view.data("/choice")).toBe(true)
    await arrow(view, "ArrowUp")
    expect(view.data("/choice")).toBe(2)
    await arrow(view, "ArrowLeft")
    expect(radio("One")).toHaveFocus()
    expect(view.data("/choice")).toBe(1)
    expect(view.dispatched.map((m) => m.action.context.value)).toEqual([2, true, 2, 1])
  })

  it("arrow keys wrap around", async () => {
    const view = await renderComponent(field({}, { choice: 1 }))
    await view.user.tab()
    await arrow(view, "ArrowLeft")
    expect(radio("Last")).toHaveFocus()
    expect(view.data("/choice")).toBe("last")
    await arrow(view, "ArrowRight")
    expect(radio("One")).toHaveFocus()
    expect(view.data("/choice")).toBe(1)
  })

  it("arrow keys work in the process variant", async () => {
    const view = await renderComponent(field({ variant: "process" }, { choice: 1 }))
    await view.user.tab()
    await arrow(view, "ArrowRight")
    expect(radio("Two")).toHaveFocus()
    expect(view.data("/choice")).toBe(2)
    expect(radio("Two").style.zIndex).toBe("10")
  })

  it("Space selects the focused button", async () => {
    const view = await renderComponent(field())
    radio("Two").focus()
    await view.user.keyboard(" ")
    expect(view.data("/choice")).toBe(2)
  })

  it("autofocus focuses the checked button", async () => {
    await renderComponent(field({ autofocus: true }, { choice: 2 }))
    expect(radio("Two")).toHaveFocus()
  })

  it("autofocus without a value focuses the first enabled button", async () => {
    await renderComponent(field({ autofocus: true }))
    expect(radio("One")).toHaveFocus()
  })

  it.each([
    ["segmented", { value: 1 }],
    ["process", { variant: "process", value: 1 }],
    ["hideLabel", { hideLabel: true }],
  ])("%s has no axe violations", async (_name, props) => {
    const view = await renderComponent(field(props))
    expect(await axe(view.container)).toHaveNoViolations()
  })
})

describe("ButtonGroup checks", () => {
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
      expect(radio("One")).toHaveAttribute("aria-invalid", "true")
      expect(radio("One")).toHaveClass("border-destructive")
      expect(await axe(view.container)).toHaveNoViolations()

      await view.user.click(radio("Two"))
      expect(view.data("/choice")).toBe(2)
      expect(screen.queryByText(message)).toBeNull()
      expect(group()).not.toHaveAttribute("aria-invalid")
    }
  )

  it("moving between buttons does not show the message", async () => {
    const view = await renderComponent(fieldWithNext({ required: true }, { choice: null }))
    radio("One").focus()
    radio("Two").focus()
    expect(screen.queryByText("Toto pole je povinné")).toBeNull()
    await arrow(view, "ArrowRight")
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

  it.each([
    ["cs", "Toto pole je povinné"],
    ["en", "This field is required"],
  ] as const)(
    "in a Form, submit is blocked and the message appears (%s)",
    async (locale, message) => {
      const view = await renderWithForm(formDef({ required: true }), locale)
      await view.user.click(screen.getByRole("button", { name: "Send" }))
      expect(view.dispatched).toHaveLength(0)
      expect(screen.getByText(message)).toBeInTheDocument()
    }
  )
})
