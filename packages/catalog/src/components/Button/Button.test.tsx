/// <reference types="node" />
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react"
import {
  createRegistry,
  defineComponent,
  type FormApi,
  FormProvider,
  type RendererConfig,
  RendererProvider,
  useFormApi,
  useFormField,
  type WidgetProps,
} from "@tswebui/renderer/react"
import {
  expectNoRenderErrors,
  type RenderA2UIResult,
  renderA2UI,
} from "@tswebui/renderer/react/testing"
import { buildBindingMap, buildCatalog } from "@tswebui/schemas/build/browser"
import { BUTTON_VARIANTS, schema } from "@tswebui/schemas/components/Button/schema"
import { ComponentId, componentSchema, DynamicString } from "@tswebui/schemas/schema/common"
import { compileComponentSchema } from "@tswebui/schemas/schema/testing"
import { type ReactNode, useRef } from "react"
import { type Static, Type } from "typebox"
import { describe, expect, it, onTestFinished, vi } from "vitest"
import { axe } from "vitest-axe"
import { createCatalogClientState } from "../../functions/clientState"
import { createCatalogFunctionRegistry } from "../../functions/impl"
import { getLanguage, LOCALE_STORAGE_KEY, setLocale, toLocaleTag } from "../../runtime/locale"
import { OverlayProvider } from "../../runtime/overlay"
import { componentHarness, renderComponent } from "../../testing/renderComponent"
import { FormButtonContext } from "./formButtonContext"
import ButtonDefinition from "./index"
import { buttonClasses } from "./variants"

// architecture.md §10.2 mapping: (1) schema below; (2) bound read of disabled,
// loading, tooltip and checks; (3) 2W write: Button has no 2W prop, a click leaves the data model
// unchanged; (4) exact action payload with the context resolved at click time, plus Form `data`;
// (5) checks disable the button, the first message is the tooltip and aria-describedby;
// (6) keyboard (Tab, Enter, Space) and ARIA (name, aria-disabled, aria-busy); (7) vitest-axe;
// (8) cs and en spinner text and default confirmation labels. The confirmation dialog block covers
// the click-time context snapshot, dialog buttons, positions, focus and D36/D37.

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
const SURFACE = "button"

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

const SAVE = { event: { name: "save" } }

/** A Button root with a Text child "Save". */
function buttonDef(
  props: Record<string, unknown> = {},
  data?: Record<string, unknown>,
  id = "root"
) {
  const wrapper = id === "root" ? [] : [{ id: "root", component: "Column", children: [id] }]
  return surface(
    [
      ...wrapper,
      { id, component: "Button", child: "label", action: SAVE, ...props },
      { id: "label", component: "Text", text: "Save" },
    ],
    data
  )
}

const button = (): HTMLElement => {
  const el = document.querySelector<HTMLElement>('[data-slot="button"]')
  if (el === null) throw new Error("no button")
  return el
}
const spinner = (): Element | null => document.querySelector('[data-slot="button-spinner"]')

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((r) => {
    resolve = r
  })
  return { promise, resolve }
}

// --- Test-local Form stubs (RF4) --------------------------------------------------------------
// The Form component (C35) does not exist yet; these stubs live only in this file, so folder
// discovery never picks them up.

const FORM = "_ButtonTestForm"
const FIELD = "_ButtonTestField"
const PROBE = "_ButtonTestProbe"

const FormStubProps = Type.Object({
  component: Type.Literal(FORM),
  child: ComponentId({ description: "Form body." }),
  dataPath: Type.Optional(Type.String({ description: "Absolute Form dataPath." })),
  cell: Type.Optional(Type.Boolean({ description: "Marks the body as a Form grid cell." })),
})
type FormStubDef = Static<typeof FormStubProps>
const formStubSchema = componentSchema(FormStubProps)

function FormStub({ props, api }: WidgetProps<FormStubDef>): ReactNode {
  const child: unknown = props.child
  return (
    <FormProvider componentId={api.componentId}>
      <FormButtonContext.Provider
        value={{
          dataPath: typeof props.dataPath === "string" ? props.dataPath : undefined,
          inCell: props.cell === true,
        }}
      >
        <div data-a2ui-form={api.componentId}>
          {typeof child === "string" ? api.renderChild(child) : null}
        </div>
      </FormButtonContext.Provider>
    </FormProvider>
  )
}

const FieldStubProps = Type.Object({
  component: Type.Literal(FIELD),
  value: DynamicString({ description: "Bound value." }),
  path: Type.String({ description: "Absolute value path the field registers." }),
})
type FieldStubDef = Static<typeof FieldStubProps>
const fieldStubSchema = componentSchema(FieldStubProps, { checkable: true })

function FieldStub({ props, api }: WidgetProps<FieldStubDef>): ReactNode {
  const ref = useRef<HTMLInputElement>(null)
  useFormField({
    componentId: api.componentId,
    valuePath: props.path,
    checks: api.validation.errors,
    elementRef: ref,
  })
  return (
    <input
      ref={ref}
      aria-label="Name"
      value={typeof props.value === "string" ? props.value : ""}
      readOnly
    />
  )
}

const ProbeStubProps = Type.Object({ component: Type.Literal(PROBE) })
const probeStubSchema = componentSchema(ProbeStubProps)
let probedForm: FormApi | null = null

function ProbeStub(): ReactNode {
  probedForm = useFormApi()
  return null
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
  const schemas = [
    ...h.schemas,
    { name: FORM, schema: formStubSchema },
    { name: FIELD, schema: fieldStubSchema },
    { name: PROBE, schema: probeStubSchema },
  ]
  stubHarness = {
    registry: createRegistry([
      ...h.components,
      defineComponent({ name: FORM, impl: FormStub }),
      defineComponent({ name: FIELD, impl: FieldStub }),
      defineComponent({ name: PROBE, impl: ProbeStub }),
    ]),
    catalog: buildCatalog(schemas),
    bindingMap: buildBindingMap(schemas),
  }
  return stubHarness
}

/** Like `renderComponent`, with the Form stubs registered. */
async function renderWithForm(messages: readonly unknown[]): Promise<RenderA2UIResult> {
  const { registry, catalog, bindingMap } = getStubHarness()
  const previous = getLanguage()
  setLocale("cs")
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
    locale: toLocaleTag("cs"),
    wrapper,
  })
}

const FAILING_FIELD_CHECK = [{ condition: { "@path": "/form/ok" }, message: "Name is required" }]

/** A Form stub with a field, a role button "Send" and a probe. */
function formDef(
  buttonProps: Record<string, unknown>,
  formProps: Record<string, unknown> = { dataPath: "/form" },
  data: Record<string, unknown> = { form: { name: "", ok: false } }
) {
  return surface(
    [
      { id: "root", component: FORM, child: "body", ...formProps },
      { id: "body", component: "Column", children: ["name", "send", "probe"] },
      {
        id: "name",
        component: FIELD,
        value: { "@path": "/form/name" },
        path: "/form/name",
        "@checks": FAILING_FIELD_CHECK,
      },
      {
        id: "send",
        component: "Button",
        child: "sendLabel",
        action: { event: { name: "send", context: { note: "n" } } },
        ...buttonProps,
      },
      { id: "sendLabel", component: "Text", text: "Send" },
      { id: "probe", component: PROBE },
    ],
    data
  )
}

describe("Button schema and examples", () => {
  it("registers under the name Button", () => {
    expect(ButtonDefinition.name).toBe("Button")
  })

  it("validates props against the C18 table", () => {
    const validate = compileComponentSchema(schema)
    const base = { id: "b", component: "Button", child: "t", action: SAVE }
    expect(validate(base)).toBe(true)
    expect(validate({ id: "b", component: "Button", action: SAVE })).toBe(false)
    expect(validate({ id: "b", component: "Button", child: "t" })).toBe(false)
    for (const variant of BUTTON_VARIANTS) expect(validate({ ...base, variant })).toBe(true)
    for (const variant of ["default", "primary", "borderless"])
      expect(validate({ ...base, variant })).toBe(true)
    expect(validate({ ...base, variant: "danger" })).toBe(false)
    for (const size of ["sm", "md", "lg", "icon"]) expect(validate({ ...base, size })).toBe(true)
    expect(validate({ ...base, size: "xl" })).toBe(false)
    expect(validate({ ...base, formRole: "x" })).toBe(false)
    expect(
      validate({
        ...base,
        "@checks": [{ condition: { "@path": "/ok" }, message: "m" }],
        disabled: { "@path": "/d" },
        loading: true,
        block: true,
        tooltip: { "@path": "/t" },
        formRole: "submit",
      })
    ).toBe(true)
    expect(validate({ ...base, block: { "@path": "/b" } })).toBe(false)
  })
})

