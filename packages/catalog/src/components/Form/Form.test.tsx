/// <reference types="node" />
import { readFileSync } from "node:fs"
import { screen, waitFor, within } from "@testing-library/react"
import {
  createRegistry,
  defineComponent,
  RendererProvider,
  useFormApi,
} from "@tswebui/renderer/react"
import { expectNoRenderErrors, renderA2UI } from "@tswebui/renderer/react/testing"
import { schema } from "@tswebui/schemas/components/Form/schema"
import { compileComponentSchema } from "@tswebui/schemas/schema/testing"
import { type ReactNode, useEffect } from "react"
import { describe, expect, it, onTestFinished, vi } from "vitest"
import { axe } from "vitest-axe"
import { createCatalogClientState } from "../../functions/clientState"
import { createCatalogFunctionRegistry } from "../../functions/impl"
import { getLanguage, type Language, setLocale, toLocaleTag } from "../../runtime/locale"
import { OverlayProvider } from "../../runtime/overlay"
import { examplePath } from "../../testing/examplePath"
import { componentHarness, renderComponent } from "../../testing/renderComponent"
import FormDefinition from "./index"

// architecture.md §10.2 mapping: (1) examples and schema below; (2) bound read of activeTab,
// tab visible, child visible, readOnly, disabled and the `errors` map; (3) 2W write of activeTab
// on click, keyboard and the server-error tab switch, and the 2W `dirty`/`touched` outputs
// (written true once per false→true cycle, re-armed by a server false, §5.10); (4) the Form dispatches `changeAction`
// `{path, value}` after a field commit (after the field's own action) and `tabChangeAction`
// `{tab}` after a user tab switch only; the exact payloads of the submit, cancel and reset role
// Buttons with the `data` context (excludeFromSubmit removed) are asserted in the footer tests;
// (5) checks do not apply (Form is not Checkable), the schema rejects `checks`, and Enter submits
// only through the gate with passing checks; (6) keyboard K1–K3 (Enter submit, NumberField
// expression Enter, enterBehavior next, longText Ctrl+Enter, Escape popover then cancel, readOnly),
// autofocus on a tab click, reachability and ARIA of the tabs, `aria-invalid` and the sr-only
// text on an errored tab, the polite status region and the busy footer; (7) vitest-axe, also with
// an errored tab, after a failed submit and with keyboard fields; (8) the library strings `form.fieldNotFound`,
// `form.tabHasErrors`, `form.hasErrors` and `file.uploadPending` in cs and en.

type Message = {
  updateComponents?: { components: { component: string; [prop: string]: unknown }[] }
  [key: string]: unknown
}

// JSON files are outside the tsconfig file list, so the examples are read with fs.
const loadExample = (name: string): Message[] =>
  JSON.parse(readFileSync(examplePath("Form", name), "utf8")) as Message[]

const minimal = loadExample("minimal")
const full = loadExample("full")

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
const SURFACE = "form"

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

const field = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  component: "TextField",
  label: id.toUpperCase(),
  value: { "@path": `/form/${id}` },
  ...extra,
})

const button = (id: string) => [
  { id, component: "Button", child: `${id}Label`, action: { event: { name: id } } },
  { id: `${id}Label`, component: "Text", text: `Btn ${id}` },
]

/** A rows Form over TextFields a, b, c… for every item that has a child. */
function rowsForm(
  items: readonly Record<string, unknown>[],
  props: Record<string, unknown> = {},
  extra: readonly Record<string, unknown>[] = [],
  data: Record<string, unknown> = {}
) {
  return surface([{ id: "root", component: "Form", rows: [{ items }], ...props }, ...extra], {
    form: {},
    ...data,
  })
}

/** A tabs Form with tabs T0…Tn-1, each holding one TextField f0…fn-1. */
function tabsForm(
  props: Record<string, unknown>,
  n = 3,
  tabExtra: Record<number, Record<string, unknown>> = {},
  data: Record<string, unknown> = {}
) {
  const tabs = Array.from({ length: n }, (_, i) => ({
    title: `T${i}`,
    rows: [{ items: [{ child: `f${i}` }] }],
    ...tabExtra[i],
  }))
  const fields = Array.from({ length: n }, (_, i) => field(`f${i}`))
  return surface([{ id: "root", component: "Form", tabs, ...props }, ...fields], {
    form: {},
    ...data,
  })
}

const rowsOf = (c: HTMLElement) => [...c.querySelectorAll<HTMLElement>('[data-slot="form-row"]')]
const cellsOf = (row: HTMLElement) =>
  [...row.children].filter((e): e is HTMLElement => e.getAttribute("data-slot") === "form-cell")
const tabNamed = (c: HTMLElement, name: string) => within(c).getByRole("tab", { name })
const tabsOf = (c: HTMLElement) => within(c).queryAllByRole("tab")
const activeTitle = (c: HTMLElement) =>
  tabsOf(c).find((t) => t.getAttribute("data-state") === "active")?.textContent

function firstRow(c: HTMLElement): HTMLElement {
  const row = rowsOf(c)[0]
  if (row === undefined) throw new Error("no form row")
  return row
}

type PropJson = { description?: string; default?: unknown; minItems?: number }
type SchemaJson = {
  required?: string[]
  anyOf?: unknown[]
  properties?: Record<string, PropJson>
}

function propsPart(node: unknown): SchemaJson {
  const queue: unknown[] = [node]
  while (queue.length > 0) {
    const current = queue.shift()
    if (current === null || typeof current !== "object") continue
    const obj = current as SchemaJson & { allOf?: unknown[] }
    if (obj.properties?.rows !== undefined) return obj
    if (Array.isArray(obj.allOf)) queue.push(...obj.allOf)
  }
  throw new Error("Form props not found in schema")
}

const PROP_NAMES = [
  "rows",
  "tabs",
  "footer",
  "dataPath",
  "errors",
  "dirty",
  "touched",
  "readOnly",
  "disabled",
  "activeTab",
  "tabChangeAction",
  "changeAction",
  "dirtyAction",
  "submitOnEnter",
  "validationMode",
  "fill",
  "maxWidth",
  "stickyFooter",
  "highlightDirtyFooter",
  "footerDivider",
  "leaveGuard",
]

describe("Form definition and schema", () => {
  it("is a valid definition named after its folder", () => {
    expect(FormDefinition.name).toBe("Form")
    expect(typeof FormDefinition.impl).toBe("function")
  })

  it("matches the C35 props table", () => {
    const part = propsPart(JSON.parse(JSON.stringify(schema)))
    const props = part.properties ?? {}
    for (const name of PROP_NAMES) expect(props[name]?.description, name).toMatch(/\S/)
    expect(part.required ?? []).toEqual(["component"])
    expect(part.anyOf).toEqual([{ required: ["rows"] }, { required: ["tabs"] }])
    expect(props.tabs?.minItems).toBe(1)
    expect(props.footer?.default).toEqual([])
    expect(props.readOnly?.default).toBe(false)
    expect(props.disabled?.default).toBe(false)
    expect(props.activeTab?.default).toBe(0)
    expect(props.submitOnEnter?.default).toBe(true)
    expect(props.validationMode?.default).toBe("touched")
    expect(props.fill?.default).toBe(false)
  })

  it("the full example uses every prop", () => {
    const defs = [...minimal, ...full]
      .flatMap((m) => m.updateComponents?.components ?? [])
      .filter((d) => d.component === "Form")
    expect(defs.length).toBe(2)
    const root = defs[1] as Record<string, unknown>
    for (const name of PROP_NAMES) expect(root, name).toHaveProperty(name)
  })

  it("rejects a Form without rows and tabs, a bad align, unknown item keys and checks", () => {
    const validate = compileComponentSchema(schema)
    const ok = { id: "root", component: "Form", rows: [{ items: [{ child: "a" }] }] }
    expect(validate(ok)).toBe(true)
    expect(validate({ id: "root", component: "Form", tabs: [{ title: "A", rows: [] }] })).toBe(true)
    expect(validate({ id: "root", component: "Form" })).toBe(false)
    expect(validate({ id: "root", component: "Form", tabs: [] })).toBe(false)
    expect(validate({ ...ok, rows: [{ items: [{ child: "a", align: "left" }] }] })).toBe(false)
    expect(validate({ ...ok, rows: [{ items: [{ child: "a", bogus: 1 }] }] })).toBe(false)
    expect(validate({ ...ok, validationMode: "blur" })).toBe(false)
    expect(validate({ ...ok, "@checks": [] })).toBe(false)
    expect(validate({ ...ok, dirty: true })).toBe(false)
    expect(validate({ ...ok, touched: false })).toBe(false)
  })

  it("accepts maxWidth as a non-negative number or a non-empty CSS length", () => {
    const validate = compileComponentSchema(schema)
    const ok = { id: "root", component: "Form", rows: [{ items: [{ child: "a" }] }] }
    for (const maxWidth of [640, 0, "40rem"])
      expect(validate({ ...ok, maxWidth }), String(maxWidth)).toBe(true)
    for (const maxWidth of [-1, "", true])
      expect(validate({ ...ok, maxWidth }), String(maxWidth)).toBe(false)
  })

  it("binding map lists the child, dynamic and action paths", () => {
    const bindings = componentHarness().bindingMap.Form ?? []
    const kind = (path: string) => bindings.find((b) => b.path === path)?.kind
    expect(kind("rows.*.items.*.child")).toBe("childId")
    expect(kind("tabs.*.rows.*.items.*.child")).toBe("childId")
    expect(kind("footer.*.child")).toBe("childId")
    for (const path of [
      "tabs.*.title",
      "tabs.*.visible",
      "readOnly",
      "disabled",
      "activeTab",
      "errors",
      "dirty",
      "touched",
    ]) {
      expect(kind(path), path).toBe("dynamic")
    }
    expect(kind("tabChangeAction")).toBe("action")
    expect(kind("changeAction")).toBe("action")
    expect(kind("dirtyAction")).toBe("action")
  })
})

