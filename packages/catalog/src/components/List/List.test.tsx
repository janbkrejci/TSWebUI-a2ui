/// <reference types="node" />
/**
 * List (catalog.md C12 AT, architecture.md §10.2).
 *
 * §10.2 points that do not apply: (3) 2W write, (4) action payload and (5) checks, because List
 * has no writable prop, no action and is not Checkable; (6) keyboard, because it owns no focusable
 * element (its ARIA roles are tested); (8) List renders no library strings, emptyText is agent
 * text, so it renders identically in cs and en (tested below).
 */
import { readFileSync } from "node:fs"
import { within } from "@testing-library/react"
import { a2uiSchemas } from "@tswebui/protocol/schemas"
import { expectNoRenderErrors } from "@tswebui/renderer/react/testing"
import {
  ALIGN_VALUES,
  DIRECTION_VALUES,
  GAP_VALUES,
  schema,
} from "@tswebui/schemas/components/List/schema"
import {
  ALIGN_VALUES as ROW_ALIGN_VALUES,
  GAP_VALUES as ROW_GAP_VALUES,
} from "@tswebui/schemas/components/Row/schema"
import { compileComponentSchema } from "@tswebui/schemas/schema/testing"
import { afterEach, describe, expect, it, vi } from "vitest"
import { axe } from "vitest-axe"
import { examplePath } from "../../testing/examplePath"
import { renderComponent } from "../../testing/renderComponent"
import { ALIGN_CLASSES, GAP_CLASSES, pickEnum } from "../Row/flex"
import ListDefinition from "./index"
import { DIVIDED_CLASSES, ITEM_CLASSES, ITEM_DIVIDED_CLASSES, LIST_CLASSES } from "./List"

type Message = {
  updateComponents?: { components: { component: string; [prop: string]: unknown }[] }
  [key: string]: unknown
}

type PropJson = { description?: string; default?: unknown; enum?: unknown[] }
type SchemaJson = {
  required?: string[]
  properties?: Record<string, PropJson>
  description?: string
}

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
const SURFACE = "list"
const PROP_NAMES = ["children", "direction", "align", "gap", "divided", "emptyText"]

const loadExample = (file: string): Message[] =>
  JSON.parse(readFileSync(examplePath("List", file), "utf8")) as Message[]
const minimal = loadExample("minimal")
const full = loadExample("full")

/** Finds the object part of a component schema that declares `children`. */
function propsPart(node: unknown): SchemaJson {
  const queue: unknown[] = [node]
  while (queue.length > 0) {
    const current = queue.shift()
    if (current === null || typeof current !== "object") continue
    const obj = current as SchemaJson & { allOf?: unknown[] }
    if (obj.properties?.children !== undefined) return obj
    if (Array.isArray(obj.allOf)) queue.push(...obj.allOf)
  }
  throw new Error("props part not found")
}

const classesOf = (value: string): string[] => value.split(" ").filter((c) => c !== "")

const dataModel = (path: string, value: unknown) => ({
  version: "1.0",
  updateDataModel: { surfaceId: SURFACE, path, value },
})
const components = (list: readonly Record<string, unknown>[]) => ({
  version: "1.0",
  updateComponents: { surfaceId: SURFACE, components: list },
})
function surface(list: readonly Record<string, unknown>[], data?: Record<string, unknown>) {
  const messages: unknown[] = [
    { version: "1.0", createSurface: { surfaceId: SURFACE, catalogId: CATALOG_ID } },
    components(list),
  ]
  if (data !== undefined) messages.push(dataModel("/", data))
  return messages
}
const text = (id: string, value: unknown, extra: Record<string, unknown> = {}) => ({
  id,
  component: "Text",
  text: value,
  ...extra,
})
/** Root List with three Text children a, b, c. */
const withChildren = (props: Record<string, unknown>, data?: Record<string, unknown>) =>
  surface(
    [
      { id: "root", component: "List", children: ["a", "b", "c"], ...props },
      text("a", "A"),
      text("b", "B"),
      text("c", "C"),
    ],
    data
  )
/** Root List over the template array `/items`. */
const template = (data: Record<string, unknown>, props: Record<string, unknown> = {}) =>
  surface(
    [
      {
        id: "root",
        component: "List",
        children: { componentId: "item", path: "/items" },
        ...props,
      },
      text("item", { "@path": "label" }),
    ],
    data
  )

const findRoot = (container: HTMLElement): HTMLElement | null =>
  container.querySelector<HTMLElement>('[data-slot="list"]')
