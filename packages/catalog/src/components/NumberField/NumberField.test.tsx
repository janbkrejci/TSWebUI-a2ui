import { act, fireEvent, screen, waitFor } from "@testing-library/react"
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
import { schema } from "@tswebui/schemas/components/NumberField/schema"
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
import { componentHarness, renderComponent } from "../../testing/renderComponent"
import NumberFieldDefinition from "./index"

// architecture.md §10.2 mapping: (1) schema; (2) bound read, external
// updates, decimals/currency display, label, disabled and readOnly; (3) 2W write while typing,
// null on empty, literal value writes nothing; (4) exact changeAction, enterAction and
// escapeAction payloads with `value`; (5) implicit min/max checks and explicit checks after blur,
// Enter submit gated by the checks; (6) keyboard (expression Enter, Enter submit, Escape,
// ArrowUp/ArrowDown) and ARIA (aria-required, aria-invalid, aria-describedby, aria-label, no
// aria-valuemin/max); (7) vitest-axe; (8) cs and en parsing, display and messages.

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
const SURFACE = "numberField"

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

const BOUND = { "@path": "/amount" }

/** A NumberField root labelled "Amount", bound to /amount unless `value` is overridden. */
const field = (
  props: Record<string, unknown> = {},
  data: Record<string, unknown> = { amount: null }
) =>
  surface([{ id: "root", component: "NumberField", label: "Amount", value: BOUND, ...props }], data)

const input = (): HTMLInputElement => screen.getByRole("textbox") as HTMLInputElement

/** Intl uses NBSP (U+00A0) and NNBSP (U+202F) in cs grouping and currency; compare with spaces. */
const plain = (text: string): string => text.replace(/[  ]/g, " ")
const shownText = (): string => plain(input().value)

// --- Test-local Form stub (RF4) ---------------------------------------------------------------
// The Form component (C35) does not exist yet; the stub lives only in this file, so folder
// discovery never picks it up.

const FORM = "_NumberFieldTestForm"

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

/** A Form stub with a NumberField "Amount" and a submit Button "Send". */
function formDef(fieldProps: Record<string, unknown> = {}, data: Record<string, unknown> = {}) {
  return surface(
    [
      { id: "root", component: FORM, child: "body" },
      { id: "body", component: "Column", children: ["amount", "send"] },
      {
        id: "amount",
        component: "NumberField",
        label: "Amount",
        value: { "@path": "/form/amount" },
        ...fieldProps,
      },
      {
        id: "send",
        component: "Button",
        child: "sendLabel",
        formRole: "submit",
        action: { event: { name: "send", context: { amount: { "@path": "/form/amount" } } } },
      },
      { id: "sendLabel", component: "Text", text: "Send" },
    ],
    { form: { amount: null }, ...data }
  )
}

const dispatchedNames = (view: RenderA2UIResult): string[] =>
  view.dispatched.map((message) => message.action.name)

type PropJson = { description?: string; default?: unknown; type?: unknown; $ref?: string }
type PropsPart = { required?: string[]; properties?: Record<string, PropJson> }

/** Finds the object part of a component schema that declares `label`. */
function propsPart(node: unknown): PropsPart {
  const queue: unknown[] = [node]
  while (queue.length > 0) {
    const current = queue.shift()
    if (current === null || typeof current !== "object") continue
    const obj = current as PropsPart & { allOf?: unknown[] }
    if (obj.properties?.label !== undefined) return obj
    if (Array.isArray(obj.allOf)) queue.push(...obj.allOf)
  }
  throw new Error("NumberField props not found in schema")
}

const FIELD_BASE_PROPS = [
  "required",
  "disabled",
  "readOnly",
  "placeholder",
  "hint",
  "error",
  "hideLabel",
  "autofocus",
  "changeAction",
  "enterBehavior",
  "enterAction",
  "escapeAction",
  "excludeFromSubmit",
]