describe("Button actions", () => {
  it("click dispatches the action with the context resolved at click time", async () => {
    const view = await renderComponent(
      surface(
        [
          {
            id: "root",
            component: "Button",
            child: "label",
            action: {
              event: { name: "submitOrder", context: { orderId: { "@path": "/id" }, note: "x" } },
            },
          },
          { id: "label", component: "Text", text: "Send" },
        ],
        { id: "A-1" }
      )
    )
    await view.push([dataModel("/id", "A-2")])
    await view.user.click(screen.getByRole("button", { name: "Send" }))
    expect(view.dispatched).toHaveLength(1)
    const action = view.dispatched[0]?.action
    expect(action?.name).toBe("submitOrder")
    expect(action?.surfaceId).toBe(SURFACE)
    expect(action?.sourceComponentId).toBe("root")
    expect(action?.context).toEqual({ orderId: "A-2", note: "x" })
  })

  it("writes nothing to the data model on click (no 2W prop)", async () => {
    const view = await renderComponent(buttonDef({}, { a: 1 }))
    await view.user.click(button())
    expect(view.data("/")).toEqual({ a: 1 })
  })

  it("disabled blocks click and keyboard activation, the tooltip still shows", async () => {
    const view = await renderComponent(
      buttonDef({ disabled: { "@path": "/locked" }, tooltip: "Locked" }, { locked: true })
    )
    const el = button()
    expect(el).toHaveAttribute("aria-disabled", "true")
    await view.user.tab()
    expect(el).toHaveFocus()
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Locked")
    await view.user.keyboard("{Enter}")
    await view.user.keyboard(" ")
    await view.user.click(el)
    expect(view.dispatched).toHaveLength(0)

    await view.push([dataModel("/locked", false)])
    expect(el).not.toHaveAttribute("aria-disabled")
    await view.user.click(el)
    expect(view.dispatched).toHaveLength(1)
  })

  it("Enter and Space activate the button once each", async () => {
    const view = await renderComponent(buttonDef())
    await view.user.tab()
    expect(screen.getByRole("button", { name: "Save" })).toHaveFocus()
    await view.user.keyboard("{Enter}")
    expect(view.dispatched).toHaveLength(1)
    await view.user.keyboard(" ")
    expect(view.dispatched).toHaveLength(2)
  })
})

describe("Button checks", () => {
  it("a failing check blocks the click; its message is the tooltip and the description", async () => {
    const view = await renderComponent(
      buttonDef(
        {
          tooltip: "Sends the order",
          "@checks": [
            { condition: { "@path": "/agreed" }, message: "Confirm the terms first" },
            { condition: { "@path": "/other" }, message: "Second" },
          ],
        },
        { agreed: false, other: false }
      )
    )
    const el = button()
    expect(el).toHaveAttribute("aria-disabled", "true")
    const describedBy = el.getAttribute("aria-describedby")
    expect(describedBy).not.toBeNull()
    expect(document.getElementById(describedBy ?? "")).toHaveTextContent("Confirm the terms first")

    await view.user.hover(el)
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Confirm the terms first")
    await view.user.click(el)
    expect(view.dispatched).toHaveLength(0)
    await view.user.unhover(el)

    await view.push([dataModel("/", { agreed: true, other: true })])
    expect(el).not.toHaveAttribute("aria-disabled")
    expect(el).not.toHaveAttribute("aria-describedby")
    await view.user.hover(el)
    await waitFor(() => expect(screen.getByRole("tooltip")).toHaveTextContent("Sends the order"))
    await view.user.click(el)
    expect(view.dispatched).toHaveLength(1)
  })

  it("a ValidationResult blocks the click and shows its message", async () => {
    const view = await renderComponent(
      buttonDef(
        {
          "@checks": [{ condition: { "@call": "email", args: { value: { "@path": "/mail" } } } }],
        },
        { mail: "nope" }
      ),
      { locale: "en" }
    )
    expectNoRenderErrors(view)
    const el = button()
    expect(el).toHaveAttribute("aria-disabled", "true")
    const message = "Please enter a valid email address (e.g. user@example.com)."
    expect(document.getElementById(el.getAttribute("aria-describedby") ?? "")).toHaveTextContent(
      message
    )
    await view.user.click(el)
    expect(view.dispatched).toHaveLength(0)
    await view.push([
      { version: "1.0", updateDataModel: { surfaceId: SURFACE, path: "/mail", value: "a@b.cz" } },
    ])
    expect(el).not.toHaveAttribute("aria-disabled")
    await view.user.click(el)
    expect(view.dispatched).toHaveLength(1)
  })

  it("a failure without any message shows the generic text; a warning does not block", async () => {
    const view = await renderComponent(
      buttonDef({ "@checks": [{ condition: { "@path": "/flag" } }] }, { flag: { valid: false } }),
      { locale: "en" }
    )
    const el = button()
    expect(el).toHaveAttribute("aria-disabled", "true")
    expect(document.getElementById(el.getAttribute("aria-describedby") ?? "")).toHaveTextContent(
      "Invalid value"
    )
    await view.push([
      {
        version: "1.0",
        updateDataModel: {
          surfaceId: SURFACE,
          path: "/flag",
          value: { valid: false, message: "Just so you know", severity: "warning" },
        },
      },
    ])
    expect(el).not.toHaveAttribute("aria-disabled")
    await view.user.click(el)
    expect(view.dispatched).toHaveLength(1)
  })

  it("focus shows the check tooltip", async () => {
    const view = await renderComponent(
      buttonDef({
        "@checks": [{ condition: { "@call": "not", args: { value: true } }, message: "Not yet" }],
      })
    )
    await view.user.tab()
    expect(button()).toHaveFocus()
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Not yet")
  })
})

describe("Button loading and pending", () => {
  it("loading shows a spinner, is busy and blocks the click", async () => {
    const view = await renderComponent(
      buttonDef({ loading: { "@path": "/saving" } }, { saving: true })
    )
    const el = button()
    expect(spinner()).not.toBeNull()
    expect(el).toHaveAttribute("aria-busy", "true")
    expect(el).toHaveAttribute("aria-disabled", "true")
    await view.user.click(el)
    expect(view.dispatched).toHaveLength(0)

    await view.push([dataModel("/saving", false)])
    expect(spinner()).toBeNull()
    expect(el).not.toHaveAttribute("aria-busy")
  })

  it("shows the spinner until the dispatch settles; a double click sends one action", async () => {
    let gate = deferred()
    const view = await renderComponent(buttonDef(), {
      handler: async (message) => {
        if ("action" in message) await gate.promise
        return []
      },
    })
    const el = button()
    await view.user.dblClick(el)
    expect(view.dispatched).toHaveLength(1)
    expect(spinner()).not.toBeNull()
    expect(el).toHaveAttribute("aria-busy", "true")
    expect(el).toHaveAttribute("aria-disabled", "true")
    expect(el).toHaveFocus()
    await view.user.click(el)
    expect(view.dispatched).toHaveLength(1)

    const first = gate
    gate = deferred()
    first.resolve()
    await waitFor(() => expect(spinner()).toBeNull())
    expect(el).not.toHaveAttribute("aria-disabled")
    await view.user.click(el)
    expect(view.dispatched).toHaveLength(2)
    gate.resolve()
    await waitFor(() => expect(spinner()).toBeNull())
  })
})

