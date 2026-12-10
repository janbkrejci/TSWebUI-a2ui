import { screen, waitFor } from "@testing-library/react"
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
import {
  schema,
  TEXT_FIELD_INPUT_TYPES,
  TEXT_FIELD_VARIANTS,
} from "@tswebui/schemas/components/TextField/schema"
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
import TextFieldDefinition from "./index"

// architecture.md §10.2 mapping: (1) schema; (2) bound read of value,
// label, disabled and readOnly; (3) 2W write on every keystroke, literal value writes nothing;
// (4) exact changeAction, enterAction and escapeAction payloads with `value`; (5) required,
// and explicit checks after blur, Enter submit gated by the checks; (6) keyboard
// (Enter, Ctrl/Cmd+Enter, Escape, Tab) and ARIA (aria-required, aria-invalid, aria-describedby,
// aria-label, toggle name); (7) vitest-axe; (8) cs and en required marker and toggle labels.

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
const SURFACE = "textField"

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

const BOUND = { "@path": "/name" }

/** A TextField root labelled "Name", bound to /name unless `value` is overridden. */
const field = (props: Record<string, unknown> = {}, data: Record<string, unknown> = { name: "" }) =>
  surface([{ id: "root", component: "TextField", label: "Name", value: BOUND, ...props }], data)

const input = (): HTMLInputElement => screen.getByRole("textbox") as HTMLInputElement

function passwordInput(container: HTMLElement): HTMLInputElement {
  const el = container.querySelector<HTMLInputElement>("input")
  if (el === null) throw new Error("no input")
  return el
}

// --- Test-local Form stub (RF4) ---------------------------------------------------------------
// The Form component (C35) does not exist yet; the stub lives only in this file, so folder
// discovery never picks it up.

const FORM = "_TextFieldTestForm"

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

