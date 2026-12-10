import { fireEvent, screen, waitFor } from "@testing-library/react"
import { defineBindingMap } from "@tswebui/protocol/bindingMap"
import { BASIC_CATALOG_ID, TSWEBUI_CATALOG_ID } from "@tswebui/protocol/constants"
import type { Action, ChildList, JsonValue } from "@tswebui/protocol/types"
import type { CatalogJson } from "@tswebui/protocol/validate"
import {
  createRegistry,
  defineComponent,
  FormProvider,
  useFormApi,
  type WidgetProps,
} from "@tswebui/renderer/react"
import {
  expectNoRenderErrors,
  type RenderA2UIResult,
  renderA2UI,
} from "@tswebui/renderer/react/testing"
import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { getLanguage, type Language, setLocale } from "../runtime/locale"
import { OverlayLayer, OverlayProvider } from "../runtime/overlay"
import { Popover, PopoverAnchor, PopoverContent } from "../ui/popover"
import { FieldShell } from "./FieldShell"
import {
  type EnterBehavior,
  FORM_FOOTER_ATTR,
  FORM_ROLE_ATTR,
  FORM_ROOT_ATTR,
  FORM_SUBMIT_ON_ENTER_ATTR,
  findFormButton,
  findFormRoot,
  focusNextControl,
  isShown,
  useFieldKeys,
} from "./keys"
import { type FieldBaseProps, useField } from "./useField"

type TestFieldProps = FieldBaseProps & {
  value?: string | undefined
  enterAction?: Action | undefined
  escapeAction?: Action | undefined
  enterBehavior?: EnterBehavior | undefined
  multiline?: boolean | undefined
  consume?: boolean | undefined
  withPopover?: boolean | undefined
  skipTab?: boolean | undefined
  hidden?: boolean | undefined
}

function TestField({ def, props, api }: WidgetProps<TestFieldProps>): ReactNode {
  const f = useField<HTMLInputElement & HTMLTextAreaElement>({ api, def, props })
  const keys = useFieldKeys(f, api, {
    enterAction: props.enterAction,
    enterBehavior: props.enterBehavior,
    escapeAction: props.escapeAction,
    multiline: props.multiline,
    getValue: () => props.value ?? "",
    consumeEnter: props.consume === true ? () => true : undefined,
  })
  const control = {
    ref: f.elementRef,
    ...f.controlProps,
    value: props.value ?? "",
    readOnly: f.readOnly,
    disabled: f.disabled,
    tabIndex: props.skipTab === true ? -1 : undefined,
    onChange: (e: { target: { value: string } }) => {
      api.write("value", e.target.value)
      f.onEdit()
    },
    onBlur: f.onBlur,
    onKeyDown: keys.onKeyDown,
  }
  const element = props.multiline === true ? <textarea {...control} /> : <input {...control} />
  return (
    <div hidden={props.hidden === true}>
      <FieldShell field={f}>
        {props.withPopover === true ? (
          <Popover defaultOpen>
            <PopoverAnchor asChild>{element}</PopoverAnchor>
            <PopoverContent
              onOpenAutoFocus={(e) => e.preventDefault()}
              onFocusOutside={(e) => e.preventDefault()}
            >
              Popup
            </PopoverContent>
          </Popover>
        ) : (
          element
        )}
      </FieldShell>
    </div>
  )
}

type TestButtonProps = {
  label?: string | undefined
  formRole?: "submit" | "cancel" | undefined
  action?: Action | undefined
  disabled?: boolean | undefined
  hidden?: boolean | undefined
}

/** The C18 role-button contract: the click path owns the submit gate. */
function TestButton({ props, api }: WidgetProps<TestButtonProps>): ReactNode {
  const form = useFormApi()
  return (
    <button
      type="button"
      data-form-role={props.formRole}
      disabled={props.disabled === true}
      hidden={props.hidden === true}
      onClick={() => {
        if (form !== null && props.formRole === "submit") {
          const result = form.requestSubmit("submit")
          if (!result.ok) {
            form.focusFirstInvalid()
            return
          }
        } else if (form !== null && props.formRole === "cancel") {
          form.requestSubmit("cancel")
        }
        void api.dispatch(props.action)
      }}
    >
      {props.label}
    </button>
  )
}

