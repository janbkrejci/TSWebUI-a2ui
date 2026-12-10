import { render, screen, waitFor } from "@testing-library/react"
import { defineBindingMap } from "@tswebui/protocol/bindingMap"
import { BASIC_CATALOG_ID, TSWEBUI_CATALOG_ID } from "@tswebui/protocol/constants"
import type { ChildList, JsonValue } from "@tswebui/protocol/types"
import type { CatalogJson } from "@tswebui/protocol/validate"
import {
  createRegistry,
  defineComponent,
  FormProvider,
  useFormApi,
  type WidgetApi,
  type WidgetProps,
} from "@tswebui/renderer/react"
import {
  expectNoRenderErrors,
  type RenderA2UIResult,
  renderA2UI,
} from "@tswebui/renderer/react/testing"
import { type ReactNode, useEffect, useMemo } from "react"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { axe } from "vitest-axe"
import { getLanguage, type Language, setLocale } from "../runtime/locale"
import { FieldShell } from "./FieldShell"
import { fieldDomIds } from "./sanitizeId"
import { type FieldBaseProps, useField } from "./useField"

// Shared call log: dispatches of the field action and Form commit notifications, in call order.
const calls: string[] = []
const commits: { componentId: string; value: JsonValue }[] = []

type TestFieldProps = FieldBaseProps & { value?: string | undefined }

function TestField({ def, props, api }: WidgetProps<TestFieldProps>): ReactNode {
  // Wraps dispatch to record the synchronous call order against the Form commit listener.
  const tracked = useMemo<WidgetApi>(
    () => ({
      ...api,
      dispatch: (action, opts) => {
        calls.push("dispatch")
        return api.dispatch(action, opts)
      },
    }),
    [api]
  )
  const f = useField<HTMLInputElement>({ api: tracked, def, props })
  return (
    <FieldShell field={f}>
      <input
        ref={f.elementRef}
        {...f.controlProps}
        value={props.value ?? ""}
        readOnly={f.readOnly}
        disabled={f.disabled}
        onChange={(e) => {
          api.write("value", e.target.value)
          f.onEdit()
        }}
        onBlur={f.onBlur}
      />
      <button
        type="button"
        aria-label={`commit ${api.componentId}`}
        onClick={() => void f.commit(3)}
      >
        c
      </button>
    </FieldShell>
  )
}

function FormProbe(): ReactNode {
  const form = useFormApi()
  useEffect(
    () =>
      form?.subscribeCommit((event) => {
        calls.push("commit")
        commits.push({ componentId: event.componentId, value: event.value })
      }),
    [form]
  )
  return (
    <button type="button" onClick={() => form?.requestSubmit("submit")}>
      submit
    </button>
  )
}

type TestFormProps = {
  children?: ChildList
  errors?: JsonValue | undefined
  readOnly?: boolean | undefined
  disabled?: boolean | undefined
}

function TestForm({ props, api }: WidgetProps<TestFormProps>): ReactNode {
  return (
    <FormProvider
      componentId={api.componentId}
      errors={props.errors}
      readOnly={props.readOnly}
      disabled={props.disabled}
    >
      <FormProbe />
      {api.renderChildren(props.children)}
    </FormProvider>
  )
}

// Permissive component schemas: these tests exercise the hook and frame, not prop validation.
const permissive = (name: string) => ({
  type: "object",
  properties: { component: { const: name } },
  required: ["component"],
  additionalProperties: true,
})

const catalog: CatalogJson = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: TSWEBUI_CATALOG_ID,
  catalogId: TSWEBUI_CATALOG_ID,
  components: { TestField: permissive("TestField"), TestForm: permissive("TestForm") },
  $defs: {
    anyComponent: {
      oneOf: [{ $ref: "#/components/TestField" }, { $ref: "#/components/TestForm" }],
    },
    anyFunction: { $ref: `${BASIC_CATALOG_ID}#/$defs/anyFunction` },
  },
}