describe("Button styling", () => {
  const expected: Record<string, readonly string[]> = {
    default: ["border", "bg-background", "text-foreground"],
    primary: ["bg-primary", "text-primary-foreground"],
    borderless: ["hover:bg-accent", "text-foreground"],
    secondary: ["bg-secondary", "text-secondary-foreground"],
    outline: ["border", "bg-background"],
    ghost: ["hover:bg-accent"],
    destructive: ["bg-destructive", "text-destructive-foreground"],
    success: ["bg-success", "text-success-foreground"],
    warning: ["bg-warning", "text-warning-foreground"],
    info: ["bg-info", "text-info-foreground"],
    link: ["text-primary", "underline-offset-4"],
  }

  it.each(BUTTON_VARIANTS)("variant %s uses token classes", async (variant) => {
    await renderComponent(buttonDef({ variant }))
    const el = button()
    expect(el).toHaveAttribute("data-variant", variant)
    for (const cls of expected[variant] ?? []) expect(el).toHaveClass(cls)
    if (variant === "borderless") expect(el).not.toHaveClass("border")
    if (["success", "warning", "info"].includes(variant)) expect(el).not.toHaveClass("bg-primary")
    expect(el.className).not.toMatch(/oklch\(|bg-(blue|red|green|yellow)-|#[0-9a-f]{3}/i)
  })

  it("fieldAligned frames the button with the field's label and message slots", async () => {
    await renderComponent(buttonDef({ fieldAligned: true }))
    const frame = button().closest('[data-slot="button-field-frame"]')
    expect(frame).not.toBeNull()
    const [above, control, below] = Array.from(frame?.children ?? [])
    expect(above).toHaveAttribute("data-slot", "button-label-spacer")
    expect(above).toHaveClass("min-h-6")
    expect(control).toBe(button())
    expect(below).toHaveAttribute("data-slot", "button-message-spacer")
    expect(below).toHaveClass("min-h-1")
  })

  it("without fieldAligned the button has no frame", async () => {
    await renderComponent(buttonDef())
    expect(button().closest('[data-slot="button-field-frame"]')).toBeNull()
  })

  it.each([
    ["sm", "h-control-sm"],
    ["md", "h-control"],
    ["lg", "h-control-lg"],
    ["icon", "size-control"],
  ])("size %s uses %s", async (size, cls) => {
    await renderComponent(buttonDef({ size, tooltip: "Tip" }, undefined, `size-${size}`))
    expect(button()).toHaveAttribute("data-size", size)
    expect(button()).toHaveClass(cls)
  })

  it("sets the text colour on the button so the child inherits it", async () => {
    await renderComponent(buttonDef({ variant: "primary" }))
    expect(button()).toHaveClass("text-primary-foreground")
    let el: Element | null = screen.getByText("Save")
    while (el !== null && el !== button()) {
      expect(
        [...el.classList].filter((c) => /^text-(primary|muted|foreground|destructive)/.test(c))
      ).toEqual([])
      el = el.parentElement
    }
  })

  it.each(["sm", "md", "lg"])(
    "a %s link has no horizontal padding, so it starts at the text edge",
    async (size) => {
      await renderComponent(buttonDef({ variant: "link", size }))
      expect(button()).toHaveClass("px-0")
      expect(button()).not.toHaveClass("px-3", "px-4", "px-6")
    }
  )

  it("block makes the button full width", async () => {
    await renderComponent(buttonDef({ block: true }))
    expect(button()).toHaveClass("w-full")
  })

  it("is not full width by default outside a Form", async () => {
    await renderComponent(buttonDef())
    expect(button()).not.toHaveClass("w-full")
  })

  it.each([
    [{}, true],
    [{ size: "icon", tooltip: "Tip" }, false],
    [{ block: false }, false],
  ])("in a Form grid cell %j is full width: %s", async (props, wide) => {
    await renderWithForm(
      surface([
        { id: "root", component: FORM, child: "b", cell: true },
        { id: "b", component: "Button", child: "label", action: SAVE, ...props },
        { id: "label", component: "Text", text: "Save" },
      ])
    )
    if (wide) expect(button()).toHaveClass("w-full")
    else expect(button()).not.toHaveClass("w-full")
  })
})

describe("Button icon-only accessibility", () => {
  function iconDef(props: Record<string, unknown>, id: string) {
    return surface([
      { id: "root", component: "Column", children: [id] },
      { id, component: "Button", child: "ic", action: SAVE, size: "icon", ...props },
      { id: "ic", component: "Icon", name: "settings" },
    ])
  }

  it("warns once for an icon-only button without label or tooltip", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    onTestFinished(() => warn.mockRestore())
    const view = await renderComponent(iconDef({}, "iconWarn"))
    const calls = warn.mock.calls.filter((c) => String(c[0]).includes("C18"))
    expect(calls).toHaveLength(1)
    expect(String(calls[0]?.[0])).toContain("iconWarn")
    expectNoRenderErrors(view)
  })

  it.each([
    [{ tooltip: "Settings" }, "iconTip"],
    [{ "@accessibility": { label: "Settings" } }, "iconLabel"],
  ])("does not warn with %j and uses it as the name", async (props, id) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    onTestFinished(() => warn.mockRestore())
    await renderComponent(iconDef(props, id))
    expect(warn.mock.calls.filter((c) => String(c[0]).includes("C18"))).toHaveLength(0)
    expect(screen.getByRole("button", { name: "Settings" })).toBe(button())
  })

  /** A root Button whose only child is `icon`; `props` go onto the Button. */
  function soleIcon(
    icon: Record<string, unknown>,
    props: Record<string, unknown> = {},
    data?: Record<string, unknown>
  ) {
    return surface(
      [
        { id: "root", component: "Button", child: "ic", action: SAVE, ...props },
        { id: "ic", component: "Icon", ...icon },
      ],
      data
    )
  }

  it.each([
    ["default", {}],
    ["icon", { size: "icon" }],
  ] as const)(
    "names a %s-size icon-only button by the icon label in cs and en",
    async (_s, props) => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
      onTestFinished(() => warn.mockRestore())
      await renderComponent(soleIcon({ name: "settings" }, props))
      expect(button()).toHaveAttribute("aria-label", "Nastavení")
      expect(screen.getByRole("button", { name: "Nastavení" })).toBe(button())
      act(() => setLocale("en"))
      await waitFor(() => expect(button()).toHaveAttribute("aria-label", "Settings"))
    }
  )

  it("an author label wins over the icon label", async () => {
    await renderComponent(soleIcon({ name: "settings" }, { "@accessibility": { label: "Gear" } }))
    expect(button()).toHaveAttribute("aria-label", "Gear")
  })

  it("an icon-size tooltip wins over the icon label", async () => {
    await renderComponent(soleIcon({ name: "settings" }, { size: "icon", tooltip: "Tip" }))
    expect(button()).toHaveAttribute("aria-label", "Tip")
  })

  it("follows a bound icon name", async () => {
    const view = await renderComponent(
      soleIcon({ name: { "@path": "/icon" } }, {}, { icon: "play" })
    )
    expect(button()).toHaveAttribute("aria-label", "Přehrát")
    await view.push([dataModel("/icon", "pause")])
    await waitFor(() => expect(button()).toHaveAttribute("aria-label", "Pozastavit"))
  })

  it.each([
    ["an svgPath icon", { name: { svgPath: "M0 0h24v24H0z" } }],
    ["a bound unknown icon name", { name: { "@path": "/icon" } }],
  ])("sets no aria-label for %s", async (_name, icon) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    onTestFinished(() => warn.mockRestore())
    await renderComponent(soleIcon(icon, {}, { icon: "noSuchIcon" }))
    expect(button()).not.toHaveAttribute("aria-label")
  })

  it("sets no aria-label for a Text child", async () => {
    await renderComponent(buttonDef())
    expect(button()).not.toHaveAttribute("aria-label")
    expect(screen.getByRole("button", { name: "Save" })).toBe(button())
  })

  it("leaves the name to an Icon child with its own label", async () => {
    await renderComponent(soleIcon({ name: "settings", "@accessibility": { label: "Gear" } }))
    expect(button()).not.toHaveAttribute("aria-label")
    expect(screen.getByRole("button", { name: "Gear" })).toBe(button())
  })

  it("has no axe violations for an icon-only button named by the icon label", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    onTestFinished(() => warn.mockRestore())
    const view = await renderComponent(soleIcon({ name: "settings" }, { size: "icon" }))
    expect(await axe(view.container)).toHaveNoViolations()
  })
})