type TestFormProps = {
  children?: ChildList
  footer?: ChildList
  readOnly?: boolean | undefined
  submitOnEnter?: boolean | undefined
}

function TestForm({ props, api }: WidgetProps<TestFormProps>): ReactNode {
  return (
    <FormProvider componentId={api.componentId} readOnly={props.readOnly}>
      <div
        {...{ [FORM_ROOT_ATTR]: api.componentId }}
        data-submit-on-enter={props.submitOnEnter === false ? "false" : undefined}
      >
        {api.renderChildren(props.children)}
        <div data-a2ui-form-footer="">{api.renderChildren(props.footer)}</div>
      </div>
    </FormProvider>
  )
}

function TestBox({ props, api }: WidgetProps<{ children?: ChildList }>): ReactNode {
  return <div>{api.renderChildren(props.children)}</div>
}

const permissive = (name: string) => ({
  type: "object",
  properties: { component: { const: name } },
  required: ["component"],
  additionalProperties: true,
})

const NAMES = ["TestField", "TestButton", "TestForm", "TestBox"] as const

const catalog: CatalogJson = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: TSWEBUI_CATALOG_ID,
  catalogId: TSWEBUI_CATALOG_ID,
  components: Object.fromEntries(NAMES.map((n) => [n, permissive(n)])),
  $defs: {
    anyComponent: { oneOf: NAMES.map((n) => ({ $ref: `#/components/${n}` })) },
    anyFunction: { $ref: `${BASIC_CATALOG_ID}#/$defs/anyFunction` },
  },
}

const bindingMap = defineBindingMap({
  TestField: [
    { path: "label", kind: "dynamic" },
    { path: "value", kind: "dynamic" },
    { path: "required", kind: "dynamic" },
    { path: "disabled", kind: "dynamic" },
    { path: "readOnly", kind: "dynamic" },
    { path: "checks", kind: "checks" },
    { path: "enterAction", kind: "action" },
    { path: "escapeAction", kind: "action" },
    { path: "enterBehavior", kind: "dynamic" },
    { path: "multiline", kind: "dynamic" },
    { path: "consume", kind: "dynamic" },
    { path: "withPopover", kind: "dynamic" },
    { path: "skipTab", kind: "dynamic" },
    { path: "hidden", kind: "dynamic" },
  ],
  TestButton: [
    { path: "label", kind: "dynamic" },
    { path: "formRole", kind: "dynamic" },
    { path: "action", kind: "action" },
    { path: "disabled", kind: "dynamic" },
    { path: "hidden", kind: "dynamic" },
  ],
  TestForm: [
    { path: "children", kind: "childList" },
    { path: "footer", kind: "childList" },
    { path: "readOnly", kind: "dynamic" },
    { path: "submitOnEnter", kind: "dynamic" },
  ],
  TestBox: [{ path: "children", kind: "childList" }],
})

const registry = createRegistry([
  defineComponent({ name: "TestField", impl: TestField }),
  defineComponent({ name: "TestButton", impl: TestButton }),
  defineComponent({ name: "TestForm", impl: TestForm }),
  defineComponent({ name: "TestBox", impl: TestBox }),
])

type Def = { id: string; component: string; [prop: string]: unknown }

const field = (id: string, extra: Record<string, unknown> = {}): Def => ({
  id,
  component: "TestField",
  label: id,
  value: { "@path": `/${id}` },
  ...extra,
})

const button = (id: string, formRole: string | undefined, extra: Record<string, unknown> = {}) => ({
  id,
  component: "TestButton",
  label: id,
  formRole,
  action: { event: { name: id } },
  ...extra,
})

const form = (children: string[], footer: string[], extra: Record<string, unknown> = {}): Def => ({
  id: "root",
  component: "TestForm",
  children,
  footer,
  ...extra,
})

const submitBtn = button("submit", "submit")
const cancelBtn = button("cancel", "cancel")

const modalEscape = vi.fn()

function Wrapper({ children }: { children?: ReactNode }): ReactNode {
  return (
    <OverlayProvider>
      <OverlayLayer kind="modal" onEscape={modalEscape}>
        {children}
      </OverlayLayer>
    </OverlayProvider>
  )
}

let harness: RenderA2UIResult | undefined

