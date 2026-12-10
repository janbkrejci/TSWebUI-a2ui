import { fireEvent, screen, waitFor } from "@testing-library/react"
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
import { schema } from "@tswebui/schemas/components/Slider/schema"
import { ComponentId, componentSchema } from "@tswebui/schemas/schema/common"
import { compileComponentSchema } from "@tswebui/schemas/schema/testing"
import type { ReactNode } from "react"
import { type Static, Type } from "typebox"
import { describe, expect, it, onTestFinished, vi } from "vitest"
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
import { componentHarness, renderComponent } from "../../testing/renderComponent"
import SliderDefinition from "./index"

// Slider (C21, D29). architecture.md §10.2 mapping: (1) schema; (2) bound
// read of value incl. null and out-of-range values; (3) 2W write during drag and on every key step,
// a literal value writes nothing; (4) exact changeAction (once per commit), enterAction and
// escapeAction payloads with `value`; (5) required, explicit checks on the value, the error prop and
// Form submit gated by the checks; (6) keyboard (arrows, PageUp, Home, End, Tab, Enter, Escape)
// and ARIA (role=slider, aria-value*, aria-labelledby, aria-label, aria-required, aria-invalid,
// aria-describedby, aria-readonly); (7) vitest-axe; (8) cs and en number format and required text.

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
const SURFACE = "slider"
const LABEL = "Volume"
const BOUND = { "@path": "/v" }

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

/** A Slider root labelled "Volume", 0–100, bound to /v unless overridden. */
const field = (props: Record<string, unknown> = {}, data: Record<string, unknown> = { v: 40 }) =>
  surface(
    [{ id: "root", component: "Slider", label: LABEL, value: BOUND, max: 100, ...props }],
    data
  )

const control = (): HTMLElement => screen.getByRole("slider")
const root = (): HTMLElement => {
  const el = document.querySelector<HTMLElement>('[data-slot="slider"]')
  if (el === null) throw new Error("slider root not found")
  return el
}
const tooltip = (): HTMLElement | null => document.querySelector('[data-slot="slider-tooltip"]')
const valueNow = (): string | null => control().getAttribute("aria-valuenow")

/** Makes a pointer drag work in jsdom: a 100 px wide track and pointer capture on. */
function enableDrag(): void {
  const capture = vi.spyOn(Element.prototype, "hasPointerCapture").mockReturnValue(true)
  onTestFinished(() => capture.mockRestore())
  vi.spyOn(root(), "getBoundingClientRect").mockReturnValue({
    left: 0,
    right: 100,
    width: 100,
    top: 0,
    bottom: 10,
    height: 10,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  })
}

const pointer = (clientX: number) => ({ clientX, pointerId: 1, button: 0, pointerType: "mouse" })

// --- Test-local Form stub (RF4) ---------------------------------------------------------------
// The Form component (C35) does not exist yet; the stub lives only in this file, so folder
// discovery never picks it up.

const FORM = "_SliderTestForm"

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