const bindingMap = defineBindingMap({
  TestField: [
    { path: "label", kind: "dynamic" },
    { path: "value", kind: "dynamic" },
    { path: "hint", kind: "dynamic" },
    { path: "error", kind: "dynamic" },
    { path: "disabled", kind: "dynamic" },
    { path: "readOnly", kind: "dynamic" },
    { path: "required", kind: "dynamic" },
    { path: "hideLabel", kind: "dynamic" },
    { path: "autofocus", kind: "dynamic" },
    { path: "checks", kind: "checks" },
    { path: "changeAction", kind: "action" },
  ],
  TestForm: [
    { path: "children", kind: "childList" },
    { path: "errors", kind: "dynamic" },
    { path: "readOnly", kind: "dynamic" },
    { path: "disabled", kind: "dynamic" },
  ],
})

const registry = createRegistry([
  defineComponent({ name: "TestField", impl: TestField }),
  defineComponent({ name: "TestForm", impl: TestForm }),
])

type Def = { id: string; component: string; [prop: string]: unknown }

const field = (extra: Record<string, unknown> = {}): Def => ({
  id: "name",
  component: "TestField",
  label: "Name",
  value: { "@path": "/name" },
  ...extra,
})

const form = (extra: Record<string, unknown> = {}): Def => ({
  id: "root",
  component: "TestForm",
  children: ["name"],
  ...extra,
})

const nameCheck = {
  condition: { "@call": "required", args: { value: { "@path": "/name" } } },
  message: "Name is needed",
}

let harness: RenderA2UIResult | undefined

async function mount(components: Def[], data: Record<string, JsonValue> = { name: "" }) {
  const list = components.some((c) => c.id === "root")
    ? components
    : components.map((c) => (c.id === "name" ? { ...c, id: "root" } : c))
  harness = await renderA2UI(
    [
      { version: "1.0", createSurface: { surfaceId: "s1", catalogId: TSWEBUI_CATALOG_ID } },
      { version: "1.0", updateComponents: { surfaceId: "s1", components: list } },
      { version: "1.0", updateDataModel: { surfaceId: "s1", path: "/", value: data } },
    ],
    { registry, catalog, bindingMap }
  )
  return harness
}

const input = (): HTMLInputElement => screen.getByRole("textbox") as HTMLInputElement

let initialLanguage: Language

beforeEach(() => {
  initialLanguage = getLanguage()
  setLocale("en")
  calls.length = 0
  commits.length = 0
  harness = undefined
})

afterEach(() => {
  if (harness) expectNoRenderErrors(harness)
  setLocale(initialLanguage)
})

