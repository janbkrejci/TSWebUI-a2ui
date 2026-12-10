/// <reference types="node" />
import { readFileSync } from "node:fs"
import { fireEvent, render, screen } from "@testing-library/react"
import { a2uiSchemas } from "@tswebui/protocol/schemas"
import { expectNoRenderErrors } from "@tswebui/renderer/react/testing"
import { schema } from "@tswebui/schemas/components/Icon/schema"
import {
  BASIC_ICON_NAMES,
  EXTENSION_ICON_NAMES,
  ICON_NAMES,
  type IconNameT,
  TONES,
} from "@tswebui/schemas/schema/common"
import { compileComponentSchema } from "@tswebui/schemas/schema/testing"
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest"
import { axe } from "vitest-axe"
import { ICON_COMPONENTS } from "../../runtime/icons"
import { STRINGS, type StringKey, translate } from "../../runtime/strings"
import { examplePath } from "../../testing/examplePath"
import { renderComponent } from "../../testing/renderComponent"
import { ICON_SIZE_PX, ICON_TONE_CLASSES } from "./Icon"
import IconDefinition from "./index"

type Message = {
  updateComponents?: { components: { component: string; [prop: string]: unknown }[] }
  [key: string]: unknown
}

// JSON files are outside the tsconfig file list, so the examples are read with fs.
const loadExample = (name: string): Message[] =>
  JSON.parse(readFileSync(examplePath("Icon", name), "utf8")) as Message[]

const minimal = loadExample("minimal")
const full = loadExample("full")

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
const SURFACE = "icon"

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
  surface([{ id: "root", component: "Icon", ...props }], data)

function svgElement(container: HTMLElement): SVGSVGElement {
  const el = container.querySelector<SVGSVGElement>('svg[data-slot="icon"]')
  if (el === null) throw new Error("no icon <svg> rendered")
  return el
}

/** The inner markup the registry component renders for `name` on its own. */
function registryMarkup(name: IconNameT): string {
  const Lucide = ICON_COMPONENTS[name]
  const { container, unmount } = render(<Lucide />)
  const html = container.querySelector("svg")?.innerHTML ?? ""
  unmount()
  return html
}

type PropJson = {
  description?: string
  default?: unknown
  enum?: unknown[]
  oneOf?: Record<string, unknown>[]
}
type SchemaJson = { required?: string[]; properties?: Record<string, PropJson> }

/** Finds the object part of a component schema that declares `name`. */
function propsPart(node: unknown): SchemaJson {
  const queue: unknown[] = [node]
  while (queue.length > 0) {
    const current = queue.shift()
    if (current === null || typeof current !== "object") continue
    const obj = current as SchemaJson & { allOf?: unknown[] }
    if (obj.properties?.name !== undefined) return obj
    if (Array.isArray(obj.allOf)) queue.push(...obj.allOf)
  }
  throw new Error("Icon props not found in schema")
}

let warn: MockInstance<typeof console.warn>
beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => {})
})
afterEach(() => {
  warn.mockRestore()
})