describe("Button formRole", () => {
  it("submit calls the Form gate: invalid focuses the field, valid dispatches with data", async () => {
    const view = await renderWithForm(formDef({ formRole: "submit" }))
    const form = probedForm
    if (form === null) throw new Error("no form")
    const gate = vi.spyOn(form, "requestSubmit")
    const el = screen.getByRole("button", { name: "Send" })
    expect(el).toHaveAttribute("data-form-role", "submit")

    await view.user.click(el)
    expect(gate).toHaveBeenCalledWith("submit")
    expect(view.dispatched).toHaveLength(0)
    expect(screen.getByRole("textbox", { name: "Name" })).toHaveFocus()

    await view.push([dataModel("/form", { name: "Jan", ok: true })])
    await view.user.click(el)
    expect(view.dispatched).toHaveLength(1)
    expect(view.dispatched[0]?.action.context).toEqual({
      note: "n",
      data: { name: "Jan", ok: true },
    })
  })

  it("keeps an author-provided data key", async () => {
    const view = await renderWithForm(
      formDef(
        { formRole: "submit", action: { event: { name: "send", context: { data: "mine" } } } },
        { dataPath: "/form" },
        { form: { name: "Jan", ok: true } }
      )
    )
    await view.user.click(screen.getByRole("button", { name: "Send" }))
    expect(view.dispatched[0]?.action.context).toEqual({ data: "mine" })
  })

  it.each(["cancel", "reset"])("%s dispatches without validation and adds data", async (role) => {
    const view = await renderWithForm(formDef({ formRole: role }))
    const el = screen.getByRole("button", { name: "Send" })
    expect(el).toHaveAttribute("data-form-role", role)
    await view.user.click(el)
    expect(view.dispatched).toHaveLength(1)
    expect(view.dispatched[0]?.action.context).toEqual({
      note: "n",
      data: { name: "", ok: false },
    })
  })

  it("none inside a Form skips the gate and adds no data", async () => {
    const view = await renderWithForm(formDef({ formRole: "none" }))
    const form = probedForm
    if (form === null) throw new Error("no form")
    const gate = vi.spyOn(form, "requestSubmit")
    const el = screen.getByRole("button", { name: "Send" })
    expect(el).not.toHaveAttribute("data-form-role")
    await view.user.click(el)
    expect(gate).not.toHaveBeenCalled()
    expect(view.dispatched[0]?.action.context).toEqual({ note: "n" })
  })

  it("submit without a Form dataPath dispatches the author context only", async () => {
    const view = await renderWithForm(
      formDef({ formRole: "submit" }, {}, { form: { name: "Jan", ok: true } })
    )
    await view.user.click(screen.getByRole("button", { name: "Send" }))
    expect(view.dispatched[0]?.action.context).toEqual({ note: "n" })
  })

  it("submit outside a Form is a plain dispatch", async () => {
    const view = await renderComponent(buttonDef({ formRole: "submit" }))
    await view.user.click(button())
    expect(view.dispatched).toHaveLength(1)
    expect(view.dispatched[0]?.action.context).toEqual({})
  })
})

describe("Button accessibility and locale", () => {
  it.each([
    ["enabled", {}, undefined],
    [
      "failing check",
      { "@checks": [{ condition: { "@call": "not", args: { value: true } }, message: "Not yet" }] },
      undefined,
    ],
    ["loading", { loading: true }, undefined],
    ["disabled with tooltip", { disabled: true, tooltip: "Locked" }, undefined],
  ] as const)("has no axe violations: %s", async (_name, props, data) => {
    const view = await renderComponent(buttonDef(props, data))
    expect(await axe(view.container)).toHaveNoViolations()
  })

  it("has no axe violations for an icon button with a tooltip", async () => {
    const view = await renderComponent(
      surface([
        {
          id: "root",
          component: "Button",
          child: "ic",
          action: SAVE,
          size: "icon",
          tooltip: "Settings",
        },
        { id: "ic", component: "Icon", name: "settings" },
      ])
    )
    expect(await axe(view.container)).toHaveNoViolations()
  })

  it.each([
    ["cs", "Načítání…"],
    ["en", "Loading…"],
  ] as const)("spinner text in %s", async (locale, text) => {
    await renderComponent(buttonDef({ loading: true }), { locale })
    expect(within(button()).getByText(text)).toHaveClass("sr-only")
  })
})

// --- Confirmation dialog (C18 part 2) ---------------------------------------------------------

const DELETE = {
  event: { name: "deleteOrder", context: { orderId: { "@path": "/order/id" }, note: "x" } },
}

/** A Button "Delete" with a confirmation; extra props override. */
function confirmDef(
  confirmation: Record<string, unknown>,
  props: Record<string, unknown> = {},
  data: Record<string, unknown> = { order: { id: "A-1", warning: "Gone for good" } }
) {
  return surface(
    [
      { id: "root", component: "Column", children: ["del"] },
      { id: "del", component: "Button", child: "delLabel", action: DELETE, confirmation, ...props },
      { id: "delLabel", component: "Text", text: "Delete" },
    ],
    data
  )
}

const BASIC_CONFIRMATION = { title: "Delete order?", text: { "@path": "/order/warning" } }

const parentButton = (): HTMLElement => screen.getByRole("button", { name: "Delete" })
const dialogEl = (): HTMLElement => screen.getByRole("alertdialog")
const group = (position: string): HTMLElement => {
  const el = document.querySelector<HTMLElement>(`[data-slot="confirmation-${position}"]`)
  if (el === null) throw new Error(`no ${position} group`)
  return el
}
const groupLabels = (position: string): string[] =>
  [...group(position).querySelectorAll('[data-slot="confirmation-button"]')].map(
    (b) => b.textContent ?? ""
  )

describe("Button confirmation schema", () => {
  it("validates confirmation and its buttons against the C18 tables", () => {
    const validate = compileComponentSchema(schema)
    const base = { id: "b", component: "Button", child: "t", action: SAVE }
    expect(validate({ ...base, confirmation: { title: "T", text: "X" } })).toBe(true)
    expect(validate({ ...base, confirmation: { title: "T", text: "X", buttons: [] } })).toBe(true)
    expect(
      validate({
        ...base,
        confirmation: {
          title: { "@path": "/t" },
          text: "X",
          buttons: [
            { label: "A" },
            {
              label: { "@path": "/l" },
              variant: "destructive",
              confirm: true,
              position: "left",
            },
            { label: "C", position: "center", action: { event: { name: "help" } } },
          ],
        },
      })
    ).toBe(true)
    expect(validate({ ...base, confirmation: { text: "X" } })).toBe(false)
    expect(validate({ ...base, confirmation: { title: "T" } })).toBe(false)
    expect(validate({ ...base, confirmation: { title: "T", text: "X", buttons: [{}] } })).toBe(
      false
    )
    for (const bad of [{ position: "top" }, { variant: "danger" }, { confirm: "yes" }]) {
      expect(
        validate({
          ...base,
          confirmation: { title: "T", text: "X", buttons: [{ label: "A", ...bad }] },
        })
      ).toBe(false)
    }
  })

  it("binds the nested confirmation strings and keeps the button actions raw", () => {
    const map = componentHarness().bindingMap.Button ?? []
    const kinds = Object.fromEntries(map.map((b) => [b.path, b.kind]))
    expect(kinds).toMatchObject({
      "confirmation.title": "dynamic",
      "confirmation.text": "dynamic",
      "confirmation.buttons.*.label": "dynamic",
      "confirmation.buttons.*.action": "action",
      "confirmation.buttons.*.position": "literal",
    })
  })
})