describe("NumberField schema and examples", () => {
  it("registers under the name NumberField", () => {
    expect(NumberFieldDefinition.name).toBe("NumberField")
  })

  it("matches the C20 props table", () => {
    const part = propsPart(schema)
    const props = part.properties ?? {}
    expect(part.required).toEqual(["component", "label"])
    expect(Object.keys(props).sort()).toEqual(
      [
        "component",
        "label",
        "value",
        "min",
        "max",
        "decimals",
        "currency",
        "grouping",
        "valueKind",
        "scale",
        "unit",
        "selectAllOnFocus",
        ...FIELD_BASE_PROPS,
      ].sort()
    )
    expect(props.value?.$ref).toMatch(/DynamicNumber$/)
    expect(props.unit?.$ref).toMatch(/DynamicString$/)
    expect(props.min?.type).toBe("number")
    expect(props.max?.type).toBe("number")
    expect(props.decimals?.type).toBe("integer")
    expect(props.currency?.type).toBe("string")
    expect(props.selectAllOnFocus?.default).toBe(true)
    expect(props.grouping?.type).toBe("boolean")
    expect(props.grouping?.default).toBe(true)
    for (const [name, prop] of Object.entries(props)) {
      if (name === "component") continue
      expect(prop.description, name).toBeTruthy()
    }
  })

  it("validates props and rejects step (D33)", () => {
    const validate = compileComponentSchema(schema)
    const base = { id: "n", component: "NumberField", label: "Amount" }
    expect(validate(base)).toBe(true)
    expect(validate({ id: "n", component: "NumberField" })).toBe(false)
    expect(
      validate({
        ...base,
        value: { "@path": "/v" },
        min: 0,
        max: 10.5,
        decimals: 2,
        currency: "EUR",
        unit: "kg",
        selectAllOnFocus: false,
        required: true,
        "@checks": [{ condition: { "@path": "/ok" }, message: "m" }],
        enterBehavior: "next",
      })
    ).toBe(true)
    expect(validate({ ...base, step: 1 })).toBe(false)
    expect(validate({ ...base, currency: "eur" })).toBe(false)
    expect(validate({ ...base, decimals: 1.5 })).toBe(false)
    expect(validate({ ...base, decimals: -1 })).toBe(false)
  })

  it("the catalog validator rejects a step prop (D33)", () => {
    const { validator } = componentHarness()
    expect(validator.validateServerBatch(field(), CATALOG_ID).valid).toBe(true)
    expect(validator.validateServerBatch(field({ step: 1 }), CATALOG_ID).valid).toBe(false)
  })
})

