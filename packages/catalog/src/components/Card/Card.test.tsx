/// <reference types="node" />
import { readFileSync } from "node:fs"
import { expectNoRenderErrors } from "@tswebui/renderer/react/testing"
import { CARD_PADDINGS, CARD_VARIANTS, schema } from "@tswebui/schemas/components/Card/schema"
import { compileComponentSchema } from "@tswebui/schemas/schema/testing"
import { describe, expect } from "vitest"
import { axe } from "vitest-axe"
import { examplePath } from "../../testing/examplePath"
import { renderComponent } from "../../testing/renderComponent"
import { it } from "../../testing/testGuard"
import CardDefinition from "./index"

type Message = {
  updateComponents?: { components: { component: string; [prop: string]: unknown }[] }
  [key: string]: unknown
}

// JSON files are outside the tsconfig file list, so the examples are read with fs.
const loadExample = (name: string): Message[] =>
  JSON.parse(readFileSync(examplePath("Card", name), "utf8")) as Message[]

const minimal = loadExample("minimal")
const full = loadExample("full")

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
const SURFACE = "card"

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

/** A root Card with a Text body `body` and the given extra props. */
const single = (props: Record<string, unknown>, data?: Record<string, unknown>) =>
  surface(
    [
      { id: "root", component: "Card", child: "body", ...props },
      { id: "body", component: "Text", text: "Body" },
      { id: "foot", component: "Text", text: "Foot" },
    ],
    data
  )

function slot(container: HTMLElement, name: string): HTMLElement {
  const el = container.querySelector<HTMLElement>(`[data-slot="${name}"]`)
  if (el === null) throw new Error(`no ${name} element rendered`)
  return el
}

const query = (container: HTMLElement, name: string): HTMLElement | null =>
  container.querySelector<HTMLElement>(`[data-slot="${name}"]`)

type PropJson = { description?: string; default?: unknown; enum?: unknown[] }
type SchemaJson = { required?: string[]; properties?: Record<string, PropJson> }

/** Finds the object part of the component schema that declares `child`. */
function propsPart(node: unknown): SchemaJson {
  const queue: unknown[] = [node]
  while (queue.length > 0) {
    const current = queue.shift()
    if (current === null || typeof current !== "object") continue
    const obj = current as SchemaJson & { allOf?: unknown[] }
    if (obj.properties?.child !== undefined) return obj
    if (Array.isArray(obj.allOf)) queue.push(...obj.allOf)
  }
  throw new Error("Card props not found in schema")
}

const PROP_NAMES = ["child", "title", "description", "footer", "padding", "variant"]

describe("Card definition and schema", () => {
  it("is a valid definition named after its folder", () => {
    expect(CardDefinition.name).toBe("Card")
    expect(typeof CardDefinition.impl).toBe("function")
  })

  it("full example uses every prop", () => {
    const root = full
      .flatMap((m) => m.updateComponents?.components ?? [])
      .find((d) => d.component === "Card")
    for (const name of PROP_NAMES) expect(root, name).toHaveProperty(name)
  })

  it("matches the C13 props table", () => {
    const part = propsPart(JSON.parse(JSON.stringify(schema)))
    const props = part.properties ?? {}
    expect(part.required ?? []).toContain("child")
    for (const name of ["title", "description", "footer", "padding", "variant"]) {
      expect(part.required ?? []).not.toContain(name)
    }
    for (const name of PROP_NAMES) expect(props[name]?.description, name).toMatch(/\S/)
    expect(props.padding?.enum).toEqual([...CARD_PADDINGS])
    expect(props.padding?.enum).toEqual(["default", "none"])
    expect(props.padding?.default).toBe("default")
    expect(props.variant?.enum).toEqual([...CARD_VARIANTS])
    expect(props.variant?.enum).toEqual(["bordered", "surface"])
    expect(props.variant?.default).toBe("bordered")
    expect(props.title?.default).toBeUndefined()
  })

  it("requires child and rejects an unknown padding or prop", () => {
    const validate = compileComponentSchema(schema)
    expect(validate({ id: "root", component: "Card", child: "x" })).toBe(true)
    expect(validate({ id: "root", component: "Card" })).toBe(false)
    expect(validate({ id: "root", component: "Card", child: "x", padding: "tight" })).toBe(false)
    expect(validate({ id: "root", component: "Card", child: "x", variant: "flat" })).toBe(false)
    expect(validate({ id: "root", component: "Card", child: "x", variant: "surface" })).toBe(true)
    expect(validate({ id: "root", component: "Card", child: "x", bogus: 1 })).toBe(false)
  })
})

