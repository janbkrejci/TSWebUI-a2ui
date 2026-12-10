/// <reference types="node" />
import { readFileSync } from "node:fs"
import { expectNoRenderErrors } from "@tswebui/renderer/react/testing"
import {
  DIVIDER_AXES,
  DIVIDER_LABEL_ALIGNS,
  schema,
} from "@tswebui/schemas/components/Divider/schema"
import { compileComponentSchema } from "@tswebui/schemas/schema/testing"
import { describe, expect, it } from "vitest"
import { axe } from "vitest-axe"
import { examplePath } from "../../testing/examplePath"
import { renderComponent } from "../../testing/renderComponent"
import DividerDefinition from "./index"

type Message = {
  updateComponents?: { components: { component: string; [prop: string]: unknown }[] }
  [key: string]: unknown
}

// JSON files are outside the tsconfig file list, so the examples are read with fs.
const loadExample = (name: string): Message[] =>
  JSON.parse(readFileSync(examplePath("Divider", name), "utf8")) as Message[]

const minimal = loadExample("minimal")
const full = loadExample("full")

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
const SURFACE = "divider"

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

const single = (props: Record<string, unknown>, data?: Record<string, unknown>) =>
  surface([{ id: "root", component: "Divider", ...props }], data)

/** The root element rendered by Divider. */
function dividerElement(container: HTMLElement): HTMLElement {
  const el = container.querySelector<HTMLElement>('[data-slot="divider"]')
  if (el === null) throw new Error("no Divider element rendered")
  return el
}

/** The drawn line (the decorative shadcn Separator) inside the divider. */
function lineElement(container: HTMLElement): HTMLElement {
  const el = dividerElement(container).querySelector<HTMLElement>('[data-slot="separator"]')
  if (el === null) throw new Error("no line rendered")
  return el
}

const labelElement = (container: HTMLElement) =>
  dividerElement(container).querySelector<HTMLElement>('[data-slot="divider-label"]')

type PropJson = { description?: string; default?: unknown; enum?: unknown[] }
type SchemaJson = { required?: string[]; properties?: Record<string, PropJson> }

/** Finds the object part of the component schema that declares `axis`. */
function propsPart(node: unknown): SchemaJson {
  const queue: unknown[] = [node]
  while (queue.length > 0) {
    const current = queue.shift()
    if (current === null || typeof current !== "object") continue
    const obj = current as SchemaJson & { allOf?: unknown[] }
    if (obj.properties?.axis !== undefined) return obj
    if (Array.isArray(obj.allOf)) queue.push(...obj.allOf)
  }
  throw new Error("Divider props not found in schema")
}