describe("Form grid rows", () => {
  it("builds grid-template-columns from the item widths", async () => {
    const view = await renderComponent(
      rowsForm([{ child: "a", width: "2fr" }, { child: "b" }, { child: "c", width: "200px" }], {}, [
        field("a"),
        field("b"),
        field("c"),
      ])
    )
    const row = firstRow(view.container)
    expect(row.style.gridTemplateColumns).toBe("2fr 1fr 200px")
    expect(row).toHaveClass("grid", "gap-4", "items-start")
    expect(cellsOf(row)).toHaveLength(3)
    expect(row.parentElement).toHaveClass("space-y-0")
    expect(row.parentElement?.parentElement).toHaveClass("overflow-y-auto", "px-1")
    expectNoRenderErrors(view)
  })

  it("copies arbitrary CSS tracks verbatim", async () => {
    const view = await renderComponent(
      rowsForm(
        [
          { child: "a", width: "200px" },
          { child: "b", width: "2fr" },
          { child: "c", width: "minmax(0,1fr)" },
          { child: "d", width: "auto" },
        ],
        {},
        [field("a"), field("b"), field("c"), field("d")]
      )
    )
    expect(firstRow(view.container).style.gridTemplateColumns).toBe("200px 2fr minmax(0,1fr) auto")
    expectNoRenderErrors(view)
  })

  it("removes a hidden child and recomputes the template", async () => {
    const view = await renderComponent(
      rowsForm(
        [
          { child: "a", width: "1fr" },
          { child: "b", width: "200px" },
          { child: "c", width: "2fr" },
        ],
        {},
        [field("a"), field("b", { visible: { "@path": "/showB" } }), field("c")],
        { showB: true }
      )
    )
    let row = firstRow(view.container)
    expect(row.style.gridTemplateColumns).toBe("1fr 200px 2fr")
    expect(cellsOf(row)).toHaveLength(3)
    await view.push([dataModel("/showB", false)])
    row = firstRow(view.container)
    expect(row.style.gridTemplateColumns).toBe("1fr 2fr")
    expect(cellsOf(row)).toHaveLength(2)
    expect(within(view.container).queryByLabelText("B")).toBeNull()
    await view.push([dataModel("/showB", true)])
    expect(firstRow(view.container).style.gridTemplateColumns).toBe("1fr 200px 2fr")
    expectNoRenderErrors(view)
  })

  it("does not render a row whose only child is hidden", async () => {
    const view = await renderComponent(
      rowsForm([{ child: "a" }], {}, [field("a", { visible: false })])
    )
    expect(rowsOf(view.container)).toHaveLength(0)
    expectNoRenderErrors(view)
  })

  it("renders an empty cell for an item without child", async () => {
    const view = await renderComponent(
      rowsForm([{ child: "a" }, { width: "auto" }], {}, [field("a")])
    )
    const row = firstRow(view.container)
    expect(row.style.gridTemplateColumns).toBe("1fr auto")
    const empty = cellsOf(row)[1]
    expect(empty).toHaveAttribute("data-empty")
    expect(empty?.childElementCount).toBe(0)
    expectNoRenderErrors(view)
  })

  it.each([
    ["en", "Field 'ghost' not found"],
    ["cs", "Pole 'ghost' nebylo nalezeno"],
  ] as const)("renders the missing-child text in %s", async (locale, text) => {
    const view = await renderComponent(
      rowsForm([{ child: "a" }, { child: "ghost" }], {}, [field("a")]),
      {
        locale,
      }
    )
    const cell = cellsOf(firstRow(view.container))[1]
    expect(cell).toHaveTextContent(text)
    expect(cell).toHaveClass("min-w-0", "text-destructive", "text-sm")
  })

  it("applies the align classes", async () => {
    const view = await renderComponent(
      rowsForm(
        [
          { child: "a", align: "start" },
          { child: "b", align: "center" },
          { child: "c", align: "end" },
          { child: "d" },
        ],
        {},
        [field("a"), field("b"), field("c"), field("d")]
      )
    )
    const cells = cellsOf(firstRow(view.container))
    const justify = ["justify-start", "justify-center", "justify-end"]
    justify.forEach((cls, i) => {
      const cell = cells[i]
      expect(cell).toHaveClass("min-w-0", "flex", "w-full", "items-start", cls)
      expect(cell?.firstElementChild).toHaveClass("w-fit")
    })
    const plain = cells[3]
    expect(plain).toHaveClass("min-w-0")
    expect(plain).not.toHaveClass("flex")
    expect(plain?.firstElementChild).toHaveClass("w-full")
    expectNoRenderErrors(view)
  })

  it("aligns a Button with a TextField through the label spacer", async () => {
    const view = await renderComponent(
      rowsForm([{ child: "a" }, { child: "go" }], {}, [field("a"), ...button("go")])
    )
    const [textCell, buttonCell] = cellsOf(firstRow(view.container))
    const buttonInner = buttonCell?.firstElementChild as HTMLElement
    const spacer = buttonInner.firstElementChild
    expect(spacer).toHaveAttribute("data-slot", "form-label-spacer")
    expect(spacer).toHaveAttribute("aria-hidden", "true")
    expect(spacer).toHaveClass("min-h-6")
    expect(spacer?.nextElementSibling?.tagName).toBe("BUTTON")
    expect(buttonInner.lastElementChild).toHaveAttribute("data-slot", "form-message-spacer")
    expect(buttonInner.lastElementChild).toHaveClass("min-h-1")
    // Buttons in a grid cell default to block width (C18).
    expect(within(buttonCell as HTMLElement).getByRole("button")).toHaveClass("w-full")

    const textInner = textCell?.firstElementChild as HTMLElement
    expect(textInner.querySelector('[data-slot="form-label-spacer"]')).toBeNull()
    // The TextField frame starts with its own min-h-6 label slot.
    const shell = textInner.firstElementChild as HTMLElement
    expect(shell.firstElementChild).toHaveClass("min-h-6")
    expectNoRenderErrors(view)
  })

  it("gives a Divider a spacer only when it shares the row", async () => {
    const view = await renderComponent(
      surface(
        [
          {
            id: "root",
            component: "Form",
            rows: [{ items: [{ child: "d1" }] }, { items: [{ child: "d2" }, { child: "a" }] }],
          },
          { id: "d1", component: "Divider" },
          { id: "d2", component: "Divider" },
          field("a"),
        ],
        { form: {} }
      )
    )
    const [alone, shared] = rowsOf(view.container)
    expect(alone?.querySelector('[data-slot="form-label-spacer"]')).toBeNull()
    expect(
      cellsOf(shared as HTMLElement)[0]?.querySelector('[data-slot="form-label-spacer"]')
    ).not.toBeNull()
    expectNoRenderErrors(view)
  })

  it("gives CheckBox no extra spacer", async () => {
    const view = await renderComponent(
      rowsForm([{ child: "cb" }], {}, [
        { id: "cb", component: "CheckBox", label: "Agree", value: { "@path": "/form/cb" } },
      ])
    )
    expect(view.container.querySelector('[data-slot="form-label-spacer"]')).toBeNull()
    expectNoRenderErrors(view)
  })
})

describe("Form tabs", () => {
  it("reads and writes activeTab and keeps hidden panels mounted", async () => {
    const view = await renderComponent(
      tabsForm({ activeTab: { "@path": "/ui/tab" } }, 2, {}, { ui: { tab: 1 } })
    )
    expect(activeTitle(view.container)).toBe("T1")
    const panels = [...view.container.querySelectorAll<HTMLElement>('[role="tabpanel"]')]
    expect(panels).toHaveLength(2)
    const inactive = panels[0] as HTMLElement
    expect(inactive).toHaveAttribute("hidden")
    expect(inactive).toHaveClass("data-[state=inactive]:hidden")
    expect(within(inactive).getByLabelText("F0")).toBeInTheDocument()

    await view.user.click(tabNamed(view.container, "T0"))
    expect(view.data("/ui/tab")).toBe(0)
    expect(activeTitle(view.container)).toBe("T0")
    await view.push([dataModel("/ui/tab", 1)])
    expect(activeTitle(view.container)).toBe("T1")
    expectNoRenderErrors(view)
  })

  it("shows tab 0 for an out-of-range activeTab without writing", async () => {
    const view = await renderComponent(
      tabsForm({ activeTab: { "@path": "/ui/tab" } }, 2, {}, { ui: { tab: 5 } })
    )
    expect(activeTitle(view.container)).toBe("T0")
    expect(view.data("/ui/tab")).toBe(5)
    expectNoRenderErrors(view)
  })

  it("hides a tab with visible false and falls back to the first visible tab", async () => {
    const view = await renderComponent(
      tabsForm(
        { activeTab: { "@path": "/ui/tab" } },
        3,
        { 0: { visible: false }, 2: { visible: { "@path": "/ui/show" } } },
        {
          ui: { tab: 0, show: true },
        }
      )
    )
    expect(tabsOf(view.container).map((t) => t.textContent)).toEqual(["T1", "T2"])
    expect(activeTitle(view.container)).toBe("T1")
    expect(view.data("/ui/tab")).toBe(0)
    expect(view.container.querySelectorAll('[role="tabpanel"]')).toHaveLength(2)
    await view.push([dataModel("/ui/show", false)])
    expect(tabsOf(view.container).map((t) => t.textContent)).toEqual(["T1"])
    expectNoRenderErrors(view)
  })

  it("switches locally with a literal activeTab and writes nothing", async () => {
    const view = await renderComponent(tabsForm({ activeTab: 1 }, 2))
    expect(activeTitle(view.container)).toBe("T1")
    const before = view.data("/")
    await view.user.click(tabNamed(view.container, "T0"))
    expect(activeTitle(view.container)).toBe("T0")
    expect(view.data("/")).toEqual(before)
    expectNoRenderErrors(view)
  })

  it("is one tab stop with arrow-key navigation (B51)", async () => {
    const view = await renderComponent(
      tabsForm({ activeTab: { "@path": "/ui/tab" } }, 3, {}, { ui: { tab: 0 } })
    )
    const list = within(view.container).getByRole("tablist")
    expect(list).toBeInTheDocument()
    for (const tab of tabsOf(view.container)) {
      const controls = tab.getAttribute("aria-controls")
      expect(controls).toBeTruthy()
      expect(document.getElementById(controls as string)).not.toBeNull()
    }
    await view.user.tab()
    expect(tabNamed(view.container, "T0")).toHaveFocus()
    await view.user.keyboard("{ArrowRight}")
    expect(tabNamed(view.container, "T1")).toHaveFocus()
    expect(view.data("/ui/tab")).toBe(1)
    expect(activeTitle(view.container)).toBe("T1")
    await view.user.tab()
    expect(list.contains(document.activeElement)).toBe(false)
    expectNoRenderErrors(view)
  })
})