describe("Button confirmation dialog", () => {
  it("click opens the dialog with title and bound text and dispatches nothing", async () => {
    const view = await renderComponent(confirmDef(BASIC_CONFIRMATION))
    expect(screen.queryByRole("alertdialog")).toBeNull()
    await view.user.click(parentButton())
    const dialog = dialogEl()
    expect(dialog).toHaveClass("max-w-2xl")
    expect(within(dialog).getByText("Delete order?")).toHaveAttribute(
      "data-slot",
      "alert-dialog-title"
    )
    expect(within(dialog).getByText("Gone for good")).toHaveAttribute(
      "data-slot",
      "alert-dialog-description"
    )
    expect(view.dispatched).toHaveLength(0)
    expectNoRenderErrors(view)
  })

  it("confirm dispatches the context captured at click time although the data changed", async () => {
    const view = await renderComponent(confirmDef(BASIC_CONFIRMATION))
    await view.user.click(parentButton())
    await view.push([dataModel("/order/id", "B-2")])
    expect(view.data("/order/id")).toBe("B-2")
    await view.user.click(within(dialogEl()).getByRole("button", { name: "Potvrdit" }))
    expect(screen.queryByRole("alertdialog")).toBeNull()
    expect(view.dispatched).toHaveLength(1)
    const action = view.dispatched[0]?.action
    expect(action?.name).toBe("deleteOrder")
    expect(action?.surfaceId).toBe(SURFACE)
    expect(action?.sourceComponentId).toBe("del")
    expect(action?.context).toEqual({ orderId: "A-1", note: "x" })
  })

  it("a non-confirm button without action and Escape close and dispatch nothing", async () => {
    const view = await renderComponent(confirmDef(BASIC_CONFIRMATION))
    await view.user.click(parentButton())
    await view.user.click(within(dialogEl()).getByRole("button", { name: "Zrušit" }))
    expect(screen.queryByRole("alertdialog")).toBeNull()
    await view.user.click(parentButton())
    expect(dialogEl()).toBeInTheDocument()
    await view.user.keyboard("{Escape}")
    expect(screen.queryByRole("alertdialog")).toBeNull()
    expect(view.dispatched).toHaveLength(0)
  })

  it.each([
    ["cs", undefined, "Zrušit", "Potvrdit"],
    ["cs", [], "Zrušit", "Potvrdit"],
    ["en", undefined, "Cancel", "Confirm"],
    ["en", [], "Cancel", "Confirm"],
  ] as const)(
    "default pair in %s with buttons %j (D36)",
    async (locale, buttons, cancel, confirm) => {
      const confirmation =
        buttons === undefined ? BASIC_CONFIRMATION : { ...BASIC_CONFIRMATION, buttons }
      const view = await renderComponent(confirmDef(confirmation), { locale })
      await view.user.click(parentButton())
      expect(groupLabels("left")).toEqual([])
      expect(groupLabels("center")).toEqual([])
      expect(groupLabels("right")).toEqual([cancel, confirm])
      const [first, second] = group("right").querySelectorAll('[data-slot="confirmation-button"]')
      expect(first).toHaveAttribute("data-variant", "default")
      expect(first?.className).toBe(buttonClasses("default", "md"))
      expect(second).toHaveAttribute("data-variant", "primary")
      expect(second?.className).toBe(buttonClasses("primary", "md"))
    }
  )

  it("moves focus into the dialog and returns it to the Button on close", async () => {
    const view = await renderComponent(confirmDef(BASIC_CONFIRMATION))
    await view.user.click(parentButton())
    expect(within(dialogEl()).getByRole("button", { name: "Zrušit" })).toHaveFocus()
    await view.user.keyboard("{Escape}")
    await waitFor(() => expect(parentButton()).toHaveFocus())

    await view.user.keyboard("{Enter}")
    expect(dialogEl()).toContainElement(document.activeElement as HTMLElement)
    await view.user.click(within(dialogEl()).getByRole("button", { name: "Potvrdit" }))
    await waitFor(() => expect(parentButton()).toHaveFocus())
    expect(view.dispatched).toHaveLength(1)
  })

  it("renders custom buttons in their position groups, in array order, with variant classes", async () => {
    const view = await renderComponent(
      confirmDef({
        ...BASIC_CONFIRMATION,
        buttons: [
          { label: "R1", variant: "secondary", position: "right" },
          { label: "Help", variant: "link", position: "left" },
          { label: "Plain" },
          { label: "Mid", variant: "warning", position: "center" },
          { label: "Help 2", variant: "ghost", position: "left" },
          { label: "Go", variant: "destructive", confirm: true },
        ],
      })
    )
    await view.user.click(parentButton())
    const footer = dialogEl().querySelector('[data-slot="alert-dialog-footer"]')
    expect(footer).toHaveClass(
      "flex",
      "flex-row",
      "items-center",
      "justify-between",
      "gap-2",
      "w-full"
    )
    expect([...(footer?.children ?? [])].map((c) => c.getAttribute("data-slot"))).toEqual([
      "confirmation-left",
      "confirmation-center",
      "confirmation-right",
    ])
    for (const position of ["left", "center", "right"]) {
      expect(group(position)).toHaveClass("flex", "items-center", "gap-2")
    }
    expect(groupLabels("left")).toEqual(["Help", "Help 2"])
    expect(groupLabels("center")).toEqual(["Mid"])
    expect(groupLabels("right")).toEqual(["R1", "Plain", "Go"])
    const variants: Record<string, string> = {
      R1: "secondary",
      Help: "link",
      Plain: "default",
      Mid: "warning",
      "Help 2": "ghost",
      Go: "destructive",
    }
    for (const [label, variant] of Object.entries(variants)) {
      const el = within(dialogEl()).getByRole("button", { name: label })
      expect(el).toHaveAttribute("data-variant", variant)
      expect(el.className).toBe(buttonClasses(variant as (typeof BUTTON_VARIANTS)[number], "md"))
    }
  })

  it("resolves bound labels and title of the dialog", async () => {
    const view = await renderComponent(
      confirmDef(
        {
          title: { "@path": "/t" },
          text: "X",
          buttons: [{ label: { "@path": "/l" }, confirm: true }],
        },
        {},
        { order: { id: "A-1" }, t: "Bound title", l: "Bound yes" }
      )
    )
    await view.user.click(parentButton())
    expect(within(dialogEl()).getByText("Bound title")).toBeInTheDocument()
    await view.user.click(within(dialogEl()).getByRole("button", { name: "Bound yes" }))
    expect(view.dispatched[0]?.action.name).toBe("deleteOrder")
  })

  it("two confirm buttons dispatch the same parent action; an own action dispatches only itself", async () => {
    const view = await renderComponent(
      confirmDef({
        ...BASIC_CONFIRMATION,
        buttons: [
          {
            label: "Archive",
            position: "center",
            action: {
              event: { name: "archiveOrder", context: { orderId: { "@path": "/order/id" } } },
            },
          },
          { label: "Yes", confirm: true },
          {
            label: "Yes too",
            variant: "destructive",
            confirm: true,
            // Ignored: a confirm button runs the parent action.
            action: { event: { name: "ignored" } },
          },
        ],
      })
    )
    await view.user.click(parentButton())
    await view.user.click(within(dialogEl()).getByRole("button", { name: "Yes" }))
    await waitFor(() => expect(spinner()).toBeNull())
    await view.user.click(parentButton())
    await view.user.click(within(dialogEl()).getByRole("button", { name: "Yes too" }))
    await waitFor(() => expect(spinner()).toBeNull())
    expect(view.dispatched.map((m) => [m.action.name, m.action.context])).toEqual([
      ["deleteOrder", { orderId: "A-1", note: "x" }],
      ["deleteOrder", { orderId: "A-1", note: "x" }],
    ])

    await view.user.click(parentButton())
    await view.push([dataModel("/order/id", "C-3")])
    await view.user.click(within(dialogEl()).getByRole("button", { name: "Archive" }))
    expect(screen.queryByRole("alertdialog")).toBeNull()
    expect(view.dispatched).toHaveLength(3)
    const own = view.dispatched[2]?.action
    expect(own?.name).toBe("archiveOrder")
    expect(own?.sourceComponentId).toBe("del")
    expect(own?.context).toEqual({ orderId: "C-3" })
    expect(spinner()).toBeNull()
  })

  it("dialog buttons are never disabled; the parent Button shows pending after confirm", async () => {
    const gate = deferred()
    const view = await renderComponent(confirmDef(BASIC_CONFIRMATION), {
      handler: async (message) => {
        if ("action" in message) await gate.promise
        return []
      },
    })
    await view.user.click(parentButton())
    for (const el of within(dialogEl()).getAllByRole("button")) {
      expect(el).not.toHaveAttribute("aria-disabled")
      expect(el).not.toBeDisabled()
      expect(el.querySelector('[data-slot="button-spinner"]')).toBeNull()
    }
    expect(spinner()).toBeNull()
    await view.user.click(within(dialogEl()).getByRole("button", { name: "Potvrdit" }))
    expect(view.dispatched).toHaveLength(1)
    expect(button()).toHaveAttribute("aria-busy", "true")
    expect(button()).toHaveAttribute("aria-disabled", "true")
    expect(spinner()).not.toBeNull()
    // The accessible name now includes the spinner text, so the slot is used. Pending blocks reopening the dialog.
    await view.user.click(button())
    expect(screen.queryByRole("alertdialog")).toBeNull()
    gate.resolve()
    await waitFor(() => expect(spinner()).toBeNull())
    expect(button()).not.toHaveAttribute("aria-busy")
  })

  it.each([
    ["disabled", { disabled: true }],
    [
      "failing check",
      { "@checks": [{ condition: { "@call": "not", args: { value: true } }, message: "Not yet" }] },
    ],
    ["loading", { loading: true }],
  ] as const)("%s blocks opening the dialog", async (_name, props) => {
    const view = await renderComponent(confirmDef(BASIC_CONFIRMATION, props))
    await view.user.click(button())
    expect(screen.queryByRole("alertdialog")).toBeNull()
    expect(view.dispatched).toHaveLength(0)
  })

  it("a functionCall parent action runs on confirm", async () => {
    const view = await renderComponent(
      confirmDef(BASIC_CONFIRMATION, {
        action: { functionCall: { "@call": "setLocale", args: { locale: "en" } } },
      })
    )
    await view.user.click(parentButton())
    expect(getLanguage()).toBe("cs")
    await view.user.click(within(dialogEl()).getByRole("button", { name: "Potvrdit" }))
    await waitFor(() => expect(getLanguage()).toBe("en"))
    expect(view.dispatched).toHaveLength(0)
    expectNoRenderErrors(view)
  })

  it("has no axe violations with the dialog open", async () => {
    const view = await renderComponent(
      confirmDef({
        ...BASIC_CONFIRMATION,
        buttons: [
          { label: "Help", variant: "link", position: "left" },
          { label: "Cancel" },
          { label: "Delete", variant: "destructive", confirm: true },
        ],
      })
    )
    await view.user.click(parentButton())
    expect(await axe(document.body)).toHaveNoViolations()
  })
})

