/// <reference types="node" />
import { readFileSync } from "node:fs"
import { within } from "@testing-library/react"
import { expectNoRenderErrors } from "@tswebui/renderer/react/testing"
import { schema } from "@tswebui/schemas/components/Accordion/schema"
import { compileComponentSchema } from "@tswebui/schemas/schema/testing"
import { describe, expect, it } from "vitest"
import { axe } from "vitest-axe"
import { examplePath } from "../../testing/examplePath"
import { componentHarness, renderComponent } from "../../testing/renderComponent"
import AccordionDefinition from "./index"

// architecture.md §10.2 mapping: (1) examples and schema below; (2) bound read of value and
// title; (3) 2W write of `value` on click and keyboard (number or null in single mode, array in
// multiple mode); (4) Accordion has no actions, the schema rejects unknown keys such as
// `changeAction`; (5) checks do not apply (Accordion is not Checkable), the schema rejects
// `checks`; (6) keyboard and ARIA; (7) vitest-axe; (8) Accordion renders no library strings, so
// cs and en render the same.

type Message = {
  updateComponents?: { components: { component: string; [prop: string]: unknown }[] }
  [key: string]: unknown
}

// JSON files are outside the tsconfig file list, so the examples are read with fs.
const loadExample = (name: string): Message[] =>
  JSON.parse(readFileSync(examplePath("Accordion", name), "utf8")) as Message[]

const minimal = loadExample("minimal")
const full = loadExample("full")

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
const SURFACE = "accordion"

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

/** Accordion root with `n` sections S0…Sn-1 over Text children c0…cn-1; `items` overrides. */
function accordionDef(
  props: Record<string, unknown>,
  n = 3,
  items: Record<number, Record<string, unknown>> = {},
  data?: Record<string, unknown>
) {
  const list = Array.from({ length: n }, (_, i) => ({
    title: `S${i}`,
    child: `c${i}`,
    ...items[i],
  }))
  const children = Array.from({ length: n }, (_, i) => ({
    id: `c${i}`,
    component: "Text",
    text: `Body ${i}`,
  }))
  return surface([{ id: "root", component: "Accordion", items: list, ...props }, ...children], data)
}

const triggers = (container: HTMLElement): HTMLElement[] =>
  within(container).queryAllByRole("button")
const trigger = (container: HTMLElement, name: string): HTMLElement =>
  within(container).getByRole("button", { name })
const expanded = (container: HTMLElement): string[] =>
  triggers(container)
    .filter((t) => t.getAttribute("aria-expanded") === "true")
    .map((t) => t.textContent ?? "")

type PropJson = { description?: string; default?: unknown; minItems?: number }
type ItemJson = { required?: string[]; properties?: Record<string, PropJson> }
type SchemaJson = {
  required?: string[]
  properties?: Record<string, PropJson & { items?: ItemJson }>
}

/** Finds the object part of the component schema that declares `items`. */
function propsPart(node: unknown): SchemaJson {
  const queue: unknown[] = [node]
  while (queue.length > 0) {
    const current = queue.shift()
    if (current === null || typeof current !== "object") continue
    const obj = current as SchemaJson & { allOf?: unknown[] }
    if (obj.properties?.items !== undefined) return obj
    if (Array.isArray(obj.allOf)) queue.push(...obj.allOf)
  }
  throw new Error("Accordion props not found in schema")
}

const PROP_NAMES = ["items", "multiple", "value", "variant"]
const ITEM_KEYS = ["title", "child"]

describe("Accordion definition and schema", () => {
  it("is a valid definition named after its folder", () => {
    expect(AccordionDefinition.name).toBe("Accordion")
    expect(typeof AccordionDefinition.impl).toBe("function")
  })

  it("matches the C15 props table", () => {
    const part = propsPart(JSON.parse(JSON.stringify(schema)))
    const props = part.properties ?? {}
    expect(part.required).toContain("items")
    for (const name of PROP_NAMES) expect(props[name]?.description, name).toMatch(/\S/)
    for (const name of ["multiple", "value"]) expect(part.required ?? []).not.toContain(name)
    expect(props.items?.minItems).toBe(1)
    expect(props.multiple?.default).toBe(false)
    expect(props.value).not.toHaveProperty("default")
    const item = props.items?.items ?? {}
    expect([...(item.required ?? [])].sort()).toEqual(["child", "title"])
    for (const key of ITEM_KEYS) expect(item.properties?.[key]?.description, key).toMatch(/\S/)
  })

  it("the full example uses every prop", () => {
    const defs = [...minimal, ...full]
      .flatMap((m) => m.updateComponents?.components ?? [])
      .filter((d) => d.component === "Accordion")
    expect(defs.length).toBe(2)
    const [min, root] = defs as Record<string, unknown>[]
    expect(Object.keys(min ?? {}).sort()).toEqual(["component", "id", "items"])
    for (const name of PROP_NAMES) expect(root, name).toHaveProperty(name)
  })

  it("rejects missing or empty items, an item without child, unknown keys and checks", () => {
    const validate = compileComponentSchema(schema)
    const ok = { id: "root", component: "Accordion", items: [{ title: "A", child: "a" }] }
    expect(validate(ok)).toBe(true)
    expect(validate({ ...ok, value: [0] })).toBe(true)
    expect(validate({ ...ok, value: 0 })).toBe(true)
    expect(validate({ id: "root", component: "Accordion" })).toBe(false)
    expect(validate({ ...ok, items: [] })).toBe(false)
    expect(validate({ ...ok, items: [{ title: "A" }] })).toBe(false)
    expect(validate({ ...ok, items: [{ title: "A", child: "a", bogus: 1 }] })).toBe(false)
    expect(validate({ ...ok, multiple: "yes" })).toBe(false)
    expect(validate({ ...ok, bogus: 1 })).toBe(false)
    expect(validate({ ...ok, changeAction: { event: { name: "x" } } })).toBe(false)
    expect(validate({ ...ok, "@checks": [] })).toBe(false)
  })

  it("binding map lists the item paths with their kinds", () => {
    const bindings = componentHarness().bindingMap.Accordion ?? []
    const kind = (path: string) => bindings.find((b) => b.path === path)?.kind
    expect(kind("items.*.title")).toBe("dynamic")
    expect(kind("items.*.child")).toBe("childId")
    expect(kind("value")).toBe("dynamic")
    expect(["literal", undefined]).toContain(kind("multiple"))
  })
})