describe("NumberField binding and writes", () => {
  it("reads the bound value and follows external updates while blurred", async () => {
    const view = await renderComponent(field({}, { amount: 1234.5 }))
    expect(shownText()).toBe("1 234,5")
    await view.push([dataModel("/amount", 42)])
    expect(shownText()).toBe("42")
    await view.push([dataModel("/amount", null)])
    expect(shownText()).toBe("")
    expectNoRenderErrors(view)
  })

  it("cs: 1234,5 is written while typing and blur shows 1 234,5", async () => {
    const view = await renderComponent(field())
    await view.user.click(input())
    await view.user.keyboard("1234,5")
    expect(view.data("/amount")).toBe(1234.5)
    expect(input()).toHaveValue("1234,5")
    await view.user.tab()
    expect(shownText()).toBe("1 234,5")
    expect(view.data("/amount")).toBe(1234.5)
  })

  it("en: 1,234.5 is written as 1234.5", async () => {
    const view = await renderComponent(field(), { locale: "en" })
    await view.user.click(input())
    await view.user.keyboard("1,234.5")
    expect(view.data("/amount")).toBe(1234.5)
    await view.user.tab()
    expect(input()).toHaveValue("1,234.5")
  })

  it("grouping: false shows the blurred value without thousands separators, in cs and en", async () => {
    const cs = await renderComponent(field({ grouping: false, decimals: 0 }, { amount: 1234 }))
    expect(shownText()).toBe("1234")
    cs.unmount()
    await renderComponent(field({ grouping: false }, { amount: 1234567.5 }), { locale: "en" })
    expect(shownText()).toBe("1234567.5")
  })

  it("focus shows the plain locale form without grouping", async () => {
    const view = await renderComponent(field({ decimals: 2 }, { amount: 1234.5 }))
    expect(shownText()).toBe("1 234,50")
    await view.user.click(input())
    expect(input()).toHaveValue("1234,5")
  })

  it("filters out characters that are not part of a number or expression", async () => {
    const view = await renderComponent(field())
    await view.user.click(input())
    await view.user.keyboard("abc")
    expect(input()).toHaveValue("")
    expect(view.data("/amount")).toBeNull()
    await view.user.keyboard("12abc")
    expect(input()).toHaveValue("12")
    expect(view.data("/amount")).toBe(12)
  })

  it("empty text writes null at once", async () => {
    const view = await renderComponent(field({ selectAllOnFocus: false }, { amount: 5 }))
    await view.user.click(input())
    await view.user.keyboard("{End}{Backspace}")
    expect(input()).toHaveValue("")
    expect(view.data("/amount")).toBeNull()
    await view.user.tab()
    expect(view.data("/amount")).toBeNull()
    expect(input()).toHaveValue("")
  })

  it("an expression is written while typing and blur shows the result", async () => {
    const view = await renderComponent(field())
    await view.user.click(input())
    await view.user.keyboard("2*(3")
    expect(view.data("/amount")).toBe(2)
    await view.user.keyboard("+4)")
    expect(view.data("/amount")).toBe(14)
    expect(input()).toHaveValue("2*(3+4)")
    await view.user.tab()
    expect(input()).toHaveValue("14")
  })

  it("an invalid expression clears the field on blur", async () => {
    const view = await renderComponent(field({}, { amount: 3 }))
    await view.user.click(input())
    await view.user.keyboard("{Control>}a{/Control}2*(")
    await view.user.tab()
    expect(input()).toHaveValue("")
    expect(view.data("/amount")).toBeNull()
  })

  it("a literal value keeps a local copy and writes nothing", async () => {
    const view = await renderComponent(field({ value: 7 }, { other: 1 }))
    expect(input()).toHaveValue("7")
    await view.user.click(input())
    await view.user.keyboard("{Control>}a{/Control}9")
    await view.user.tab()
    expect(input()).toHaveValue("9")
    expect(view.data("/")).toEqual({ other: 1 })
  })

  it("an external change while focused is ignored, after blur it is applied", async () => {
    const view = await renderComponent(field({}, { amount: 1 }))
    await view.user.click(input())
    expect(input()).toHaveValue("1")
    await view.push([dataModel("/amount", 42)])
    expect(input()).toHaveValue("1")
    await view.user.tab()
    expect(input()).toHaveValue("42")
    expect(view.data("/amount")).toBe(42)
  })

  it("the own write does not reset the draft while typing", async () => {
    const view = await renderComponent(field({ selectAllOnFocus: false }))
    await view.user.click(input())
    await view.user.keyboard("5,")
    expect(view.data("/amount")).toBe(5)
    expect(input()).toHaveValue("5,")
    await view.user.keyboard("25")
    expect(input()).toHaveValue("5,25")
    expect(view.data("/amount")).toBe(5.25)
  })

  it("readOnly stays tabbable and writes nothing; disabled is native", async () => {
    const view = await renderComponent(field({ readOnly: true }, { amount: 3 }))
    expect(input()).toHaveAttribute("readonly")
    await view.user.tab()
    expect(input()).toHaveFocus()
    await view.user.keyboard("9")
    await view.user.tab()
    expect(view.data("/amount")).toBe(3)
    view.unmount()

    await renderComponent(field({ disabled: { "@path": "/off" } }, { amount: 1, off: true }))
    expect(input()).toBeDisabled()
  })

  it("re-formats the blurred value when the locale changes", async () => {
    await renderComponent(field({}, { amount: 1234.5 }))
    expect(shownText()).toBe("1 234,5")
    act(() => setLocale("en"))
    expect(input()).toHaveValue("1,234.5")
  })
})

describe("NumberField display", () => {
  it.each([
    ["cs", "1 234,50"],
    ["en", "1,234.50"],
  ] as const)(
    "decimals shows fixed fraction digits (%s), the data is not rounded",
    async (locale, text) => {
      const view = await renderComponent(field({ decimals: 2 }, { amount: 1234.5 }), { locale })
      expect(shownText()).toBe(text)
      expect(view.data("/amount")).toBe(1234.5)
    }
  )

  it("without decimals the display uses 0 to 2 fraction digits", async () => {
    const view = await renderComponent(field({}, { amount: 1.23456 }))
    expect(shownText()).toBe("1,23")
    await view.user.click(input())
    expect(input()).toHaveValue("1,23456")
    await view.user.tab()
    expect(view.data("/amount")).toBe(1.23456)
  })

  it.each([
    ["cs", "1 234,50 EUR"],
    ["en", "EUR 1,234.50"],
  ] as const)("currency shows the ISO code (%s, D34)", async (locale, text) => {
    const view = await renderComponent(field({ currency: "EUR" }, { amount: 1234.5 }), { locale })
    expect(shownText()).toBe(text)
    await view.user.click(input())
    expect(input()).toHaveValue(locale === "cs" ? "1234,5" : "1234.5")
  })

  it("renders the unit suffix hidden from assistive technology", async () => {
    const view = await renderComponent(field({ unit: "kg" }, { amount: 2 }))
    const unit = view.container.querySelector('[data-slot="number-unit"]')
    expect(unit).toHaveTextContent("kg")
    expect(unit).toHaveAttribute("aria-hidden", "true")
    expect(input()).toHaveClass("pr-12")
  })

  it("is a right-aligned decimal text input without spinbutton semantics (D33, B14)", async () => {
    const view = await renderComponent(field({ min: 0, max: 10 }, { amount: 2 }))
    expect(input()).toHaveAttribute("type", "text")
    expect(input()).toHaveAttribute("inputmode", "decimal")
    expect(input()).toHaveClass("text-right", "tabular-nums")
    expect(input()).not.toHaveAttribute("aria-valuemin")
    expect(input()).not.toHaveAttribute("aria-valuemax")
    expect(view.container.querySelector('input[type="number"]')).toBeNull()
    expect(view.container.querySelector('[role="spinbutton"]')).toBeNull()
    expect(screen.queryByRole("button")).not.toBeInTheDocument()
  })
})

