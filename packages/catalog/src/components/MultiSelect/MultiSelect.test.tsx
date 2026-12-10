/// <reference types="node" />
import { readFileSync } from "node:fs"
import { screen, within } from "@testing-library/react"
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
import { schema } from "@tswebui/schemas/components/MultiSelect/schema"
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
import MultiSelectDefinition from "./index"

// MultiSelect (C26). architecture.md §10.2 mapping: (1) schema and both examples below; (2) bound
// read of value, options, disabled and readOnly; (3) 2W write of the typed value array on every
// toggle, chip removal, custom values, a literal value writes nothing; (4) exact changeAction,
// enterAction and escapeAction payloads with `value`; (5) the implicit required check, the
// `length` check, Form submit gated by the checks; (6) keyboard (Enter, Space, Escape two-stage,
// Tab to chip remove buttons) and ARIA (role=combobox, aria-expanded, aria-controls,
// aria-required, aria-invalid, aria-readonly, aria-label); (7) vitest-axe closed and open;
// (8) cs and en placeholder, search, not-found, remove and required texts.

type Message = Record<string, unknown>

// JSON files are outside the tsconfig file list, so the examples are read with fs.
const loadExample = (name: string): Message[] =>
  JSON.parse(readFileSync(examplePath("MultiSelect", name), "utf8")) as Message[]

