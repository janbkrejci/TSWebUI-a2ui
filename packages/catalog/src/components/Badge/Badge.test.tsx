/// <reference types="node" />
import { readFileSync } from "node:fs"
import { expectNoRenderErrors } from "@tswebui/renderer/react/testing"
import { BADGE_VARIANTS, schema } from "@tswebui/schemas/components/Badge/schema"
import { TONES } from "@tswebui/schemas/schema/common"
import { compileComponentSchema } from "@tswebui/schemas/schema/testing"
import { describe, expect, it } from "vitest"
import { axe } from "vitest-axe"
import { examplePath } from "../../testing/examplePath"
import { renderComponent } from "../../testing/renderComponent"
import { BADGE_CLASSES } from "./Badge"
import BadgeDefinition from "./index"

type Message = {
  updateComponents?: { components: { component: string; [prop: string]: unknown }[] }
  [key: string]: unknown
}

// JSON files are outside the tsconfig file list, so the examples are read with fs.
const loadExample = (name: string): Message[] =>
  JSON.parse(readFileSync(examplePath("Badge", name), "utf8")) as Message[]

const minimal = loadExample("minimal")
const full = loadExample("full")

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
const SURFACE = "badge"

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
  surface([{ id: "root", component: "Badge", ...props }], data)

/** The root element rendered by Badge. */
function badgeElement(container: HTMLElement): HTMLElement {
  const el = container.querySelector<HTMLElement>('[data-slot="badge"]')
  if (el === null) throw new Error("no Badge element rendered")
  return el
}

type PropJson = { description?: string; default?: unknown; enum?: unknown[] }
type SchemaJson = { required?: string[]; properties?: Record<string, PropJson> }

/** Finds the object part of the component schema that declares `text`. */
function propsPart(node: unknown): SchemaJson {
  const queue: unknown[] = [node]
  while (queue.length > 0) {
    const current = queue.shift()
    if (current === null || typeof current !== "object") continue
    const obj = current as SchemaJson & { allOf?: unknown[] }
    if (obj.properties?.text !== undefined) return obj
    if (Array.isArray(obj.allOf)) queue.push(...obj.allOf)
  }
  throw new Error("Badge props not found in schema")
}