describe("Accordion examples", () => {
  it("renders the minimal example collapsed", async () => {
    const view = await renderComponent(minimal)
    expect(triggers(view.container).map((t) => t.textContent)).toEqual(["First", "Second"])
    expect(expanded(view.container)).toEqual([])
    expect(view.container).not.toHaveTextContent("First section")
    expect(view.container).not.toHaveTextContent("Second section")
    expectNoRenderErrors(view)
  })

  it("renders the full example with sections 0 and 2 open and the bound title", async () => {
    const view = await renderComponent(full)
    expect(expanded(view.container)).toEqual(["Order", "Shipping"])
    expect(view.container).toHaveTextContent("Three items in the cart")
    expect(view.container).toHaveTextContent("Delivery within two days")
    expect(view.container).not.toHaveTextContent("Paid by card")
    expectNoRenderErrors(view)
  })
})

describe("Accordion behaviour (C15 AT)", () => {
  it("AT bound value opens sections in single mode and follows the data model", async () => {
    const view = await renderComponent(
      accordionDef(
        { value: { "@path": "/o" } },
        3,
        { 0: { title: { "@path": "/n" } } },
        { o: 1, n: "A" }
      )
    )
    expect(expanded(view.container)).toEqual(["S1"])
    expect(view.container).toHaveTextContent("Body 1")
    expect(triggers(view.container)[0]).toHaveTextContent("A")
    await view.push([dataModel("/o", 2), dataModel("/n", "B")])
    expect(expanded(view.container)).toEqual(["S2"])
    expect(view.container).toHaveTextContent("Body 2")
    expect(view.container).not.toHaveTextContent("Body 1")
    expect(triggers(view.container)[0]).toHaveTextContent("B")
    await view.push([dataModel("/o", null)])
    expect(expanded(view.container)).toEqual([])
    await view.push([dataModel("/o", 7)])
    expect(expanded(view.container)).toEqual([])
    expect(view.data("/o")).toBe(7)
    expectNoRenderErrors(view)
  })

  it("AT bound value opens several sections in multiple mode", async () => {
    const view = await renderComponent(
      accordionDef({ multiple: true, value: { "@path": "/o" } }, 3, {}, { o: [0, 2] })
    )
    expect(expanded(view.container)).toEqual(["S0", "S2"])
    await view.push([dataModel("/o", [1])])
    expect(expanded(view.container)).toEqual(["S1"])
    await view.push([dataModel("/o", [9, -1, "x", 0])])
    expect(expanded(view.container)).toEqual(["S0"])
    expectNoRenderErrors(view)
  })

  it("AT a toggle writes the value; clicking the open section closes it", async () => {
    const view = await renderComponent(accordionDef({ value: { "@path": "/o" } }, 3, {}, {}))
    await view.user.click(trigger(view.container, "S1"))
    expect(view.data("/o")).toBe(1)
    expect(expanded(view.container)).toEqual(["S1"])
    await view.user.click(trigger(view.container, "S2"))
    expect(view.data("/o")).toBe(2)
    expect(expanded(view.container)).toEqual(["S2"])
    await view.user.click(trigger(view.container, "S2"))
    expect(view.data("/o")).toBeNull()
    expect(expanded(view.container)).toEqual([])
    expectNoRenderErrors(view)
  })

  it("AT multiple mode writes a sorted array", async () => {
    const view = await renderComponent(
      accordionDef({ multiple: true, value: { "@path": "/o" } }, 3, {}, {})
    )
    await view.user.click(trigger(view.container, "S2"))
    expect(view.data("/o")).toEqual([2])
    await view.user.click(trigger(view.container, "S0"))
    expect(view.data("/o")).toEqual([0, 2])
    expect(expanded(view.container)).toEqual(["S0", "S2"])
    await view.user.click(trigger(view.container, "S2"))
    expect(view.data("/o")).toEqual([0])
    await view.user.click(trigger(view.container, "S0"))
    expect(view.data("/o")).toEqual([])
    expect(expanded(view.container)).toEqual([])
    expectNoRenderErrors(view)
  })

  it("AT unbound literal value toggles locally without writing", async () => {
    const view = await renderComponent(accordionDef({ value: 1 }, 3, {}, { other: 1 }))
    expect(expanded(view.container)).toEqual(["S1"])
    const before = view.data("/")
    await view.user.click(trigger(view.container, "S0"))
    expect(expanded(view.container)).toEqual(["S0"])
    expect(view.data("/")).toEqual(before)
    expectNoRenderErrors(view)
  })

  it("AT keyboard: arrows, Home and End move; Enter and Space toggle", async () => {
    const view = await renderComponent(accordionDef({ value: { "@path": "/o" } }, 4, {}, {}))
    await view.user.tab()
    expect(trigger(view.container, "S0")).toHaveFocus()
    await view.user.keyboard("{ArrowDown}")
    expect(trigger(view.container, "S1")).toHaveFocus()
    await view.user.keyboard("{ArrowUp}")
    expect(trigger(view.container, "S0")).toHaveFocus()
    await view.user.keyboard("{End}")
    expect(trigger(view.container, "S3")).toHaveFocus()
    await view.user.keyboard("{Home}")
    expect(trigger(view.container, "S0")).toHaveFocus()
    await view.user.keyboard("{ArrowDown}")
    await view.user.keyboard("{Enter}")
    expect(view.data("/o")).toBe(1)
    expect(expanded(view.container)).toEqual(["S1"])
    await view.user.keyboard(" ")
    expect(view.data("/o")).toBeNull()
    expect(expanded(view.container)).toEqual([])
    expectNoRenderErrors(view)
  })

  it("AT keyboard in multiple mode: Space opens a second section", async () => {
    const view = await renderComponent(
      accordionDef({ multiple: true, value: { "@path": "/o" } }, 3, {}, { o: [0] })
    )
    trigger(view.container, "S2").focus()
    await view.user.keyboard(" ")
    expect(view.data("/o")).toEqual([0, 2])
    expect(expanded(view.container)).toEqual(["S0", "S2"])
    expectNoRenderErrors(view)
  })

  it("ARIA: triggers sit in headings and control labelled regions", async () => {
    const view = await renderComponent(accordionDef({ value: 1 }, 3))
    expect(within(view.container).getAllByRole("heading")).toHaveLength(3)
    const open = trigger(view.container, "S1")
    expect(open).toHaveAttribute("aria-expanded", "true")
    expect(trigger(view.container, "S0")).toHaveAttribute("aria-expanded", "false")
    const region = within(view.container).getByRole("region")
    expect(open).toHaveAttribute("aria-controls", region.id)
    expect(region).toHaveAttribute("aria-labelledby", open.id)
    expect(region).toHaveTextContent("Body 1")
    expectNoRenderErrors(view)
  })
})

