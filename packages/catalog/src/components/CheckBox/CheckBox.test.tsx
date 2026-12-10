/// <reference types="node" />
import { screen } from "@testing-library/react"
import { a2uiSchemas } from "@tswebui/protocol/schemas"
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
import { schema } from "@tswebui/schemas/components/CheckBox/schema"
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
import CheckBoxDefinition from "./index"

// architecture.md §10.2 mapping: (1) schema (examples: catalog.test.ts); (2) bound read of value,
// disabled and readOnly; (3) 2W write on every toggle (box, label, Space), a literal value writes
// nothing; (4) exact changeAction, enterAction and escapeAction payloads with `value`; (5) the
// implicit must-be-true check of `required`, explicit checks, Form submit gated by the checks;
// (6) keyboard (Space, Tab, Enter, Escape) and ARIA (aria-checked, aria-required, aria-invalid,
// aria-describedby, aria-readonly, aria-label); (7) vitest-axe; (8) cs and en required texts.

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
const SURFACE = "checkBox"
const LABEL = "I agree"
const BOUND = { "@path": "/agree" }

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

/** A CheckBox root labelled "I agree", bound to /agree unless `value` is overridden. */
const field = (
  props: Record<string, unknown> = {},
  data: Record<string, unknown> = { agree: false }
) => surface([{ id: "root", component: "CheckBox", label: LABEL, value: BOUND, ...props }], data)

const box = (): HTMLElement => screen.getByRole("checkbox")

// --- Test-local Form stub (RF4) ---------------------------------------------------------------
// The Form component (C35) does not exist yet; the stub lives only in this file, so folder
// discovery never picks it up.

const FORM = "_CheckBoxTestForm"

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