describe("Form readOnly and disabled", () => {
  it("makes every input read-only", async () => {
    const view = await renderComponent(
      rowsForm([{ child: "name" }], { readOnly: true }, [field("name")], { form: { name: "x" } })
    )
    const input = within(view.container).getByLabelText("NAME")
    expect(input).toHaveAttribute("readonly")
    await view.user.type(input, "abc")
    expect(view.data("/form/name")).toBe("x")
    expectNoRenderErrors(view)
  })

  it("disables inputs from a bound flag, also in inactive tabs", async () => {
    const view = await renderComponent(
      tabsForm({ disabled: { "@path": "/locked" } }, 2, {}, { locked: true })
    )
    expect(within(view.container).getByLabelText("F0")).toBeDisabled()
    expect(within(view.container).getByLabelText("F1")).toBeDisabled()
    await view.push([dataModel("/locked", false)])
    expect(within(view.container).getByLabelText("F0")).toBeEnabled()
    expect(within(view.container).getByLabelText("F1")).toBeEnabled()
    expectNoRenderErrors(view)
  })
})

describe("Form root", () => {
  it("fills the parent height with fill", async () => {
    const view = await renderComponent(rowsForm([{ child: "a" }], { fill: true }, [field("a")]))
    const root = view.container.querySelector<HTMLElement>('[data-slot="form"]')
    expect(root).toHaveClass("flex", "h-full", "min-h-0", "flex-col")
    expect(root).toHaveAttribute("data-fill")
    expect(root?.firstElementChild).toHaveClass("min-h-0", "flex-1", "overflow-y-auto", "px-1")
    expectNoRenderErrors(view)
  })

  it("does not fill without fill", async () => {
    const view = await renderComponent(rowsForm([{ child: "a" }], {}, [field("a")]))
    const root = view.container.querySelector<HTMLElement>('[data-slot="form"]')
    expect(root).not.toHaveClass("h-full")
    expect(root).not.toHaveAttribute("data-fill")
    expect(root).not.toHaveAttribute("role")
  })

  it("caps its width with maxWidth: a number is px, a string verbatim", async () => {
    const px = await renderComponent(rowsForm([{ child: "a" }], { maxWidth: 960 }, [field("a")]))
    expect(px.container.querySelector<HTMLElement>('[data-slot="form"]')?.style.maxWidth).toBe(
      "960px"
    )
    expectNoRenderErrors(px)
    px.unmount()
    const rem = await renderComponent(
      rowsForm([{ child: "a" }], { maxWidth: "40rem" }, [field("a")])
    )
    expect(rem.container.querySelector<HTMLElement>('[data-slot="form"]')?.style.maxWidth).toBe(
      "40rem"
    )
    rem.unmount()
    const none = await renderComponent(rowsForm([{ child: "a" }], {}, [field("a")]))
    expect(none.container.querySelector<HTMLElement>('[data-slot="form"]')?.style.maxWidth).toBe("")
  })

  it("keeps fill and the width cap together", async () => {
    const view = await renderComponent(
      rowsForm([{ child: "a" }], { fill: true, maxWidth: 640 }, [field("a")])
    )
    const root = view.container.querySelector<HTMLElement>('[data-slot="form"]')
    expect(root).toHaveAttribute("data-fill")
    expect(root?.style.maxWidth).toBe("640px")
  })

  it("is a labelled group with accessibility.label", async () => {
    const view = await renderComponent(
      rowsForm([{ child: "a" }], { "@accessibility": { label: "Customer" } }, [field("a")])
    )
    expect(within(view.container).getByRole("group", { name: "Customer" })).toBeInTheDocument()
    expectNoRenderErrors(view)
  })

  it("has no axe violations in rows and tabs mode", async () => {
    const rows = await renderComponent(
      rowsForm([{ child: "a" }, { child: "go" }], {}, [field("a"), ...button("go")])
    )
    expect(await axe(rows.container)).toHaveNoViolations()
    rows.unmount()
    const tabs = await renderComponent(tabsForm({}, 2))
    expect(await axe(tabs.container)).toHaveNoViolations()
  })
})

const EN_HINT = "This tab contains validation errors"
const CS_HINT = "Tato záložka obsahuje chyby validace"
const dot = (tab: HTMLElement | undefined) =>
  tab?.querySelector('[data-slot="form-tab-error-dot"]') ?? null
const tabAt = (c: HTMLElement, i: number): HTMLElement => {
  const tab = tabsOf(c)[i]
  if (tab === undefined) throw new Error(`no tab ${i}`)
  return tab
}
const panelAt = (c: HTMLElement, i: number): HTMLElement => {
  const panel = c.querySelectorAll<HTMLElement>('[role="tabpanel"]')[i]
  if (panel === undefined) throw new Error(`no panel ${i}`)
  return panel
}
const submitButton = (extra: Record<string, unknown> = {}) => [
  {
    id: "submit",
    component: "Button",
    formRole: "submit",
    child: "submitLabel",
    action: { event: { name: "save" } },
    ...extra,
  },
  { id: "submitLabel", component: "Text", text: "Save" },
]

/** A tabs Form with fields f0…fn-1 (f0 required) and a submit Button in the T0 rows. */
function submitTabsForm(props: Record<string, unknown>, n = 3, data: Record<string, unknown> = {}) {
  const tabs = Array.from({ length: n }, (_, i) => ({
    title: `T${i}`,
    rows:
      i === 0
        ? [{ items: [{ child: "f0" }] }, { items: [{ child: "submit" }] }]
        : [{ items: [{ child: `f${i}` }] }],
  }))
  const fields = Array.from({ length: n }, (_, i) =>
    field(`f${i}`, i === 0 && props.requireF0 === true ? { required: true } : {})
  )
  const { requireF0: _ignored, ...formProps } = props
  return surface(
    [{ id: "root", component: "Form", tabs, ...formProps }, ...fields, ...submitButton()],
    { form: {}, ...data }
  )
}