describe("FieldShell and useField", () => {
  it("renders the label slot, the control and the message slot", async () => {
    const { container } = await mount([field()])
    const label = screen.getByText("Name")
    expect(label.parentElement).toHaveClass("min-h-6", "flex", "items-end")
    expect(input().id).toBe("a2ui-s1-root")
    expect(label).toHaveAttribute("for", "a2ui-s1-root")
    expect(label.id).toBe("a2ui-s1-root-label")
    expect(label).toHaveClass("pb-1")
    const slot = container.querySelector("[data-field]")?.lastElementChild
    // Dense (DD2): the empty message slot is 4px, a message brings its own 4px gap and grows the row.
    expect(slot).toHaveClass("min-h-1")
    expect(slot).not.toHaveClass("pt-1")
    expect(slot).toBeEmptyDOMElement()
  })

  it("puts the 4px gap above a shown message", async () => {
    await mount([field({ hint: "Your full name" })])
    expect(screen.getByText("Your full name")).toHaveClass("pt-1")
  })

  it("shows the hint when there is no error and describes the control with it", async () => {
    await mount([field({ hint: "Your full name" })])
    const hint = screen.getByText("Your full name")
    expect(hint).toHaveClass("text-muted-foreground")
    expect(input()).toHaveAttribute("aria-describedby", hint.id)
    expect(input()).not.toHaveAttribute("aria-invalid")
  })

  it("shows a failing check only after blur", async () => {
    const { user } = await mount([field({ "@checks": [nameCheck] })])
    expect(screen.queryByText("Name is needed")).toBeNull()
    expect(input()).not.toHaveAttribute("aria-describedby")
    await user.click(input())
    await user.tab()
    const message = await screen.findByText("Name is needed")
    expect(input()).toHaveAttribute("aria-invalid", "true")
    expect(input()).toHaveAttribute("aria-describedby", message.id)
    expect(screen.getByText("Name")).toHaveClass("text-destructive")
  })

  it("shows a failing check after a submit attempt without blur", async () => {
    const { user } = await mount([form(), field({ "@checks": [nameCheck] })])
    expect(screen.queryByText("Name is needed")).toBeNull()
    await user.click(screen.getByRole("button", { name: "submit" }))
    expect(await screen.findByText("Name is needed")).toBeInTheDocument()
  })

  it("prioritizes the check after blur over the server error over the hint", async () => {
    const { user } = await mount([
      field({ "@checks": [nameCheck], error: "Server says no", hint: "Hint" }),
    ])
    expect(screen.getByText("Server says no")).toBeInTheDocument()
    expect(screen.queryByText("Hint")).toBeNull()
    await user.click(input())
    await user.tab()
    expect(await screen.findByText("Name is needed")).toBeInTheDocument()
    expect(screen.queryByText("Server says no")).toBeNull()
  })

  it("prefers the server error over the hint", async () => {
    await mount([field({ error: "Server says no", hint: "Hint" })])
    expect(screen.getByText("Server says no")).toHaveClass("text-destructive")
    expect(screen.queryByText("Hint")).toBeNull()
  })

  it("shows the own server error at once and drops it after an edit (D29)", async () => {
    const { user } = await mount([field({ error: "Server says no", hint: "Hint" })])
    expect(screen.getByText("Server says no")).toBeInTheDocument()
    expect(input()).toHaveAttribute("aria-invalid", "true")
    await user.type(input(), "x")
    expect(screen.queryByText("Server says no")).toBeNull()
    expect(screen.getByText("Hint")).toBeInTheDocument()
    expect(input()).not.toHaveAttribute("aria-invalid")
  })

  it("shows the Form errors entry of the value path and drops it after an edit", async () => {
    const { user } = await mount([form({ errors: { "/name": "Taken" } }), field({ hint: "Hint" })])
    expect(screen.getByText("Taken")).toBeInTheDocument()
    await user.type(input(), "x")
    expect(screen.queryByText("Taken")).toBeNull()
    expect(screen.getByText("Hint")).toBeInTheDocument()
  })

  it("prefers the own error prop over the Form errors entry", async () => {
    await mount([form({ errors: { "/name": "Taken" } }), field({ error: "Own" })])
    expect(screen.getByText("Own")).toBeInTheDocument()
    expect(screen.queryByText("Taken")).toBeNull()
  })

  it("marks a required field and adds the implicit required check (en)", async () => {
    const { user } = await mount([field({ required: true })])
    const star = screen.getByText("*")
    expect(star).toHaveAttribute("aria-hidden", "true")
    expect(screen.getByText("(required)")).toHaveClass("sr-only")
    expect(input()).toHaveAttribute("aria-required", "true")
    await user.click(input())
    await user.tab()
    expect(await screen.findByText("This field is required")).toBeInTheDocument()
    await user.type(input(), "Jan")
    await waitFor(() => expect(screen.queryByText("This field is required")).toBeNull())
  })

  it("uses the Czech required texts after a locale switch", async () => {
    setLocale("cs")
    const { user } = await mount([field({ required: true })])
    expect(screen.getByText("(povinné)")).toHaveClass("sr-only")
    await user.click(input())
    await user.tab()
    expect(await screen.findByText("Toto pole je povinné")).toBeInTheDocument()
  })

  it("keeps the label slot with hideLabel and names the control through aria-label", async () => {
    const { container } = await mount([field({ hideLabel: true })])
    expect(container.querySelector("label")).toBeNull()
    expect(container.querySelector("div.min-h-6")).not.toBeNull()
    expect(screen.getByRole("textbox", { name: "Name" })).toBe(input())
    expect(screen.getByLabelText("Name")).toBe(input())
  })

  it("inherits readOnly from the Form, stays focusable and commits nothing (B12)", async () => {
    const { user, dispatched } = await mount([
      form({ readOnly: true }),
      field({ changeAction: { event: { name: "changed" } } }),
    ])
    expect(input()).toHaveAttribute("readonly")
    expect(input()).not.toHaveAttribute("tabindex")
    input().focus()
    expect(document.activeElement).toBe(input())
    await user.click(screen.getByRole("button", { name: "commit name" }))
    expect(calls).toEqual([])
    expect(dispatched).toHaveLength(0)
  })

  it("inherits disabled from the Form", async () => {
    await mount([form({ disabled: true }), field()])
    expect(input()).toBeDisabled()
  })

  it("commit(3) dispatches changeAction with the value, then notifies the Form (X5, RF4)", async () => {
    const { user, dispatched } = await mount([
      form(),
      field({ changeAction: { event: { name: "changed", context: { src: "x" } } } }),
    ])
    await user.click(screen.getByRole("button", { name: "commit name" }))
    await waitFor(() => expect(dispatched).toHaveLength(1))
    expect(dispatched[0]?.action.name).toBe("changed")
    expect(dispatched[0]?.action.context).toMatchObject({ value: 3, src: "x" })
    expect(commits).toEqual([{ componentId: "name", value: 3 }])
    expect(calls).toEqual(["dispatch", "commit"])
  })

  it("focuses the control on mount with autofocus", async () => {
    await mount([field({ autofocus: true })])
    expect(document.activeElement).toBe(input())
  })

  it("does not focus the control without autofocus", async () => {
    await mount([field()])
    expect(document.activeElement).not.toBe(input())
  })

  it("has no axe violations with a hint", async () => {
    const { container } = await mount([field({ hint: "Your full name" })])
    expect(await axe(container)).toHaveNoViolations()
  })

  it("has no axe violations when required and invalid after blur", async () => {
    const { container, user } = await mount([field({ required: true })])
    await user.click(input())
    await user.tab()
    await screen.findByText("This field is required")
    expect(await axe(container)).toHaveNoViolations()
  })

  it("has no axe violations with hideLabel", async () => {
    const { container } = await mount([field({ hideLabel: true })])
    expect(await axe(container)).toHaveNoViolations()
  })

  it("has no axe violations when readOnly", async () => {
    const { container } = await mount([field({ readOnly: true })])
    expect(await axe(container)).toHaveNoViolations()
  })

  it("has no axe violations when disabled", async () => {
    const { container } = await mount([field({ disabled: true })])
    expect(await axe(container)).toHaveNoViolations()
  })
})

describe("FieldShell message kinds", () => {
  const shell = (kind: "error" | "warning" | "info" | "hint") =>
    render(
      <FieldShell
        field={{
          ids: fieldDomIds("s1", "f", ""),
          label: "Name",
          hideLabel: false,
          required: false,
          invalid: kind === "error",
          message: { kind, text: `${kind} text` },
        }}
      >
        <input id="a2ui-s1-f" />
      </FieldShell>
    )

  it.each([
    ["error", "text-destructive"],
    ["warning", "text-warning"],
    ["info", "text-muted-foreground"],
    ["hint", "text-muted-foreground"],
  ] as const)("renders a %s message with %s", (kind, tone) => {
    const view = shell(kind)
    const message = screen.getByText(`${kind} text`)
    expect(message).toHaveClass(tone)
    expect(message.id).toBe(fieldDomIds("s1", "f", "").message)
    // Only an error marks the label; warning and info never make the field invalid.
    expect(screen.getByText("Name").classList.contains("text-destructive")).toBe(kind === "error")
    view.unmount()
  })
})