describe("Button confirmation in a Form", () => {
  const CONFIRM = { title: "Send?", text: "Really send" }

  it("submit opens the dialog only after the gate; confirm sends the click-time data", async () => {
    const view = await renderWithForm(formDef({ formRole: "submit", confirmation: CONFIRM }))
    const form = probedForm
    if (form === null) throw new Error("no form")
    const gate = vi.spyOn(form, "requestSubmit")
    const el = screen.getByRole("button", { name: "Send" })

    await view.user.click(el)
    expect(gate).toHaveBeenCalledWith("submit")
    expect(screen.queryByRole("alertdialog")).toBeNull()
    expect(screen.getByRole("textbox", { name: "Name" })).toHaveFocus()

    await view.push([dataModel("/form", { name: "Jan", ok: true })])
    await view.user.click(el)
    expect(dialogEl()).toBeInTheDocument()
    expect(view.dispatched).toHaveLength(0)
    await view.push([dataModel("/form/name", "Later")])
    await view.user.click(within(dialogEl()).getByRole("button", { name: "Potvrdit" }))
    expect(gate).toHaveBeenCalledTimes(2)
    expect(view.dispatched).toHaveLength(1)
    expect(view.dispatched[0]?.action.context).toEqual({
      note: "n",
      data: { name: "Jan", ok: true },
    })
  })

  it("reset with a confirmation shows the dialog; only confirm resets and dispatches (D37)", async () => {
    const view = await renderWithForm(formDef({ formRole: "reset", confirmation: CONFIRM }))
    const form = probedForm
    if (form === null) throw new Error("no form")
    const gate = vi.spyOn(form, "requestSubmit")
    const el = screen.getByRole("button", { name: "Send" })

    await view.user.click(el)
    expect(dialogEl()).toBeInTheDocument()
    await view.user.keyboard("{Escape}")
    expect(screen.queryByRole("alertdialog")).toBeNull()
    expect(gate).not.toHaveBeenCalled()
    expect(view.dispatched).toHaveLength(0)

    await view.user.click(el)
    await view.user.click(within(dialogEl()).getByRole("button", { name: "Potvrdit" }))
    expect(gate).toHaveBeenCalledExactlyOnceWith("reset")
    expect(view.dispatched).toHaveLength(1)
    expect(view.dispatched[0]?.action.context).toEqual({
      note: "n",
      data: { name: "", ok: false },
    })
  })
})

// --- Keyboard shortcut (C18 `shortcut`) ------------------------------------------

const ctrlK = (init: KeyboardEventInit = {}) =>
  fireEvent.keyDown(document, { key: "k", ctrlKey: true, ...init })

/** A Modal opened through `open`, its content a Text, plus a shortcut Button outside it. */
function modalDef(insideShortcut: boolean) {
  return surface(
    [
      { id: "root", component: "Column", children: ["outside", "dlg"] },
      {
        id: "outside",
        component: "Button",
        child: "outsideLabel",
        action: { event: { name: "outside" } },
        shortcut: "mod+k",
      },
      { id: "outsideLabel", component: "Text", text: "Outside" },
      { id: "dlg", component: "Modal", trigger: "open", content: "inner", open: true },
      { id: "open", component: "Button", child: "openLabel", action: SAVE },
      { id: "openLabel", component: "Text", text: "Open" },
      {
        id: "inner",
        component: "Button",
        child: "innerLabel",
        action: { event: { name: "inside" } },
        ...(insideShortcut ? { shortcut: "mod+j" } : {}),
      },
      { id: "innerLabel", component: "Text", text: "Inside" },
    ],
    {}
  )
}