describe("NumberField keyboard", () => {
  it("ArrowUp and ArrowDown neither change nor write the value (D33)", async () => {
    const view = await renderComponent(field({ selectAllOnFocus: false }, { amount: 5 }))
    await view.user.click(input())
    const before = view.data("/")
    await view.user.keyboard("{ArrowUp}{ArrowUp}{ArrowDown}")
    fireEvent.keyDown(input(), { key: "ArrowUp" })
    expect(input()).toHaveValue("5")
    expect(view.data("/")).toEqual(before)
    await view.user.tab()
    expect(view.data("/amount")).toBe(5)
    expect(view.dispatched).toHaveLength(0)
  })

  it("Escape does not clear the field and dispatches nothing (D18)", async () => {
    const view = await renderComponent(field({}, { amount: 8 }))
    await view.user.click(input())
    await view.user.keyboard("{Escape}")
    expect(input()).toHaveValue("8")
    expect(view.data("/amount")).toBe(8)
    expect(view.dispatched).toHaveLength(0)
  })

  it("escapeAction dispatches with the value and keeps it", async () => {
    const view = await renderComponent(
      field({ escapeAction: { event: { name: "close" } } }, { amount: 8 })
    )
    await view.user.click(input())
    await view.user.keyboard("{Escape}")
    expect(input()).toHaveValue("8")
    expect(dispatchedNames(view)).toEqual(["close"])
    expect(view.dispatched[0]?.action.context).toEqual({ value: 8 })
  })

  it("expression Enter writes 14 without submitting, the second Enter submits", async () => {
    const view = await renderWithForm(formDef())
    await view.user.click(input())
    await view.user.keyboard("2*(3+4){Enter}")
    expect(view.data("/form/amount")).toBe(14)
    expect(input()).toHaveValue("14")
    expect(input()).toHaveFocus()
    expect(view.dispatched).toHaveLength(0)
    await view.user.keyboard("{Enter}")
    expect(dispatchedNames(view)).toEqual(["send"])
    expect(view.dispatched[0]?.action.context).toEqual({ amount: 14 })
  })

  it("expression Enter does not fire enterAction, a plain Enter does", async () => {
    const view = await renderWithForm(formDef({ enterAction: { event: { name: "lookup" } } }))
    await view.user.click(input())
    await view.user.keyboard("1+1{Enter}")
    expect(view.dispatched).toHaveLength(0)
    await view.user.keyboard("{Enter}")
    expect(dispatchedNames(view)).toEqual(["lookup"])
    expect(view.dispatched[0]?.action.context).toEqual({ value: 2 })
  })

  it("Enter in a Form is blocked and the message appears", async () => {
    const view = await renderWithForm(formDef({ max: 10 }))
    await view.user.click(input())
    await view.user.keyboard("20{Enter}")
    expect(view.dispatched).toHaveLength(0)
    expect(screen.getByText("Maximální hodnota je 10")).toBeInTheDocument()
  })

  it("Enter outside a Form does nothing", async () => {
    const view = await renderComponent(field({}, { amount: 1 }))
    await view.user.click(input())
    await view.user.keyboard("{Enter}")
    expect(view.dispatched).toHaveLength(0)
  })
})