describe("Form validation display and server errors", () => {
  it("shows the client error dot only after blur in touched mode", async () => {
    const required = await renderComponent(
      surface(
        [
          {
            id: "root",
            component: "Form",
            tabs: [
              { title: "T0", rows: [{ items: [{ child: "f0" }] }] },
              { title: "T1", rows: [{ items: [{ child: "f1" }] }] },
            ],
          },
          field("f0", { required: true }),
          field("f1"),
        ],
        { form: {} }
      ),
      { locale: "en" }
    )
    const c = required.container
    const t0 = tabAt(c, 0)
    expect(dot(t0)).toBeNull()
    expect(t0).not.toHaveAttribute("aria-invalid")
    expect(within(c).queryByText("This field is required")).toBeNull()

    await required.user.click(within(c).getByLabelText(/^F0/))
    await required.user.tab()
    expect(dot(tabAt(c, 0))).not.toBeNull()
    expect(tabAt(c, 0)).toHaveAttribute("aria-invalid", "true")
    expect(tabAt(c, 0)).toHaveAttribute("title", EN_HINT)
    expect(within(c).getByText("This field is required")).toBeInTheDocument()
    expect(within(c).getByLabelText(/^F0/)).toHaveAttribute("aria-invalid", "true")

    await required.user.type(within(c).getByLabelText(/^F0/), "x")
    expect(dot(tabAt(c, 0))).toBeNull()
    expect(tabAt(c, 0)).not.toHaveAttribute("aria-invalid")
    expectNoRenderErrors(required)
  })

  it("shows the client error dot only after submit in submit mode", async () => {
    const view = await renderComponent(
      submitTabsForm({ validationMode: "submit", requireF0: true }, 2)
    )
    const c = view.container
    await view.user.click(within(c).getByLabelText(/^F0/))
    await view.user.tab()
    expect(dot(tabAt(c, 0))).toBeNull()
    expect(tabAt(c, 0)).not.toHaveAttribute("aria-invalid")

    await view.user.click(within(c).getByRole("button", { name: "Save" }))
    expect(view.dispatched).toHaveLength(0)
    expect(dot(tabAt(c, 0))).not.toBeNull()
    expect(tabAt(c, 0)).toHaveAttribute("aria-invalid", "true")
    expectNoRenderErrors(view)
  })

  it("shows a server error at once, hides it after an edit and shows it again on change", async () => {
    const view = await renderComponent(tabsForm({ errors: { "@path": "/form_errors" } }, 2))
    const c = view.container
    expect(dot(tabAt(c, 1))).toBeNull()

    await view.push([dataModel("/form_errors", { "/form/f1": "Taken" })])
    expect(activeTitle(c)).toBe("T0")
    expect(dot(tabAt(c, 1))).not.toBeNull()
    expect(tabAt(c, 1)).toHaveAttribute("aria-invalid", "true")
    expect(dot(tabAt(c, 0))).toBeNull()
    expect(within(panelAt(c, 1)).getByText("Taken")).toBeInTheDocument()
    expect(within(panelAt(c, 1)).getByLabelText("F1")).toHaveAttribute("aria-invalid", "true")

    await view.user.click(tabAt(c, 1))
    await view.user.type(within(c).getByLabelText("F1"), "a")
    expect(within(c).queryByText("Taken")).toBeNull()
    expect(dot(tabAt(c, 1))).toBeNull()
    expect(tabAt(c, 1)).not.toHaveAttribute("aria-invalid")

    // D29: the same content keeps the error stale.
    await view.push([dataModel("/form_errors", { "/form/f1": "Taken" })])
    expect(within(c).queryByText("Taken")).toBeNull()
    expect(dot(tabAt(c, 1))).toBeNull()

    await view.push([dataModel("/form_errors", { "/form/f1": "Taken again" })])
    expect(within(c).getByText("Taken again")).toBeInTheDocument()
    expect(dot(tabAt(c, 1))).not.toBeNull()
    expect(tabAt(c, 1)).toHaveAttribute("aria-invalid", "true")
    expectNoRenderErrors(view)
  })

  it("shows a server error under a field of a rows Form", async () => {
    const view = await renderComponent(
      rowsForm([{ child: "a" }], { errors: { "@path": "/form_errors" } }, [field("a")], {
        form_errors: { "/form/a": "Wrong" },
      })
    )
    expect(within(view.container).getByText("Wrong")).toBeInTheDocument()
    expect(within(view.container).getByLabelText("A")).toHaveAttribute("aria-invalid", "true")
    expectNoRenderErrors(view)
  })

  it("shows the tab of and focuses the first server error after the submit response", async () => {
    const view = await renderComponent(
      submitTabsForm(
        {
          dataPath: "/form",
          errors: { "@path": "/form_errors" },
          activeTab: { "@path": "/ui/tab" },
        },
        3,
        { form: { f0: "x" }, ui: { tab: 0 } }
      ),
      {
        handler: async (message) =>
          "action" in message ? [dataModel("/form_errors", { "/form/f2": "Bad" })] : [],
      }
    )
    const c = view.container
    expect(activeTitle(c)).toBe("T0")
    await view.user.click(within(c).getByRole("button", { name: "Save" }))
    expect(view.dispatched).toHaveLength(1)
    expect(view.dispatched[0]?.action.name).toBe("save")
    expect(view.dispatched[0]?.action.context).toEqual({ data: { f0: "x" } })

    await waitFor(() => expect(activeTitle(c)).toMatch(/^T2/))
    expect(view.data("/ui/tab")).toBe(2)
    expect(dot(tabAt(c, 2))).not.toBeNull()
    await waitFor(() => expect(document.activeElement).toBe(within(c).getByLabelText("F2")))
    expectNoRenderErrors(view)
  })

  it("follows the same error text from one field's `error` to another's", async () => {
    let submits = 0
    const view = await renderComponent(
      surface(
        [
          {
            id: "root",
            component: "Form",
            tabs: [0, 1].map((i) => ({ title: `T${i}`, rows: [{ items: [{ child: `f${i}` }] }] })),
            footer: [{ child: "save" }],
          },
          field("f0", { error: { "@path": "/err/f0" } }),
          field("f1", { error: { "@path": "/err/f1" } }),
          { ...button("save")[0], formRole: "submit" },
          button("save")[1] as Record<string, unknown>,
        ],
        { form: {}, err: { f0: "", f1: "" } }
      ),
      {
        handler: async (message) => {
          if (!("action" in message)) return []
          submits += 1
          return [
            dataModel("/err", submits === 1 ? { f0: "Taken", f1: "" } : { f0: "", f1: "Taken" }),
          ]
        },
      }
    )
    const c = view.container
    const save = within(c).getByRole("button", { name: "Btn save" })
    await view.user.click(save)
    await waitFor(() => expect(document.activeElement).toBe(within(c).getByLabelText("F0")))

    await view.user.click(save)
    expect(submits).toBe(2)
    await waitFor(() => expect(activeTitle(c)).toMatch(/^T1/))
    await waitFor(() => expect(document.activeElement).toBe(within(c).getByLabelText("F1")))
    expectNoRenderErrors(view)
  })

  it("does not switch tabs for server errors without a submit attempt", async () => {
    const view = await renderComponent(
      tabsForm(
        { errors: { "@path": "/form_errors" }, activeTab: { "@path": "/ui/tab" } },
        3,
        {},
        {
          ui: { tab: 0 },
        }
      )
    )
    const focused = document.activeElement
    await view.push([dataModel("/form_errors", { "/form/f2": "Bad" })])
    expect(document.activeElement).toBe(focused)
    expect(activeTitle(view.container)).toBe("T0")
    expect(view.data("/ui/tab")).toBe(0)
    expect(dot(tabAt(view.container, 2))).not.toBeNull()
    expectNoRenderErrors(view)
  })

  it("ignores and logs an errors key that matches no field", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    try {
      const view = await renderComponent(tabsForm({ errors: { "@path": "/form_errors" } }, 2))
      await view.push([dataModel("/form_errors", { "/form/nope": "x", "/form/f0": "y" })])
      expect(within(view.container).getByText("y")).toBeInTheDocument()
      expect(within(view.container).queryByText("x")).toBeNull()
      const calls = () => warn.mock.calls.filter((args) => String(args[0]).includes("/form/nope"))
      expect(calls()).toHaveLength(1)
      await view.push([dataModel("/form_errors", { "/form/nope": "x", "/form/f0": "y" })])
      await view.push([dataModel("/ui/other", 1)])
      expect(calls()).toHaveLength(1)
      expectNoRenderErrors(view)
    } finally {
      warn.mockRestore()
    }
  })

  it.each([
    ["en", EN_HINT],
    ["cs", CS_HINT],
  ] as const)("labels an errored tab in %s", async (locale, hint) => {
    const view = await renderComponent(
      tabsForm(
        { errors: { "@path": "/form_errors" } },
        2,
        {},
        { form_errors: { "/form/f1": "E" } }
      ),
      { locale }
    )
    const t1 = tabAt(view.container, 1)
    expect(t1).toHaveAttribute("title", hint)
    expect(t1.querySelector(".sr-only")).toHaveTextContent(hint)
    const name = within(view.container).getByRole("tab", { name: /^T1/ })
    expect(name).toBe(t1)
    expect(t1.textContent).toBe(`T1${hint}`)
    expectNoRenderErrors(view)
  })

  it("has no axe violations with an errored tab", async () => {
    const view = await renderComponent(
      tabsForm({ errors: { "@path": "/form_errors" } }, 2, {}, { form_errors: { "/form/f1": "E" } })
    )
    expect(dot(tabAt(view.container, 1))).not.toBeNull()
    expect(await axe(view.container)).toHaveNoViolations()
  })

  it("does not mark a tab for a hidden field or a disabled Form", async () => {
    const hidden = await renderComponent(
      surface(
        [
          {
            id: "root",
            component: "Form",
            errors: { "@path": "/form_errors" },
            tabs: [
              { title: "T0", rows: [{ items: [{ child: "f0" }] }] },
              { title: "T1", rows: [{ items: [{ child: "f1" }] }] },
            ],
          },
          field("f0"),
          field("f1", { visible: false }),
        ],
        { form: {}, form_errors: { "/form/f1": "E" } }
      )
    )
    expect(dot(tabAt(hidden.container, 1))).toBeNull()
    expect(tabAt(hidden.container, 1)).not.toHaveAttribute("aria-invalid")
    hidden.unmount()

    const disabled = await renderComponent(
      tabsForm(
        { errors: { "@path": "/form_errors" }, disabled: true },
        2,
        {},
        { form_errors: { "/form/f1": "E" } }
      )
    )
    expect(dot(tabAt(disabled.container, 1))).toBeNull()
    expect(tabAt(disabled.container, 1)).not.toHaveAttribute("aria-invalid")
    expectNoRenderErrors(disabled)
  })
})

// --- Footer, roles and submit (part 3) -------------------------------------------------------

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((r) => {
    resolve = r
  })
  return { promise, resolve }
}

/** A Button with a formRole plus its Text label `Btn <id>`. */
const roleButton = (id: string, role: string, extra: Record<string, unknown> = {}) => [
  {
    id,
    component: "Button",
    formRole: role,
    child: `${id}Label`,
    action: { event: { name: id } },
    ...extra,
  },
  { id: `${id}Label`, component: "Text", text: `Btn ${id}` },
]

const footerOf = (c: HTMLElement) => c.querySelector<HTMLElement>('[data-slot="form-footer"]')
const statusOf = (c: HTMLElement) => {
  const status = c.querySelector<HTMLElement>('[data-slot="form-status"]')
  if (status === null) throw new Error("no form status")
  return status
}
const btn = (c: HTMLElement, name: string | RegExp) => within(c).getByRole("button", { name })

/** Two tabs: f0 in T0, f1 (required unless `optional`) in T1; footer submit, cancel and reset. */
function gateForm(
  props: Record<string, unknown> = {},
  data: Record<string, unknown> = {},
  submitExtra: Record<string, unknown> = {}
) {
  return surface(
    [
      {
        id: "root",
        component: "Form",
        tabs: [
          { title: "T0", rows: [{ items: [{ child: "f0" }] }] },
          { title: "T1", rows: [{ items: [{ child: "f1" }] }] },
        ],
        footer: [
          { child: "reset", position: "start" },
          { child: "cancel", position: "center" },
          { child: "submit" },
        ],
        dataPath: "/form",
        ...props,
      },
      field("f0"),
      field("f1", { required: true }),
      ...roleButton("submit", "submit", submitExtra),
      ...roleButton("cancel", "cancel"),
      ...roleButton("reset", "reset"),
    ],
    { form: {}, ...data }
  )
}