/** A Form stub with a TextField "Name" and a submit Button "Send". */
function formDef(fieldProps: Record<string, unknown> = {}, data: Record<string, unknown> = {}) {
  return surface(
    [
      { id: "root", component: FORM, child: "body" },
      { id: "body", component: "Column", children: ["name", "send"] },
      {
        id: "name",
        component: "TextField",
        label: "Name",
        value: { "@path": "/form/name" },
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
    { form: { name: "" }, ...data }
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
  throw new Error("TextField props not found in schema")
}

describe("TextField schema and examples", () => {
  it("registers under the name TextField", () => {
    expect(TextFieldDefinition.name).toBe("TextField")
  })

  it("matches the C19 props table", () => {
    const part = propsPart(schema)
    const props = part.properties ?? {}
    expect(part.required).toEqual(["component", "label", "value"])
    expect(props.value?.default).toBeUndefined()
    expect(props.variant?.default).toBe("shortText")
    expect(props.variant?.enum).toEqual([...TEXT_FIELD_VARIANTS])
    expect(props.rows?.default).toBe(3)
    expect(props.inputType?.default).toBe("text")
    expect(props.inputType?.enum).toEqual(["text", "email", "tel", "url", "search"])
    expect(props.selectAllOnFocus?.type).toBe("boolean")
    expect(props.maxLength?.type).toBe("number")
    for (const [name, prop] of Object.entries(props)) {
      if (name === "component") continue
      expect(prop.description, name).toBeTruthy()
    }
  })

  it("keeps the basic TextField props exactly (D9)", () => {
    const basic = propsPart(
      (a2uiSchemas.basicCatalog as { components: Record<string, unknown> }).components.TextField
    )
    const ours = propsPart(schema)
    expect(ours.required).toEqual(basic.required)
    for (const [name, prop] of Object.entries(basic.properties ?? {})) {
      // `component` is a TypeBox literal here and a bare const there; both pin "TextField". `weight` is
      // in CatalogComponentCommon.
      if (name === "component" || name === "weight") continue
      const own = ours.properties?.[name]
      expect(own, name).toBeDefined()
      expect(own?.$ref?.split("/").at(-1), name).toBe(prop.$ref?.split("/").at(-1))
      expect(own?.type, name).toBe(prop.type)
      // catalog.md C19 documents value's "" default, which basic leaves implicit.
      if (prop.default !== undefined) expect(own?.default, name).toBe(prop.default)
      if (prop.enum !== undefined) expect(own?.enum, name).toEqual(prop.enum)
    }
  })

  it("validates props", () => {
    const validate = compileComponentSchema(schema)
    const base = { id: "t", component: "TextField", label: "Name", value: "" }
    expect(validate(base)).toBe(true)
    expect(validate({ id: "t", component: "TextField", value: "" })).toBe(false)
    expect(validate({ id: "t", component: "TextField", label: "Name" })).toBe(false)
    expect(validate({ ...base, validationRegexp: "^a$" })).toBe(false)
    for (const variant of TEXT_FIELD_VARIANTS) expect(validate({ ...base, variant })).toBe(true)
    expect(validate({ ...base, variant: "password" })).toBe(false)
    for (const inputType of TEXT_FIELD_INPUT_TYPES)
      expect(validate({ ...base, inputType })).toBe(true)
    expect(validate({ ...base, inputType: "number" })).toBe(false)
    expect(
      validate({
        ...base,
        value: { "@path": "/v" },
        rows: 4,
        selectAllOnFocus: false,
        maxLength: 10,
        required: true,
        disabled: { "@path": "/d" },
        readOnly: false,
        "@checks": [{ condition: { "@path": "/ok" }, message: "m" }],
        enterBehavior: "next",
      })
    ).toBe(true)
    expect(validate({ ...base, unknownProp: 1 })).toBe(false)
  })
})

describe("TextField binding and writes", () => {
  it("reads the bound value and follows external updates while not focused", async () => {
    const view = await renderComponent(field({}, { name: "Ann" }))
    expect(input()).toHaveValue("Ann")
    await view.push([dataModel("/name", "Bob")])
    expect(input()).toHaveValue("Bob")
    expectNoRenderErrors(view)
  })

  it("writes every keystroke and a bound Text changes live (S13)", async () => {
    const view = await renderComponent(
      surface(
        [
          { id: "root", component: "Column", children: ["name", "echo"] },
          { id: "name", component: "TextField", label: "Name", value: BOUND },
          { id: "echo", component: "Text", text: BOUND },
        ],
        { name: "" }
      )
    )
    await view.user.click(input())
    const seen: unknown[] = []
    for (const char of "abc") {
      await view.user.keyboard(char)
      seen.push(view.data("/name"))
      expect(screen.getByText(String(view.data("/name")))).toBeInTheDocument()
    }
    expect(seen).toEqual(["a", "ab", "abc"])
    expect(input()).toHaveValue("abc")
  })

  it("a literal value keeps a local copy and writes nothing", async () => {
    const view = await renderComponent(field({ value: "x" }, { other: 1 }))
    await view.user.click(input())
    await view.user.keyboard("{End}yz")
    expect(input()).toHaveValue("xyz")
    expect(view.data("/")).toEqual({ other: 1 })
  })

  it("an external change while focused keeps the draft, after blur the model wins", async () => {
    const view = await renderComponent(field({ selectAllOnFocus: false }, { name: "" }))
    await view.user.click(input())
    await view.user.keyboard("draft")
    await view.push([dataModel("/name", "server")])
    expect(input()).toHaveValue("draft")
    await view.user.tab()
    expect(input()).toHaveValue("server")
    await view.push([dataModel("/name", "again")])
    expect(input()).toHaveValue("again")
  })

  it("variant number writes the typed string with a decimal keyboard", async () => {
    const view = await renderComponent(field({ variant: "number" }))
    expect(input()).toHaveAttribute("type", "text")
    expect(input()).toHaveAttribute("inputmode", "decimal")
    await view.user.type(input(), "12,5")
    expect(view.data("/name")).toBe("12,5")
  })

  it("inputType and maxLength map to native attributes", async () => {
    await renderComponent(field({ inputType: "email", maxLength: 5 }))
    expect(input()).toHaveAttribute("type", "email")
    expect(input()).toHaveAttribute("maxlength", "5")
  })

  it("readOnly stays tabbable and writes nothing; disabled is native", async () => {
    const view = await renderComponent(field({ readOnly: true }, { name: "keep" }))
    expect(input()).toHaveAttribute("readonly")
    expect(input()).not.toHaveAttribute("tabindex", "-1")
    await view.user.tab()
    expect(input()).toHaveFocus()
    await view.user.keyboard("zz")
    expect(view.data("/name")).toBe("keep")
    view.unmount()

    await renderComponent(field({ disabled: { "@path": "/off" } }, { name: "", off: true }))
    expect(input()).toBeDisabled()
  })

  it("hideLabel moves the label to aria-label", async () => {
    await renderComponent(field({ hideLabel: true }))
    expect(screen.queryByText("Name")).not.toBeInTheDocument()
    expect(input()).toHaveAttribute("aria-label", "Name")
    expect(screen.getByRole("textbox", { name: "Name" })).toBe(input())
  })
})

describe("TextField icon", () => {
  it.each(["shortText", "number", "obscured"])(
    "stands inside the input at its start (%s)",
    async (variant) => {
      const { container } = await renderComponent(field({ variant, icon: "search" }))
      const icon = container.querySelector(".lucide-search")
      expect(icon).toHaveClass("left-3", "pointer-events-none")
      expect(icon).toHaveAttribute("aria-hidden", "true")
      const control = container.querySelector("input")
      expect(control?.parentElement).toBe(icon?.parentElement)
      expect(control).toHaveClass("pl-9")
      expect(control).toHaveAccessibleName("Name")
    }
  )

  it("is ignored by longText and absent without the prop", async () => {
    const long = await renderComponent(field({ variant: "longText", icon: "search" }))
    expect(long.container.querySelector("svg")).toBeNull()
    expect(input()).not.toHaveClass("pl-9")
    long.unmount()
    const plain = await renderComponent(field({}))
    expect(plain.container.querySelector("svg")).toBeNull()
  })
})

describe("TextField shortcut", () => {
  const setPlatform = (value: string): void => {
    const previous = Object.getOwnPropertyDescriptor(navigator, "platform")
    Object.defineProperty(navigator, "platform", { configurable: true, value })
    onTestFinished(() => {
      if (previous === undefined) Reflect.deleteProperty(navigator, "platform")
      else Object.defineProperty(navigator, "platform", previous)
    })
  }

  it("Ctrl+K focuses the field and selects its text; the hint shows Ctrl+K", async () => {
    setPlatform("Linux x86_64")
    const view = await renderComponent(field({ shortcut: "mod+k", icon: "search" }, { name: "" }))
    const hint = view.container.querySelector('[data-slot="text-field-shortcut"]')
    expect(hint).toHaveTextContent("Ctrl+K")
    expect(hint).toHaveAttribute("aria-hidden", "true")
    expect(input()).toHaveAttribute("aria-keyshortcuts", "Control+K")
    expect(input()).not.toHaveFocus()
    await view.user.keyboard("{Control>}k{/Control}")
    // jsdom lays nothing out, so the field is focused a frame later (the reveal path).
    await waitFor(() => expect(input()).toHaveFocus())
    // Focused: the hint goes away.
    expect(view.container.querySelector('[data-slot="text-field-shortcut"]')).toBeNull()
    expectNoRenderErrors(view)
  })

  it("on macOS the hint is ⌘K and Cmd+K focuses the field", async () => {
    setPlatform("MacIntel")
    const view = await renderComponent(field({ shortcut: "mod+k" }, { name: "" }))
    expect(view.container.querySelector('[data-slot="text-field-shortcut"]')).toHaveTextContent(
      "⌘K"
    )
    expect(input()).toHaveAttribute("aria-keyshortcuts", "Meta+K")
    await view.user.keyboard("{Meta>}k{/Meta}")
    await waitFor(() => expect(input()).toHaveFocus())
  })

  it("hides the hint while the field has a value", async () => {
    const view = await renderComponent(field({ shortcut: "mod+k" }, { name: "Jana" }))
    expect(view.container.querySelector('[data-slot="text-field-shortcut"]')).toBeNull()
    expect(input()).toHaveAttribute("aria-keyshortcuts")
  })

  it("is ignored while a modal lies above the field, and for longText", async () => {
    const view = await renderComponent(field({ shortcut: "mod+k" }, { name: "" }))
    const modal = document.createElement("div")
    modal.setAttribute("role", "dialog")
    modal.setAttribute("aria-modal", "true")
    document.body.append(modal)
    onTestFinished(() => modal.remove())
    await view.user.keyboard("{Control>}k{/Control}")
    expect(input()).not.toHaveFocus()
    view.unmount()
    modal.remove()

    const long = await renderComponent(
      field({ variant: "longText", shortcut: "mod+k" }, { name: "" })
    )
    expect(long.container.querySelector('[data-slot="text-field-shortcut"]')).toBeNull()
    await long.user.keyboard("{Control>}k{/Control}")
    expect(input()).not.toHaveFocus()
  })

  it("a field that is not laid out sends a2ui-reveal before it takes the focus", async () => {
    const view = await renderComponent(field({ shortcut: "mod+k" }, { name: "" }))
    const reveals: Event[] = []
    const onReveal = (event: Event): void => {
      reveals.push(event)
    }
    document.addEventListener("a2ui-reveal", onReveal)
    onTestFinished(() => document.removeEventListener("a2ui-reveal", onReveal))
    // jsdom lays nothing out, so getClientRects() is empty and the reveal path runs.
    await view.user.keyboard("{Control>}k{/Control}")
    expect(reveals).toHaveLength(1)
    await waitFor(() => expect(input()).toHaveFocus())
  })
})

describe("TextField obscured", () => {
  it.each([
    ["cs", "Zobrazit heslo", "Skrýt heslo"],
    ["en", "Show password", "Hide password"],
  ] as const)("toggles visibility with %s labels and keeps focus", async (locale, show, hide) => {
    const view = await renderComponent(field({ variant: "obscured" }, { name: "secret" }), {
      locale,
    })
    const el = passwordInput(view.container)
    expect(el).toHaveAttribute("type", "password")
    expect(el).toHaveClass("pr-10")
    await view.user.click(el)
    el.setSelectionRange(2, 2)
    await view.user.click(screen.getByRole("button", { name: show }))
    expect(el).toHaveAttribute("type", "text")
    expect(el).toHaveFocus()
    expect(el.selectionStart).toBe(2)
    expect(screen.getByRole("button", { name: hide })).toBeInTheDocument()
    await view.user.click(screen.getByRole("button", { name: hide }))
    expect(el).toHaveAttribute("type", "password")
    expect(view.dispatched).toHaveLength(0)
  })

  it.each([["readOnly"], ["disabled"]])("has no toggle when %s", async (prop) => {
    const view = await renderComponent(field({ variant: "obscured", [prop]: true }))
    expect(screen.queryByRole("button")).not.toBeInTheDocument()
    expect(passwordInput(view.container)).toHaveAttribute("type", "password")
  })
})

describe("TextField longText", () => {
  it("renders a textarea with default and custom rows", async () => {
    const view = await renderComponent(field({ variant: "longText" }))
    expect(input().tagName).toBe("TEXTAREA")
    expect(input()).toHaveAttribute("rows", "3")
    view.unmount()
    await renderComponent(field({ variant: "longText", rows: 6 }))
    expect(input()).toHaveAttribute("rows", "6")
  })

  it("plain Enter inserts a newline, Ctrl+Enter and Cmd+Enter submit the Form", async () => {
    const view = await renderWithForm(formDef({ variant: "longText" }))
    await view.user.click(input())
    await view.user.keyboard("a{Enter}b")
    expect(view.data("/form/name")).toBe("a\nb")
    expect(dispatchedNames(view)).toEqual([])
    await view.user.keyboard("{Control>}{Enter}{/Control}")
    expect(dispatchedNames(view)).toEqual(["send"])
    await view.user.keyboard("{Meta>}{Enter}{/Meta}")
    expect(dispatchedNames(view)).toEqual(["send", "send"])
    expect(view.data("/form/name")).toBe("a\nb")
  })

  it("after Ctrl+Enter sent it, a focused field takes the answer's value until the user types", async () => {
    const view = await renderWithForm(formDef({ variant: "longText" }))
    await view.user.click(input())
    await view.user.keyboard("hello")
    await view.user.keyboard("{Control>}{Enter}{/Control}")
    expect(dispatchedNames(view)).toEqual(["send"])
    // The server clears the box: the focused field shows it.
    await view.push([dataModel("/form/name", "")])
    expect(input()).toHaveValue("")
    expect(input()).toHaveFocus()
    // Typing again: a later external change keeps the draft (X6).
    await view.user.keyboard("next")
    await view.push([dataModel("/form/name", "server")])
    expect(input()).toHaveValue("next")
  })
})

describe("TextField checks", () => {
  it.each([
    ["cs", "(povinné)", "Toto pole je povinné"],
    ["en", "(required)", "This field is required"],
  ] as const)("required shows the asterisk and sr-only text (%s)", async (locale, sr, message) => {
    const view = await renderComponent(field({ required: true }), { locale })
    const star = screen.getByText("*")
    expect(star).toHaveAttribute("aria-hidden", "true")
    expect(screen.getByText(sr)).toHaveClass("sr-only")
    expect(input()).toHaveAttribute("aria-required", "true")
    await view.user.click(input())
    await view.user.tab()
    expect(screen.getByText(message)).toBeInTheDocument()
    expect(await axe(view.container)).toHaveNoViolations()
  })

  it("explicit checks show their message after blur", async () => {
    const view = await renderComponent(
      field({
        "@checks": [
          {
            condition: { "@call": "length", args: { value: BOUND, min: 3 } },
            message: "Too short",
          },
        ],
      })
    )
    await view.user.click(input())
    await view.user.keyboard("ab")
    await view.user.tab()
    expect(screen.getByText("Too short")).toBeInTheDocument()
  })
})

describe("TextField actions", () => {
  const CHANGE = { event: { name: "changed", context: { field: "name" } } }

  it("changeAction fires once after blur with a change, not without one", async () => {
    const view = await renderComponent(
      surface(
        [
          { id: "root", component: "Column", children: ["name", "other"] },
          { id: "name", component: "TextField", label: "Name", value: BOUND, changeAction: CHANGE },
          { id: "other", component: "TextField", label: "Other", value: "" },
        ],
        { name: "" }
      )
    )
    const name = screen.getByRole("textbox", { name: "Name" })
    await view.user.click(name)
    await view.user.tab()
    expect(view.dispatched).toHaveLength(0)

    await view.user.click(name)
    await view.user.keyboard("Jo")
    expect(view.dispatched).toHaveLength(0)
    await view.user.tab()
    expect(view.dispatched).toHaveLength(1)
    const action = view.dispatched[0]?.action
    expect(action?.name).toBe("changed")
    expect(action?.sourceComponentId).toBe("name")
    expect(action?.context).toEqual({ field: "name", value: "Jo" })

    await view.user.click(name)
    await view.user.tab()
    expect(view.dispatched).toHaveLength(1)
  })

  it("Enter with a change commits once and the following blur does not commit again", async () => {
    const view = await renderComponent(field({ changeAction: CHANGE }))
    await view.user.click(input())
    await view.user.keyboard("x{Enter}")
    expect(view.dispatched).toHaveLength(1)
    expect(view.dispatched[0]?.action.context).toEqual({ field: "name", value: "x" })
    await view.user.tab()
    expect(view.dispatched).toHaveLength(1)
  })

  it("readOnly fires no changeAction", async () => {
    const view = await renderComponent(field({ readOnly: true, changeAction: CHANGE }))
    await view.user.click(input())
    await view.user.keyboard("x{Enter}")
    await view.user.tab()
    expect(view.dispatched).toHaveLength(0)
  })

  it("enterAction fires with the value instead of the Enter behaviour", async () => {
    const view = await renderWithForm(
      formDef({ enterAction: { event: { name: "lookup" } } }, { form: { name: "ab" } })
    )
    await view.user.click(input())
    await view.user.keyboard("{Enter}")
    expect(dispatchedNames(view)).toEqual(["lookup"])
    expect(view.dispatched[0]?.action.context).toEqual({ value: "ab" })
  })

  it("Escape does not clear the field and dispatches nothing (D18)", async () => {
    const view = await renderComponent(field({}, { name: "keep" }))
    await view.user.click(input())
    await view.user.keyboard("{Escape}")
    expect(input()).toHaveValue("keep")
    expect(view.data("/name")).toBe("keep")
    expect(view.dispatched).toHaveLength(0)
  })

  it("escapeAction dispatches with the value and keeps it", async () => {
    const view = await renderComponent(
      field({ escapeAction: { event: { name: "close" } } }, { name: "keep" })
    )
    await view.user.click(input())
    await view.user.keyboard("{Escape}")
    expect(input()).toHaveValue("keep")
    expect(dispatchedNames(view)).toEqual(["close"])
    expect(view.dispatched[0]?.action.context).toEqual({ value: "keep" })
  })
})

describe("TextField Enter in a Form (K1, D18)", () => {
  it("submits only after the checks pass", async () => {
    const view = await renderWithForm(formDef({ required: true }))
    await view.user.click(input())
    await view.user.keyboard("{Enter}")
    expect(view.dispatched).toHaveLength(0)
    expect(screen.getByText("Toto pole je povinné")).toBeInTheDocument()

    await view.user.keyboard("Jo{Enter}")
    expect(dispatchedNames(view)).toEqual(["send"])
  })

  it("changeAction is dispatched before the submit", async () => {
    const view = await renderWithForm(formDef({ changeAction: { event: { name: "changed" } } }))
    await view.user.click(input())
    await view.user.keyboard("Jo{Enter}")
    expect(dispatchedNames(view)).toEqual(["changed", "send"])
  })

  it("Enter outside a Form does nothing", async () => {
    const view = await renderComponent(field({}, { name: "x" }))
    await view.user.click(input())
    await view.user.keyboard("{Enter}")
    expect(view.dispatched).toHaveLength(0)
  })
})

describe("TextField selectAllOnFocus", () => {
  const selectedAll = (el: HTMLInputElement): boolean =>
    el.selectionStart === 0 && el.selectionEnd === el.value.length

  it("selects the text on focus by default for shortText", async () => {
    await renderComponent(field({}, { name: "hello" }))
    input().focus()
    await waitFor(() => expect(selectedAll(input())).toBe(true))
  })

  it("selects on a click into an unfocused field", async () => {
    const view = await renderComponent(field({}, { name: "hello" }))
    await view.user.click(input())
    await waitFor(() => expect(selectedAll(input())).toBe(true))
  })

  it.each([
    ["longText default", { variant: "longText" }],
    ["shortText false", { selectAllOnFocus: false }],
    ["readOnly", { readOnly: true }],
  ])("does not select for %s", async (_name, props) => {
    await renderComponent(field(props, { name: "hello" }))
    const el = input()
    el.setSelectionRange(5, 5)
    el.focus()
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(selectedAll(el)).toBe(false)
  })

  it("selects for longText when set to true", async () => {
    await renderComponent(field({ variant: "longText", selectAllOnFocus: true }, { name: "hi" }))
    input().focus()
    await waitFor(() => expect(selectedAll(input())).toBe(true))
  })
})

describe("TextField accessibility", () => {
  it.each([
    ["longText", { variant: "longText" }],
    ["obscured", { variant: "obscured" }],
  ])("%s has no axe violations", async (_name, props) => {
    const view = await renderComponent(field(props))
    expect(await axe(view.container)).toHaveNoViolations()
  })

  it("label is associated with the control", async () => {
    await renderComponent(field())
    expect(screen.getByRole("textbox", { name: "Name" })).toBe(input())
  })
})

describe("TextField ValidationResult checks", () => {
  const call = (name: string, args: Record<string, unknown> = {}) => ({
    "@call": name,
    args: { value: BOUND, ...args },
  })

  it("a regex check shows the rule message after blur", async () => {
    const view = await renderComponent(
      field({
        "@checks": [{ condition: call("regex", { pattern: "^[0-9]+$" }), message: "Digits" }],
      }),
      { locale: "en" }
    )
    expectNoRenderErrors(view)
    await view.user.click(input())
    await view.user.keyboard("12a")
    expect(screen.queryByText("Digits")).not.toBeInTheDocument()
    await view.user.tab()
    expect(screen.getByText("Digits")).toBeInTheDocument()
    expect(input()).toHaveAttribute("aria-invalid", "true")
  })

  it("an email check without message shows the ValidationResult message", async () => {
    const view = await renderComponent(field({ "@checks": [{ condition: call("email") }] }), {
      locale: "en",
    })
    await view.user.click(input())
    await view.user.keyboard("nope")
    await view.user.tab()
    expect(
      screen.getByText("Please enter a valid email address (e.g. user@example.com).")
    ).toBeInTheDocument()
  })

  it("a failing check without any message shows the generic invalid value text", async () => {
    const en = await renderComponent(field({ "@checks": [{ condition: call("required") }] }), {
      locale: "en",
    })
    await en.user.click(input())
    await en.user.tab()
    expect(screen.getByText("Invalid value")).toBeInTheDocument()
    en.unmount()
    const cs = await renderComponent(field({ "@checks": [{ condition: call("required") }] }))
    await cs.user.click(input())
    await cs.user.tab()
    expect(screen.getByText("Neplatná hodnota")).toBeInTheDocument()
  })

  it("required: true is valid once the value is filled (implicit rule reads the ValidationResult)", async () => {
    const view = await renderComponent(field({ required: true }, { name: "Jo" }), { locale: "en" })
    await view.user.click(input())
    await view.user.tab()
    expect(screen.queryByText("This field is required")).not.toBeInTheDocument()
    expect(input()).not.toHaveAttribute("aria-invalid")
    await view.user.click(input())
    await view.user.keyboard("{Control>}a{/Control}{Backspace}")
    await view.user.tab()
    expect(screen.getByText("This field is required")).toBeInTheDocument()
  })

  it("shows the placeholder", async () => {
    await renderComponent(field({ placeholder: "Jane Doe" }))
    expect(input()).toHaveAttribute("placeholder", "Jane Doe")
  })

  it("a warning result is shown after blur and does not block the submit", async () => {
    const warning = { valid: false, code: "SHORT", message: "Rather short", severity: "warning" }
    const view = await renderWithForm(
      formDef(
        { "@checks": [{ condition: { "@path": "/hint" } }] },
        { hint: warning, form: { name: "" } }
      ),
      "en"
    )
    expectNoRenderErrors(view)
    await view.user.click(input())
    await view.user.tab()
    const message = screen.getByText("Rather short")
    expect(message).toHaveClass("text-warning")
    expect(input()).not.toHaveAttribute("aria-invalid")
    await view.user.click(input())
    await view.user.keyboard("Jo{Enter}")
    expect(dispatchedNames(view)).toEqual(["send"])
  })
})

describe("TextField plain and valueAction", () => {
  const plain = (): HTMLElement =>
    document.querySelector<HTMLElement>('[data-slot="text-field-plain"]') as HTMLElement

  it("shows the label and the value as text, without an input", async () => {
    const view = await renderComponent(field({ plain: true }, { name: "12 400,00 Kč" }))
    expect(screen.queryByRole("textbox")).toBeNull()
    expect(document.querySelector("input")).toBeNull()
    expect(screen.getByText("Name")).toBeInTheDocument()
    expect(plain()).toHaveTextContent("12 400,00 Kč")
    expect(plain()).not.toHaveAttribute("data-empty")
    // The field frame keeps its label and message slots.
    expect(plain().closest("[data-field]")).not.toBeNull()
    await view.push([dataModel("/name", "13 000,00 Kč")])
    expect(plain()).toHaveTextContent("13 000,00 Kč")
    expectNoRenderErrors(view)
    expect(await axe(view.container)).toHaveNoViolations()
  })

  it("shows the placeholder muted when empty, else an em dash", async () => {
    await renderComponent(field({ plain: true, placeholder: "Assigned on save" }))
    expect(plain()).toHaveAttribute("data-empty")
    expect(plain()).toHaveTextContent("Assigned on save")
    expect(plain().querySelector(".text-muted-foreground")).not.toBeNull()
  })

  it("shows a muted em dash without a placeholder", async () => {
    await renderComponent(field({ plain: true }))
    expect(plain()).toHaveTextContent("—")
    expect(plain().querySelector(".text-muted-foreground")).toHaveTextContent("—")
  })

  it("renders the value as a link that fires valueAction with the value", async () => {
    const view = await renderComponent(
      field(
        { plain: true, valueAction: { event: { name: "openOrder", context: { id: 12 } } } },
        { name: "OBJ-2026-0012" }
      ),
      { locale: "en" }
    )
    const link = screen.getByRole("button", { name: "Name OBJ-2026-0012" })
    expect(link).toHaveAttribute("data-slot", "text-field-value-action")
    expect(link.className).toContain("underline-offset-4")
    await view.user.click(link)
    expect(view.dispatched.map((d) => d.action)).toEqual([
      expect.objectContaining({ name: "openOrder", context: { id: 12, value: "OBJ-2026-0012" } }),
    ])
    expect(await axe(view.container)).toHaveNoViolations()
  })

  it("has no link while the value is empty", async () => {
    await renderComponent(
      field({ plain: true, valueAction: { event: { name: "openOrder" } } }, { name: "" })
    )
    expect(screen.queryByRole("button")).toBeNull()
    expect(plain()).toHaveTextContent("—")
  })

  it("stays a member of its Form and keeps it clean", async () => {
    const view = await renderComponent(
      surface(
        [
          {
            id: "root",
            component: "Form",
            rows: [{ items: [{ child: "number" }, { child: "note" }] }],
            dirty: { "@path": "/dirty" },
            footer: [{ child: "save" }],
          },
          { id: "number", component: "TextField", label: "Number", value: BOUND, plain: true },
          { id: "note", component: "TextField", label: "Note", value: { "@path": "/note" } },
          {
            id: "save",
            component: "Button",
            child: "saveText",
            formRole: "submit",
            action: { event: { name: "save" } },
          },
          { id: "saveText", component: "Text", text: "Save" },
        ],
        { name: "OBJ-1", note: "", dirty: false }
      )
    )
    expect(plain()).toHaveTextContent("OBJ-1")
    expect(plain().closest('[data-slot="form"]')).not.toBeNull()
    expect(plain().closest("[data-field]")).not.toBeNull()
    await view.user.click(screen.getByRole("button", { name: "Save" }))
    expect(view.dispatched.map((d) => d.action.name)).toEqual(["save"])
    expect(view.data("/dirty")).toBe(false)
  })
})