/** A Form stub with a Slider "Volume" and a submit Button "Send". */
function formDef(fieldProps: Record<string, unknown> = {}, value: number | null = 5) {
  return surface(
    [
      { id: "root", component: FORM, child: "body" },
      { id: "body", component: "Column", children: ["volume", "send"] },
      {
        id: "volume",
        component: "Slider",
        label: LABEL,
        value: { "@path": "/form/volume" },
        max: 100,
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
    { form: { volume: value } }
  )
}

const dispatchedNames = (view: RenderA2UIResult): string[] =>
  view.dispatched.map((message) => message.action.name)

type PropJson = {
  description?: string
  default?: unknown
  exclusiveMinimum?: unknown
  type?: unknown
}
type PropsPart = { required?: string[]; properties?: Record<string, PropJson & { $ref?: string }> }

/** Finds the object part of a component schema that declares `value`. */
function propsPart(node: unknown): PropsPart {
  const queue: unknown[] = [node]
  while (queue.length > 0) {
    const current = queue.shift()
    if (current === null || typeof current !== "object") continue
    const obj = current as PropsPart & { allOf?: unknown[] }
    if (obj.properties?.value !== undefined) return obj
    if (Array.isArray(obj.allOf)) queue.push(...obj.allOf)
  }
  throw new Error("Slider props not found in schema")
}

describe("Slider schema and examples", () => {
  it("registers under the name Slider", () => {
    expect(SliderDefinition.name).toBe("Slider")
  })

  it("matches the C21 props table", () => {
    const part = propsPart(schema)
    const props = part.properties ?? {}
    expect(part.required).toEqual(["component", "value", "max"])
    expect(props.label?.$ref).toContain("DynamicString")
    expect(props.value?.$ref).toContain("DynamicNumber")
    expect(props.max?.type).toBe("number")
    expect(props.min?.type).toBe("number")
    expect(props.min?.default).toBe(0)
    expect(props.step?.default).toBe(1)
    expect(props.step?.exclusiveMinimum).toBe(0)
    expect(props.showValue?.default).toBe(false)
    expect(props.unit?.$ref).toContain("DynamicString")
    expect(props.placeholder).toBeDefined()
    expect(props.enterBehavior).toBeDefined()
    for (const [name, prop] of Object.entries(props)) {
      if (name === "component") continue
      expect(prop.description, name).toBeTruthy()
    }
  })

  it("validates props", () => {
    const validate = compileComponentSchema(schema)
    const base = { id: "c", component: "Slider", value: 40, max: 100 }
    expect(validate(base)).toBe(true)
    expect(validate({ id: "c", component: "Slider", value: 40 })).toBe(false)
    expect(validate({ id: "c", component: "Slider", max: 100 })).toBe(false)
    expect(validate({ ...base, step: 0 })).toBe(false)
    expect(validate({ ...base, steps: 0 })).toBe(false)
    expect(validate({ ...base, steps: 2.5 })).toBe(false)
    expect(validate({ ...base, steps: 5 })).toBe(true)
    expect(validate({ ...base, max: "100" })).toBe(false)
    expect(validate({ ...base, unknownProp: 1 })).toBe(false)
    expect(
      validate({
        ...base,
        label: LABEL,
        value: BOUND,
        min: 10,
        step: 0.5,
        showValue: true,
        unit: { "@path": "/unit" },
        required: true,
        disabled: { "@path": "/d" },
        readOnly: false,
        placeholder: "p",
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

describe("Slider binding and writes", () => {
  it("reads the bound value and follows external updates", async () => {
    const view = await renderComponent(field())
    expect(valueNow()).toBe("40")
    await view.push([dataModel("/v", 75)])
    expect(valueNow()).toBe("75")
    expectNoRenderErrors(view)
  })

  it("null or a missing value shows min and writes nothing", async () => {
    const view = await renderComponent(field({ min: 10 }, { v: null }))
    expect(valueNow()).toBe("10")
    expect(view.data("/v")).toBeNull()
    view.unmount()

    const missing = await renderComponent(field({}, { other: 1 }))
    expect(valueNow()).toBe("0")
    expect(missing.data("/")).toEqual({ other: 1 })
  })

  it("an out-of-range value is shown clamped and not written", async () => {
    const view = await renderComponent(field({}, { v: 150 }))
    expect(valueNow()).toBe("100")
    expect(view.data("/v")).toBe(150)
  })

  it("steps divides the range and wins over step", async () => {
    const view = await renderComponent(field({ steps: 4, step: 1 }))
    await view.user.tab()
    await view.user.keyboard("{ArrowRight}")
    expect(view.data("/v")).toBe(50)
    await view.user.keyboard("{ArrowLeft}{ArrowLeft}")
    expect(view.data("/v")).toBe(0)
    await view.user.keyboard("{End}")
    expect(view.data("/v")).toBe(100)
  })

  it("keys write the value on every step", async () => {
    const view = await renderComponent(field({ step: 5 }))
    await view.user.tab()
    expect(control()).toHaveFocus()
    await view.user.keyboard("{ArrowRight}")
    expect(view.data("/v")).toBe(45)
    await view.user.keyboard("{ArrowLeft}{ArrowLeft}")
    expect(view.data("/v")).toBe(35)
    await view.user.keyboard("{PageUp}")
    expect(view.data("/v")).toBe(85)
    await view.user.keyboard("{Home}")
    expect(view.data("/v")).toBe(0)
    await view.user.keyboard("{End}")
    expect(view.data("/v")).toBe(100)
    expect(valueNow()).toBe("100")
  })

  it("a drag writes the value while moving (D29) and a bound Text follows", async () => {
    const view = await renderComponent(
      surface(
        [
          { id: "root", component: "Column", children: ["volume", "echo"] },
          { id: "volume", component: "Slider", label: LABEL, value: BOUND, max: 100 },
          {
            id: "echo",
            component: "Text",
            text: { "@call": "formatString", args: { value: "level ${/v}" } },
          },
        ],
        { v: 10 }
      )
    )
    enableDrag()
    fireEvent.pointerDown(root(), pointer(30))
    expect(view.data("/v")).toBe(30)
    fireEvent.pointerMove(root(), pointer(50))
    expect(view.data("/v")).toBe(50)
    expect(screen.getByText("level 50")).toBeInTheDocument()
    fireEvent.pointerMove(root(), pointer(70))
    expect(view.data("/v")).toBe(70)
    fireEvent.pointerUp(root(), pointer(70))
    expect(valueNow()).toBe("70")
    expect(screen.getByText("level 70")).toBeInTheDocument()
  })

  it("a literal value moves locally and writes nothing", async () => {
    const view = await renderComponent(field({ value: 40 }, { other: 1 }))
    await view.user.tab()
    await view.user.keyboard("{ArrowRight}")
    expect(valueNow()).toBe("41")
    expect(view.data("/")).toEqual({ other: 1 })
  })

  it("a non-number value shows min and warns once", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    onTestFinished(() => warn.mockRestore())
    const view = await renderComponent(field({}, { v: "loud" }))
    expect(valueNow()).toBe("0")
    await view.push([dataModel("/v", "louder")])
    expect(warn.mock.calls.filter((call) => String(call[0]).includes("Slider"))).toHaveLength(1)
  })
})

describe("Slider actions", () => {
  const CHANGE = { event: { name: "volumeChanged", context: { field: "volume" } } }

  it("changeAction fires once after a drag, not while moving", async () => {
    const view = await renderComponent(field({ changeAction: CHANGE }, { v: 10 }))
    enableDrag()
    fireEvent.pointerDown(root(), pointer(30))
    fireEvent.pointerMove(root(), pointer(50))
    fireEvent.pointerMove(root(), pointer(70))
    expect(view.dispatched).toHaveLength(0)
    fireEvent.pointerUp(root(), pointer(70))
    await waitFor(() => expect(view.dispatched).toHaveLength(1))
    const [first] = view.dispatched
    expect(first?.action.name).toBe("volumeChanged")
    expect(first?.action.sourceComponentId).toBe("root")
    expect(first?.action.context).toEqual({ field: "volume", value: 70 })
  })

  it("changeAction fires once per key step with the new value", async () => {
    const view = await renderComponent(field({ changeAction: CHANGE }))
    await view.user.tab()
    await view.user.keyboard("{ArrowRight}")
    expect(view.dispatched).toHaveLength(1)
    expect(view.dispatched[0]?.action.context).toEqual({ field: "volume", value: 41 })
  })

  it("enterAction dispatches with the value; Enter alone does nothing", async () => {
    const view = await renderComponent(field())
    await view.user.tab()
    await view.user.keyboard("{Enter}")
    expect(view.dispatched).toHaveLength(0)
    view.unmount()

    const second = await renderComponent(field({ enterAction: { event: { name: "volEnter" } } }))
    await second.user.tab()
    await second.user.keyboard("{Enter}")
    expect(dispatchedNames(second)).toEqual(["volEnter"])
    expect(second.dispatched[0]?.action.context).toEqual({ value: 40 })
  })

  it("escapeAction dispatches with the value and keeps it", async () => {
    const view = await renderComponent(field({ escapeAction: { event: { name: "volEscape" } } }))
    await view.user.tab()
    await view.user.keyboard("{Escape}")
    expect(dispatchedNames(view)).toEqual(["volEscape"])
    expect(view.dispatched[0]?.action.context).toEqual({ value: 40 })
    expect(view.data("/v")).toBe(40)
  })
})

describe("Slider tooltip", () => {
  it("shows the formatted value with the unit on hover and hides on leave", async () => {
    const view = await renderComponent(field({ unit: "%" }, { v: 60 }), { locale: "en" })
    const box = control().closest<HTMLElement>('[data-slot="slider-field"]')
    expect(box).not.toBeNull()
    expect(tooltip()).toBeNull()
    await view.user.hover(box as HTMLElement)
    expect(tooltip()).toHaveTextContent("60 %")
    expect(tooltip()).toHaveAttribute("aria-hidden", "true")
    // In the overlay layer, so no container clips it.
    expect(tooltip()?.closest("[data-overlay-portal]")).not.toBeNull()
    await view.user.unhover(box as HTMLElement)
    expect(tooltip()).toBeNull()
  })

  it("shows after a key step and hides 300 ms after the commit", async () => {
    const view = await renderComponent(field())
    control().focus()
    await view.user.keyboard("{ArrowRight}")
    expect(tooltip()).toHaveTextContent("41")
    await waitFor(() => expect(tooltip()).toBeNull())
  })
})

describe("Slider readOnly and disabled", () => {
  it("readOnly blocks keys and drag but stays focusable", async () => {
    const view = await renderComponent(
      field({ readOnly: true, changeAction: { event: { name: "changed" } } })
    )
    expect(control()).toHaveAttribute("aria-readonly", "true")
    expect(control()).toHaveAttribute("tabindex", "0")
    await view.user.tab()
    expect(control()).toHaveFocus()
    await view.user.keyboard("{ArrowRight}{End}{Home}{PageUp}")
    enableDrag()
    fireEvent.pointerDown(root(), pointer(80))
    fireEvent.pointerMove(root(), pointer(90))
    fireEvent.pointerUp(root(), pointer(90))
    expect(valueNow()).toBe("40")
    expect(view.data("/v")).toBe(40)
    expect(view.dispatched).toHaveLength(0)
  })

  it("disabled is not tabbable and does not move", async () => {
    const view = await renderComponent(
      field(
        { disabled: { "@path": "/off" }, changeAction: { event: { name: "changed" } } },
        {
          v: 40,
          off: true,
        }
      )
    )
    expect(control()).toHaveAttribute("data-disabled")
    expect(control()).not.toHaveAttribute("tabindex")
    await view.user.tab()
    expect(control()).not.toHaveFocus()
    expect(view.data("/v")).toBe(40)
    expect(view.dispatched).toHaveLength(0)
  })
})

describe("Slider bounds", () => {
  it("End gives max, Home gives min and aria-valuemin/max follow the props", async () => {
    const view = await renderComponent(field({ min: 10, max: 50 }, { v: 20 }))
    expect(control()).toHaveAttribute("aria-valuemin", "10")
    expect(control()).toHaveAttribute("aria-valuemax", "50")
    await view.user.tab()
    await view.user.keyboard("{End}")
    expect(view.data("/v")).toBe(50)
    await view.user.keyboard("{Home}")
    expect(view.data("/v")).toBe(10)
    await view.user.keyboard("{ArrowLeft}{PageDown}")
    expect(view.data("/v")).toBe(10)
    expect(valueNow()).toBe("10")
  })

  it("ArrowRight at max stays at max and commits nothing more", async () => {
    const view = await renderComponent(
      field({ changeAction: { event: { name: "changed" } } }, { v: 99 })
    )
    await view.user.tab()
    await view.user.keyboard("{ArrowRight}")
    expect(view.data("/v")).toBe(100)
    await view.user.keyboard("{ArrowRight}{PageUp}{End}")
    expect(view.data("/v")).toBe(100)
    expect(view.dispatched).toHaveLength(1)
  })

  it("a drag past the right edge gives max", async () => {
    const view = await renderComponent(field())
    enableDrag()
    fireEvent.pointerDown(root(), pointer(90))
    fireEvent.pointerMove(root(), pointer(150))
    fireEvent.pointerUp(root(), pointer(150))
    expect(view.data("/v")).toBe(100)
  })

  it("max not greater than min warns once and does not throw", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    onTestFinished(() => warn.mockRestore())
    const view = await renderComponent(field({ min: 10, max: 10 }, { v: 10 }))
    expect(control()).toBeInTheDocument()
    await view.push([dataModel("/v", 11)])
    expect(warn.mock.calls.filter((call) => String(call[0]).includes("max"))).toHaveLength(1)
  })
})

describe("Slider checks", () => {
  const NUMERIC_MIN_20 = [
    {
      condition: { "@call": "numeric", args: { value: BOUND, min: 20 } },
      message: "At least 20",
    },
  ]

  it("an explicit check on the value shows after blur and colours the thumb", async () => {
    const view = await renderComponent(field({ "@checks": NUMERIC_MIN_20 }, { v: 25 }))
    await view.user.tab()
    await view.user.keyboard("{Home}")
    await view.user.tab()
    const shown = screen.getByText("At least 20")
    expect(control()).toHaveAttribute("aria-invalid", "true")
    expect(control()).toHaveAttribute("aria-describedby", shown.id)
    expect(control()).toHaveClass("border-destructive", "bg-destructive")
    expect(screen.getByText(LABEL).closest("label")).toHaveClass("text-destructive")

    await view.user.tab({ shift: true })
    await view.user.keyboard("{End}")
    expect(screen.queryByText("At least 20")).not.toBeInTheDocument()
    expect(control()).not.toHaveAttribute("aria-invalid")
  })

  it.each([
    ["cs", "(povinné)", "Toto pole je povinné"],
    ["en", "(required)", "This field is required"],
  ] as const)("required fails for null (%s)", async (locale, sr, message) => {
    const view = await renderComponent(field({ required: true }, { v: null }), { locale })
    expect(screen.getByText(sr)).toHaveClass("sr-only")
    expect(control()).toHaveAttribute("aria-required", "true")
    await view.user.tab()
    await view.user.tab()
    expect(screen.getByText(message)).toBeInTheDocument()
    expect(control()).toHaveAttribute("aria-invalid", "true")
  })

  it("the error prop shows and becomes stale after an edit", async () => {
    const view = await renderComponent(
      field({ error: { "@path": "/errors/v" } }, { v: 40, errors: { v: "Too loud" } })
    )
    expect(screen.getByText("Too loud")).toBeInTheDocument()
    expect(control()).toHaveClass("bg-destructive")
    await view.user.tab()
    await view.user.keyboard("{ArrowLeft}")
    expect(screen.queryByText("Too loud")).not.toBeInTheDocument()
    expect(control()).not.toHaveClass("bg-destructive")
  })

  it("in a Form, submit is blocked and the message appears", async () => {
    const view = await renderWithForm(
      formDef({
        "@checks": [
          {
            ...NUMERIC_MIN_20[0],
            condition: {
              "@call": "numeric",
              args: { value: { "@path": "/form/volume" }, min: 20 },
            },
          },
        ],
      })
    )
    await view.user.click(screen.getByRole("button", { name: "Send" }))
    expect(view.dispatched).toHaveLength(0)
    expect(screen.getByText("At least 20")).toBeInTheDocument()
  })
})

describe("Slider accessibility", () => {
  it.each([
    ["showValue", { hint: "Help", showValue: true, unit: "%" }],
    ["hideLabel", { hideLabel: true }],
  ])("%s has no axe violations", async (_name, props) => {
    const view = await renderComponent(field(props))
    expect(await axe(view.container)).toHaveNoViolations()
  })

  it("has role slider named by its label", async () => {
    await renderComponent(field())
    expect(control()).toHaveAccessibleName(LABEL)
    expect(control()).toHaveAttribute("aria-orientation", "horizontal")
  })

  it("hideLabel moves the label to aria-label", async () => {
    await renderComponent(field({ hideLabel: true }))
    expect(screen.queryByText(LABEL)).not.toBeInTheDocument()
    expect(control()).toHaveAttribute("aria-label", LABEL)
    expect(control()).not.toHaveAttribute("aria-labelledby")
  })

  it("showValue renders the formatted value next to the label", async () => {
    const view = await renderComponent(field({ showValue: true, unit: "%" }), { locale: "en" })
    const shown = document.querySelector('[data-slot="slider-value"]')
    expect(shown).toHaveTextContent("40 %")
    expect(shown).toHaveAttribute("aria-hidden", "true")
    await view.user.tab()
    await view.user.keyboard("{ArrowRight}")
    expect(shown).toHaveTextContent("41 %")
  })

  it.each([
    ["cs", "1 234,5 kg"],
    ["en", "1,234.5 kg"],
  ] as const)("formats the value text for the locale (%s)", async (locale, text) => {
    const view = await renderComponent(
      field({ max: 5000, step: 0.5, unit: "kg", showValue: true }, { v: 1234.5 }),
      { locale }
    )
    expect(control()).toHaveAttribute("aria-valuetext", text)
    // toHaveTextContent collapses U+00A0, so the exact text is compared.
    expect(document.querySelector('[data-slot="slider-value"]')?.textContent).toBe(text)
    await view.user.hover(control())
    expect(tooltip()?.textContent).toBe(text)
  })
})
