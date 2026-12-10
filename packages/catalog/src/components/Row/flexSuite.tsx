/// <reference types="node" />
/**
 * Behaviour suite shared by Row.test.tsx and Column.test.tsx (catalog.md C10/C11 AT,
 * architecture.md §10.2). Test-only module: it imports vitest and must never be imported from
 * production code.
 *
 * §10.2 points that do not apply: (3) 2W write, (4) action payload and (5) checks, because Row and
 * Column have no bound writable prop, no action and are not Checkable; (6) keyboard, because they
 * own no focusable element; (8) cs/en, because they render no library strings (the generic suite
 * in catalog.test.ts renders both examples in cs and en).
 */
import { readFileSync } from "node:fs"
import { a2uiSchemas } from "@tswebui/protocol/schemas"
import type { AnyComponentDefinition } from "@tswebui/renderer/react"
import { expectNoRenderErrors } from "@tswebui/renderer/react/testing"
import { ALIGN_VALUES, GAP_VALUES, JUSTIFY_VALUES } from "@tswebui/schemas/components/Row/schema"
import { compileComponentSchema } from "@tswebui/schemas/schema/testing"
import type { TSchema } from "typebox"
import { afterEach, describe, expect, it, vi } from "vitest"
import { examplePath } from "../../testing/examplePath"
import { renderComponent } from "../../testing/renderComponent"
import { ALIGN_CLASSES, type Axis, GAP_CLASSES, JUSTIFY_CLASSES, pickEnum, weightOf } from "./flex"

type Message = {
  updateComponents?: { components: { component: string; [prop: string]: unknown }[] }
  [key: string]: unknown
}

export type FlexSuiteInput = {
  readonly name: "Row" | "Column"
  readonly axis: Axis
  readonly definition: AnyComponentDefinition
  readonly schema: TSchema
  readonly enums: {
    readonly justify: readonly string[]
    readonly align: readonly string[]
    readonly gap: readonly string[]
  }
  /** Accessible name of the full example's root group. */
  readonly fullLabel: string
  /** Texts the full example renders, in order. */
  readonly fullTexts: readonly string[]
  /** Texts the minimal example renders, in order. */
  readonly minimalTexts: readonly string[]
}

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
const PROP_NAMES = ["children", "justify", "align", "gap", "wrap"]

type PropJson = { description?: string; default?: unknown; enum?: unknown[] }
type SchemaJson = {
  required?: string[]
  properties?: Record<string, PropJson>
  description?: string
}

/** Finds the object part of a component schema that declares `justify`. */
function propsPart(node: unknown): SchemaJson {
  const queue: unknown[] = [node]
  while (queue.length > 0) {
    const current = queue.shift()
    if (current === null || typeof current !== "object") continue
    const obj = current as SchemaJson & { allOf?: unknown[] }
    if (obj.properties?.justify !== undefined) return obj
    if (Array.isArray(obj.allOf)) queue.push(...obj.allOf)
  }
  throw new Error("props part not found")
}

const classesOf = (value: string): string[] => value.split(" ").filter((c) => c !== "")