describe("NumberField checks", () => {
  it.each([
    ["cs", { min: 0, max: 10 }, "20", "Zadejte hodnotu od 0 do 10"],
    ["cs", { min: 5 }, "2", "Minimální hodnota je 5"],
    ["cs", { max: 1.5 }, "2", "Maximální hodnota je 1,5"],
    ["en", { min: 0, max: 10 }, "20", "Enter a value from 0 to 10"],
    ["en", { min: 5 }, "2", "Minimum value is 5"],
    ["en", { max: 1.5 }, "2", "Maximum value is 1.5"],
  ] as const)("%s %o shows the message only after blur", async (locale, bounds, typed, message) => {
    const view = await renderComponent(field(bounds), { locale })
    await view.user.click(input())
    await view.user.keyboard(typed)
    expect(screen.queryByText(message)).not.toBeInTheDocument()
    await view.user.tab()
    const shown = screen.getByText(message)
    expect(input()).toHaveAttribute("aria-invalid", "true")
    expect(input()).toHaveAttribute("aria-describedby", shown.id)
    expect(await axe(view.container)).toHaveNoViolations()
  })

  it("a value in range and an empty optional field pass", async () => {
    const view = await renderComponent(field({ min: 0, max: 10 }))
    await view.user.click(input())
    await view.user.tab()
    expect(input()).not.toHaveAttribute("aria-invalid")
    await view.user.click(input())
    await view.user.keyboard("5")
    await view.user.tab()
    expect(input()).not.toHaveAttribute("aria-invalid")
    expect(screen.queryByText(/Zadejte hodnotu/)).not.toBeInTheDocument()
  })

  it.each([
    ["cs", "(povinné)", "Toto pole je povinné"],
    ["en", "(required)", "This field is required"],
  ] as const)("required shows the marker and message (%s)", async (locale, sr, message) => {
    const view = await renderComponent(field({ required: true }), { locale })
    expect(screen.getByText(sr)).toHaveClass("sr-only")
    expect(input()).toHaveAttribute("aria-required", "true")
    await view.user.click(input())
    await view.user.tab()
    expect(screen.getByText(message)).toBeInTheDocument()
  })

  it("explicit checks show their message after blur", async () => {
    const view = await renderComponent(
      field({
        "@checks": [
          {
            condition: { "@call": "numeric", args: { value: BOUND, min: 3 } },
            message: "Too small",
          },
        ],
      })
    )
    await view.user.click(input())
    await view.user.keyboard("2")
    await view.user.tab()
    expect(screen.getByText("Too small")).toBeInTheDocument()
  })
})

describe("NumberField actions", () => {
  const CHANGE = { event: { name: "changed", context: { field: "amount" } } }

  it("changeAction fires once after blur with a change, not without one", async () => {
    const view = await renderComponent(field({ changeAction: CHANGE }, { amount: 1 }))
    await view.user.click(input())
    await view.user.tab()
    expect(view.dispatched).toHaveLength(0)

    await view.user.click(input())
    await view.user.keyboard("{Control>}a{/Control}2*7")
    expect(view.dispatched).toHaveLength(0)
    await view.user.tab()
    expect(view.dispatched).toHaveLength(1)
    const action = view.dispatched[0]?.action
    expect(action?.name).toBe("changed")
    expect(action?.sourceComponentId).toBe("root")
    expect(action?.context).toEqual({ field: "amount", value: 14 })

    await view.user.click(input())
    await view.user.tab()
    expect(view.dispatched).toHaveLength(1)
  })

  it("changeAction is dispatched before the Enter submit", async () => {
    const view = await renderWithForm(formDef({ changeAction: { event: { name: "changed" } } }))
    await view.user.click(input())
    await view.user.keyboard("3{Enter}")
    expect(dispatchedNames(view)).toEqual(["changed", "send"])
    expect(view.dispatched[0]?.action.context).toEqual({ value: 3 })
  })

  it("readOnly fires no changeAction", async () => {
    const view = await renderComponent(field({ readOnly: true, changeAction: CHANGE }))
    await view.user.click(input())
    await view.user.keyboard("4{Enter}")
    await view.user.tab()
    expect(view.dispatched).toHaveLength(0)
  })
})

describe("NumberField selectAllOnFocus", () => {
  const selectedAll = (el: HTMLInputElement): boolean =>
    el.selectionStart === 0 && el.selectionEnd === el.value.length

  it("selects the text on focus by default", async () => {
    await renderComponent(field({}, { amount: 1234 }))
    input().focus()
    await waitFor(() => expect(selectedAll(input())).toBe(true))
  })

  it("does not select when false", async () => {
    await renderComponent(field({ selectAllOnFocus: false }, { amount: 1234 }))
    input().focus()
    await new Promise((resolve) => setTimeout(resolve, 10))
    input().setSelectionRange(4, 4)
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(selectedAll(input())).toBe(false)
  })
})