async function mount(components: Def[], data: Record<string, JsonValue> = {}) {
  harness = await renderA2UI(
    [
      { version: "1.0", createSurface: { surfaceId: "s1", catalogId: TSWEBUI_CATALOG_ID } },
      { version: "1.0", updateComponents: { surfaceId: "s1", components } },
      { version: "1.0", updateDataModel: { surfaceId: "s1", path: "/", value: data } },
    ],
    { registry, catalog, bindingMap, wrapper: Wrapper }
  )
  return harness
}

const box = (id: string): HTMLInputElement =>
  document.getElementById(`a2ui-s1-${id}`) as HTMLInputElement

const names = (): string[] => (harness?.dispatched ?? []).map((m) => m.action.name)

/** One macrotask so fire-and-forget dispatches reach the session. */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

let initialLanguage: Language

beforeEach(() => {
  initialLanguage = getLanguage()
  setLocale("en")
  modalEscape.mockReset()
  harness = undefined
})

afterEach(() => {
  if (harness) expectNoRenderErrors(harness)
  setLocale(initialLanguage)
})

describe("useFieldKeys Enter (K1)", () => {
  it("does not submit with invalid checks and submits once they pass (B11)", async () => {
    const { user } = await mount(
      [form(["a"], ["submit"]), field("a", { required: true }), submitBtn],
      { a: "" }
    )
    await user.click(box("a"))
    await user.keyboard("{Enter}")
    await settle()
    expect(names()).toEqual([])
    expect(document.activeElement).toBe(box("a"))
    expect(await screen.findByText("This field is required")).toBeInTheDocument()
    await user.type(box("a"), "Ada")
    await user.keyboard("{Enter}")
    await waitFor(() => expect(names()).toEqual(["submit"]))
  })

  it("prefers the footer submit button and skips disabled and hidden ones", async () => {
    const { user } = await mount(
      [
        form(["bodySubmit", "a"], ["off", "gone", "footerSubmit", "cancel"]),
        button("bodySubmit", "submit"),
        field("a"),
        button("off", "submit", { disabled: true }),
        button("gone", "submit", { hidden: true }),
        button("footerSubmit", "submit"),
        cancelBtn,
      ],
      { a: "Ada" }
    )
    await user.click(box("a"))
    await user.keyboard("{Enter}")
    await waitFor(() => expect(names()).toEqual(["footerSubmit"]))
  })

  it("falls back to no other button when no submit button is enabled", async () => {
    const { user } = await mount(
      [
        form(["a"], ["off", "cancel"]),
        field("a"),
        button("off", "submit", { disabled: true }),
        cancelBtn,
      ],
      { a: "Ada" }
    )
    await user.click(box("a"))
    expect(fireEvent.keyDown(box("a"), { key: "Enter" })).toBe(true)
    await settle()
    expect(names()).toEqual([])
  })

  it("fires enterAction with the value instead of submitting", async () => {
    const { user, dispatched } = await mount(
      [form(["a"], ["submit"]), field("a", { enterAction: { event: { name: "go" } } }), submitBtn],
      { a: "Ada" }
    )
    await user.click(box("a"))
    await user.keyboard("{Enter}")
    await waitFor(() => expect(names()).toEqual(["go"]))
    expect(dispatched[0]?.action.context).toMatchObject({ value: "Ada" })
  })

  it("next focuses the next operable control and skips disabled, tabIndex -1 and hidden", async () => {
    const { user } = await mount(
      [
        form(["a", "b", "c", "h", "d"], []),
        field("a", { enterBehavior: "next" }),
        field("b", { disabled: true }),
        field("c", { skipTab: true }),
        field("h", { hidden: true }),
        field("d", { enterBehavior: "next" }),
      ],
      { a: "", b: "", c: "", h: "", d: "" }
    )
    await user.click(box("a"))
    await user.keyboard("{Enter}")
    expect(document.activeElement).toBe(box("d"))
    await user.keyboard("{Enter}")
    expect(document.activeElement).toBe(box("d"))
    expect(names()).toEqual([])
  })

  it("none does nothing", async () => {
    const { user } = await mount(
      [form(["a"], ["submit"]), field("a", { enterBehavior: "none" }), submitBtn],
      { a: "Ada" }
    )
    await user.click(box("a"))
    expect(fireEvent.keyDown(box("a"), { key: "Enter" })).toBe(true)
    await settle()
    expect(names()).toEqual([])
    expect(document.activeElement).toBe(box("a"))
  })

  it("outside a Form only enterAction fires", async () => {
    const { user } = await mount(
      [
        { id: "root", component: "TestBox", children: ["a", "b", "submit"] },
        field("a"),
        field("b", { enterAction: { event: { name: "go" } } }),
        submitBtn,
      ],
      { a: "x", b: "y" }
    )
    await user.click(box("a"))
    await user.keyboard("{Enter}")
    await settle()
    expect(names()).toEqual([])
    await user.click(box("b"))
    await user.keyboard("{Enter}")
    await waitFor(() => expect(names()).toEqual(["go"]))
  })

  it("multiline: plain Enter is a newline, Ctrl/Cmd+Enter submits", async () => {
    await mount([form(["a"], ["submit"]), field("a", { multiline: true }), submitBtn], { a: "Ada" })
    expect(fireEvent.keyDown(box("a"), { key: "Enter" })).toBe(true)
    await settle()
    expect(names()).toEqual([])
    expect(fireEvent.keyDown(box("a"), { key: "Enter", ctrlKey: true })).toBe(false)
    expect(fireEvent.keyDown(box("a"), { key: "Enter", metaKey: true })).toBe(false)
    await waitFor(() => expect(names()).toEqual(["submit", "submit"]))
  })

  it("consumeEnter prevents the Enter and runs no behaviour", async () => {
    await mount([form(["a"], ["submit"]), field("a", { consume: true }), submitBtn], { a: "Ada" })
    expect(fireEvent.keyDown(box("a"), { key: "Enter" })).toBe(false)
    await settle()
    expect(names()).toEqual([])
  })

  it("ignores Enter during IME composition", async () => {
    await mount([form(["a"], ["submit"]), field("a"), submitBtn], { a: "Ada" })
    expect(fireEvent.keyDown(box("a"), { key: "Enter", isComposing: true })).toBe(true)
    await settle()
    expect(names()).toEqual([])
  })

  it("submitOnEnter false makes none the default; explicit submit still submits", async () => {
    await mount(
      [
        form(["a", "b"], ["submit"], { submitOnEnter: false }),
        field("a"),
        field("b", { enterBehavior: "submit" }),
        submitBtn,
      ],
      { a: "x", b: "y" }
    )
    expect(fireEvent.keyDown(box("a"), { key: "Enter" })).toBe(true)
    await settle()
    expect(names()).toEqual([])
    fireEvent.keyDown(box("b"), { key: "Enter" })
    await waitFor(() => expect(names()).toEqual(["submit"]))
  })
})