function root(container: HTMLElement): HTMLElement {
  const el = findRoot(container)
  if (el === null) throw new Error("no List element rendered")
  return el
}
const itemTexts = (el: HTMLElement): string[] =>
  [...el.querySelectorAll('[role="listitem"]')].map((c) => c.textContent ?? "")

afterEach(() => {
  vi.restoreAllMocks()
})

describe("List definition and schema", () => {
  it("is a valid definition named after its folder", () => {
    expect(ListDefinition.name).toBe("List")
    expect(typeof ListDefinition.impl).toBe("function")
  })

  it("the align and gap constants equal Row's", () => {
    expect([...ALIGN_VALUES]).toEqual([...ROW_ALIGN_VALUES])
    expect([...GAP_VALUES]).toEqual([...ROW_GAP_VALUES])
  })

  it("minimal example uses only required props, full example uses every prop", () => {
    const find = (messages: Message[]) =>
      messages
        .flatMap((m) => m.updateComponents?.components ?? [])
        .find((d) => d.component === "List")
    expect(Object.keys(find(minimal) ?? {}).sort()).toEqual(["children", "component", "id"])
    const def = find(full)
    for (const prop of PROP_NAMES) expect(def, prop).toHaveProperty(prop)
  })

  it("matches the C12 props table", () => {
    const part = propsPart(JSON.parse(JSON.stringify(schema)))
    const props = part.properties ?? {}
    expect(part.required ?? []).toContain("children")
    for (const prop of PROP_NAMES.slice(1)) expect(part.required ?? []).not.toContain(prop)
    for (const prop of PROP_NAMES) expect(props[prop]?.description, prop).toMatch(/\S/)
    expect(props.direction?.default).toBe("vertical")
    expect(props.direction?.enum).toEqual([...DIRECTION_VALUES])
    expect(props.align?.default).toBe("stretch")
    expect(props.gap?.default).toBe("sm")
    expect(props.gap?.enum).toEqual([...ROW_GAP_VALUES])
    expect(props.divided?.default).toBe(false)
    expect(props.emptyText?.default).toBeUndefined()
  })

  it("keeps the basic catalog props exactly (D9)", () => {
    const basicComponents = (a2uiSchemas.basicCatalog as { components: Record<string, unknown> })
      .components
    const basic = propsPart(basicComponents.List)
    const ours = propsPart(JSON.parse(JSON.stringify(schema)))
    expect(new Set(ours.required)).toEqual(new Set(basic.required))
    for (const prop of ["direction", "align"]) {
      expect(new Set(ours.properties?.[prop]?.enum), prop).toEqual(
        new Set(basic.properties?.[prop]?.enum)
      )
      expect(ours.properties?.[prop]?.default, prop).toBe(basic.properties?.[prop]?.default)
    }
    for (const prop of ["children", "direction", "align"]) {
      const official = basic.properties?.[prop]?.description ?? ""
      expect(official, prop).not.toBe("")
      expect(ours.properties?.[prop]?.description?.startsWith(official), prop).toBe(true)
    }
  })

  it("rejects an unknown direction or gap, missing children and an unknown prop", () => {
    const validate = compileComponentSchema(schema)
    const ok = { id: "root", component: "List", children: ["a"] }
    expect(validate(ok)).toBe(true)
    expect(validate({ ...ok, children: { componentId: "x", path: "/xs" } })).toBe(true)
    expect(validate({ ...ok, emptyText: { "@path": "/e" } })).toBe(true)
    expect(validate({ ...ok, direction: "diagonal" })).toBe(false)
    expect(validate({ ...ok, gap: "xl" })).toBe(false)
    expect(validate({ ...ok, divided: "yes" })).toBe(false)
    expect(validate({ id: "root", component: "List" })).toBe(false)
    expect(validate({ ...ok, bogus: 1 })).toBe(false)
  })
})

describe("List examples", () => {
  it("renders the minimal example", async () => {
    const view = await renderComponent(minimal)
    const el = root(view.container)
    expect(el).toHaveAttribute("role", "list")
    expect(itemTexts(el)).toEqual(["Apples", "Bananas", "Cherries"])
    expectNoRenderErrors(view)
  })

  it("renders the full example as a labelled, divided list", async () => {
    const warn = vi.spyOn(console, "warn")
    const view = await renderComponent(full)
    const list = within(view.container).getByRole("list", { name: "Fruits" })
    expect(itemTexts(list)).toEqual(["Apples", "Bananas", "Cherries"])
    expect(list).toHaveClass("divide-y")
    expect(warn).not.toHaveBeenCalled()
    expectNoRenderErrors(view)
  })
})