export function describeFlexContainer(input: FlexSuiteInput): void {
  const { name, axis } = input
  const SURFACE = axis
  const loadExample = (file: string): Message[] =>
    JSON.parse(readFileSync(examplePath(name, file), "utf8")) as Message[]
  const minimal = loadExample("minimal")
  const full = loadExample("full")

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
  /** Root with three Text children a, b, c. */
  const withChildren = (props: Record<string, unknown>, data?: Record<string, unknown>) =>
    surface(
      [
        { id: "root", component: name, children: ["a", "b", "c"], ...props },
        text("a", "A"),
        text("b", "B"),
        text("c", "C"),
      ],
      data
    )

  const findRoot = (container: HTMLElement): HTMLElement | null =>
    container.querySelector<HTMLElement>(`[data-slot="${axis}"]`)
  function root(container: HTMLElement): HTMLElement {
    const el = findRoot(container)
    if (el === null) throw new Error(`no ${name} element rendered`)
    return el
  }
  const childTexts = (el: HTMLElement): string[] => [...el.children].map((c) => c.textContent ?? "")

  afterEach(() => {
    vi.restoreAllMocks()
  })

  describe(`${name} definition and schema`, () => {
    it("is a valid definition named after its folder", () => {
      expect(input.definition.name).toBe(name)
      expect(typeof input.definition.impl).toBe("function")
    })

    it("the enum constants equal Row's", () => {
      expect([...input.enums.justify]).toEqual([...JUSTIFY_VALUES])
      expect([...input.enums.align]).toEqual([...ALIGN_VALUES])
      expect([...input.enums.gap]).toEqual([...GAP_VALUES])
    })

    it("full example uses every prop", () => {
      const def = full
        .flatMap((m) => m.updateComponents?.components ?? [])
        .find((d) => d.component === name)
      for (const prop of PROP_NAMES) expect(def, prop).toHaveProperty(prop)
    })

    it(`matches the ${axis === "row" ? "C10" : "C11"} props table`, () => {
      const part = propsPart(JSON.parse(JSON.stringify(input.schema)))
      const props = part.properties ?? {}
      expect(part.required ?? []).toContain("children")
      for (const prop of ["justify", "align", "gap", "wrap"]) {
        expect(part.required ?? []).not.toContain(prop)
      }
      for (const prop of PROP_NAMES) expect(props[prop]?.description, prop).toMatch(/\S/)
      expect(props.justify?.default).toBe("start")
      expect(props.align?.default).toBe("stretch")
      expect(props.gap?.default).toBe("md")
      expect(props.wrap?.default).toBe(false)
      expect(props.gap?.enum).toEqual([...GAP_VALUES])
    })

    it("keeps the basic catalog props exactly (D9)", () => {
      const basicComponents = (a2uiSchemas.basicCatalog as { components: Record<string, unknown> })
        .components
      const basic = propsPart(basicComponents[name])
      const ours = propsPart(JSON.parse(JSON.stringify(input.schema)))
      expect(new Set(ours.required)).toEqual(new Set(basic.required))
      for (const prop of ["justify", "align"]) {
        expect(new Set(ours.properties?.[prop]?.enum), prop).toEqual(
          new Set(basic.properties?.[prop]?.enum)
        )
        expect(ours.properties?.[prop]?.default, prop).toBe(basic.properties?.[prop]?.default)
      }
      for (const prop of ["children", "justify", "align"]) {
        const official = basic.properties?.[prop]?.description ?? ""
        expect(official, prop).not.toBe("")
        expect(ours.properties?.[prop]?.description?.startsWith(official), prop).toBe(true)
      }
      expect(ours.description?.startsWith(basic.description ?? "?")).toBe(true)
    })

    it("rejects an unknown justify or gap, missing children and an unknown prop", () => {
      const validate = compileComponentSchema(input.schema)
      const ok = { id: "root", component: name, children: ["a"] }
      expect(validate(ok)).toBe(true)
      expect(validate({ ...ok, children: { componentId: "x", path: "/xs" } })).toBe(true)
      expect(validate({ ...ok, justify: "between" })).toBe(false)
      expect(validate({ ...ok, gap: "xl" })).toBe(false)
      expect(validate({ id: "root", component: name })).toBe(false)
      expect(validate({ ...ok, bogus: 1 })).toBe(false)
    })
  })

  describe(`${name} examples`, () => {
    it("renders the minimal example", async () => {
      const view = await renderComponent(minimal)
      const el = root(view.container)
      expect(childTexts(el)).toEqual([...input.minimalTexts])
      expect(el).not.toHaveAttribute("role")
      expectNoRenderErrors(view)
    })

    it("renders the full example as a labelled group", async () => {
      const warn = vi.spyOn(console, "warn")
      const view = await renderComponent(full)
      const el = root(view.container)
      expect(el).toHaveAttribute("role", "group")
      expect(el).toHaveAttribute("aria-label", input.fullLabel)
      expect(childTexts(el)).toEqual([...input.fullTexts])
      expect(warn).not.toHaveBeenCalled()
      expectNoRenderErrors(view)
    })
  })

  describe(`${name} behaviour (AT)`, () => {
    it(`the root is a ${axis} flex container`, async () => {
      const view = await renderComponent(withChildren({}))
      const el = root(view.container)
      expect(el).toHaveClass("flex", axis === "row" ? "flex-row" : "flex-col")
      if (axis === "row") expect(el).toHaveClass("w-full")
      expect(childTexts(el)).toEqual(["A", "B", "C"])
    })

    it.each(JUSTIFY_VALUES)("AT justify class mapping: %s", async (justify) => {
      const view = await renderComponent(withChildren({ justify }))
      expect(root(view.container)).toHaveClass(...classesOf(JUSTIFY_CLASSES[axis][justify]))
      expectNoRenderErrors(view)
    })

    it("maps justify on its own axis (stretch gives every child flex: 1 1 0)", () => {
      const minSize = axis === "row" ? "*:min-w-0" : "*:min-h-0"
      expect(classesOf(JUSTIFY_CLASSES[axis].stretch)).toEqual(
        expect.arrayContaining([axis === "row" ? "*:flex-[1_1_0]" : "*:flex-[1_1_0%]", minSize])
      )
      expect(JUSTIFY_CLASSES[axis].spaceBetween).toBe("justify-between")
    })

    it.each(ALIGN_VALUES)("AT align class mapping: %s", async (align) => {
      const view = await renderComponent(withChildren({ align }))
      expect(root(view.container)).toHaveClass(...classesOf(ALIGN_CLASSES[align]))
      expectNoRenderErrors(view)
    })

    it.each(GAP_VALUES)("gap class mapping: %s", async (gap) => {
      const view = await renderComponent(withChildren({ gap }))
      expect(root(view.container)).toHaveClass(GAP_CLASSES[gap])
    })

    it("defaults to justify start, align stretch, gap md and no wrap", async () => {
      const view = await renderComponent(withChildren({}))
      const el = root(view.container)
      expect(el).toHaveClass("justify-start", "items-stretch", "gap-4", "flex-nowrap")
      expect(el).not.toHaveClass("flex-wrap")
    })

    it("wrap: true wraps", async () => {
      const view = await renderComponent(withChildren({ wrap: true }))
      expect(root(view.container)).toHaveClass("flex-wrap")
    })

    it("AT weight sets flex-grow on a wrapper; unweighted children stay unwrapped", async () => {
      const view = await renderComponent(
        surface([
          { id: "root", component: name, children: ["a", "b", "c", "d"] },
          text("a", "A", { weight: 2 }),
          text("b", "B"),
          text("c", "C", { weight: 0.5 }),
          text("d", "D", { weight: 0 }),
        ])
      )
      const el = root(view.container)
      expect(childTexts(el)).toEqual(["A", "B", "C", "D"])
      const box = el.querySelector<HTMLElement>('[data-a2ui-weight="2"]')
      expect(box).not.toBeNull()
      expect(box?.parentElement).toBe(el)
      expect(box).toHaveTextContent("A")
      expect(box?.style.flexGrow).toBe("2")
      expect(box?.style.flexShrink).toBe("1")
      // A percentage keeps the content height in a Column of automatic height.
      expect(box?.style.flexBasis).toMatch(axis === "row" ? /^0(px)?$/ : /^0%$/)
      expect(box?.style.minWidth).toMatch(/^0/)
      if (axis === "column") {
        expect(box?.style.minHeight).toMatch(/^0/)
        expect(box).toHaveClass("flex-col")
      } else {
        expect(box).toHaveClass("flex-row")
      }
      expect(el.querySelector<HTMLElement>('[data-a2ui-weight="0.5"]')?.style.flexGrow).toBe("0.5")
      // b and d (weight 0) are direct children without a wrapper.
      expect(el.children[1]?.hasAttribute("data-a2ui-weight")).toBe(false)
      expect(el.children[3]?.hasAttribute("data-a2ui-weight")).toBe(false)
      expectNoRenderErrors(view)
    })

    it("weight follows updateComponents of the child", async () => {
      const view = await renderComponent(
        surface([
          { id: "root", component: name, children: ["a", "b"] },
          text("a", "A", { weight: 2 }),
          text("b", "B"),
        ])
      )
      await view.push([components([text("a", "A", { weight: 3 })])])
      const box = root(view.container).querySelector<HTMLElement>("[data-a2ui-weight]")
      expect(box?.style.flexGrow).toBe("3")
      await view.push([components([text("a", "A")])])
      expect(root(view.container).querySelector("[data-a2ui-weight]")).toBeNull()
      expectNoRenderErrors(view)
    })

    it("a malformed weight is ignored with one warning", async () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined)
      const view = await renderComponent(
        surface([
          { id: "root", component: name, children: ["neg"] },
          text("neg", "N", { weight: -1 }),
        ])
      )
      expect(root(view.container).querySelector("[data-a2ui-weight]")).toBeNull()
      expect(root(view.container)).toHaveTextContent("N")
      expect(warn).toHaveBeenCalled()
    })

    const template = (data: Record<string, unknown>, item: Record<string, unknown> = {}) =>
      surface(
        [
          { id: "root", component: name, children: { componentId: "item", path: "/items" } },
          text("item", { "@path": "label" }, item),
        ],
        data
      )

    it("AT template with 3 items renders 3 children with relative bindings", async () => {
      const view = await renderComponent(
        template({ items: [{ label: "one" }, { label: "two" }, { label: "three" }] })
      )
      expect(childTexts(root(view.container))).toEqual(["one", "two", "three"])

      await view.push([dataModel("/items/1/label", "TWO")])
      expect(childTexts(root(view.container))).toEqual(["one", "TWO", "three"])

      await view.push([dataModel("/items/3", { label: "four" })])
      expect(childTexts(root(view.container))).toEqual(["one", "TWO", "three", "four"])

      await view.push([dataModel("/items", [{ label: "only" }])])
      expect(childTexts(root(view.container))).toEqual(["only"])
      expectNoRenderErrors(view)
    })

    it("a weighted template item is wrapped once per item", async () => {
      const view = await renderComponent(
        template({ items: [{ label: "x" }, { label: "y" }, { label: "z" }] }, { weight: 1 })
      )
      const el = root(view.container)
      expect(el.children).toHaveLength(3)
      for (const child of el.children) {
        expect(child).toHaveAttribute("data-a2ui-weight", "1")
        expect((child as HTMLElement).style.flexGrow).toBe("1")
      }
      expect(childTexts(el)).toEqual(["x", "y", "z"])
      expectNoRenderErrors(view)
    })

    it.each([
      ["an empty array", { items: [] }],
      ["a missing array", {}],
    ] as const)("AT empty template renders nothing (%s)", async (_label, data) => {
      const view = await renderComponent(template({ ...data }))
      const el = root(view.container)
      expect(el.children).toHaveLength(0)
      expect(el).toHaveTextContent(/^$/)
      expectNoRenderErrors(view)
    })

    it("AT hidden child leaves no gap", async () => {
      const view = await renderComponent(
        surface([
          { id: "root", component: name, children: ["a", "b", "c"] },
          text("a", "A"),
          text("b", "B", { visible: false }),
          text("c", "C"),
        ])
      )
      const el = root(view.container)
      expect(el.children).toHaveLength(2)
      expect(childTexts(el)).toEqual(["A", "C"])
      expectNoRenderErrors(view)
    })

    it("a hidden weighted child leaves an empty wrapper that is display:none", async () => {
      const view = await renderComponent(
        surface([
          { id: "root", component: name, children: ["a", "b"] },
          text("a", "A"),
          text("b", "B", { visible: false, weight: 2 }),
        ])
      )
      const box = root(view.container).querySelector<HTMLElement>('[data-a2ui-weight="2"]')
      expect(box).not.toBeNull()
      expect(box?.matches(":empty")).toBe(true)
      expect(box).toHaveClass("empty:hidden")
    })

    it("a bound visible adds and removes the child", async () => {
      const view = await renderComponent(withChildren({}, { showB: false }))
      await view.push([components([text("b", "B", { visible: { "@path": "/showB" } })])])
      expect(childTexts(root(view.container))).toEqual(["A", "C"])
      await view.push([dataModel("/showB", true)])
      expect(childTexts(root(view.container))).toEqual(["A", "B", "C"])
      await view.push([dataModel("/showB", false)])
      expect(childTexts(root(view.container))).toEqual(["A", "C"])
      expectNoRenderErrors(view)
    })

    it(`a hidden ${name} renders nothing`, async () => {
      const view = await renderComponent(withChildren({ visible: false }))
      expect(findRoot(view.container)).toBeNull()
    })
  })

  describe(`${name} §10.2`, () => {
    it("bound accessibility label and description update", async () => {
      const view = await renderComponent(
        withChildren(
          { "@accessibility": { label: { "@path": "/l" }, description: "Main actions" } },
          { l: "First" }
        )
      )
      const el = root(view.container)
      expect(el).toHaveAttribute("role", "group")
      expect(el).toHaveAttribute("aria-label", "First")
      expect(el).toHaveAttribute("aria-description", "Main actions")
      await view.push([dataModel("/l", "Second")])
      expect(root(view.container)).toHaveAttribute("aria-label", "Second")
      expectNoRenderErrors(view)
    })

    it("has no role without a label", async () => {
      const view = await renderComponent(withChildren({ "@accessibility": { label: "" } }))
      expect(root(view.container)).not.toHaveAttribute("role")
      expect(root(view.container)).not.toHaveAttribute("aria-label")
    })
  })

  describe(`${name} safe defaults (X12)`, () => {
    it("a malformed justify falls back to the default and warns once per component", () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined)
      const where = `${name}#bad-justify`
      expect(pickEnum("bogus", JUSTIFY_VALUES, "start", where, "justify")).toBe("start")
      expect(pickEnum(7, JUSTIFY_VALUES, "start", where, "justify")).toBe("start")
      expect(warn).toHaveBeenCalledTimes(1)
      expect(pickEnum(undefined, GAP_VALUES, "md", where, "gap")).toBe("md")
      expect(pickEnum("lg", GAP_VALUES, "md", where, "gap")).toBe("lg")
      expect(warn).toHaveBeenCalledTimes(1)
    })

    it("weightOf accepts finite positive numbers only", () => {
      vi.spyOn(console, "warn").mockImplementation(() => undefined)
      const def = (weight: unknown) => ({ id: `w-${name}`, component: "Text", weight }) as never
      expect(weightOf(def(2))).toBe(2)
      expect(weightOf(def(0))).toBeUndefined()
      expect(weightOf(def(-1))).toBeUndefined()
      expect(weightOf(def("2"))).toBeUndefined()
      expect(weightOf(def(Number.POSITIVE_INFINITY))).toBeUndefined()
      expect(weightOf(undefined)).toBeUndefined()
    })

    it("a malformed message is rejected before it reaches the component", async () => {
      const view = await renderComponent(
        surface([{ id: "root", component: name, children: "x", justify: "bogus" }])
      )
      expect(findRoot(view.container)).toBeNull()
      expect(view.errors.length).toBeGreaterThan(0)
    })
  })
}