const full = loadExample("full")

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
const SURFACE = "multiselect"
const LABEL = "Tags"
const BOUND = { "@path": "/tags" }
const OPTIONS = [
  { label: "One", value: 1 },
  { label: "Two", value: 2 },
  { label: "Yes", value: true },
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

/** A MultiSelect root labelled "Tags" over OPTIONS, bound to /tags unless overridden. */
const field = (props: Record<string, unknown> = {}, data: Record<string, unknown> = { tags: [] }) =>
  surface(
    [
      {
        id: "root",
        component: "MultiSelect",
        label: LABEL,
        options: OPTIONS,
        value: BOUND,
        ...props,
      },
    ],
    data
  )

/** The trigger (by id: the cmdk search input is a combobox too, and while the modal popover is
 * open the rest of the page is aria-hidden). */
const control = (): HTMLElement => {
  const el = document.querySelector<HTMLElement>('[role="combobox"][aria-haspopup="listbox"]')
  if (el === null) throw new Error("trigger not found")
  return el
}
const popover = (): HTMLElement | null =>
  document.querySelector<HTMLElement>('[data-slot="popover-content"]')
const searchBox = (): HTMLInputElement =>
  within(popover() as HTMLElement).getByRole("combobox") as HTMLInputElement
/** The option item labelled `label` (its accessible name may include the description). */
const option = (label: string): HTMLElement =>
  screen.getByRole("option", { name: new RegExp(`^${label}`) })
const chips = (): string[] =>
  Array.from(control().querySelectorAll("[data-chip]")).map((c) => c.textContent ?? "")

async function openList(view: RenderA2UIResult): Promise<void> {
  await view.user.click(control())
  expect(popover()).not.toBeNull()
}

async function closeList(view: RenderA2UIResult): Promise<void> {
  await view.user.keyboard("{Escape}")
  expect(popover()).toBeNull()
}

// --- Test-local Form stub (RF4) ---------------------------------------------------------------

const FORM = "_MultiSelectTestForm"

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

const LENGTH_CHECK = {
  condition: { "@call": "length", args: { value: { "@path": "/form/tags" }, min: 2 } },
  message: "Pick two.",
}

/** A Form stub with a MultiSelect "Tags" and a submit Button "Send". */
function formDef(fieldProps: Record<string, unknown> = {}) {
  return surface(
    [
      { id: "root", component: FORM, child: "body" },
      { id: "body", component: "Column", children: ["tags", "send"] },
      {
        id: "tags",
        component: "MultiSelect",
        label: LABEL,
        options: OPTIONS,
        value: { "@path": "/form/tags" },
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
    { form: { tags: [] } }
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
  throw new Error("MultiSelect props not found in schema")
}

describe("MultiSelect schema and examples", () => {
  it("registers under the name MultiSelect", () => {
    expect(MultiSelectDefinition.name).toBe("MultiSelect")
  })

  it("the full example shows the bound typed values as chips", async () => {
    await renderComponent(full)
    expect(chips()).toEqual(["One", "Yes"])
  })

  it("matches the C26 props table", () => {
    const part = propsPart(schema)
    const props = part.properties ?? {}
    expect(part.required).toEqual(["component", "options"])
    expect(props.options).toBeDefined()
    expect(props.value?.$ref).toContain("DynamicValue")
    expect(props.value?.default).toEqual([])
    expect(props.placeholder?.$ref).toContain("DynamicString")
    expect(props.notFoundMessage?.$ref).toContain("DynamicString")
    expect(props.allowCustom?.type).toBe("boolean")
    expect(props.allowCustom?.default).toBe(false)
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
    const base = { id: "c", component: "MultiSelect", options: ["a", "b"] }
    expect(validate(base)).toBe(true)
    expect(validate({ id: "c", component: "MultiSelect" })).toBe(false)
    expect(validate({ ...base, allowCustom: "yes" })).toBe(false)
    expect(validate({ ...base, unknownProp: 1 })).toBe(false)
    expect(validate({ ...base, options: { "@path": "/opts" } })).toBe(true)
    expect(
      validate({
        ...base,
        label: LABEL,
        options: OPTIONS,
        value: BOUND,
        placeholder: "Pick",
        notFoundMessage: "None",
        allowCustom: true,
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

describe("MultiSelect binding and writes", () => {
  it("reads the bound value and follows external updates", async () => {
    const view = await renderComponent(field({}, { tags: [2] }))
    expect(chips()).toEqual(["Two"])
    await view.push([dataModel("/tags", [true, "text"])])
    expect(chips()).toEqual(["Yes", "Text"])
    await view.push([dataModel("/tags", [])])
    expect(chips()).toEqual([])
    expect(control()).toHaveTextContent("Vyberte...")
    expectNoRenderErrors(view)
  })

  it("adds and removes values; the list stays open and checkmarks follow", async () => {
    const view = await renderComponent(field())
    await openList(view)
    await view.user.click(option("One"))
    await view.user.click(option("Text"))
    expect(view.data("/tags")).toEqual([1, "text"])
    expect(popover()).not.toBeNull()
    expect(option("One")).toHaveAttribute("aria-checked", "true")
    expect(option("Two")).toHaveAttribute("aria-checked", "false")
    expect(chips()).toEqual(["One", "Text"])

    await view.user.click(option("One"))
    expect(view.data("/tags")).toEqual(["text"])
    expect(option("One")).toHaveAttribute("aria-checked", "false")
    expect(chips()).toEqual(["Text"])
  })

  it("removes a chip with the mouse without opening the list", async () => {
    const view = await renderComponent(field({}, { tags: [1, 2] }))
    await view.user.click(screen.getByRole("button", { name: "Odebrat One" }))
    expect(view.data("/tags")).toEqual([2])
    expect(popover()).toBeNull()
  })

  it("removes a chip with the keyboard (Enter and Space)", async () => {
    const view = await renderComponent(field({}, { tags: [1, 2, true] }))
    await view.user.tab()
    expect(control()).toHaveFocus()
    await view.user.tab()
    const removeOne = screen.getByRole("button", { name: "Odebrat One" })
    expect(removeOne).toHaveFocus()
    await view.user.keyboard("{Enter}")
    expect(view.data("/tags")).toEqual([2, true])
    expect(control()).toHaveFocus()
    expect(popover()).toBeNull()

    await view.user.tab()
    expect(screen.getByRole("button", { name: "Odebrat Two" })).toHaveFocus()
    await view.user.keyboard(" ")
    expect(view.data("/tags")).toEqual([true])
    expect(control()).toHaveFocus()
    expect(popover()).toBeNull()
  })

  it("keeps value types: numbers, booleans and strings round-trip strictly", async () => {
    const view = await renderComponent(field())
    await openList(view)
    await view.user.click(option("One"))
    await view.user.click(option("Yes"))
    await view.user.click(option("Text"))
    expect(view.data("/tags")).toStrictEqual([1, true, "text"])
  })

  it("matches values strictly: the string '1' is not the number 1", async () => {
    const view = await renderComponent(field({}, { tags: ["1"] }))
    expect(chips()).toEqual(["1"])
    await openList(view)
    expect(option("One")).toHaveAttribute("aria-checked", "false")
    await view.user.click(option("One"))
    expect(view.data("/tags")).toStrictEqual(["1", 1])
  })

  it("options with duplicate labels are selectable independently", async () => {
    const view = await renderComponent(
      field({
        options: [
          { label: "Same", value: 1 },
          { label: "Same", value: 2 },
        ],
      })
    )
    await openList(view)
    const [first, second] = screen.getAllByRole("option", { name: "Same" })
    await view.user.click(second as HTMLElement)
    expect(view.data("/tags")).toEqual([2])
    expect(first).toHaveAttribute("aria-checked", "false")
    expect(second).toHaveAttribute("aria-checked", "true")
    await view.user.click(first as HTMLElement)
    expect(view.data("/tags")).toEqual([2, 1])
  })

  it("search filters options case-insensitively by label", async () => {
    const view = await renderComponent(field())
    await openList(view)
    expect(searchBox()).toHaveFocus()
    await view.user.keyboard("TE")
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["TextA string value"])
  })

  it("Enter in the search toggles the highlighted option", async () => {
    const view = await renderComponent(field())
    await openList(view)
    await view.user.keyboard("two{Enter}")
    expect(view.data("/tags")).toEqual([2])
  })

  it("adds a custom value with allowCustom (click and Enter, no duplicates)", async () => {
    const view = await renderComponent(field({ allowCustom: true }, { tags: [1] }))
    await openList(view)
    await view.user.keyboard("  Purple ")
    const custom = screen.getByRole("option", { name: "+ Purple" })
    await view.user.click(custom)
    expect(view.data("/tags")).toEqual([1, "Purple"])
    expect(popover()).toBeNull()
    expect(chips()).toEqual(["One", "Purple"])

    await openList(view)
    expect(searchBox()).toHaveValue("")
    await view.user.keyboard("Purple")
    await view.user.click(screen.getByRole("option", { name: "+ Purple" }))
    expect(view.data("/tags")).toEqual([1, "Purple"])

    await openList(view)
    await view.user.keyboard("Teal{Enter}")
    expect(view.data("/tags")).toEqual([1, "Purple", "Teal"])
    expect(popover()).toBeNull()
  })

  it("without allowCustom an unmatched search shows the not-found text", async () => {
    const view = await renderComponent(field())
    await openList(view)
    await view.user.keyboard("Purple")
    expect(screen.queryByRole("option")).toBeNull()
    expect(screen.getByText("Nenalezeno.")).toBeInTheDocument()
  })

  it("notFoundMessage overrides the not-found text", async () => {
    const view = await renderComponent(field({ notFoundMessage: "No such tag." }))
    await openList(view)
    await view.user.keyboard("zzz")
    expect(screen.getByText("No such tag.")).toBeInTheDocument()
  })

  it("renders bound options from the data model", async () => {
    const view = await renderComponent(
      field(
        { options: { "@path": "/opts" } },
        {
          tags: [],
          opts: [
            { label: "Alpha", value: 10 },
            { label: "Beta", value: 20 },
          ],
        }
      )
    )
    await openList(view)
    await view.user.click(option("Beta"))
    expect(view.data("/tags")).toEqual([20])
  })

  it("a disabled option cannot be chosen", async () => {
    const view = await renderComponent(field({ changeAction: { event: { name: "changed" } } }))
    await openList(view)
    const retired = option("Retired")
    expect(retired).toHaveAttribute("aria-disabled", "true")
    await view.user.click(retired)
    expect(view.data("/tags")).toEqual([])
    expect(view.dispatched).toHaveLength(0)
  })

  it("a literal value changes locally and writes nothing", async () => {
    const view = await renderComponent(field({ value: [1] }, { other: 1 }))
    expect(chips()).toEqual(["One"])
    await openList(view)
    await view.user.click(option("Two"))
    expect(chips()).toEqual(["One", "Two"])
    expect(view.data("/")).toEqual({ other: 1 })
  })

  it("readOnly does not open, has no remove buttons or chevron, stays focusable", async () => {
    const view = await renderComponent(
      field({ readOnly: true, changeAction: { event: { name: "changed" } } }, { tags: [1] })
    )
    expect(control()).toHaveAttribute("aria-readonly", "true")
    expect(control()).toHaveAttribute("tabindex", "0")
    expect(screen.queryByRole("button")).toBeNull()
    expect(control().querySelector("svg")).toBeNull()
    await view.user.tab()
    expect(control()).toHaveFocus()
    await view.user.click(control())
    expect(popover()).toBeNull()
    for (const key of ["{Enter}", " "]) {
      await view.user.keyboard(key)
      expect(popover(), key).toBeNull()
    }
    expect(control()).toHaveAttribute("aria-expanded", "false")
    expect(view.data("/tags")).toEqual([1])
    expect(view.dispatched).toHaveLength(0)
  })

  it("bound readOnly applies at runtime", async () => {
    const view = await renderComponent(
      field({ readOnly: { "@path": "/ro" } }, { tags: [], ro: true })
    )
    expect(control()).toHaveAttribute("aria-readonly", "true")
    await view.push([dataModel("/ro", false)])
    expect(control()).not.toHaveAttribute("aria-readonly")
    await openList(view)
    await view.user.click(option("Two"))
    expect(view.data("/tags")).toEqual([2])
  })

  it("bound disabled is not focusable and does not open", async () => {
    const view = await renderComponent(
      field({ disabled: { "@path": "/off" } }, { tags: [1], off: true })
    )
    expect(control()).toHaveAttribute("aria-disabled", "true")
    expect(control()).toHaveAttribute("tabindex", "-1")
    expect(screen.queryByRole("button")).toBeNull()
    await view.user.tab()
    expect(control()).not.toHaveFocus()
    await view.push([dataModel("/off", false)])
    expect(control()).toHaveAttribute("tabindex", "0")
    expect(screen.getByRole("button", { name: "Odebrat One" })).toBeInTheDocument()
  })

  it("warns once for non-array options", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    onTestFinished(() => warn.mockRestore())
    const view = await renderComponent(field({ options: { "@path": "/opts" } }, { opts: "nope" }))
    await view.push([dataModel("/opts", "still")])
    expect(warn.mock.calls.filter((c) => String(c[0]).includes("not an array"))).toHaveLength(1)
  })
})

describe("MultiSelect actions", () => {
  const CHANGE = { event: { name: "tagsChanged", context: { field: "tags" } } }

  it("changeAction fires on every toggle with the whole typed array", async () => {
    const view = await renderComponent(field({ changeAction: CHANGE }))
    await openList(view)
    await view.user.click(option("One"))
    await view.user.click(option("Yes"))
    await view.user.click(option("One"))
    expect(view.dispatched).toHaveLength(3)
    const [first, second, third] = view.dispatched
    expect(first?.action.name).toBe("tagsChanged")
    expect(first?.action.sourceComponentId).toBe("root")
    expect(first?.action.context).toEqual({ field: "tags", value: [1] })
    expect(second?.action.context).toEqual({ field: "tags", value: [1, true] })
    expect(third?.action.context).toEqual({ field: "tags", value: [true] })
  })

  it("chip removal fires changeAction", async () => {
    const view = await renderComponent(field({ changeAction: CHANGE }, { tags: [1, 2] }))
    await view.user.click(screen.getByRole("button", { name: "Odebrat Two" }))
    expect(view.dispatched).toHaveLength(1)
    expect(view.dispatched[0]?.action.context).toEqual({ field: "tags", value: [1] })
  })

  it("enterAction dispatches with the value and does not open the list", async () => {
    const view = await renderComponent(
      field({ enterAction: { event: { name: "tagsEnter" } } }, { tags: [true] })
    )
    await view.user.tab()
    await view.user.keyboard("{Enter}")
    expect(popover()).toBeNull()
    expect(dispatchedNames(view)).toEqual(["tagsEnter"])
    expect(view.dispatched[0]?.action.context).toEqual({ value: [true] })
  })

  it("escapeAction on the closed trigger dispatches with the value", async () => {
    const view = await renderComponent(
      field({ escapeAction: { event: { name: "tagsEscape" } } }, { tags: [2] })
    )
    await view.user.tab()
    await view.user.keyboard("{Escape}")
    expect(dispatchedNames(view)).toEqual(["tagsEscape"])
    expect(view.dispatched[0]?.action.context).toEqual({ value: [2] })
    expect(view.data("/tags")).toEqual([2])
  })

  it("Escape is two-stage: the first clears the search, the second closes", async () => {
    const view = await renderComponent(
      field({ escapeAction: { event: { name: "tagsEscape" } } }, { tags: [] })
    )
    await openList(view)
    await view.user.keyboard("xy")
    expect(searchBox()).toHaveValue("xy")
    await view.user.keyboard("{Escape}")
    expect(searchBox()).toHaveValue("")
    expect(popover()).not.toBeNull()
    await view.user.keyboard("{Escape}")
    expect(popover()).toBeNull()
    expect(control()).toHaveFocus()
    expect(view.dispatched).toHaveLength(0)
  })
})

describe("MultiSelect keyboard and ARIA", () => {
  it("is a combobox reflecting the open state", async () => {
    const view = await renderComponent(field())
    expect(screen.getByRole("combobox")).toBe(control())
    expect(control()).toHaveAttribute("aria-expanded", "false")
    expect(control()).not.toHaveAttribute("aria-controls")
    expect(control()).toHaveAttribute("aria-haspopup", "listbox")
    await openList(view)
    expect(control()).toHaveAttribute("aria-expanded", "true")
    expect(popover()?.id).toBe("a2ui-multiselect-root-popover")
    expect(control()).toHaveAttribute("aria-controls", "a2ui-multiselect-root-popover")
  })

  it("Enter and Space toggle the list; the search input gets focus", async () => {
    const view = await renderComponent(field())
    await view.user.tab()
    expect(control()).toHaveFocus()
    await view.user.keyboard("{Enter}")
    expect(popover()).not.toBeNull()
    expect(searchBox()).toHaveFocus()
    await closeList(view)
    expect(control()).toHaveFocus()
    await view.user.keyboard(" ")
    expect(popover()).not.toBeNull()
    expect(searchBox()).toHaveFocus()
  })

  it("the label names the trigger", async () => {
    await renderComponent(field({ required: true }))
    expect(screen.getByRole("combobox", { name: /^Tags/ })).toBe(control())
    expect(control().id).toBe("a2ui-multiselect-root")
    expect(control()).toHaveAttribute("aria-required", "true")
  })

  it("hideLabel moves the label to aria-label", async () => {
    await renderComponent(field({ hideLabel: true }))
    expect(screen.queryByText(LABEL)).not.toBeInTheDocument()
    expect(control()).toHaveAttribute("aria-label", LABEL)
    expect(screen.getByRole("combobox", { name: LABEL })).toBe(control())
  })

  it("without a label the trigger is named by its shown text", async () => {
    const view = await renderComponent(field({ label: undefined }))
    expect(screen.getByRole("combobox", { name: "Vyberte..." })).toBe(control())
    expect(await axe(view.container)).toHaveNoViolations()
  })

  it.each([
    ["selected", { value: [1, true] }],
    ["unknown value", { value: [42] }],
    ["hideLabel", { hideLabel: true }],
  ])("%s has no axe violations", async (_name, props) => {
    const view = await renderComponent(field(props))
    expect(await axe(view.container)).toHaveNoViolations()
  })

  it("the open list has no axe violations", async () => {
    const view = await renderComponent(field({}, { tags: [1] }))
    await openList(view)
    expect(popover()).toHaveAttribute("aria-label", LABEL)
    expect(await axe(popover() as HTMLElement)).toHaveNoViolations()
  })
})

describe("MultiSelect checks", () => {
  it("the length check shows after closing and clears when satisfied", async () => {
    const view = await renderComponent(
      field({
        "@checks": [
          {
            condition: { "@call": "length", args: { value: BOUND, min: 2 } },
            message: "Pick two.",
          },
        ],
      })
    )
    await openList(view)
    await view.user.click(option("One"))
    expect(screen.queryByText("Pick two.")).toBeNull()
    await closeList(view)
    expect(screen.getByText("Pick two.")).toBeInTheDocument()
    expect(control()).toHaveAttribute("aria-invalid", "true")

    await openList(view)
    await view.user.click(option("Two"))
    expect(screen.queryByText("Pick two.")).toBeNull()
    expect(control()).not.toHaveAttribute("aria-invalid")
  })

  it.each([
    ["cs", "Toto pole je povinné"],
    ["en", "This field is required"],
  ] as const)(
    "required with an empty array shows its message after blur (%s)",
    async (locale, message) => {
      const view = await renderComponent(field({ required: true }), { locale })
      await view.user.tab()
      expect(screen.queryByText(message)).toBeNull()
      await view.user.tab()
      const shown = screen.getByText(message)
      expect(control()).toHaveAttribute("aria-invalid", "true")
      expect(control()).toHaveAttribute("aria-describedby", shown.id)
      expect(await axe(view.container)).toHaveNoViolations()
    }
  )

  it("in a Form, submit is blocked and the message appears", async () => {
    const view = await renderWithForm(formDef({ "@checks": [LENGTH_CHECK] }))
    await view.user.click(screen.getByRole("button", { name: "Send" }))
    expect(view.dispatched).toHaveLength(0)
    expect(screen.getByText("Pick two.")).toBeInTheDocument()
  })
})

describe("MultiSelect locale", () => {
  it.each([
    ["cs", "Vyberte...", "Odebrat One", "Hledat...", "Nenalezeno."],
    ["en", "Select...", "Remove One", "Search...", "Not found."],
  ] as const)("uses %s texts", async (locale, placeholder, remove, search, notFound) => {
    const view = await renderComponent(field(), { locale })
    expect(control()).toHaveTextContent(placeholder)
    await view.push([dataModel("/tags", [1])])
    expect(screen.getByRole("button", { name: remove })).toBeInTheDocument()
    await openList(view)
    expect(within(popover() as HTMLElement).getByRole("combobox", { name: search })).toBe(
      searchBox()
    )
    expect(searchBox()).toHaveAttribute("placeholder", search)
    await view.user.keyboard("zzz")
    expect(screen.getByText(notFound)).toBeInTheDocument()
  })

  it("a custom placeholder replaces the default", async () => {
    await renderComponent(field({ placeholder: "Pick tags" }))
    expect(control()).toHaveTextContent("Pick tags")
  })
})