describe("Button shortcut", () => {
  it("validates the shortcut prop as a string", () => {
    const validate = compileComponentSchema(schema)
    const base = { id: "b", component: "Button", child: "t", action: SAVE }
    expect(validate({ ...base, shortcut: "mod+k" })).toBe(true)
    expect(validate({ ...base, shortcut: 1 })).toBe(false)
  })

  it("mod+k runs the action like a click, with Ctrl or Cmd; a plain k does not", async () => {
    const view = await renderComponent(buttonDef({ shortcut: "mod+k" }))
    fireEvent.keyDown(document, { key: "k" })
    expect(view.dispatched).toHaveLength(0)
    await act(async () => {
      ctrlK()
    })
    await waitFor(() => expect(view.dispatched).toHaveLength(1))
    expect(view.dispatched[0]?.action?.name).toBe("save")
    expect(view.dispatched[0]?.action?.sourceComponentId).toBe("root")
    await act(async () => {
      fireEvent.keyDown(document, { key: "K", metaKey: true })
    })
    await waitFor(() => expect(view.dispatched).toHaveLength(2))
    expectNoRenderErrors(view)
  })

  it("prevents the browser default only when it runs the action", async () => {
    await renderComponent(buttonDef({ shortcut: "mod+k" }))
    let event = new KeyboardEvent("keydown", { key: "k", ctrlKey: true, cancelable: true })
    await act(async () => {
      document.dispatchEvent(event)
    })
    expect(event.defaultPrevented).toBe(true)
    event = new KeyboardEvent("keydown", { key: "j", ctrlKey: true, cancelable: true })
    document.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(false)
  })

  it("disabled blocks the shortcut until it is enabled", async () => {
    const view = await renderComponent(
      buttonDef({ shortcut: "mod+k", disabled: { "@path": "/locked" } }, { locked: true })
    )
    ctrlK()
    expect(view.dispatched).toHaveLength(0)
    await view.push([dataModel("/locked", false)])
    await act(async () => {
      ctrlK()
    })
    await waitFor(() => expect(view.dispatched).toHaveLength(1))
  })

  it.each([
    [
      "a failing check",
      { "@checks": [{ condition: { "@call": "not", args: { value: true } }, message: "Not yet" }] },
    ],
    ["loading", { loading: true }],
  ] as const)("%s blocks the shortcut", async (_name, props) => {
    const view = await renderComponent(buttonDef({ shortcut: "mod+k", ...props }))
    ctrlK()
    expect(view.dispatched).toHaveLength(0)
  })

  it("does nothing while the button is hidden", async () => {
    const view = await renderComponent(
      buttonDef({ shortcut: "mod+k", visible: { "@path": "/show" } }, { show: false }, "hidden")
    )
    ctrlK()
    expect(view.dispatched).toHaveLength(0)
    await view.push([dataModel("/show", true)])
    await act(async () => {
      ctrlK()
    })
    await waitFor(() => expect(view.dispatched).toHaveLength(1))
  })

  it("an open modal above the button blocks it; a button inside the modal still runs", async () => {
    const view = await renderComponent(modalDef(true))
    await screen.findByRole("dialog")
    ctrlK()
    expect(view.dispatched).toHaveLength(0)
    await act(async () => {
      fireEvent.keyDown(document, { key: "j", ctrlKey: true })
    })
    await waitFor(() => expect(view.dispatched).toHaveLength(1))
    expect(view.dispatched[0]?.action?.name).toBe("inside")
  })

  it("its own open confirmation dialog blocks a second run; confirm then dispatches", async () => {
    const view = await renderComponent(confirmDef(BASIC_CONFIRMATION, { shortcut: "mod+k" }))
    await act(async () => {
      ctrlK()
    })
    const dialog = await screen.findByRole("alertdialog")
    expect(view.dispatched).toHaveLength(0)
    ctrlK()
    expect(screen.getAllByRole("alertdialog")).toHaveLength(1)
    await view.user.click(within(dialog).getByRole("button", { name: "Potvrdit" }))
    await waitFor(() => expect(view.dispatched).toHaveLength(1))
    expect(view.dispatched[0]?.action?.name).toBe("deleteOrder")
  })

  it("a plain-key shortcut ignores typing in an input", async () => {
    const view = await renderComponent(buttonDef({ shortcut: "/" }))
    const input = document.createElement("input")
    document.body.appendChild(input)
    fireEvent.keyDown(input, { key: "/" })
    expect(view.dispatched).toHaveLength(0)
    input.remove()
    await act(async () => {
      fireEvent.keyDown(document, { key: "/" })
    })
    await waitFor(() => expect(view.dispatched).toHaveLength(1))
  })

  it("shows the shortcut in aria-keyshortcuts and the tooltip", async () => {
    const view = await renderComponent(buttonDef({ shortcut: "mod+k", tooltip: "Search" }))
    expect(button()).toHaveAttribute("aria-keyshortcuts", "Control+K")
    await view.user.tab()
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Search (Ctrl+K)")
  })

  it("shows the shortcut alone as the tooltip without a tooltip prop", async () => {
    const view = await renderComponent(buttonDef({ shortcut: "mod+shift+k" }, undefined, "plain"))
    expect(button()).toHaveAttribute("aria-keyshortcuts", "Control+Shift+K")
    await view.user.tab()
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Ctrl+Shift+K")
  })

  it("warns once for an invalid shortcut and adds no attribute", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined)
    onTestFinished(() => warn.mockRestore())
    const view = await renderComponent(buttonDef({ shortcut: "hyper+k" }, undefined, "bad"))
    expect(button()).not.toHaveAttribute("aria-keyshortcuts")
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('invalid shortcut "hyper+k"'))
    fireEvent.keyDown(document, { key: "k", ctrlKey: true })
    expect(view.dispatched).toHaveLength(0)
  })

  it("has no axe violations with a shortcut", async () => {
    const view = await renderComponent(buttonDef({ shortcut: "mod+k", tooltip: "Search" }))
    expect(await axe(view.container)).toHaveNoViolations()
  })
})

// --- Menu "…" and disabledReason ------------------------------------------

const EDIT = { event: { name: "edit", context: { id: { "@path": "/order/id" } } } }
const ARCHIVE = { event: { name: "archive" } }
const REMOVE = { event: { name: "remove", context: { id: { "@path": "/order/id" } } } }

/** A "…" menu Button: Edit, Archive (disabled with a reason), Delete (danger, confirmation). */
function menuDef(props: Record<string, unknown> = {}) {
  return surface(
    [
      { id: "root", component: "Column", children: ["more"] },
      {
        id: "more",
        component: "Button",
        child: "moreIcon",
        action: SAVE,
        menu: [
          { label: "Edit", icon: "edit", action: EDIT },
          {
            label: "Archive",
            action: ARCHIVE,
            disabled: { "@path": "/archived" },
            disabledReason: "Already archived",
          },
          {
            label: "Delete",
            action: REMOVE,
            tone: "danger",
            confirmation: { title: "Delete order?", text: "Gone for good" },
          },
        ],
        ...props,
      },
      { id: "moreIcon", component: "Icon", name: "moreHoriz" },
    ],
    { order: { id: "A-1" }, archived: true }
  )
}

const menuItem = (name: string): HTMLElement =>
  screen.getByRole("menuitem", { name: new RegExp(name) })