describe("Form footer layout", () => {
  it("places buttons in start, center and end groups (default end) in array order", async () => {
    const view = await renderComponent(
      rowsForm(
        [{ child: "x" }],
        {
          footer: [
            { child: "a", position: "start" },
            { child: "b", position: "center" },
            { child: "c" },
            { child: "d", position: "end" },
          ],
        },
        [field("x"), ...button("a"), ...button("b"), ...button("c"), ...button("d")]
      )
    )
    const footer = footerOf(view.container)
    expect(footer).not.toBeNull()
    expect(footer).toHaveAttribute("data-a2ui-form-footer")
    expect(footer).toHaveClass("mt-4", "pt-4", "border-t", "flex", "shrink-0")
    const groups = [...(footer as HTMLElement).children] as HTMLElement[]
    expect(groups.map((g) => g.getAttribute("data-slot"))).toEqual([
      "form-footer-start",
      "form-footer-center",
      "form-footer-end",
    ])
    expect(groups[0]).toHaveClass("justify-start")
    expect(groups[1]).toHaveClass("justify-center")
    expect(groups[2]).toHaveClass("justify-end")
    const names = (g: HTMLElement | undefined) =>
      within(g as HTMLElement)
        .queryAllByRole("button")
        .map((b) => b.textContent)
    expect(names(groups[0])).toEqual(["Btn a"])
    expect(names(groups[1])).toEqual(["Btn b"])
    expect(names(groups[2])).toEqual(["Btn c", "Btn d"])
    // Footer Buttons are not block width (inCell false).
    expect(btn(view.container, "Btn a")).not.toHaveClass("w-full")
    expect(view.container.querySelector('[data-slot="form"]')).toHaveAttribute(
      "data-a2ui-form",
      "root"
    )
    expectNoRenderErrors(view)
  })

  it("is hidden when the Form is readOnly, literal or bound", async () => {
    const literal = await renderComponent(
      rowsForm([{ child: "x" }], { readOnly: true, footer: [{ child: "a" }] }, [
        field("x"),
        ...button("a"),
      ])
    )
    expect(footerOf(literal.container)).toBeNull()
    literal.unmount()

    const bound = await renderComponent(
      rowsForm(
        [{ child: "x" }],
        { readOnly: { "@path": "/ro" }, footer: [{ child: "a" }] },
        [field("x"), ...button("a")],
        { ro: true }
      )
    )
    expect(footerOf(bound.container)).toBeNull()
    await bound.push([dataModel("/ro", false)])
    expect(footerOf(bound.container)).not.toBeNull()
    await bound.push([dataModel("/ro", true)])
    expect(footerOf(bound.container)).toBeNull()
    expectNoRenderErrors(bound)
  })

  it("is hidden when every footer child is hidden, empty or missing", async () => {
    const view = await renderComponent(
      rowsForm(
        [{ child: "x" }],
        { footer: [{ child: "a" }, { child: "b" }] },
        [
          field("x"),
          { ...button("a")[0], visible: false },
          button("a")[1] as Record<string, unknown>,
          { ...button("b")[0], visible: { "@path": "/showB" } },
          button("b")[1] as Record<string, unknown>,
        ],
        { showB: false }
      )
    )
    expect(footerOf(view.container)).toBeNull()
    await view.push([dataModel("/showB", true)])
    expect(footerOf(view.container)).not.toBeNull()
    expect(within(footerOf(view.container) as HTMLElement).getAllByRole("button")).toHaveLength(1)
    view.unmount()

    for (const props of [{ footer: [] }, {}]) {
      const none = await renderComponent(rowsForm([{ child: "x" }], props, [field("x")]))
      expect(footerOf(none.container)).toBeNull()
      none.unmount()
    }
  })

  it("shows the missing-child text for an undefined footer child", async () => {
    const view = await renderComponent(
      rowsForm([{ child: "x" }], { footer: [{ child: "ghost" }] }, [field("x")]),
      { locale: "en" }
    )
    const footer = footerOf(view.container) as HTMLElement
    expect(footer).toHaveTextContent("Field 'ghost' not found")
    expectNoRenderErrors(view)
  })
})

describe("Form submit gate and roles", () => {
  it("blocks an invalid submit, activates the tab of the error and focuses the field", async () => {
    const view = await renderComponent(gateForm())
    const c = view.container
    expect(activeTitle(c)).toBe("T0")
    const status = statusOf(c)
    expect(status).toHaveAttribute("role", "status")
    expect(status).toHaveAttribute("aria-live", "polite")
    expect(status).toHaveAttribute("aria-atomic", "true")
    expect(status).toHaveTextContent("")

    await view.user.click(btn(c, "Btn submit"))
    expect(view.dispatched).toHaveLength(0)
    expect(activeTitle(c)).toMatch(/^T1/)
    expect(document.activeElement).toBe(within(c).getByLabelText(/^F1/))
    expect(status).toHaveTextContent("Formulář obsahuje 1 chybu")
    expect(within(c).getByText("Toto pole je povinné")).toBeInTheDocument()
    expectNoRenderErrors(view)
  })

  it("dispatches a valid submit with data from dataPath without excluded paths", async () => {
    const view = await renderComponent(
      surface(
        [
          {
            id: "root",
            component: "Form",
            rows: [{ items: [{ child: "name" }, { child: "secret" }, { child: "item1" }] }],
            footer: [{ child: "submit" }],
            dataPath: "/form",
          },
          field("name"),
          field("secret", { excludeFromSubmit: true }),
          field("item1", { value: { "@path": "/form/items/1" }, excludeFromSubmit: true }),
          ...roleButton("submit", "submit"),
        ],
        { form: { name: "x", secret: "s", items: ["a", "b", "c"] } }
      )
    )
    await view.user.click(btn(view.container, "Btn submit"))
    expect(view.dispatched).toHaveLength(1)
    expect(view.dispatched[0]?.action.name).toBe("submit")
    expect(view.dispatched[0]?.action.context).toEqual({ data: { name: "x", items: ["a", "c"] } })
    expect(statusOf(view.container)).toHaveTextContent("")
    // The data model itself is untouched.
    expect(view.data("/form/secret")).toBe("s")
    expectNoRenderErrors(view)
  })

  it("keeps an author `data` context", async () => {
    const view = await renderComponent(
      gateForm(
        {},
        { form: { f1: "ok" } },
        {
          action: { event: { name: "submit", context: { data: "mine" } } },
        }
      )
    )
    await view.user.click(btn(view.container, "Btn submit"))
    expect(view.dispatched[0]?.action.context).toEqual({ data: "mine" })
  })

  it("marks the footer busy until the dispatch resolves and blocks the other buttons", async () => {
    let gate = deferred()
    const view = await renderComponent(gateForm({}, { form: { f1: "ok" } }), {
      handler: async (message) => {
        if ("action" in message) await gate.promise
        return []
      },
    })
    const c = view.container
    const footer = footerOf(c) as HTMLElement
    expect(footer).not.toHaveAttribute("aria-busy")
    await view.user.click(btn(c, "Btn submit"))
    expect(view.dispatched).toHaveLength(1)
    await waitFor(() => expect(footer).toHaveAttribute("aria-busy", "true"))
    expect(footer).toHaveAttribute("data-busy")
    const submit = btn(c, /Btn submit/)
    expect(submit).toHaveAttribute("aria-busy", "true")
    expect(submit.querySelector('[data-slot="button-spinner"]')).not.toBeNull()

    await view.user.click(btn(c, "Btn cancel"))
    await view.user.click(btn(c, "Btn reset"))
    expect(view.dispatched).toHaveLength(1)

    const first = gate
    gate = deferred()
    gate.resolve()
    first.resolve()
    await waitFor(() => expect(footer).not.toHaveAttribute("aria-busy"))
    await view.user.click(btn(c, "Btn cancel"))
    expect(view.dispatched).toHaveLength(2)
    expect(view.dispatched[1]?.action.name).toBe("cancel")
    expectNoRenderErrors(view)
  })

  it("runs cancel and reset without validation", async () => {
    const view = await renderComponent(gateForm())
    const c = view.container
    await view.user.click(btn(c, "Btn cancel"))
    expect(view.dispatched).toHaveLength(1)
    expect(view.dispatched[0]?.action.name).toBe("cancel")
    expect(view.dispatched[0]?.action.context).toEqual({ data: {} })
    await view.user.click(btn(c, "Btn reset"))
    expect(view.dispatched).toHaveLength(2)
    expect(view.dispatched[1]?.action.name).toBe("reset")
    expect(view.dispatched[1]?.action.context).toEqual({ data: {} })
    expect(activeTitle(c)).toBe("T0")
    expect(within(c).queryByText("Toto pole je povinné")).toBeNull()
    expect(statusOf(c)).toHaveTextContent("")

    // A failed submit, then cancel: the announcement and the error display are cleared.
    await view.user.click(btn(c, "Btn submit"))
    expect(statusOf(c)).toHaveTextContent("Formulář obsahuje 1 chybu")
    expect(within(c).getByText("Toto pole je povinné")).toBeInTheDocument()
    await view.user.click(btn(c, "Btn cancel"))
    expect(view.dispatched).toHaveLength(3)
    expect(statusOf(c)).toHaveTextContent("")
    expect(within(c).queryByText("Toto pole je povinné")).toBeNull()
    expectNoRenderErrors(view)
  })

  it("asks for confirmation only after the gate and dispatches the click-time data", async () => {
    const confirmation = { title: "Save?", text: "Really?" }
    const invalid = await renderComponent(gateForm({}, {}, { confirmation }))
    await invalid.user.click(btn(invalid.container, "Btn submit"))
    expect(screen.queryByRole("alertdialog")).toBeNull()
    expect(invalid.dispatched).toHaveLength(0)
    invalid.unmount()

    const view = await renderComponent(gateForm({}, { form: { f1: "orig" } }, { confirmation }))
    await view.user.click(btn(view.container, "Btn submit"))
    const dialog = screen.getByRole("alertdialog")
    await view.push([dataModel("/form/f1", "changed")])
    expect(view.data("/form/f1")).toBe("changed")
    await view.user.click(within(dialog).getByRole("button", { name: "Potvrdit" }))
    expect(view.dispatched).toHaveLength(1)
    expect(view.dispatched[0]?.action.context).toEqual({ data: { f1: "orig" } })
    expectNoRenderErrors(view)
  })

  it("announces the error count in en", async () => {
    const view = await renderComponent(
      gateForm({}, {}, {}).map((m, i) =>
        i === 1
          ? {
              version: "1.0",
              updateComponents: {
                surfaceId: SURFACE,
                components: [
                  ...((m as Message).updateComponents?.components ?? []).filter(
                    (d) => d.id !== "f0"
                  ),
                  field("f0", { required: true }),
                ],
              },
            }
          : m
      ),
      { locale: "en" }
    )
    await view.user.click(btn(view.container, "Btn submit"))
    expect(statusOf(view.container)).toHaveTextContent("The form has 2 errors")
    expect(activeTitle(view.container)).toMatch(/^T0/)
    expect(document.activeElement).toBe(within(view.container).getByLabelText(/^F0/))
  })

  it("has no axe violations with a footer, also after a failed submit", async () => {
    const view = await renderComponent(gateForm())
    expect(await axe(view.container)).toHaveNoViolations()
    await view.user.click(btn(view.container, "Btn submit"))
    expect(statusOf(view.container)).not.toHaveTextContent(/^$/)
    expect(await axe(view.container)).toHaveNoViolations()
  })
})

// A _Probe stand-in that holds one pending upload of its Form until `upload.release` is called.
const upload: { release: (() => void) | undefined } = { release: undefined }