const HARD_CODED_COLOUR =
  /^(bg|text|border)-(red|blue|green|amber|yellow|orange|emerald|sky|gray|slate|zinc|neutral|stone|lime|teal|cyan|indigo|violet|purple|pink|rose|white|black)(-|\/|$)|\[(#|oklch|rgb|hsl)/

const FIXED_HEIGHT = /^(h-(?!auto$)|min-h-|max-h-)/

describe("Divider definition and schema", () => {
  it("is a valid definition named after its folder", () => {
    expect(DividerDefinition.name).toBe("Divider")
    expect(typeof DividerDefinition.impl).toBe("function")
  })

  it("the full example uses every prop", () => {
    const def = full.flatMap((m) => m.updateComponents?.components ?? [])[0]
    expect(Object.keys(def ?? {})).toEqual(expect.arrayContaining(["axis", "label", "labelAlign"]))
  })

  it("matches the C17 props table", () => {
    const part = propsPart(JSON.parse(JSON.stringify(schema)))
    const props = part.properties ?? {}
    for (const optional of ["axis", "label", "labelAlign"]) {
      expect(part.required ?? []).not.toContain(optional)
    }
    expect(props.axis?.enum).toEqual(["horizontal", "vertical"])
    expect(props.axis?.default).toBe("horizontal")
    expect(props.labelAlign?.enum).toEqual(["start", "center", "end"])
    expect(props.labelAlign?.default).toBe("center")
    expect(props.label?.default).toBeUndefined()
    for (const name of ["axis", "label", "labelAlign"]) {
      expect(props[name]?.description, name).toMatch(/\S/)
    }
  })

  it("rejects an unknown axis, labelAlign or prop", () => {
    const validate = compileComponentSchema(schema)
    expect(validate({ id: "root", component: "Divider" })).toBe(true)
    expect(validate({ id: "root", component: "Divider", axis: "diagonal" })).toBe(false)
    expect(validate({ id: "root", component: "Divider", labelAlign: "middle" })).toBe(false)
    expect(validate({ id: "root", component: "Divider", color: "red" })).toBe(false)
  })
})

describe("Divider examples", () => {
  it("renders the minimal example as a plain horizontal line", async () => {
    const view = await renderComponent(minimal)
    const el = dividerElement(view.container)
    expect(el).toHaveAttribute("role", "separator")
    expect(el).toHaveAttribute("aria-orientation", "horizontal")
    expect(labelElement(view.container)).toBeNull()
    expect(el).not.toHaveAttribute("aria-label")
    expectNoRenderErrors(view)
  })

  it("renders the full example with a bound start label", async () => {
    const view = await renderComponent(full)
    const el = dividerElement(view.container)
    expect(labelElement(view.container)).toHaveTextContent("Billing address")
    expect(el.dataset.labelAlign).toBe("start")
    expect(el).toHaveAttribute("aria-label", "Billing address")
    expectNoRenderErrors(view)
  })
})

describe("Divider behaviour (C17 AT)", () => {
  it.each(DIVIDER_AXES)("AT role and orientation: %s", async (axis) => {
    const view = await renderComponent(single({ axis }))
    const separators = view.container.querySelectorAll('[role="separator"]')
    expect(separators).toHaveLength(1)
    expect(separators[0]).toBe(dividerElement(view.container))
    expect(separators[0]).toHaveAttribute("aria-orientation", axis)
    const line = lineElement(view.container)
    expect(line).toHaveAttribute("role", "none")
    expect(line).toHaveAttribute("data-orientation", axis)
    expectNoRenderErrors(view)
  })

  it("AT role and orientation: defaults to horizontal", async () => {
    const view = await renderComponent(single({}))
    expect(dividerElement(view.container)).toHaveAttribute("aria-orientation", "horizontal")
    expect(dividerElement(view.container).dataset.axis).toBe("horizontal")
  })

  it("AT label position: center sits over the middle of the line", async () => {
    const view = await renderComponent(single({ label: "Or", labelAlign: "center" }))
    const el = dividerElement(view.container)
    const label = labelElement(view.container)
    expect(label).toHaveTextContent("Or")
    expect(label?.tagName).toBe("SPAN")
    expect(label).toHaveClass("bg-background", "px-2", "text-muted-foreground")
    const row = label?.parentElement
    expect(row).toHaveAttribute("data-slot", "divider-label-row")
    expect(row).toHaveClass("relative", "flex", "justify-center", "text-xs", "uppercase")
    const lineWrapper = el.querySelector('[data-slot="divider-line"]')
    expect(lineWrapper).toHaveClass("absolute", "inset-0", "flex", "items-center")
    expect(lineWrapper?.nextElementSibling).toBe(row)
    expect(el.dataset.labelAlign).toBe("center")
    expect(el).toHaveAttribute("aria-label", "Or")
    expectNoRenderErrors(view)
  })

  it("AT label position: center is the default", async () => {
    const view = await renderComponent(single({ label: "Or" }))
    expect(dividerElement(view.container).dataset.labelAlign).toBe("center")
    expect(labelElement(view.container)?.parentElement).toHaveClass("justify-center")
  })

  it.each([
    ["start", "text-start", "text-end"],
    ["end", "text-end", "text-start"],
  ] as const)("AT label position: %s is a heading above the line", async (labelAlign, has, not) => {
    const view = await renderComponent(single({ label: "Contact", labelAlign }))
    const el = dividerElement(view.container)
    const label = labelElement(view.container)
    expect(el.firstElementChild).toBe(label)
    expect(label?.nextElementSibling).toBe(lineElement(view.container))
    expect(label).toHaveClass("mb-2", "text-sm", "font-label", "text-muted-foreground", has)
    expect(label).not.toHaveClass(not)
    expect(label).not.toHaveClass("uppercase")
    expect(el.dataset.labelAlign).toBe(labelAlign)
    expect(el).toHaveAttribute("aria-label", "Contact")
    expectNoRenderErrors(view)
  })

  it.each(DIVIDER_LABEL_ALIGNS)("vertical ignores the label (%s)", async (labelAlign) => {
    const view = await renderComponent(single({ axis: "vertical", label: "x", labelAlign }))
    const el = dividerElement(view.container)
    expect(labelElement(view.container)).toBeNull()
    expect(el).not.toHaveAttribute("aria-label")
    expect(el.textContent).toBe("")
  })

  it.each([
    ["missing", {}],
    ["empty", { label: "" }],
    ["null-bound", { label: { "@path": "/v" } }],
  ] as const)("%s label renders no label", async (_name, props) => {
    const view = await renderComponent(single(props, { v: null }))
    expect(labelElement(view.container)).toBeNull()
    expect(dividerElement(view.container)).not.toHaveAttribute("aria-label")
    expectNoRenderErrors(view)
  })

  it("AT vertical height: no fixed height, stretches to the parent", async () => {
    const view = await renderComponent(single({ axis: "vertical" }))
    const el = dividerElement(view.container)
    expect(el).toHaveClass("flex", "self-stretch", "px-2")
    expect([...el.classList].filter((c) => FIXED_HEIGHT.test(c))).toEqual([])
    const line = lineElement(view.container)
    expect(line).toHaveClass(
      "data-[orientation=vertical]:w-px",
      "self-stretch",
      "data-[orientation=vertical]:h-auto"
    )
    expect(line).not.toHaveClass("data-[orientation=vertical]:h-full")
    expectNoRenderErrors(view)
  })

  it("AT vertical height: inside a Row with align stretch", async () => {
    const view = await renderComponent(
      surface([
        { id: "root", component: "Row", align: "stretch", children: ["a", "d", "b"] },
        { id: "a", component: "Text", text: "Left" },
        { id: "d", component: "Divider", axis: "vertical" },
        { id: "b", component: "Text", text: "Right" },
      ])
    )
    const el = dividerElement(view.container)
    const row = el.closest('[data-slot="row"]')
    expect(row).not.toBeNull()
    expect(row).toHaveClass("flex", "items-stretch")
    expect(el).toHaveClass("self-stretch")
    expect(row).toHaveTextContent("Left")
    expect(row).toHaveTextContent("Right")
    expectNoRenderErrors(view)
  })

  it("horizontal divider spans the width with py-2 rhythm", async () => {
    const view = await renderComponent(single({}))
    expect(dividerElement(view.container)).toHaveClass("w-full", "py-2")
    expect(lineElement(view.container)).toHaveClass(
      "data-[orientation=horizontal]:h-px",
      "data-[orientation=horizontal]:w-full",
      "bg-border"
    )
  })

  it.each([
    ["plain", {}],
    ["center", { label: "x" }],
    ["end", { label: "x", labelAlign: "end" }],
    ["vertical", { axis: "vertical" }],
  ] as const)("uses only token colours (%s)", async (_name, props) => {
    const view = await renderComponent(single(props))
    const classes = [...view.container.querySelectorAll("[class]")].flatMap((n) => [...n.classList])
    expect(classes.filter((c) => HARD_CODED_COLOUR.test(c))).toEqual([])
  })
})

// architecture.md §10.2: (2) bound read is covered below; (3) two-way write, (4) actions and
// (5) checks do not apply (Divider has no 2W prop, no action and is not Checkable).
describe("Divider §10.2", () => {
  it("bound label re-renders after updateDataModel", async () => {
    const view = await renderComponent(single({ label: { "@path": "/l" } }, { l: "one" }))
    expect(labelElement(view.container)).toHaveTextContent("one")
    await view.push([dataModel("/l", "two")])
    expect(labelElement(view.container)).toHaveTextContent("two")
    expect(dividerElement(view.container)).toHaveAttribute("aria-label", "two")
    expectNoRenderErrors(view)
  })

  it("formatString label updates and numbers are stringified", async () => {
    const view = await renderComponent(
      single({ label: { "@call": "formatString", args: { value: "Step ${/n}" } } }, { n: 1 })
    )
    expect(labelElement(view.container)).toHaveTextContent("Step 1")
    await view.push([dataModel("/n", 2)])
    expect(labelElement(view.container)).toHaveTextContent("Step 2")
    const num = await renderComponent(single({ label: { "@path": "/v" } }, { v: 3 }))
    expect(labelElement(num.container)?.textContent).toBe("3")
    expectNoRenderErrors(view)
  })

  it("dispatches nothing on click and has no tab stop", async () => {
    const view = await renderComponent(single({ label: "Section" }))
    await view.user.click(dividerElement(view.container))
    expect(view.dispatched).toEqual([])
    await view.user.tab()
    expect(view.container.contains(document.activeElement)).toBe(false)
  })

  it.each([
    ["minimal", {}],
    ["center", { label: "Or" }],
    ["start", { label: "Contact", labelAlign: "start" }],
    ["end", { label: "Contact", labelAlign: "end" }],
    ["vertical", { axis: "vertical" }],
  ] as const)("has no axe violations (%s)", async (_name, props) => {
    const view = await renderComponent(single(props))
    expect(await axe(view.container)).toHaveNoViolations()
    expectNoRenderErrors(view)
  })

  it("has no axe violations in a Row with align stretch", async () => {
    const view = await renderComponent(
      surface([
        { id: "root", component: "Row", align: "stretch", children: ["a", "d", "b"] },
        { id: "a", component: "Text", text: "Left" },
        { id: "d", component: "Divider", axis: "vertical" },
        { id: "b", component: "Text", text: "Right" },
      ])
    )
    expect(await axe(view.container)).toHaveNoViolations()
  })

  it.each(["cs", "en"] as const)("renders the same content in %s", async (locale) => {
    const view = await renderComponent(single({ label: "Fakturační adresa" }), { locale })
    expect(labelElement(view.container)).toHaveTextContent("Fakturační adresa")
    expect(dividerElement(view.container)).toHaveAttribute("aria-label", "Fakturační adresa")
    expectNoRenderErrors(view)
  })
})