describe("Button menu", () => {
  it("validates menu and disabledReason in the schema", () => {
    const validate = compileComponentSchema(schema)
    const base = { id: "b", component: "Button", child: "t", action: SAVE }
    expect(validate({ ...base, disabledReason: { "@path": "/why" } })).toBe(true)
    expect(validate({ ...base, menu: [{ label: "Edit", action: EDIT }] })).toBe(true)
    expect(
      validate({
        ...base,
        menu: [
          {
            label: { "@path": "/l" },
            icon: "delete",
            action: REMOVE,
            tone: "danger",
            confirmation: { title: "t", text: "x" },
            disabled: { "@path": "/d" },
            disabledReason: "why",
          },
        ],
      })
    ).toBe(true)
    expect(validate({ ...base, menu: [] })).toBe(false)
    expect(validate({ ...base, menu: [{ label: "Edit" }] })).toBe(false)
    expect(validate({ ...base, menu: [{ label: "Edit", action: EDIT, tone: "x" }] })).toBe(false)
    expect(validate({ ...base, menu: [{ label: "Edit", action: EDIT, extra: 1 }] })).toBe(false)
  })

  it.each([
    ["cs", "Další akce"],
    ["en", "More actions"],
  ] as const)("the trigger is named by the bundle in %s and has no child", async (locale, name) => {
    await renderComponent(menuDef(), { locale })
    const trigger = screen.getByRole("button", { name })
    expect(trigger).toHaveAttribute("aria-haspopup", "menu")
    expect(trigger).toHaveAttribute("data-menu")
    expect(trigger).toHaveAttribute("aria-expanded", "false")
    expect(trigger.querySelector("svg")).toHaveAttribute("aria-hidden", "true")
  })

  it("menuLabel draws its text and a chevron, names the trigger and opens the menu", async () => {
    const view = await renderComponent(menuDef({ menuLabel: "Print" }))
    const trigger = screen.getByRole("button", { name: "Print" })
    expect(trigger).toHaveTextContent("Print")
    expect(trigger).not.toHaveAttribute("data-size", "icon")
    expect(trigger.querySelector("svg")).toHaveAttribute("aria-hidden", "true")
    await view.user.click(trigger)
    expect(screen.getAllByRole("menuitem")).toHaveLength(3)
  })

  it("validates menuLabel in the schema", () => {
    const validate = compileComponentSchema(schema)
    const base = {
      id: "b",
      component: "Button",
      child: "t",
      action: SAVE,
      menu: [{ label: "Edit", action: EDIT }],
    }
    expect(validate({ ...base, menuLabel: "Print" })).toBe(true)
    expect(validate({ ...base, menuLabel: { "@path": "/l" } })).toBe(true)
    expect(validate({ ...base, menuLabel: 3 })).toBe(false)
  })

  it("accessibility.label names the trigger", async () => {
    await renderComponent(menuDef({ "@accessibility": { label: "Order actions" } }))
    expect(screen.getByRole("button", { name: "Order actions" })).toBeInTheDocument()
  })

  it("opens with a click and a plain item dispatches its action with the resolved context", async () => {
    const view = await renderComponent(menuDef())
    await view.user.click(screen.getByRole("button", { name: "Další akce" }))
    expect(screen.getByRole("menu")).toBeInTheDocument()
    expect(screen.getAllByRole("menuitem")).toHaveLength(3)
    await view.user.click(menuItem("Edit"))
    expect(screen.queryByRole("menu")).toBeNull()
    expect(view.dispatched).toHaveLength(1)
    const action = view.dispatched[0]?.action
    expect(action?.name).toBe("edit")
    expect(action?.sourceComponentId).toBe("more")
    expect(action?.context).toEqual({ id: "A-1" })
  })

  it.each([
    ["Enter", "{Enter}"],
    ["Space", " "],
  ])("opens with %s, arrows move, Escape closes and returns focus", async (_name, key) => {
    const view = await renderComponent(menuDef())
    const trigger = screen.getByRole("button", { name: "Další akce" })
    await view.user.tab()
    expect(trigger).toHaveFocus()
    await view.user.keyboard(key)
    expect(await screen.findByRole("menu")).toBeInTheDocument()
    expect(trigger).toHaveAttribute("aria-expanded", "true")
    await waitFor(() => expect(menuItem("Edit")).toHaveFocus())
    // Archive is disabled: the arrow skips it.
    await view.user.keyboard("{ArrowDown}")
    expect(menuItem("Delete")).toHaveFocus()
    await view.user.keyboard("{Escape}")
    expect(screen.queryByRole("menu")).toBeNull()
    await waitFor(() => expect(trigger).toHaveFocus())
    expect(view.dispatched).toHaveLength(0)
  })

  it("Escape closes the menu but not an enclosing overlay (RF10)", async () => {
    const view = await renderComponent(menuDef())
    await view.user.click(screen.getByRole("button", { name: "Další akce" }))
    const outer = vi.fn()
    document.addEventListener("keydown", outer)
    onTestFinished(() => document.removeEventListener("keydown", outer))
    await view.user.keyboard("{Escape}")
    expect(screen.queryByRole("menu")).toBeNull()
    const escapes = outer.mock.calls.filter(([e]) => (e as KeyboardEvent).key === "Escape")
    for (const [e] of escapes) expect((e as KeyboardEvent).defaultPrevented).toBe(true)
  })

  it("an item with a confirmation dispatches only after Confirm, with the selection context", async () => {
    const view = await renderComponent(menuDef())
    await view.user.click(screen.getByRole("button", { name: "Další akce" }))
    await view.user.click(menuItem("Delete"))
    const dialog = await screen.findByRole("alertdialog")
    expect(within(dialog).getByText("Delete order?")).toBeInTheDocument()
    expect(view.dispatched).toHaveLength(0)
    await view.push([dataModel("/order/id", "B-2")])
    await view.user.click(within(dialog).getByRole("button", { name: "Potvrdit" }))
    expect(screen.queryByRole("alertdialog")).toBeNull()
    expect(view.dispatched).toHaveLength(1)
    expect(view.dispatched[0]?.action.name).toBe("remove")
    expect(view.dispatched[0]?.action.context).toEqual({ id: "A-1" })
    expect(document.body.style.pointerEvents).not.toBe("none")
  })

  it("Cancel of an item confirmation dispatches nothing", async () => {
    const view = await renderComponent(menuDef())
    await view.user.click(screen.getByRole("button", { name: "Další akce" }))
    await view.user.click(menuItem("Delete"))
    await view.user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Zrušit" })
    )
    expect(screen.queryByRole("alertdialog")).toBeNull()
    expect(view.dispatched).toHaveLength(0)
  })

  it("a danger item is destructive; a disabled item shows its reason and cannot be chosen", async () => {
    const view = await renderComponent(menuDef())
    await view.user.click(screen.getByRole("button", { name: "Další akce" }))
    expect(menuItem("Delete")).toHaveAttribute("data-variant", "destructive")
    expect(menuItem("Edit")).toHaveAttribute("data-variant", "default")
    const archive = menuItem("Archive")
    expect(archive).toHaveAttribute("aria-disabled", "true")
    const reasonId = archive.getAttribute("aria-describedby")
    expect(reasonId).not.toBeNull()
    expect(document.getElementById(reasonId ?? "")).toHaveTextContent("Already archived")
    fireEvent.click(archive)
    expect(view.dispatched).toHaveLength(0)
  })

  it("a disabled trigger does not open", async () => {
    const view = await renderComponent(menuDef({ disabled: true }))
    const trigger = screen.getByRole("button", { name: "Další akce" })
    expect(trigger).toHaveAttribute("aria-disabled", "true")
    await view.user.click(trigger)
    await view.user.keyboard("{Enter}")
    expect(screen.queryByRole("menu")).toBeNull()
  })

  it.each(["cs", "en"] as const)("has no axe violations closed and open in %s", async (locale) => {
    const view = await renderComponent(menuDef(), { locale })
    expect(await axe(view.container)).toHaveNoViolations()
    await view.user.click(
      screen.getByRole("button", { name: locale === "cs" ? "Další akce" : "More actions" })
    )
    expect(screen.getByRole("menu")).toBeInTheDocument()
    // The menu is portaled to the body, outside any landmark of the test page (as in Table, TopBar).
    expect(await axe(document.body, { rules: { region: { enabled: false } } })).toHaveNoViolations()
  })
})

describe("Button disabledReason", () => {
  it("a disabled Button is reachable by focus and describes its reason", async () => {
    const view = await renderComponent(
      buttonDef({ disabled: true, disabledReason: { "@path": "/why" } }, { why: "Nothing to save" })
    )
    const el = button()
    const id = el.getAttribute("aria-describedby")
    expect(id).not.toBeNull()
    expect(document.getElementById(id ?? "")).toHaveTextContent("Nothing to save")
    expect(el).toHaveAccessibleDescription("Nothing to save")
    await view.user.tab()
    expect(el).toHaveFocus()
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Nothing to save")
  })

  it("hover shows the reason", async () => {
    const view = await renderComponent(buttonDef({ disabled: true, disabledReason: "Locked" }))
    await view.user.hover(button())
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Locked")
  })

  it("a failing check message wins over the reason", async () => {
    const view = await renderComponent(
      buttonDef({
        disabledReason: "Locked",
        "@checks": [
          { condition: { "@call": "not", args: { value: true } }, message: "Fill the name" },
        ],
      })
    )
    expect(button()).toHaveAccessibleDescription("Fill the name")
    expect(document.querySelector('[data-slot="button-disabled-reason"]')).toBeNull()
    await view.user.tab()
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Fill the name")
  })

  it("an enabled Button ignores the reason", async () => {
    const view = await renderComponent(buttonDef({ disabledReason: "Locked", tooltip: "Save it" }))
    expect(button()).not.toHaveAttribute("aria-describedby")
    await view.user.tab()
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Save it")
  })

  it.each(["cs", "en"] as const)("has no axe violations in %s", async (locale) => {
    const view = await renderComponent(buttonDef({ disabled: true, disabledReason: "Locked" }), {
      locale,
    })
    expect(await axe(view.container)).toHaveNoViolations()
  })
})