describe("Icon definition and schema", () => {
  it("is a valid definition named after its folder", () => {
    expect(IconDefinition.name).toBe("Icon")
    expect(typeof IconDefinition.impl).toBe("function")
  })

  it("matches the C03 props table", () => {
    const part = propsPart(JSON.parse(JSON.stringify(schema)))
    const props = part.properties ?? {}
    expect(part.required).toContain("name")
    expect(part.required ?? []).not.toContain("size")
    expect(part.required ?? []).not.toContain("tone")
    expect(props.size?.enum).toEqual(["xs", "sm", "md", "lg"])
    expect(props.size?.default).toBe("lg")
    expect(props.tone?.enum).toEqual([...TONES, "muted"])
    expect(props.tone).not.toHaveProperty("default")
    for (const name of ["name", "size", "tone"]) {
      expect(props[name]?.description, name).toMatch(/\S/)
    }
    expect(props.name?.description).toMatch(/^The name of the icon to display\./)
  })

  it("name is the basic oneOf with a widened enum", () => {
    const oneOf = propsPart(JSON.parse(JSON.stringify(schema))).properties?.name?.oneOf ?? []
    expect(oneOf).toHaveLength(3)
    expect(oneOf[0]).toMatchObject({ type: "string", enum: [...ICON_NAMES] })
    expect(oneOf[1]).toMatchObject({
      type: "object",
      required: ["svgPath"],
      additionalProperties: false,
    })
    // svgPath is a DynamicString (a literal basic string stays valid).
    expect(oneOf[1]).toMatchObject({
      properties: { svgPath: { $ref: expect.stringMatching(/#\/\$defs\/DynamicString$/) } },
    })
    expect(oneOf[2]?.$ref).toMatch(/#\/\$defs\/DataBinding$/)
  })

  it("contains every basic catalog icon name (D9, X2)", () => {
    const basicIcon = (a2uiSchemas.basicCatalog as { components: Record<string, unknown> })
      .components.Icon
    const basicEnum = (propsPart(basicIcon).properties?.name?.oneOf?.[0]?.enum ?? []) as string[]
    expect(basicEnum).toEqual([...BASIC_ICON_NAMES])
    expect(basicEnum).toHaveLength(59)
    for (const name of basicEnum) expect(ICON_NAMES).toContain(name)
  })

  it("rejects invalid props and accepts the valid branches", () => {
    const validate = compileComponentSchema(schema)
    const def = (props: Record<string, unknown>) => ({ id: "root", component: "Icon", ...props })
    expect(validate(def({}))).toBe(false)
    expect(validate(def({ name: "noSuchIcon" }))).toBe(false)
    expect(validate(def({ name: { svgPath: 1 } }))).toBe(false)
    expect(validate(def({ name: { svgPath: "M0 0", extra: 1 } }))).toBe(false)
    expect(validate(def({ name: "home", size: "xl" }))).toBe(false)
    expect(validate(def({ name: "home", tone: "primary" }))).toBe(false)
    expect(validate(def({ name: { svgPath: "M0 0h24v24H0z" } }))).toBe(true)
    expect(validate(def({ name: { "@path": "/x" } }))).toBe(true)
    expect(validate(def({ name: { svgPath: { "@path": "/p" } } }))).toBe(true)
    expect(validate(def({ name: "save", size: "xs", tone: "muted" }))).toBe(true)
  })
})

describe("Icon examples", () => {
  it("renders the minimal example as a decorative 24px icon", async () => {
    const view = await renderComponent(minimal)
    const svg = svgElement(view.container)
    expect(svg).toHaveAttribute("aria-hidden", "true")
    expect(svg).toHaveAttribute("width", "24")
    expect(svg.innerHTML).toBe(registryMarkup("home"))
    expectNoRenderErrors(view)
  })

  it("renders the full example as a labelled, bound, toned icon", async () => {
    const view = await renderComponent(full)
    const svg = screen.getByRole("img", { name: "Saved" })
    expect(svg).toHaveAttribute("width", "20")
    expect(svg).toHaveClass("text-success")
    expect(svg.innerHTML).toBe(registryMarkup("checkCircle"))
    expectNoRenderErrors(view)
  })
})

describe("Icon behaviour (C03)", () => {
  it("has 59 basic names plus the extensions", () => {
    expect(BASIC_ICON_NAMES).toHaveLength(59)
    expect(ICON_NAMES).toHaveLength(59 + EXTENSION_ICON_NAMES.length)
  })

  it.each([...ICON_NAMES])("renders the registry icon for %s", async (name) => {
    const view = await renderComponent(single({ name }))
    const svgs = view.container.querySelectorAll("svg")
    expect(svgs).toHaveLength(1)
    expect(svgElement(view.container).innerHTML).toBe(registryMarkup(name))
    expect(warn).not.toHaveBeenCalled()
  })

  it("renders an svgPath as a path filled with currentColor", async () => {
    const view = await renderComponent(single({ name: { svgPath: "M4 4h16v16H4z" }, size: "sm" }))
    const svg = svgElement(view.container)
    expect(svg).toHaveAttribute("viewBox", "0 0 24 24")
    expect(svg).toHaveAttribute("fill", "currentColor")
    expect(svg).toHaveAttribute("width", "16")
    expect(svg).toHaveAttribute("aria-hidden", "true")
    const paths = svg.querySelectorAll("path")
    expect(paths).toHaveLength(1)
    expect(paths[0]).toHaveAttribute("d", "M4 4h16v16H4z")
  })

  it("resolves a bound svgPath and follows the data", async () => {
    const view = await renderComponent(
      single({ name: { svgPath: { "@path": "/p" } } }, { p: "M1 1h2v2H1z" })
    )
    expectNoRenderErrors(view)
    expect(svgElement(view.container).querySelector("path")).toHaveAttribute("d", "M1 1h2v2H1z")
    await view.push([dataModel("/p", "M2 2h4v4H2z")])
    expect(svgElement(view.container).querySelector("path")).toHaveAttribute("d", "M2 2h4v4H2z")
  })

  it("draws nothing when a bound svgPath is missing or not a string", async () => {
    const missing = await renderComponent(single({ name: { svgPath: { "@path": "/p" } } }, {}))
    expectNoRenderErrors(missing)
    expect(missing.container.querySelector("svg")).toBeNull()
    missing.unmount()
    const number = await renderComponent(single({ name: { svgPath: { "@path": "/p" } } }, { p: 4 }))
    expect(number.container.querySelector("svg")).toBeNull()
  })

  it("renders nothing for an empty svgPath", async () => {
    const view = await renderComponent(single({ name: { svgPath: "" } }))
    expect(view.container.querySelector("svg")).toBeNull()
  })

  it("a bound name switches the icon", async () => {
    const view = await renderComponent(single({ name: { "@path": "/n" } }, { n: "home" }))
    expect(svgElement(view.container).innerHTML).toBe(registryMarkup("home"))
    await view.push([dataModel("/n", "settings")])
    const html = svgElement(view.container).innerHTML
    expect(html).toBe(registryMarkup("settings"))
    expect(html).not.toBe(registryMarkup("home"))
  })

  it("an unknown name renders nothing and warns once", async () => {
    // Validation rejects a literal unknown name, so it arrives through a binding.
    const view = await renderComponent(single({ name: { "@path": "/n" } }, { n: "noSuchIconA" }))
    expect(view.container.querySelector("svg")).toBeNull()
    await view.push([dataModel("/n", "home")])
    expect(svgElement(view.container)).toBeInTheDocument()
    await view.push([dataModel("/n", "noSuchIconA")])
    expect(view.container.querySelector("svg")).toBeNull()
    const calls = warn.mock.calls.filter((args) => String(args[0]).includes("noSuchIconA"))
    expect(calls).toHaveLength(1)
    expectNoRenderErrors(view)
  })

  it("an unresolved binding renders nothing without a warning", async () => {
    const view = await renderComponent(single({ name: { "@path": "/missing" } }, {}))
    expect(view.container.querySelector("svg")).toBeNull()
    expect(warn).not.toHaveBeenCalled()
  })

  it("the accessibility label switches the role", async () => {
    const plain = await renderComponent(single({ name: "home" }))
    const decorative = svgElement(plain.container)
    expect(decorative).toHaveAttribute("aria-hidden", "true")
    expect(decorative).not.toHaveAttribute("role")
    plain.unmount()

    const labelled = await renderComponent(
      single({ name: "home", "@accessibility": { label: "Home" } })
    )
    const img = screen.getByRole("img", { name: "Home" })
    expect(img).not.toHaveAttribute("aria-hidden")
    expect(img).toBe(svgElement(labelled.container))
  })

  it("follows a bound label and falls back to decorative when it is empty", async () => {
    const view = await renderComponent(
      single({ name: "home", "@accessibility": { label: { "@path": "/l" } } }, { l: "One" })
    )
    expect(screen.getByRole("img", { name: "One" })).toBeInTheDocument()
    await view.push([dataModel("/l", "Two")])
    expect(screen.getByRole("img", { name: "Two" })).toBeInTheDocument()
    await view.push([dataModel("/l", "")])
    const svg = svgElement(view.container)
    expect(svg).toHaveAttribute("aria-hidden", "true")
    expect(svg).not.toHaveAttribute("role")
  })

  it("labels an svgPath icon as an image", async () => {
    await renderComponent(
      single({ name: { svgPath: "M0 0h24v24H0z" }, "@accessibility": { label: "Box" } })
    )
    const img = screen.getByRole("img", { name: "Box" })
    expect(img).toHaveAttribute("fill", "currentColor")
  })

  it.each(Object.entries(ICON_SIZE_PX))("size %s is %dpx", async (size, px) => {
    const view = await renderComponent(single({ name: "home", size }))
    const svg = svgElement(view.container)
    expect(svg).toHaveAttribute("width", String(px))
    expect(svg).toHaveAttribute("height", String(px))
  })

  it.each(Object.entries(ICON_TONE_CLASSES))("tone %s uses %s", async (tone, cls) => {
    const view = await renderComponent(single({ name: "home", tone }))
    expect(svgElement(view.container)).toHaveClass(cls)
  })

  it("without a tone inherits the text colour", async () => {
    const view = await renderComponent(single({ name: "home" }))
    const svg = svgElement(view.container)
    for (const cls of Object.values(ICON_TONE_CLASSES)) expect(svg).not.toHaveClass(cls)
  })
})

// architecture.md §10.2: (2) bound read is covered above; (3) two-way write, (4) actions and
// (5) checks do not apply (Icon has no 2W prop, no action and is not Checkable).
describe("Icon §10.2", () => {
  it("dispatches nothing on click and is not focusable", async () => {
    const view = await renderComponent(
      single({ name: "home", "@accessibility": { label: "Home" } })
    )
    const svg = svgElement(view.container)
    fireEvent.click(svg)
    expect(view.dispatched).toEqual([])
    expect(view.container.querySelector("[tabindex]")).toBeNull()
    expect(svg).toHaveAttribute("focusable", "false")
  })

  it.each([
    ["a decorative icon", { name: "home" }],
    ["a labelled icon", { name: "home", "@accessibility": { label: "Home" } }],
    [
      "a labelled svgPath icon",
      { name: { svgPath: "M0 0h24v24H0z" }, "@accessibility": { label: "Box" } },
    ],
  ])("has no axe violations for %s", async (_label, props) => {
    const view = await renderComponent(single(props))
    expect(await axe(view.container)).toHaveNoViolations()
  })

  it.each(["cs", "en"] as const)(
    "passes the agent label through unchanged in %s",
    async (locale) => {
      await renderComponent(
        single({ name: "save", "@accessibility": { label: "Uložit / Save" } }),
        {
          locale,
        }
      )
      expect(screen.getByRole("img", { name: "Uložit / Save" })).toBeInTheDocument()
    }
  )
})

describe("Icon labels (X10)", () => {
  it("every registry icon has a cs and en label and the namespace has no extra key", () => {
    for (const name of ICON_NAMES) {
      const key = `icon.${name}` as StringKey
      for (const lang of ["cs", "en"] as const) {
        const label = translate(lang, key)
        expect(label, `${lang} ${key}`).not.toBe(key)
        expect(label.trim(), `${lang} ${key}`).not.toBe("")
      }
    }
    expect(Object.keys(STRINGS.icon.cs).sort()).toEqual([...ICON_NAMES].sort())
    expect(Object.keys(STRINGS.icon.en).sort()).toEqual([...ICON_NAMES].sort())
  })
})