describe("List behaviour (AT)", () => {
  it("AT roles: role=list with one direct role=listitem per child", async () => {
    const view = await renderComponent(withChildren({}))
    const list = within(view.container).getByRole("list")
    const items = within(view.container).getAllByRole("listitem")
    expect(items).toHaveLength(3)
    for (const item of items) expect(item.parentElement).toBe(list)
    expect([...list.children]).toEqual(items)
    expect(items.map((i) => i.textContent)).toEqual(["A", "B", "C"])
    expect(list.querySelectorAll('[role="listitem"] [role="listitem"]')).toHaveLength(0)
    expectNoRenderErrors(view)
  })

  it("AT divided borders (vertical)", async () => {
    const view = await renderComponent(withChildren({ divided: true, gap: "lg" }))
    const list = within(view.container).getByRole("list")
    expect(list).toHaveClass("divide-y", "divide-border", "gap-0")
    expect(list).not.toHaveClass("gap-6")
    for (const item of within(view.container).getAllByRole("listitem")) {
      expect(item).toHaveClass(...classesOf(ITEM_DIVIDED_CLASSES.vertical))
    }
  })

  it("AT divided borders (horizontal)", async () => {
    const view = await renderComponent(withChildren({ divided: true, direction: "horizontal" }))
    const list = within(view.container).getByRole("list")
    expect(list).toHaveClass(...classesOf(DIVIDED_CLASSES.horizontal))
    expect(list).not.toHaveClass("divide-y")
    for (const item of within(view.container).getAllByRole("listitem")) {
      expect(item).toHaveClass("px-2", "first:pl-0", "last:pr-0")
    }
  })

  it("is not divided by default and uses gap sm", async () => {
    const view = await renderComponent(withChildren({}))
    const list = within(view.container).getByRole("list")
    expect(list.className).not.toMatch(/divide-/)
    expect(list).toHaveClass("gap-2", "items-stretch")
    for (const item of within(view.container).getAllByRole("listitem"))
      expect(item).not.toHaveClass("py-2")
  })

  it("AT emptyText for an empty template", async () => {
    const view = await renderComponent(template({ items: [] }, { emptyText: "Nothing here" }))
    const el = root(view.container)
    expect(el).toHaveTextContent("Nothing here")
    expect(el).toHaveAttribute("data-empty")
    expect(within(view.container).queryByRole("list")).toBeNull()
    expect(within(view.container).queryAllByRole("listitem")).toHaveLength(0)
    expectNoRenderErrors(view)
  })

  it("a bound emptyText updates and the list switches between empty and filled", async () => {
    const view = await renderComponent(
      template({ items: [], e: "Empty" }, { emptyText: { "@path": "/e" } })
    )
    expect(root(view.container)).toHaveTextContent("Empty")
    await view.push([dataModel("/e", "Still empty")])
    expect(root(view.container)).toHaveTextContent("Still empty")

    await view.push([dataModel("/items", [{ label: "one" }, { label: "two" }])])
    expect(itemTexts(within(view.container).getByRole("list"))).toEqual(["one", "two"])
    expect(view.container).not.toHaveTextContent("Still empty")

    await view.push([dataModel("/items", [])])
    expect(within(view.container).queryByRole("list")).toBeNull()
    expect(root(view.container)).toHaveTextContent("Still empty")
    expectNoRenderErrors(view)
  })

  it("a missing template array also shows emptyText", async () => {
    const view = await renderComponent(template({}, { emptyText: "None" }))
    expect(root(view.container)).toHaveTextContent("None")
    expect(within(view.container).queryByRole("list")).toBeNull()
    expectNoRenderErrors(view)
  })

  it("explicit empty children show emptyText", async () => {
    const view = await renderComponent(
      surface([{ id: "root", component: "List", children: [], emptyText: "Empty" }])
    )
    expect(root(view.container)).toHaveTextContent("Empty")
    expect(within(view.container).queryByRole("list")).toBeNull()
    expectNoRenderErrors(view)
  })

  it("an empty list without emptyText renders an empty container", async () => {
    const view = await renderComponent(template({ items: [] }))
    const el = root(view.container)
    expect(el.children).toHaveLength(0)
    expect(el).toHaveTextContent(/^$/)
    expectNoRenderErrors(view)
  })

  it("AT horizontal scroll classes", async () => {
    const view = await renderComponent(withChildren({ direction: "horizontal" }))
    const list = within(view.container).getByRole("list")
    expect(list).toHaveClass("flex-row", "overflow-x-auto", "scrollbar-hidden")
    expect(list).toHaveClass(...classesOf(LIST_CLASSES.horizontal))
    expect(list).toHaveAttribute("data-direction", "horizontal")
    for (const item of within(view.container).getAllByRole("listitem")) {
      expect(item).toHaveClass("max-w-[80%]", "shrink-0")
    }
  })

  it("vertical (default) scrolls on y and does not limit item width", async () => {
    const view = await renderComponent(withChildren({}))
    const list = within(view.container).getByRole("list")
    expect(list).toHaveClass(...classesOf(LIST_CLASSES.vertical))
    expect(list).toHaveClass("flex-col", "overflow-y-auto")
    expect(list).not.toHaveClass("overflow-x-auto")
    for (const item of within(view.container).getAllByRole("listitem")) {
      expect(item).toHaveClass(...classesOf(ITEM_CLASSES.vertical))
      expect(item).not.toHaveClass("max-w-[80%]")
    }
  })

  it.each(ALIGN_VALUES)("align class mapping: %s", async (align) => {
    const view = await renderComponent(withChildren({ align }))
    expect(within(view.container).getByRole("list")).toHaveClass(...classesOf(ALIGN_CLASSES[align]))
    expectNoRenderErrors(view)
  })

  it.each(GAP_VALUES)("gap class mapping: %s", async (gap) => {
    const view = await renderComponent(withChildren({ gap }))
    expect(within(view.container).getByRole("list")).toHaveClass(GAP_CLASSES[gap])
  })

  it("template items bind relative paths and follow data updates", async () => {
    const view = await renderComponent(
      template({ items: [{ label: "one" }, { label: "two" }, { label: "three" }] })
    )
    expect(itemTexts(within(view.container).getByRole("list"))).toEqual(["one", "two", "three"])
    await view.push([dataModel("/items/1/label", "TWO")])
    expect(itemTexts(within(view.container).getByRole("list"))).toEqual(["one", "TWO", "three"])
    await view.push([dataModel("/items/3", { label: "four" })])
    expect(within(view.container).getAllByRole("listitem")).toHaveLength(4)
    expectNoRenderErrors(view)
  })

  it("a hidden child leaves an empty item wrapper that is display:none", async () => {
    const view = await renderComponent(
      surface([
        { id: "root", component: "List", children: ["a", "b"] },
        text("a", "A"),
        text("b", "B", { visible: false }),
      ])
    )
    const items = root(view.container).querySelectorAll('[role="listitem"]')
    expect(items[1]?.matches(":empty")).toBe(true)
    expect(items[1]).toHaveClass("empty:hidden")
    expectNoRenderErrors(view)
  })

  it("a hidden List renders nothing", async () => {
    const view = await renderComponent(withChildren({ visible: false }))
    expect(findRoot(view.container)).toBeNull()
  })
})