describe("useFieldKeys Escape (K2)", () => {
  it("closes an open popover first and changes nothing else", async () => {
    const { user, data } = await mount(
      [form(["a"], ["cancel"]), field("a", { withPopover: true }), cancelBtn],
      { a: "Ada" }
    )
    expect(screen.getByText("Popup")).toBeInTheDocument()
    box("a").focus()
    await user.keyboard("{Escape}")
    await waitFor(() => expect(screen.queryByText("Popup")).toBeNull())
    await settle()
    expect(names()).toEqual([])
    expect(modalEscape).not.toHaveBeenCalled()
    expect(box("a").value).toBe("Ada")
    expect(data("/a")).toBe("Ada")
    box("a").focus()
    await user.keyboard("{Escape}")
    await waitFor(() => expect(names()).toEqual(["cancel"]))
  })

  it("fires escapeAction with the value and never clears it (B10)", async () => {
    const { user, data, dispatched } = await mount(
      [
        form(["a"], ["cancel"]),
        field("a", { escapeAction: { event: { name: "esc" } } }),
        cancelBtn,
      ],
      { a: "Ada" }
    )
    await user.click(box("a"))
    await user.keyboard("{Escape}")
    await waitFor(() => expect(names()).toEqual(["esc"]))
    expect(dispatched[0]?.action.context).toMatchObject({ value: "Ada" })
    expect(box("a").value).toBe("Ada")
    expect(data("/a")).toBe("Ada")
    expect(modalEscape).not.toHaveBeenCalled()
  })

  it("triggers the Form cancel button and keeps the modal open", async () => {
    const { user, data } = await mount([form(["a"], ["cancel"]), field("a"), cancelBtn], {
      a: "Ada",
    })
    await user.click(box("a"))
    await user.keyboard("{Escape}")
    await waitFor(() => expect(names()).toEqual(["cancel"]))
    expect(modalEscape).not.toHaveBeenCalled()
    expect(data("/a")).toBe("Ada")
  })

  it("bubbles to the Escape stack when nothing handles it", async () => {
    const { user, data } = await mount([form(["a"], []), field("a")], { a: "Ada" })
    await user.click(box("a"))
    await user.keyboard("{Escape}")
    expect(modalEscape).toHaveBeenCalledTimes(1)
    expect(box("a").value).toBe("Ada")
    expect(data("/a")).toBe("Ada")
  })
})