describe("Card examples", () => {
  it("renders the minimal example without header and footer", async () => {
    const view = await renderComponent(minimal)
    const card = slot(view.container, "card")
    expect(slot(view.container, "card-content")).toHaveTextContent("Card body")
    expect(query(view.container, "card-header")).toBeNull()
    expect(query(view.container, "card-footer")).toBeNull()
    expect(card.dataset.padding).toBe("default")
    expectNoRenderErrors(view)
  })

  it("renders the full example with bound title, description and footer", async () => {
    const view = await renderComponent(full)
    expect(slot(view.container, "card-title")).toHaveTextContent("Revenue")
    expect(slot(view.container, "card-description")).toHaveTextContent("Monthly summary")
    expect(slot(view.container, "card-content")).toHaveTextContent("Revenue grew")
    expect(slot(view.container, "card-footer")).toHaveTextContent("Updated today")
    expectNoRenderErrors(view)
  })
})

describe("Card behaviour (C13 AT)", () => {
  it.each([
    ["no title or description", {}, false, false],
    ["title only", { title: "T" }, true, false],
    ["description only", { description: "D" }, false, true],
    ["empty title", { title: "" }, false, false],
    ["title and description", { title: "T", description: "D" }, true, true],
  ] as const)("AT header only with title/description: %s", async (_n, props, hasTitle, hasDesc) => {
    const view = await renderComponent(single(props))
    const header = query(view.container, "card-header")
    if (!hasTitle && !hasDesc) {
      expect(header).toBeNull()
    } else {
      expect(header).not.toBeNull()
      expect(query(view.container, "card-title") !== null).toBe(hasTitle)
      expect(query(view.container, "card-description") !== null).toBe(hasDesc)
    }
    expectNoRenderErrors(view)
  })

  it("AT footer renders its child after the body", async () => {
    const view = await renderComponent(single({ footer: "foot" }))
    const footer = slot(view.container, "card-footer")
    const content = slot(view.container, "card-content")
    expect(footer).toHaveTextContent("Foot")
    expect(content).not.toHaveTextContent("Foot")
    expect(content.compareDocumentPosition(footer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expectNoRenderErrors(view)
  })

  it("renders no footer without the footer prop", async () => {
    const view = await renderComponent(single({}))
    expect(query(view.container, "card-footer")).toBeNull()
  })

  it("AT flush padding removes the body padding", async () => {
    const view = await renderComponent(single({ padding: "none", title: "T", footer: "foot" }))
    const card = slot(view.container, "card")
    expect(card.dataset.padding).toBe("none")
    expect(card).toHaveClass("py-0")
    expect(card).not.toHaveClass("py-6")
    expect(slot(view.container, "card-content")).toHaveClass("px-0")
    expect(slot(view.container, "card-content")).not.toHaveClass("px-6")
    expect(slot(view.container, "card-header")).toHaveClass("py-6")
    expect(slot(view.container, "card-footer")).toHaveClass("py-6")
    expectNoRenderErrors(view)
  })

  it("default padding keeps the shadcn spacing", async () => {
    const view = await renderComponent(single({ padding: "default" }))
    const card = slot(view.container, "card")
    expect(card.dataset.padding).toBe("default")
    expect(card).toHaveClass("py-6")
    expect(card).not.toHaveClass("py-0")
    expect(slot(view.container, "card-content")).toHaveClass("px-6")
    expect(slot(view.container, "card-content")).not.toHaveClass("px-0")
  })

  it("the default variant is a bordered card", async () => {
    const view = await renderComponent(single({ title: "T" }))
    const card = slot(view.container, "card")
    expect(card.dataset.variant).toBe("bordered")
    expect(card).toHaveClass("bg-card", "border", "shadow-sm")
    expect(card).not.toHaveClass("bg-surface")
  })

  it("variant surface is a plain work surface without border or shadow", async () => {
    const view = await renderComponent(single({ variant: "surface", title: "T", footer: "foot" }))
    const card = slot(view.container, "card")
    expect(card.dataset.variant).toBe("surface")
    expect(card).toHaveClass(
      "bg-surface",
      "text-surface-foreground",
      "border-0",
      "shadow-none",
      "py-4"
    )
    expect(card).not.toHaveClass("bg-card")
    expect(card).not.toHaveClass("border")
    expect(card).not.toHaveClass("shadow-sm")
    expect(card).not.toHaveClass("py-6")
    for (const name of ["card-header", "card-content", "card-footer"]) {
      expect(slot(view.container, name), name).toHaveClass("px-4")
      expect(slot(view.container, name), name).not.toHaveClass("px-6")
    }
    expectNoRenderErrors(view)
  })

  it("a flush surface keeps the body flush and the header on the surface padding", async () => {
    const view = await renderComponent(single({ variant: "surface", padding: "none", title: "T" }))
    const card = slot(view.container, "card")
    expect(card).toHaveClass("py-0", "overflow-hidden", "bg-surface")
    expect(card).not.toHaveClass("py-4")
    expect(slot(view.container, "card-content")).toHaveClass("px-0")
    expect(slot(view.container, "card-header")).toHaveClass("py-4", "px-4")
    expect(await axe(view.container)).toHaveNoViolations()
  })

  it("AT missing child shows the renderer placeholder until the child arrives", async () => {
    const view = await renderComponent(surface([{ id: "root", component: "Card", child: "ghost" }]))
    const placeholder = slot(view.container, "card-content").querySelector(
      '[data-a2ui-placeholder="ghost"]'
    )
    expect(placeholder).not.toBeNull()
    expect(placeholder).toHaveTextContent("#ghost?")
    await view.push([components([{ id: "ghost", component: "Text", text: "Arrived" }])])
    const content = slot(view.container, "card-content")
    expect(content.querySelector('[data-a2ui-placeholder="ghost"]')).toBeNull()
    expect(content).toHaveTextContent("Arrived")
  })

  it("AT missing footer child shows the placeholder in the footer", async () => {
    const view = await renderComponent(single({ footer: "later" }))
    const placeholder = slot(view.container, "card-footer").querySelector(
      '[data-a2ui-placeholder="later"]'
    )
    expect(placeholder).toHaveTextContent("#later?")
    await view.push([components([{ id: "later", component: "Text", text: "Now" }])])
    expect(slot(view.container, "card-footer")).toHaveTextContent("Now")
    expect(view.container.querySelector('[data-a2ui-placeholder="later"]')).toBeNull()
  })

  it("nested cards both keep their border", async () => {
    const view = await renderComponent(
      surface([
        { id: "root", component: "Card", child: "inner", title: "Outer" },
        { id: "inner", component: "Card", child: "body", title: "Inner" },
        { id: "body", component: "Text", text: "Deep" },
      ])
    )
    const cards = view.container.querySelectorAll('[data-slot="card"]')
    expect(cards).toHaveLength(2)
    for (const card of cards) expect(card).toHaveClass("border", "bg-card")
    expectNoRenderErrors(view)
  })
})

// architecture.md §10.2: (2) bound read is covered below; (3) 2W write, (4) action payload and
// (5) checks do not apply (Card has no writable prop, no action and is not Checkable); (6)–(8) below.
// Card has no library strings, so (8) only checks that both locales render the same content.
describe("Card §10.2", () => {
  it("bound title and description update after updateDataModel", async () => {
    const view = await renderComponent(
      single({ title: { "@path": "/t" }, description: { "@path": "/d" } }, { t: "One", d: "first" })
    )
    expect(slot(view.container, "card-title")).toHaveTextContent("One")
    expect(slot(view.container, "card-description")).toHaveTextContent("first")
    await view.push([dataModel("/t", "Two"), dataModel("/d", "second")])
    expect(slot(view.container, "card-title")).toHaveTextContent("Two")
    expect(slot(view.container, "card-description")).toHaveTextContent("second")
    expectNoRenderErrors(view)
  })

  it("an unresolved binding renders no header instead of [object Object]", async () => {
    const view = await renderComponent(single({ title: { "@path": "/missing" } }))
    expect(query(view.container, "card-header")).toBeNull()
    expect(view.container).not.toHaveTextContent("[object Object]")
  })

  it("keyboard: the card adds no tab stop and has no role", async () => {
    const view = await renderComponent(single({ title: "T", footer: "foot" }))
    await view.user.tab()
    expect(document.body).toHaveFocus()
    expect(slot(view.container, "card")).not.toHaveAttribute("role")
    expect(slot(view.container, "card")).not.toHaveAttribute("tabindex")
  })

  it("has no axe violations (flush with title)", async () => {
    const view = await renderComponent(single({ padding: "none", title: "Table" }))
    expect(await axe(view.container)).toHaveNoViolations()
    expectNoRenderErrors(view)
  })

  it("renders the same content in cs and en", async () => {
    const cs = await renderComponent(full, { locale: "cs" })
    const csText = slot(cs.container, "card").textContent
    expectNoRenderErrors(cs)
    cs.unmount()
    const en = await renderComponent(full, { locale: "en" })
    expect(slot(en.container, "card").textContent).toBe(csText)
    expectNoRenderErrors(en)
  })
})