/** A Form stub with a CheckBox "I agree" and a submit Button "Send". */
function formDef(fieldProps: Record<string, unknown> = {}) {
  return surface(
    [
      { id: "root", component: FORM, child: "body" },
      { id: "body", component: "Column", children: ["agree", "send"] },
      {
        id: "agree",
        component: "CheckBox",
        label: LABEL,
        value: { "@path": "/form/agree" },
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
    { form: { agree: false } }
  )
}

const dispatchedNames = (view: RenderA2UIResult): string[] =>
  view.dispatched.map((message) => message.action.name)

type PropJson = { description?: string; default?: unknown; enum?: unknown[]; type?: unknown }
type PropsPart = { required?: string[]; properties?: Record<string, PropJson & { $ref?: string }> }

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
  throw new Error("CheckBox props not found in schema")
}

describe("CheckBox schema and examples", () => {
  it("registers under the name CheckBox", () => {
    expect(CheckBoxDefinition.name).toBe("CheckBox")
  })

  it("matches the C22 props table", () => {
    const part = propsPart(schema)
    const props = part.properties ?? {}
    expect(part.required).toEqual(["component", "label", "value"])
    expect(props.label?.$ref).toContain("DynamicString")
    expect(props.value?.$ref).toContain("DynamicBoolean")
    expect(props.placeholder).toBeUndefined()
    expect(props.enterBehavior).toBeUndefined()
    expect(props.required?.default).toBe(false)
    expect(props.required?.description).toContain("must be checked")
    for (const [name, prop] of Object.entries(props)) {
      if (name === "component") continue
      expect(prop.description, name).toBeTruthy()
    }
  })

  it("keeps the basic CheckBox props exactly (D9)", () => {
    const basic = propsPart(
      (a2uiSchemas.basicCatalog as { components: Record<string, unknown> }).components.CheckBox
    )
    const ours = propsPart(schema)
    expect(ours.required).toEqual(basic.required)
    for (const [name, prop] of Object.entries(basic.properties ?? {})) {
      // `component` is a TypeBox literal here and a bare const there; both pin "CheckBox". `weight` is
      // in CatalogComponentCommon.
      if (name === "component" || name === "weight") continue
      const own = ours.properties?.[name]
      expect(own, name).toBeDefined()
      expect(own?.$ref?.split("/").at(-1), name).toBe(prop.$ref?.split("/").at(-1))
      expect(own?.type, name).toBe(prop.type)
    }
  })

  it("validates props", () => {
    const validate = compileComponentSchema(schema)
    const base = { id: "c", component: "CheckBox", label: LABEL, value: false }
    expect(validate(base)).toBe(true)
    expect(validate({ id: "c", component: "CheckBox", label: LABEL })).toBe(false)
    expect(validate({ id: "c", component: "CheckBox", value: true })).toBe(false)
    expect(validate({ ...base, placeholder: "x" })).toBe(false)
    expect(validate({ ...base, enterBehavior: "submit" })).toBe(false)
    expect(validate({ ...base, unknownProp: 1 })).toBe(false)
    expect(
      validate({
        ...base,
        value: BOUND,
        required: true,
        disabled: { "@path": "/d" },
        readOnly: false,
        hint: "h",
        error: { "@path": "/e" },
        hideLabel: false,
        autofocus: false,
        "@checks": [{ condition: BOUND, message: "m" }],
        changeAction: { event: { name: "c" } },
        enterAction: { event: { name: "e" } },
        escapeAction: { event: { name: "x" } },
        excludeFromSubmit: true,
        visible: true,
      })
    ).toBe(true)
  })
})

describe("CheckBox binding and writes", () => {
  it("reads the bound value and follows external updates", async () => {
    const view = await renderComponent(field({}, { agree: true }))
    expect(box()).toHaveAttribute("aria-checked", "true")
    expect(box()).toHaveAttribute("data-state", "checked")
    await view.push([dataModel("/agree", false)])
    expect(box()).toHaveAttribute("aria-checked", "false")
    await view.push([dataModel("/agree", true)])
    expect(box()).toHaveAttribute("aria-checked", "true")
    expectNoRenderErrors(view)
  })

  it("a click writes true, then false, and a bound Text follows", async () => {
    const view = await renderComponent(
      surface(
        [
          { id: "root", component: "Column", children: ["agree", "echo"] },
          { id: "agree", component: "CheckBox", label: LABEL, value: BOUND },
          {
            id: "echo",
            component: "Text",
            text: { "@call": "formatString", args: { value: "state ${/agree}" } },
          },
        ],
        { agree: false }
      )
    )
    await view.user.click(box())
    expect(view.data("/agree")).toBe(true)
    expect(box()).toHaveAttribute("aria-checked", "true")
    expect(screen.getByText("state true")).toBeInTheDocument()
    await view.user.click(box())
    expect(view.data("/agree")).toBe(false)
    expect(screen.getByText("state false")).toBeInTheDocument()
  })

  it("a click on the label toggles", async () => {
    const view = await renderComponent(field())
    await view.user.click(screen.getByText(LABEL))
    expect(box()).toHaveAttribute("aria-checked", "true")
    expect(view.data("/agree")).toBe(true)
    await view.user.click(screen.getByText(LABEL))
    expect(box()).toHaveAttribute("aria-checked", "false")
    expect(view.data("/agree")).toBe(false)
  })

  it("Space toggles the focused checkbox", async () => {
    const view = await renderComponent(field())
    await view.user.tab()
    expect(box()).toHaveFocus()
    await view.user.keyboard(" ")
    expect(view.data("/agree")).toBe(true)
    await view.user.keyboard(" ")
    expect(view.data("/agree")).toBe(false)
  })

  it("a literal value toggles locally and writes nothing", async () => {
    const view = await renderComponent(field({ value: false }, { other: 1 }))
    await view.user.click(box())
    expect(box()).toHaveAttribute("aria-checked", "true")
    expect(view.data("/")).toEqual({ other: 1 })
  })

  it("readOnly blocks toggling but stays focusable", async () => {
    const view = await renderComponent(
      field({ readOnly: true, changeAction: { event: { name: "changed" } } }, { agree: true })
    )
    expect(box()).toHaveAttribute("aria-readonly", "true")
    expect(box()).not.toHaveAttribute("tabindex", "-1")
    await view.user.tab()
    expect(box()).toHaveFocus()
    await view.user.keyboard(" ")
    await view.user.click(box())
    await view.user.click(screen.getByText(LABEL))
    expect(box()).toHaveAttribute("aria-checked", "true")
    expect(view.data("/agree")).toBe(true)
    expect(view.dispatched).toHaveLength(0)
  })

  it("disabled is native, ignores clicks and is not tabbable", async () => {
    const view = await renderComponent(
      field(
        { disabled: { "@path": "/off" }, changeAction: { event: { name: "changed" } } },
        { agree: false, off: true }
      )
    )
    expect(box()).toBeDisabled()
    await view.user.click(box())
    await view.user.click(screen.getByText(LABEL))
    await view.user.tab()
    expect(box()).not.toHaveFocus()
    expect(box()).toHaveAttribute("aria-checked", "false")
    expect(view.data("/agree")).toBe(false)
    expect(view.dispatched).toHaveLength(0)
  })

  it("hideLabel moves the label to aria-label", async () => {
    await renderComponent(field({ hideLabel: true }))
    expect(screen.queryByText(LABEL)).not.toBeInTheDocument()
    expect(box()).toHaveAttribute("aria-label", LABEL)
    expect(screen.getByRole("checkbox", { name: LABEL })).toBe(box())
  })

  it("a non-boolean value shows unchecked and warns once", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    onTestFinished(() => warn.mockRestore())
    const view = await renderComponent(field({}, { agree: "yes" }))
    expect(box()).toHaveAttribute("aria-checked", "false")
    await view.push([dataModel("/agree", "still")])
    expect(warn.mock.calls.filter((call) => String(call[0]).includes("CheckBox"))).toHaveLength(1)
  })
})