describe("NumberField accessibility", () => {
  it.each([
    ["unit", { unit: "kg", decimals: 2 }],
    ["currency", { currency: "CZK" }],
  ])("%s has no axe violations", async (_name, props) => {
    const view = await renderComponent(field(props, { amount: 12.5 }))
    expect(await axe(view.container)).toHaveNoViolations()
  })

  it("label is associated with the control; hideLabel moves it to aria-label", async () => {
    const view = await renderComponent(field())
    expect(screen.getByRole("textbox", { name: "Amount" })).toBe(input())
    view.unmount()
    await renderComponent(field({ hideLabel: true }))
    expect(screen.queryByText("Amount")).not.toBeInTheDocument()
    expect(input()).toHaveAttribute("aria-label", "Amount")
  })
})

describe("NumberField valueKind decimal", () => {
  const decimal = (props: Record<string, unknown> = {}, data?: Record<string, unknown>) =>
    field({ valueKind: "decimal", ...props }, data)

  it("cs: 1 234,5 writes the exact string 1234.50 and blur shows 1 234,50", async () => {
    const view = await renderComponent(decimal())
    await view.user.click(input())
    await view.user.keyboard("1 234,5")
    expect(view.data("/amount")).toBe("1234.50")
    expect(typeof view.data("/amount")).toBe("string")
    await view.user.tab()
    expect(shownText()).toBe("1 234,50")
    await view.user.click(input())
    expect(input()).toHaveValue("1234,50")
  })

  it("en: 1,234.5 writes 1234.50 and scale rounds half-up", async () => {
    const view = await renderComponent(decimal({ scale: 0 }), { locale: "en" })
    await view.user.click(input())
    await view.user.keyboard("1,234.5")
    expect(view.data("/amount")).toBe("1235")
    await view.user.tab()
    expect(shownText()).toBe("1,235")
  })

  it("an expression 0.1+0.2 with Enter writes exactly 0.30", async () => {
    const view = await renderComponent(decimal(), { locale: "en" })
    await view.user.click(input())
    await view.user.keyboard("0.1+0.2{Enter}")
    expect(view.data("/amount")).toBe("0.30")
    expect(input()).toHaveValue("0.30")
  })

  it("empty text writes null", async () => {
    const view = await renderComponent(decimal({}, { amount: "5.00" }))
    await view.user.click(input())
    await view.user.clear(input())
    expect(view.data("/amount")).toBeNull()
  })

  it("an external 12.5 shows as 12,50 and is not written back", async () => {
    const view = await renderComponent(decimal({}, { amount: "12.5" }))
    expect(shownText()).toBe("12,50")
    expect(view.data("/amount")).toBe("12.5")
    await view.push([dataModel("/amount", 7)])
    expect(shownText()).toBe("7,00")
  })

  it.each([
    ["cs", { min: 0.01 }, "0,001", "Minimální hodnota je 0,010"],
    ["en", { max: 10 }, "10.001", "Maximum value is 10.000"],
    ["en", { min: 0, max: 1 }, "1.001", "Enter a value from 0.000 to 1.000"],
  ] as const)(
    "%s %o compares exactly and shows the message after blur",
    async (locale, bounds, typed, message) => {
      const view = await renderComponent(decimal({ ...bounds, scale: 3 }), { locale })
      await view.user.click(input())
      await view.user.keyboard(typed)
      expect(screen.queryByText(message)).not.toBeInTheDocument()
      await view.user.tab()
      expect(screen.getByText(message)).toBeInTheDocument()
      expect(input()).toHaveAttribute("aria-invalid", "true")
    }
  )

  it("a value on the bound passes", async () => {
    const view = await renderComponent(decimal({ min: 0.01 }), { locale: "en" })
    await view.user.click(input())
    await view.user.keyboard("0.01")
    await view.user.tab()
    expect(input()).not.toHaveAttribute("aria-invalid")
  })

  it("currency shows the ISO code (D34)", async () => {
    await renderComponent(decimal({ currency: "EUR" }, { amount: "1234.5" }))
    expect(shownText()).toBe("1 234,50 EUR")
  })
})