function UploadProbe(): ReactNode {
  const form = useFormApi()
  useEffect(() => {
    if (form === null) return
    const release = form.beginUpload()
    upload.release = release
    return release
  }, [form])
  return <span data-slot="upload-probe">uploading</span>
}

/** `renderComponent` with `_Probe` replaced by `UploadProbe` (same schema, so validation passes). */
async function renderWithUploadProbe(messages: readonly unknown[], locale: Language = "cs") {
  const { components, catalog, bindingMap } = componentHarness()
  const registry = createRegistry(
    components.map((def) =>
      def.name === "_Probe" ? defineComponent({ name: "_Probe", impl: UploadProbe }) : def
    )
  )
  const previous = getLanguage()
  setLocale(locale)
  onTestFinished(() => setLocale(previous))
  const functions = createCatalogFunctionRegistry()
  const config = { registry, bindingMap, functions, clientState: createCatalogClientState() }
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

describe("Form pending uploads", () => {
  it.each([
    ["cs", "Počkejte na dokončení nahrávání"],
    ["en", "Wait until the upload finishes"],
  ] as const)("blocks submit while an upload is pending (%s)", async (locale, text) => {
    upload.release = undefined
    const view = await renderWithUploadProbe(
      surface(
        [
          {
            id: "root",
            component: "Form",
            rows: [{ items: [{ child: "name" }, { child: "probe" }] }],
            footer: [{ child: "submit" }],
            dataPath: "/form",
          },
          field("name"),
          { id: "probe", component: "_Probe", label: "Upload" },
          ...roleButton("submit", "submit"),
        ],
        { form: { name: "x" } }
      ),
      locale
    )
    const c = view.container
    await view.user.click(btn(c, "Btn submit"))
    expect(view.dispatched).toHaveLength(0)
    expect(statusOf(c)).toHaveTextContent(text)

    const release = upload.release as (() => void) | undefined
    if (release === undefined) throw new Error("the probe registered no upload")
    release()
    await view.user.click(btn(c, "Btn submit"))
    expect(view.dispatched).toHaveLength(1)
    expect(view.dispatched[0]?.action.context).toEqual({ data: { name: "x" } })
    expect(statusOf(c)).toHaveTextContent("")
    expectNoRenderErrors(view)
  })
})

/** A rows Form over `items` with a submit (and optional cancel) role Button in the footer. */
function keyForm(
  fields: readonly Record<string, unknown>[],
  props: Record<string, unknown> = {},
  data: Record<string, unknown> = {},
  withCancel = false
) {
  const ids = fields.map((f) => ({ child: f.id as string }))
  return surface(
    [
      {
        id: "root",
        component: "Form",
        rows: [{ items: ids }],
        footer: withCancel ? [{ child: "cancel" }, { child: "submit" }] : [{ child: "submit" }],
        dataPath: "/form",
        ...props,
      },
      ...fields,
      ...roleButton("submit", "submit"),
      ...(withCancel ? roleButton("cancel", "cancel") : []),
    ],
    { form: {}, ...data }
  )
}

const names = (view: { dispatched: readonly { action: { name: string } }[] }) =>
  view.dispatched.map((d) => d.action.name)
const comboTrigger = (): HTMLElement => {
  const el = document.querySelector<HTMLElement>('button[role="combobox"][aria-haspopup="listbox"]')
  if (el === null) throw new Error("trigger not found")
  return el
}
const comboPopover = (): HTMLElement | null =>
  document.querySelector<HTMLElement>('[data-slot="popover-content"]')

describe("Form keyboard (K1–K3)", () => {
  // Under machine load the worker can stall (measured worst case 0.5 s); 30 s is headroom, not a wait.
  it("Enter submits through the gate only with passing checks (K1, D18)", async () => {
    const view = await renderComponent(keyForm([field("f1", { required: true })]))
    const c = view.container
    const input = within(c).getByLabelText(/^F1/)
    await view.user.click(input)
    await view.user.keyboard("{Enter}")
    expect(view.dispatched).toHaveLength(0)
    expect(statusOf(c)).toHaveTextContent("Formulář obsahuje 1 chybu")
    expect(document.activeElement).toBe(input)
    await view.user.keyboard("ok{Enter}")
    expect(names(view)).toEqual(["submit"])
    expect(view.dispatched[0]?.action.context).toEqual({ data: { f1: "ok" } })
    expectNoRenderErrors(view)
  }, 30_000)

  it("Enter prefers the footer submit over a body submit", async () => {
    const view = await renderComponent(
      surface(
        [
          {
            id: "root",
            component: "Form",
            rows: [{ items: [{ child: "a" }, { child: "bodySubmit" }] }],
            footer: [{ child: "submit" }],
          },
          field("a"),
          ...roleButton("bodySubmit", "submit"),
          ...roleButton("submit", "submit"),
        ],
        { form: {} }
      )
    )
    await view.user.click(within(view.container).getByLabelText(/^A/))
    await view.user.keyboard("{Enter}")
    expect(names(view)).toEqual(["submit"])
  })

  it("submitOnEnter false turns off the default Enter submit, an explicit submit still works", async () => {
    const view = await renderComponent(
      keyForm([field("a"), field("b", { enterBehavior: "submit" })], { submitOnEnter: false })
    )
    const c = view.container
    expect(c.querySelector('[data-slot="form"]')).toHaveAttribute("data-submit-on-enter", "false")
    await view.user.click(within(c).getByLabelText(/^A/))
    await view.user.keyboard("{Enter}")
    expect(view.dispatched).toHaveLength(0)
    await view.user.click(within(c).getByLabelText(/^B/))
    await view.user.keyboard("{Enter}")
    expect(names(view)).toEqual(["submit"])

    const def = await renderComponent(keyForm([field("x")]))
    expect(def.container.querySelector('[data-slot="form"]')).not.toHaveAttribute(
      "data-submit-on-enter"
    )
  })

  it("Enter after a NumberField expression only evaluates it, the next Enter submits", async () => {
    const view = await renderComponent(
      keyForm([{ id: "n", component: "NumberField", label: "N", value: { "@path": "/form/n" } }])
    )
    await view.user.click(within(view.container).getByLabelText(/^N/))
    await view.user.keyboard("2+3{Enter}")
    expect(view.dispatched).toHaveLength(0)
    expect(view.data("/form/n")).toBe(5)
    await view.user.keyboard("{Enter}")
    expect(names(view)).toEqual(["submit"])
    expect(view.dispatched[0]?.action.context).toEqual({ data: { n: 5 } })
  })

  it("enterBehavior next moves the focus to the next control without submitting", async () => {
    const view = await renderComponent(keyForm([field("a", { enterBehavior: "next" }), field("b")]))
    const c = view.container
    await view.user.click(within(c).getByLabelText(/^A/))
    await view.user.keyboard("{Enter}")
    expect(document.activeElement).toBe(within(c).getByLabelText(/^B/))
    expect(view.dispatched).toHaveLength(0)
  })

  it("a longText field submits only on Ctrl+Enter", async () => {
    const view = await renderComponent(keyForm([field("t", { variant: "longText" })]))
    await view.user.click(within(view.container).getByLabelText(/^T/))
    await view.user.keyboard("x{Enter}y")
    expect(view.dispatched).toHaveLength(0)
    expect(view.data("/form/t")).toBe("x\ny")
    await view.user.keyboard("{Control>}{Enter}{/Control}")
    expect(names(view)).toEqual(["submit"])
    expect(view.dispatched[0]?.action.context).toEqual({ data: { t: "x\ny" } })
  })

  it("Escape closes the Combobox popover first, then runs cancel, never clearing a field", async () => {
    const view = await renderComponent(
      keyForm(
        [
          {
            id: "city",
            component: "Combobox",
            label: "City",
            options: [
              { label: "One", value: 1 },
              { label: "Two", value: 2 },
            ],
            value: { "@path": "/form/city" },
          },
          field("name"),
        ],
        {},
        { form: { city: null, name: "kept" } },
        true
      )
    )
    await view.user.click(comboTrigger())
    expect(comboPopover()).not.toBeNull()
    await view.user.keyboard("{Escape}")
    expect(comboPopover()).toBeNull()
    expect(view.dispatched).toHaveLength(0)
    await view.user.keyboard("{Escape}")
    expect(names(view)).toEqual(["cancel"])

    await view.user.click(within(view.container).getByLabelText(/^NAME/))
    await view.user.keyboard("{Escape}")
    expect(names(view)).toEqual(["cancel", "cancel"])
    expect(view.data("/form/name")).toBe("kept")
    expect(within(view.container).getByLabelText(/^NAME/)).toHaveValue("kept")
    expectNoRenderErrors(view)
  })

  it("Escape without a cancel button dispatches nothing", async () => {
    const view = await renderComponent(keyForm([field("a")], {}, { form: { a: "v" } }))
    await view.user.click(within(view.container).getByLabelText(/^A/))
    await view.user.keyboard("{Escape}")
    expect(view.dispatched).toHaveLength(0)
    expect(view.data("/form/a")).toBe("v")
  })

  it("a readOnly Form turns off Enter and Escape (K3)", async () => {
    const view = await renderComponent(
      surface(
        [
          {
            id: "root",
            component: "Form",
            readOnly: true,
            rows: [{ items: [{ child: "a" }, { child: "submit" }, { child: "cancel" }] }],
          },
          field("a"),
          ...roleButton("submit", "submit"),
          ...roleButton("cancel", "cancel"),
        ],
        { form: { a: "v" } }
      )
    )
    await view.user.click(within(view.container).getByLabelText(/^A/))
    await view.user.keyboard("{Enter}{Escape}")
    expect(view.dispatched).toHaveLength(0)
  })

  it("has no axe violations with keyboard fields", async () => {
    const view = await renderComponent(
      keyForm(
        [field("a", { enterBehavior: "next" }), field("t", { variant: "longText" })],
        {},
        {},
        true
      )
    )
    expect(await axe(view.container)).toHaveNoViolations()
  })
})

describe("Form change and tab actions", () => {
  it("changeAction fires after the field's own changeAction with path and value", async () => {
    const view = await renderComponent(
      keyForm([field("a", { changeAction: { event: { name: "fieldChanged" } } }), field("b")], {
        changeAction: { event: { name: "formChanged", context: { k: "v" } } },
      })
    )
    const c = view.container
    await view.user.click(within(c).getByLabelText(/^A/))
    await view.user.keyboard("hi")
    await view.user.tab()
    expect(names(view)).toEqual(["fieldChanged", "formChanged"])
    expect(view.dispatched[1]?.action.context).toEqual({ k: "v", path: "/form/a", value: "hi" })

    await view.push([dataModel("/form/a", "remote")])
    expect(view.dispatched).toHaveLength(2)
  })

  it("changeAction omits path for a literal value and does not fire in a readOnly Form", async () => {
    const literal = await renderComponent(
      keyForm([field("a", { value: "" })], { changeAction: { event: { name: "formChanged" } } })
    )
    await literal.user.click(within(literal.container).getByLabelText(/^A/))
    await literal.user.keyboard("z")
    await literal.user.tab()
    expect(names(literal)).toEqual(["formChanged"])
    expect(literal.dispatched[0]?.action.context).toEqual({ value: "z" })
    literal.unmount()

    const ro = await renderComponent(
      keyForm([field("a")], {
        readOnly: true,
        changeAction: { event: { name: "formChanged" } },
      })
    )
    await ro.user.click(within(ro.container).getByLabelText(/^A/))
    await ro.user.keyboard("z")
    await ro.user.tab()
    expect(ro.dispatched).toHaveLength(0)
  })

  it("tabChangeAction fires with {tab} on user switches only", async () => {
    const view = await renderComponent(
      tabsForm(
        { tabChangeAction: { event: { name: "tab" } }, activeTab: { "@path": "/ui/tab" } },
        3,
        {},
        {
          ui: { tab: 0 },
        }
      )
    )
    const c = view.container
    await view.user.click(tabNamed(c, "T2"))
    expect(names(view)).toEqual(["tab"])
    expect(view.dispatched[0]?.action.context).toEqual({ tab: 2 })
    expect(view.data("/ui/tab")).toBe(2)

    await view.user.keyboard("{ArrowLeft}")
    expect(activeTitle(c)).toBe("T1")
    expect(view.dispatched).toHaveLength(2)
    expect(view.dispatched[1]?.action.context).toEqual({ tab: 1 })

    await view.push([dataModel("/ui/tab", 0)])
    expect(activeTitle(c)).toBe("T0")
    expect(view.dispatched).toHaveLength(2)
    expectNoRenderErrors(view)
  })

  it("the tab switch of a blocked submit fires no tabChangeAction", async () => {
    const view = await renderComponent(gateForm({ tabChangeAction: { event: { name: "tab" } } }))
    await view.user.click(btn(view.container, "Btn submit"))
    expect(activeTitle(view.container)).toMatch(/^T1/)
    expect(view.dispatched).toHaveLength(0)
  })

  it("a click on a tab focuses its first enabled autofocus field", async () => {
    const view = await renderComponent(
      surface(
        [
          {
            id: "root",
            component: "Form",
            tabs: [
              { title: "T0", rows: [{ items: [{ child: "a" }] }] },
              { title: "T1", rows: [{ items: [{ child: "b" }, { child: "c" }, { child: "d" }] }] },
              { title: "T2", rows: [{ items: [{ child: "e" }] }] },
            ],
            activeTab: { "@path": "/ui/tab" },
          },
          field("a"),
          field("b"),
          field("c", { autofocus: true, disabled: true }),
          field("d", { autofocus: true }),
          field("e"),
        ],
        { form: {}, ui: { tab: 0 } }
      )
    )
    const c = view.container
    const t1 = tabNamed(c, "T1")
    await view.user.click(t1)
    expect(activeTitle(c)).toBe("T1")
    await waitFor(() => expect(document.activeElement).toBe(within(c).getByLabelText(/^D/)))

    // Arrow keys keep focus on the trigger.
    t1.focus()
    await view.user.keyboard("{ArrowLeft}")
    expect(activeTitle(c)).toBe("T0")
    expect(document.activeElement).toBe(tabNamed(c, "T0"))
    await view.user.keyboard("{ArrowRight}")
    expect(activeTitle(c)).toBe("T1")
    expect(document.activeElement).toBe(tabNamed(c, "T1"))

    // A data-driven switch moves no focus.
    await view.push([dataModel("/ui/tab", 0)])
    tabNamed(c, "T0").focus()
    await view.push([dataModel("/ui/tab", 1)])
    expect(activeTitle(c)).toBe("T1")
    expect(document.activeElement).toBe(tabNamed(c, "T0"))

    // A tab without an autofocus field keeps focus on the trigger.
    await view.user.click(tabNamed(c, "T2"))
    expect(document.activeElement).toBe(tabNamed(c, "T2"))
    expectNoRenderErrors(view)
  })

  it("dispatches tabChangeAction and changeAction in en too", async () => {
    const view = await renderComponent(
      tabsForm(
        {
          tabChangeAction: { event: { name: "tab" } },
          changeAction: { event: { name: "formChanged" } },
        },
        2
      ),
      { locale: "en" }
    )
    await view.user.click(tabNamed(view.container, "T1"))
    await view.user.click(within(view.container).getByLabelText(/^F1/))
    await view.user.keyboard("q")
    await view.user.tab()
    expect(names(view)).toEqual(["tab", "formChanged"])
    expect(view.dispatched[1]?.action.context).toEqual({ path: "/form/f1", value: "q" })
  })
})

describe("Form dirty and touched outputs (§5.10)", () => {
  /** A rows Form over TextField a and NumberField n with both outputs bound under /ui. */
  function flagForm(extra: readonly Record<string, unknown>[] = [], items = [{ child: "a" }]) {
    return rowsForm(
      [...items, { child: "n" }],
      { dirty: { "@path": "/ui/dirty" }, touched: { "@path": "/ui/touched" } },
      [
        field("a"),
        { id: "n", component: "NumberField", label: "N", value: { "@path": "/form/n" } },
        ...extra,
      ],
      { form: { a: "", n: 1 }, ui: { dirty: false, touched: false } }
    )
  }

  /** Counts client writes of `true` to `path` on the data model of the Form surface. */
  function trueWrites(view: Awaited<ReturnType<typeof renderComponent>>, path: string) {
    const model = view.client.store.get(SURFACE)?.data
    if (model === undefined) throw new Error("no surface")
    const set = vi.spyOn(model, "set")
    onTestFinished(() => set.mockRestore())
    return () => set.mock.calls.filter(([p, v]) => p === path && v === true).length
  }

  it("the first keystroke writes dirty true once; later keystrokes do not write", async () => {
    const view = await renderComponent(flagForm())
    const count = trueWrites(view, "/ui/dirty")
    const input = within(view.container).getByLabelText("A")
    await view.user.type(input, "x")
    expect(view.data("/ui/dirty")).toBe(true)
    expect(count()).toBe(1)
    await view.user.type(input, "yz")
    expect(count()).toBe(1)
    expect(view.data("/ui/dirty")).toBe(true)
    expectNoRenderErrors(view)
  })

  it("a server false re-arms dirty: the next keystroke writes true again", async () => {
    const view = await renderComponent(flagForm())
    const count = trueWrites(view, "/ui/dirty")
    const input = within(view.container).getByLabelText("A")
    await view.user.type(input, "x")
    await view.push([dataModel("/ui/dirty", false)])
    expect(view.data("/ui/dirty")).toBe(false)
    expect(count()).toBe(1)
    await view.user.type(input, "y")
    expect(view.data("/ui/dirty")).toBe(true)
    expect(count()).toBe(2)
  })

  it("typing in a NumberField before commit sets dirty", async () => {
    const view = await renderComponent(flagForm())
    await view.user.type(within(view.container).getByLabelText("N"), "2")
    expect(view.data("/ui/dirty")).toBe(true)
    expect(view.data("/ui/touched")).toBe(false)
  })

  it("touched turns true on the first blur and is re-armed by a server false", async () => {
    const view = await renderComponent(flagForm())
    const input = within(view.container).getByLabelText("A")
    await view.user.type(input, "x")
    expect(view.data("/ui/touched")).toBe(false)
    await view.user.tab()
    expect(view.data("/ui/touched")).toBe(true)
    await view.push([dataModel("/ui/touched", false)])
    await view.user.click(input)
    await view.user.tab()
    expect(view.data("/ui/touched")).toBe(true)
  })

  it("a Save Button bound to dirty appears after the first keystroke", async () => {
    const view = await renderComponent(
      flagForm(
        [
          {
            id: "save",
            component: "Button",
            child: "saveLabel",
            visible: { "@path": "/ui/dirty" },
            action: { event: { name: "save" } },
          },
          { id: "saveLabel", component: "Text", text: "Save" },
        ],
        [{ child: "a" }, { child: "save" }] as { child: string }[]
      )
    )
    const c = view.container
    expect(within(c).queryByRole("button", { name: "Save" })).toBeNull()
    await view.user.type(within(c).getByLabelText("A"), "x")
    expect(within(c).getByRole("button", { name: "Save" })).toBeInTheDocument()
  })

  it("the cancel role leaves dirty true (only the server writes false)", async () => {
    const view = await renderComponent(
      gateForm({ dirty: { "@path": "/ui/dirty" } }, { ui: { dirty: false } })
    )
    await view.user.type(within(view.container).getByLabelText("F0"), "x")
    expect(view.data("/ui/dirty")).toBe(true)
    await view.user.click(btn(view.container, "Btn cancel"))
    expect(view.data("/ui/dirty")).toBe(true)
  })

  it("an unbound Form types without writing any output", async () => {
    const view = await renderComponent(rowsForm([{ child: "a" }], {}, [field("a")]))
    await view.user.type(within(view.container).getByLabelText("A"), "x")
    expect(view.data("/ui")).toBeUndefined()
    expectNoRenderErrors(view)
  })
})

describe("Form stickyFooter", () => {
  const stickyForm = (props: Record<string, unknown>) =>
    rowsForm([{ child: "a" }], { footer: [{ child: "save" }], ...props }, [
      field("a"),
      ...button("save"),
    ])

  it("sticks the footer to the bottom edge, after the content", async () => {
    const view = await renderComponent(stickyForm({ stickyFooter: true }))
    const footer = footerOf(view.container) as HTMLElement
    expect(footer).toHaveAttribute("data-sticky")
    expect(footer).toHaveClass(
      "sticky",
      "bottom-0",
      "bg-surface",
      "mt-4",
      "border-t",
      "border-divider"
    )
    const root = view.container.querySelector<HTMLElement>('[data-slot="form"]') as HTMLElement
    const children = [...root.children]
    const index = children.indexOf(footer)
    expect(index).toBe(children.length - 2)
    expect(children[index + 1]).toHaveAttribute("data-slot", "form-status")
    expect(children[index - 1]?.contains(within(view.container).getByLabelText("A"))).toBe(true)
  })

  it("leaves the footer unchanged without the prop and with fill", async () => {
    const plain = await renderComponent(stickyForm({}))
    const footer = footerOf(plain.container) as HTMLElement
    expect(footer).not.toHaveAttribute("data-sticky")
    expect(footer).not.toHaveClass("sticky")
    expect(footer).not.toHaveClass("bottom-0")
    plain.unmount()
    const filled = await renderComponent(stickyForm({ stickyFooter: true, fill: true }))
    const filledFooter = footerOf(filled.container) as HTMLElement
    expect(filledFooter).not.toHaveAttribute("data-sticky")
    expect(filledFooter).not.toHaveClass("sticky")
  })
})

describe("Form highlightDirtyFooter", () => {
  const dirtyForm = (props: Record<string, unknown>, data: Record<string, unknown> = {}) =>
    rowsForm(
      [{ child: "a" }],
      { footer: [{ child: "save" }], highlightDirtyFooter: true, ...props },
      [field("a"), ...button("save")],
      data
    )

  it("highlights the footer after the first edit of an unbound Form", async () => {
    const view = await renderComponent(dirtyForm({ stickyFooter: true }))
    const footer = footerOf(view.container) as HTMLElement
    expect(footer).not.toHaveAttribute("data-dirty")
    expect(footer).not.toHaveClass("border-primary")
    expect(footer).toHaveClass("border-t", "border-divider", "sticky")
    await view.user.type(within(view.container).getByLabelText("A"), "x")
    expect(footer).toHaveAttribute("data-dirty")
    expect(footer).toHaveClass("border-primary", "shadow-md", "sticky", "bottom-0")
    expect(footer).not.toHaveClass("bg-surface")
  })

  it("follows the bound dirty both ways", async () => {
    const view = await renderComponent(
      dirtyForm({ dirty: { "@path": "/ui/dirty" } }, { ui: { dirty: true } })
    )
    const footer = (): HTMLElement => footerOf(view.container) as HTMLElement
    expect(footer()).toHaveAttribute("data-dirty")
    await view.push([dataModel("/ui/dirty", false)])
    expect(footer()).not.toHaveAttribute("data-dirty")
    await view.user.type(within(view.container).getByLabelText("A"), "x")
    expect(view.data("/ui/dirty")).toBe(true)
    expect(footer()).toHaveAttribute("data-dirty")
  })

  it("never highlights without the prop", async () => {
    const view = await renderComponent(
      dirtyForm(
        { highlightDirtyFooter: false, dirty: { "@path": "/ui/dirty" } },
        { ui: { dirty: true } }
      )
    )
    const footer = footerOf(view.container) as HTMLElement
    expect(footer).not.toHaveAttribute("data-dirty")
    expect(footer).not.toHaveClass("border-primary")
  })
})

describe("Form footerDivider", () => {
  const plainForm = (props: Record<string, unknown>) =>
    rowsForm([{ child: "a" }], { footer: [{ child: "save" }], ...props }, [
      field("a"),
      ...button("save"),
    ])

  it("draws the divider by default", async () => {
    const view = await renderComponent(plainForm({}))
    const footer = footerOf(view.container) as HTMLElement
    expect(footer).toHaveClass("border-t", "border-divider", "mt-4", "pt-4")
  })

  it("drops the divider and keeps the footer close with footerDivider false", async () => {
    const view = await renderComponent(plainForm({ footerDivider: false }))
    const footer = footerOf(view.container) as HTMLElement
    expect(footer).not.toHaveClass("border-t")
    expect(footer).not.toHaveClass("pt-4")
    expect(footer).toHaveClass("mt-2")
  })
})

describe("Form leaveGuard", () => {
  /** Spies window listeners; returns the count of live `beforeunload` listeners. */
  function spyBeforeUnload() {
    const add = vi.spyOn(window, "addEventListener")
    const remove = vi.spyOn(window, "removeEventListener")
    onTestFinished(() => {
      add.mockRestore()
      remove.mockRestore()
    })
    return () => {
      const live = new Set<unknown>()
      const calls = [
        ...add.mock.calls.map((c, i) => ({
          c,
          order: add.mock.invocationCallOrder[i] ?? 0,
          on: true,
        })),
        ...remove.mock.calls.map((c, i) => ({
          c,
          order: remove.mock.invocationCallOrder[i] ?? 0,
          on: false,
        })),
      ].sort((x, y) => x.order - y.order)
      for (const { c, on } of calls) {
        if (c[0] !== "beforeunload") continue
        if (on) live.add(c[1])
        else live.delete(c[1])
      }
      return live.size
    }
  }

  /** Dispatches a cancelable beforeunload; true when a listener asked to stay. */
  const unloadPrevented = (): boolean => {
    const event = new Event("beforeunload", { cancelable: true })
    window.dispatchEvent(event)
    return event.defaultPrevented
  }

  const guardForm = (props: Record<string, unknown>, data: Record<string, unknown> = {}) =>
    rowsForm([{ child: "a" }], { leaveGuard: true, ...props }, [field("a")], {
      form: { a: "" },
      ...data,
    })

  it("with dirty bound: registered only while dirty, removed after the server clears it", async () => {
    const live = spyBeforeUnload()
    const view = await renderComponent(
      guardForm({ dirty: { "@path": "/ui/dirty" } }, { ui: { dirty: false } })
    )
    expect(live()).toBe(0)
    expect(unloadPrevented()).toBe(false)
    await view.user.type(within(view.container).getByLabelText("A"), "x")
    expect(view.data("/ui/dirty")).toBe(true)
    await waitFor(() => expect(live()).toBe(1))
    expect(unloadPrevented()).toBe(true)
    await view.push([dataModel("/ui/dirty", false)])
    await waitFor(() => expect(live()).toBe(0))
    expect(unloadPrevented()).toBe(false)
    await view.user.type(within(view.container).getByLabelText("A"), "y")
    await waitFor(() => expect(live()).toBe(1))
  })

  it("with dirty bound true from the server: registered at once", async () => {
    const live = spyBeforeUnload()
    await renderComponent(guardForm({ dirty: { "@path": "/ui/dirty" } }, { ui: { dirty: true } }))
    expect(live()).toBe(1)
  })

  it("without dirty bound: the first edit registers it, unmount removes it", async () => {
    const live = spyBeforeUnload()
    const view = await renderComponent(guardForm({}))
    expect(live()).toBe(0)
    await view.user.type(within(view.container).getByLabelText("A"), "x")
    await waitFor(() => expect(live()).toBe(1))
    expect(unloadPrevented()).toBe(true)
    view.unmount()
    expect(live()).toBe(0)
    expect(unloadPrevented()).toBe(false)
  })

  it.each([
    ["leaveGuard off (default)", { leaveGuard: undefined }],
    ["leaveGuard false", { leaveGuard: false }],
    ["readOnly", { readOnly: true }],
  ])("never registers with %s", async (_name, props) => {
    const live = spyBeforeUnload()
    await renderComponent(
      guardForm({ dirty: { "@path": "/ui/dirty" }, ...props }, { ui: { dirty: true } })
    )
    expect(live()).toBe(0)
  })
})

describe("Form dirtyAction", () => {
  const dirtyForm = (props: Record<string, unknown>, data: Record<string, unknown> = {}) =>
    rowsForm(
      [{ child: "a" }],
      { dirtyAction: { event: { name: "formDirty" } }, ...props },
      [field("a")],
      { form: { a: "" }, ...data }
    )
  const dirtyCount = (view: Awaited<ReturnType<typeof renderComponent>>) =>
    view.dispatched.filter((d) => d.action.name === "formDirty").length

  it("the first keystroke dispatches once, before any commit; later keystrokes do not", async () => {
    const view = await renderComponent(
      dirtyForm(
        { dirty: { "@path": "/ui/dirty" }, changeAction: { event: { name: "formChanged" } } },
        { ui: { dirty: false } }
      )
    )
    const input = within(view.container).getByLabelText("A")
    await view.user.type(input, "x")
    expect(view.data("/ui/dirty")).toBe(true)
    // Still focused: nothing committed, only the dirty action went out.
    expect(names(view)).toEqual(["formDirty"])
    expect(view.dispatched[0]?.action.context).toEqual({})
    await view.user.type(input, "yz")
    await view.user.tab()
    expect(names(view)).toEqual(["formDirty", "formChanged"])
  })

  it("a server false re-arms it: the next keystroke dispatches again", async () => {
    const view = await renderComponent(
      dirtyForm({ dirty: { "@path": "/ui/dirty" } }, { ui: { dirty: false } })
    )
    const input = within(view.container).getByLabelText("A")
    await view.user.type(input, "x")
    await view.push([dataModel("/ui/dirty", false)])
    expect(dirtyCount(view)).toBe(1)
    await view.user.type(input, "y")
    expect(dirtyCount(view)).toBe(2)
  })

  it("a readOnly Form never dispatches", async () => {
    const view = await renderComponent(
      dirtyForm({ readOnly: true, dirty: { "@path": "/ui/dirty" } }, { ui: { dirty: false } })
    )
    await view.user.click(within(view.container).getByLabelText(/^A/))
    await view.user.keyboard("z")
    await view.user.tab()
    expect(dirtyCount(view)).toBe(0)
  })

  it("without dirty bound: the first edit dispatches once", async () => {
    const view = await renderComponent(dirtyForm({}))
    const input = within(view.container).getByLabelText("A")
    await view.user.type(input, "x")
    await waitFor(() => expect(dirtyCount(view)).toBe(1))
    await view.user.type(input, "yz")
    await view.user.tab()
    expect(dirtyCount(view)).toBe(1)
  })
})