describe("CheckBox actions", () => {
  const CHANGE = { event: { name: "agreeChanged", context: { field: "agree" } } }

  it("changeAction fires on every toggle with the new value", async () => {
    const view = await renderComponent(field({ changeAction: CHANGE }))
    await view.user.click(box())
    await view.user.click(screen.getByText(LABEL))
    expect(view.dispatched).toHaveLength(2)
    const [first, second] = view.dispatched
    expect(first?.action.name).toBe("agreeChanged")
    expect(first?.action.sourceComponentId).toBe("root")
    expect(first?.action.context).toEqual({ field: "agree", value: true })
    expect(second?.action.context).toEqual({ field: "agree", value: false })
  })

  it("enterAction dispatches with the value; Enter alone does nothing", async () => {
    const view = await renderComponent(field({}, { agree: true }))
    await view.user.tab()
    await view.user.keyboard("{Enter}")
    expect(view.dispatched).toHaveLength(0)
    expect(view.data("/agree")).toBe(true)
    view.unmount()

    const second = await renderComponent(
      field({ enterAction: { event: { name: "agreeEnter" } } }, { agree: true })
    )
    await second.user.tab()
    await second.user.keyboard("{Enter}")
    expect(dispatchedNames(second)).toEqual(["agreeEnter"])
    expect(second.dispatched[0]?.action.context).toEqual({ value: true })
    expect(second.data("/agree")).toBe(true)
  })

  it("escapeAction dispatches with the value and keeps it", async () => {
    const view = await renderComponent(
      field({ escapeAction: { event: { name: "agreeEscape" } } }, { agree: true })
    )
    await view.user.tab()
    await view.user.keyboard("{Escape}")
    expect(dispatchedNames(view)).toEqual(["agreeEscape"])
    expect(view.dispatched[0]?.action.context).toEqual({ value: true })
    expect(view.data("/agree")).toBe(true)
  })
})

describe("CheckBox checks", () => {
  it.each([
    ["cs", "(povinné)", "Toto pole je povinné"],
    ["en", "(required)", "This field is required"],
  ] as const)("required must be true (%s)", async (locale, sr, message) => {
    const view = await renderComponent(field({ required: true }), { locale })
    expect(screen.getByText("*")).toHaveAttribute("aria-hidden", "true")
    expect(screen.getByText(sr)).toHaveClass("sr-only")
    expect(box()).toHaveAttribute("aria-required", "true")
    await view.user.tab()
    await view.user.tab()
    const shown = screen.getByText(message)
    expect(box()).toHaveAttribute("aria-invalid", "true")
    expect(box()).toHaveAttribute("aria-describedby", shown.id)
    expect(screen.getByText(LABEL).closest("label")).toHaveClass("text-destructive")
    expect(await axe(view.container)).toHaveNoViolations()

    await view.user.click(box())
    expect(screen.queryByText(message)).not.toBeInTheDocument()
    expect(box()).not.toHaveAttribute("aria-invalid")
  })

  it("a string 'true' does not satisfy required", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    onTestFinished(() => warn.mockRestore())
    const view = await renderComponent(field({ required: true }, { agree: "true" }))
    await view.user.tab()
    await view.user.tab()
    expect(screen.getByText("Toto pole je povinné")).toBeInTheDocument()
  })

  it("explicit checks show their message after blur", async () => {
    const view = await renderComponent(
      field({
        "@checks": [
          {
            condition: { "@call": "not", args: { value: BOUND } },
            message: "Must stay unchecked",
          },
        ],
      })
    )
    await view.user.click(box())
    await view.user.tab()
    expect(screen.getByText("Must stay unchecked")).toBeInTheDocument()
  })

  it("in a Form, submit is blocked and the message appears", async () => {
    const view = await renderWithForm(formDef({ required: true }))
    const field = box().closest("[data-field]")
    expect(field?.firstElementChild).toHaveClass("min-h-6")
    expect(field?.firstElementChild).toHaveAttribute("aria-hidden", "true")
    expect(field?.firstElementChild).toBeEmptyDOMElement()

    await view.user.click(screen.getByRole("button", { name: "Send" }))
    expect(view.dispatched).toHaveLength(0)
    expect(screen.getByText("Toto pole je povinné")).toBeInTheDocument()
  })
})

describe("CheckBox accessibility", () => {
  it.each([["hideLabel", { hideLabel: true }]])(
    "%s has no axe violations",
    async (_name, props) => {
      const view = await renderComponent(field(props))
      expect(await axe(view.container)).toHaveNoViolations()
    }
  )

  it("label is associated with the control", async () => {
    await renderComponent(field())
    expect(screen.getByRole("checkbox", { name: LABEL })).toBe(box())
  })
})