describe("List §10.2", () => {
  it("bound accessibility label and description update", async () => {
    const view = await renderComponent(
      withChildren(
        { "@accessibility": { label: { "@path": "/l" }, description: "Shopping" } },
        { l: "First" }
      )
    )
    const list = within(view.container).getByRole("list")
    expect(list).toHaveAttribute("aria-label", "First")
    expect(list).toHaveAttribute("aria-description", "Shopping")
    await view.push([dataModel("/l", "Second")])
    expect(within(view.container).getByRole("list")).toHaveAttribute("aria-label", "Second")
    expectNoRenderErrors(view)
  })

  it.each([
    ["horizontal divided", withChildren({ direction: "horizontal", divided: true })],
    ["empty with emptyText", template({ items: [] }, { emptyText: "Nothing here" })],
  ] as const)("has no axe violations (%s)", async (_label, messages) => {
    const view = await renderComponent(messages)
    expect(await axe(view.container)).toHaveNoViolations()
    expectNoRenderErrors(view)
  })

  it.each(["cs", "en"] as const)("renders emptyText unchanged in %s", async (locale) => {
    const view = await renderComponent(template({ items: [] }, { emptyText: "Prázdné / Empty" }), {
      locale,
    })
    expect(root(view.container)).toHaveTextContent("Prázdné / Empty")
    expectNoRenderErrors(view)
  })
})

describe("List safe defaults (X12)", () => {
  it("a malformed direction falls back to vertical and warns once", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined)
    const where = "List#bad-direction"
    expect(pickEnum("diagonal", DIRECTION_VALUES, "vertical", where, "direction")).toBe("vertical")
    expect(pickEnum(3, DIRECTION_VALUES, "vertical", where, "direction")).toBe("vertical")
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it("a malformed message is rejected before it reaches the component", async () => {
    const view = await renderComponent(
      surface([{ id: "root", component: "List", children: "x", direction: "diagonal" }])
    )
    expect(findRoot(view.container)).toBeNull()
    expect(view.errors.length).toBeGreaterThan(0)
  })
})