describe("useFieldKeys in a readOnly Form (K3)", () => {
  it("runs no Enter or Escape behaviour and lets Escape bubble", async () => {
    const { user } = await mount(
      [
        form(["a", "b"], ["submit", "cancel"], { readOnly: true }),
        field("a", { enterAction: { event: { name: "go" } } }),
        field("b", { escapeAction: { event: { name: "esc" } } }),
        submitBtn,
        cancelBtn,
      ],
      { a: "x", b: "y" }
    )
    await user.click(box("a"))
    await user.keyboard("{Enter}")
    await user.click(box("b"))
    await user.keyboard("{Enter}")
    await user.keyboard("{Escape}")
    await settle()
    expect(names()).toEqual([])
    expect(modalEscape).toHaveBeenCalledTimes(1)
  })
})

describe("DOM helpers", () => {
  const build = (html: string): HTMLElement => {
    document.body.innerHTML = html
    return document.body
  }

  afterEach(() => {
    document.body.innerHTML = ""
  })

  it("findFormRoot matches the form id and skips nested containers", () => {
    build(
      `<div ${FORM_ROOT_ATTR}="outer" id="outer"><div ${FORM_ROOT_ATTR}="inner"><input id="i"></div></div>`
    )
    const input = document.getElementById("i") as HTMLElement
    expect(findFormRoot(input, "outer")?.id).toBe("outer")
    expect(findFormRoot(input, "missing")).toBeNull()
  })

  it("isShown detects hidden ancestors and display none", () => {
    build(
      `<div id="r"><div hidden><span id="a"></span></div><div style="display:none"><span id="b"></span></div><span id="c"></span></div>`
    )
    const root = document.getElementById("r") as HTMLElement
    expect(isShown(document.getElementById("a") as HTMLElement, root)).toBe(false)
    expect(isShown(document.getElementById("b") as HTMLElement, root)).toBe(false)
    expect(isShown(document.getElementById("c") as HTMLElement, root)).toBe(true)
  })

  it("findFormButton prefers the footer and ignores nested forms and aria-disabled", () => {
    build(
      `<div ${FORM_ROOT_ATTR}="f" id="f">
        <button id="body" ${FORM_ROLE_ATTR}="submit"></button>
        <div ${FORM_ROOT_ATTR}="n"><div ${FORM_FOOTER_ATTR}><button id="nested" ${FORM_ROLE_ATTR}="submit"></button></div></div>
        <div ${FORM_FOOTER_ATTR}>
          <button id="aria" aria-disabled="true" ${FORM_ROLE_ATTR}="submit"></button>
          <button id="foot" ${FORM_ROLE_ATTR}="submit"></button>
        </div>
      </div>`
    )
    const root = document.getElementById("f") as HTMLElement
    expect(findFormButton(root, "submit")?.id).toBe("foot")
    expect(findFormButton(root, "cancel")).toBeNull()
    expect(root.getAttribute(FORM_SUBMIT_ON_ENTER_ATTR)).toBeNull()
  })

  it("focusNextControl does not wrap around", () => {
    build(`<div id="r"><input id="x"><button id="y"></button></div>`)
    const root = document.getElementById("r") as HTMLElement
    const x = document.getElementById("x") as HTMLElement
    const y = document.getElementById("y") as HTMLElement
    expect(focusNextControl(root, x)).toBe(y)
    expect(document.activeElement).toBe(y)
    expect(focusNextControl(root, y)).toBeNull()
    expect(document.activeElement).toBe(y)
  })
})