describe("Accordion §10.2", () => {
  it("has no axe violations (single open)", async () => {
    const view = await renderComponent(accordionDef({ value: 0 }, 3))
    expect(await axe(view.container)).toHaveNoViolations()
    expectNoRenderErrors(view)
  })

  it.each(["cs", "en"] as const)("renders the agent titles unchanged in %s", async (locale) => {
    const view = await renderComponent(minimal, { locale })
    expect(triggers(view.container).map((t) => t.textContent)).toEqual(["First", "Second"])
    expectNoRenderErrors(view)
  })
})

describe("Accordion variant", () => {
  const root = (container: HTMLElement): HTMLElement =>
    container.querySelector<HTMLElement>('[data-slot="accordion"]') as HTMLElement

  it("is default without the prop", async () => {
    const view = await renderComponent(accordionDef({}, 2))
    expect(root(view.container)).toHaveAttribute("data-variant", "default")
    expect(trigger(view.container, "S0")).toHaveClass("py-4", "text-sm")
  })

  it("section titles in the type of a level-4 heading", async () => {
    const view = await renderComponent(accordionDef({ variant: "section" }, 2))
    expect(root(view.container)).toHaveAttribute("data-variant", "section")
    expect(trigger(view.container, "S0")).toHaveClass("text-[1.125em]", "font-heading")
    expect(trigger(view.container, "S0")).not.toHaveClass("text-sm")
  })

  it("compact is dense and borderless", async () => {
    const view = await renderComponent(accordionDef({ variant: "compact", value: 0 }, 2))
    expect(root(view.container)).toHaveAttribute("data-variant", "compact")
    expect(trigger(view.container, "S0")).toHaveClass("py-1", "text-xs")
    const item = view.container.querySelector('[data-slot="accordion-item"]')
    expect(item).toHaveClass("border-b-0")
    expect(within(view.container).getByText("Body 0")).toBeVisible()
  })
})