const HARD_CODED_COLOUR =
  /^(bg|text|border)-(red|blue|green|amber|yellow|orange|emerald|sky|gray|slate|zinc|neutral|stone|lime|teal|cyan|indigo|violet|purple|pink|rose|white|black)(-|\/|$)|\[(#|oklch|rgb|hsl)/

describe("Badge definition and schema", () => {
  it("is a valid definition named after its folder", () => {
    expect(BadgeDefinition.name).toBe("Badge")
    expect(typeof BadgeDefinition.impl).toBe("function")
  })

  it("matches the C07 props table", () => {
    const part = propsPart(JSON.parse(JSON.stringify(schema)))
    const props = part.properties ?? {}
    expect(part.required).toContain("text")
    for (const optional of ["tone", "variant", "dot", "icon"]) {
      expect(part.required).not.toContain(optional)
    }
    expect(props.tone?.enum).toEqual(["neutral", "info", "success", "warning", "danger"])
    expect(props.tone?.default).toBe("neutral")
    expect(props.variant?.enum).toEqual(["solid", "soft", "outline"])
    expect(props.variant?.default).toBe("soft")
    expect(props.dot?.default).toBe(false)
    expect(props.icon?.enum).toContain("checkCircle")
    expect(props.icon?.default).toBeUndefined()
    for (const name of ["text", "tone", "variant", "dot", "icon"]) {
      expect(props[name]?.description, name).toMatch(/\S/)
    }
  })

  it("rejects an unknown variant, tone or icon and a missing text", () => {
    const validate = compileComponentSchema(schema)
    expect(validate({ id: "root", component: "Badge", text: "x", variant: "default" })).toBe(false)
    expect(validate({ id: "root", component: "Badge", text: "x", tone: "accent" })).toBe(false)
    expect(validate({ id: "root", component: "Badge", text: "x", icon: "nope" })).toBe(false)
    expect(validate({ id: "root", component: "Badge" })).toBe(false)
  })
})

describe("Badge examples", () => {
  it("renders the minimal example as a soft neutral badge", async () => {
    const view = await renderComponent(minimal)
    const el = badgeElement(view.container)
    expect(el).toHaveTextContent("New")
    expect(el).toHaveClass("bg-muted", "text-muted-foreground")
    expect(el).not.toHaveClass("bg-primary")
    expect(el.querySelector("svg")).toBeNull()
    expect(el.querySelector('[data-slot="badge-dot"]')).toBeNull()
    expectNoRenderErrors(view)
  })

  it("renders the full example with tone, variant, dot and icon", async () => {
    const view = await renderComponent(full)
    const el = badgeElement(view.container)
    expect(el).toHaveTextContent("Paid")
    expect(el).toHaveClass("bg-success", "text-success-foreground")
    expect(el.querySelector('[data-slot="badge-dot"]')).not.toBeNull()
    expect(el.querySelector("svg")).not.toBeNull()
    expectNoRenderErrors(view)
  })
})

describe("Badge behaviour (C07 AT)", () => {
  const combos = TONES.flatMap((tone) => BADGE_VARIANTS.map((variant) => [tone, variant] as const))

  it.each(combos)("AT1 tone %s × variant %s uses token classes", async (tone, variant) => {
    const view = await renderComponent(single({ text: "x", tone, variant }))
    const el = badgeElement(view.container)
    const expected = BADGE_CLASSES[tone][variant].split(" ")
    expect(el).toHaveClass(...expected)
    expect(el.dataset.tone).toBe(tone)
    expect(el.dataset.variant).toBe(variant)
    const classes = [...el.classList]
    expect(classes.filter((c) => HARD_CODED_COLOUR.test(c))).toEqual([])
    if (!(tone === "neutral" && variant === "solid")) {
      expect(el).not.toHaveClass("bg-primary")
      expect(el).not.toHaveClass("text-primary-foreground")
    }
    expectNoRenderErrors(view)
  })

  it("AT1 the class map itself contains no hard-coded colours", () => {
    for (const tone of TONES) {
      for (const variant of BADGE_VARIANTS) {
        const bad = BADGE_CLASSES[tone][variant].split(" ").filter((c) => HARD_CODED_COLOUR.test(c))
        expect(bad, `${tone}/${variant}`).toEqual([])
      }
    }
  })

  it("defaults to neutral soft", async () => {
    const view = await renderComponent(single({ text: "x" }))
    const el = badgeElement(view.container)
    expect(el.dataset.tone).toBe("neutral")
    expect(el.dataset.variant).toBe("soft")
    expect(el).toHaveClass(...BADGE_CLASSES.neutral.soft.split(" "))
  })

  it("AT2 dot renders before the text and is decorative", async () => {
    const view = await renderComponent(single({ text: "Online", dot: true }))
    const el = badgeElement(view.container)
    const dot = el.querySelector('[data-slot="badge-dot"]')
    expect(dot).not.toBeNull()
    expect(dot).toHaveAttribute("aria-hidden", "true")
    expect(el.firstChild).toBe(dot)
    expect(el.lastChild?.textContent).toBe("Online")
    expectNoRenderErrors(view)
  })

  it.each([false, undefined])("AT2 dot %s renders no dot", async (dot) => {
    const view = await renderComponent(
      single(dot === undefined ? { text: "x" } : { text: "x", dot })
    )
    expect(badgeElement(view.container).querySelector('[data-slot="badge-dot"]')).toBeNull()
  })

  it("icon renders a decorative svg before the text", async () => {
    const view = await renderComponent(single({ text: "Info", icon: "info" }))
    const el = badgeElement(view.container)
    const svg = el.querySelector("svg")
    expect(svg).not.toBeNull()
    expect(svg).toHaveAttribute("aria-hidden", "true")
    expect(el.firstChild).toBe(svg)
    expectNoRenderErrors(view)
  })

  it("orders dot, icon, text", async () => {
    const view = await renderComponent(single({ text: "Both", dot: true, icon: "info" }))
    const children = [...badgeElement(view.container).childNodes]
    expect(children).toHaveLength(3)
    expect((children[0] as HTMLElement).dataset.slot).toBe("badge-dot")
    expect(children[1]?.nodeName.toLowerCase()).toBe("svg")
    expect(children[2]?.textContent).toBe("Both")
  })

  it("AT3 bound text re-renders after updateDataModel", async () => {
    const view = await renderComponent(single({ text: { "@path": "/s" } }, { s: "one" }))
    expect(badgeElement(view.container)).toHaveTextContent("one")
    await view.push([dataModel("/s", "two")])
    expect(badgeElement(view.container)).toHaveTextContent("two")
    expectNoRenderErrors(view)
  })

  it("AT3 formatString text updates", async () => {
    const view = await renderComponent(
      single({ text: { "@call": "formatString", args: { value: "${/n} items" } } }, { n: 3 })
    )
    expect(badgeElement(view.container)).toHaveTextContent("3 items")
    await view.push([dataModel("/n", 4)])
    expect(badgeElement(view.container)).toHaveTextContent("4 items")
    expectNoRenderErrors(view)
  })

  it.each([
    [3, "3"],
    [true, "true"],
    [null, ""],
  ] as const)("bound value %s renders %j", async (value, expected) => {
    const view = await renderComponent(single({ text: { "@path": "/v" } }, { v: value }))
    expect(badgeElement(view.container).textContent).toBe(expected)
    expectNoRenderErrors(view)
  })

  it("missing bound text renders empty without errors", async () => {
    const view = await renderComponent(single({ text: { "@path": "/missing" } }, {}))
    expect(badgeElement(view.container).textContent).toBe("")
    expectNoRenderErrors(view)
  })
})

// architecture.md §10.2: (2) bound read is AT3; (3) two-way write, (4) actions and (5) checks do
// not apply (Badge has no 2W prop, no action and is not Checkable); (6)–(8) are covered below.
describe("Badge §10.2", () => {
  it("dispatches nothing on click (no actions)", async () => {
    const view = await renderComponent(single({ text: "Click me" }))
    await view.user.click(badgeElement(view.container))
    expect(view.dispatched).toEqual([])
  })

  it("exposes only the label as accessible text", async () => {
    const view = await renderComponent(single({ text: "Paid", dot: true, icon: "checkCircle" }))
    const el = badgeElement(view.container)
    for (const child of el.querySelectorAll("svg, [data-slot='badge-dot']")) {
      expect(child).toHaveAttribute("aria-hidden", "true")
    }
    expect(el).toHaveTextContent(/^Paid$/)
  })

  it.each([
    ["full", { text: "Paid", tone: "danger", variant: "outline", dot: true, icon: "checkCircle" }],
    ["minimal", { text: "New" }],
  ] as const)("has no axe violations (%s)", async (_name, props) => {
    const view = await renderComponent(single(props))
    expect(await axe(view.container)).toHaveNoViolations()
    expectNoRenderErrors(view)
  })

  it.each(["cs", "en"] as const)("renders the same content in %s", async (locale) => {
    const view = await renderComponent(single({ text: "Zaplaceno" }), { locale })
    expect(badgeElement(view.container)).toHaveTextContent("Zaplaceno")
    expectNoRenderErrors(view)
  })
})
