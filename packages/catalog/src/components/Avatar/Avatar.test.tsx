/// <reference types="node" />
import { readFileSync } from "node:fs"
import { act, fireEvent, screen } from "@testing-library/react"
import { expectNoRenderErrors } from "@tswebui/renderer/react/testing"
import { schema } from "@tswebui/schemas/components/Avatar/schema"
import { compileComponentSchema } from "@tswebui/schemas/schema/testing"
import { describe, expect, it } from "vitest"
import { axe } from "vitest-axe"
import { examplePath } from "../../testing/examplePath"
import { renderComponent } from "../../testing/renderComponent"
import { chartIndex, hashName, initialsOf } from "./Avatar"
import AvatarDefinition from "./index"

type Message = {
  updateComponents?: { components: { component: string; [prop: string]: unknown }[] }
  [key: string]: unknown
}

// JSON files are outside the tsconfig file list, so the examples are read with fs.
const loadExample = (name: string): Message[] =>
  JSON.parse(readFileSync(examplePath("Avatar", name), "utf8")) as Message[]

const minimal = loadExample("minimal")
const full = loadExample("full")

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
const SURFACE = "avatar"
const URL_A = "https://a.example/a.png"
const URL_B = "https://b.example/b.png"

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
  surface([{ id: "root", component: "Avatar", ...props }], data)

function avatar(container: HTMLElement): HTMLElement {
  const el = container.querySelector<HTMLElement>('[data-slot="avatar"]')
  if (el === null) throw new Error("no avatar rendered")
  return el
}

type PropJson = { description?: string; default?: unknown; enum?: unknown[] }
type SchemaJson = { required?: string[]; properties?: Record<string, PropJson> }

/** Finds the object part of the component schema that declares `size`. */
function propsPart(node: unknown): SchemaJson {
  const queue: unknown[] = [node]
  while (queue.length > 0) {
    const current = queue.shift()
    if (current === null || typeof current !== "object") continue
    const obj = current as SchemaJson & { allOf?: unknown[] }
    if (obj.properties?.size !== undefined) return obj
    if (Array.isArray(obj.allOf)) queue.push(...obj.allOf)
  }
  throw new Error("Avatar props not found in schema")
}

describe("Avatar definition and schema", () => {
  it("is a valid definition named after its folder", () => {
    expect(AvatarDefinition.name).toBe("Avatar")
    expect(typeof AvatarDefinition.impl).toBe("function")
  })

  it("matches the C47 props table", () => {
    const part = propsPart(JSON.parse(JSON.stringify(schema)))
    const props = part.properties ?? {}
    for (const name of ["name", "src", "size"]) {
      expect(part.required ?? []).not.toContain(name)
      expect(props[name]?.description, name).toMatch(/\S/)
    }
    expect(props.name?.default).toBe("")
    expect(props.size?.enum).toEqual(["sm", "md", "lg"])
    expect(props.size?.default).toBe("md")
  })

  it("rejects an unknown size", () => {
    const validate = compileComponentSchema(schema)
    expect(validate({ id: "root", component: "Avatar", size: "xl" })).toBe(false)
    expect(validate({ id: "root", component: "Avatar", size: 28 })).toBe(false)
  })
})

describe("Avatar examples", () => {
  it("renders the minimal example as the person icon", async () => {
    const view = await renderComponent(minimal)
    expect(avatar(view.container).querySelector("svg")).not.toBeNull()
    expectNoRenderErrors(view)
  })

  it("renders the full example with the bound image", async () => {
    const view = await renderComponent(full)
    const img = avatar(view.container)
    expect(img.tagName).toBe("IMG")
    expect(img).toHaveAttribute("src", expect.stringMatching(/^data:image\/svg\+xml,/))
    expect(img).toHaveAttribute("alt", "Jan Novák")
    expect(img).toHaveClass("size-10")
    expectNoRenderErrors(view)
  })
})

describe("initialsOf and chartIndex", () => {
  it.each([
    ["Jan", "J"],
    ["jan novák", "JN"],
    ["Jan Bedřich Krejčí", "JB"],
    ["  Jan   Novák ", "JN"],
    ["", ""],
    ["   ", ""],
    ["😀 smile", "😀S"],
  ])("initialsOf(%j) is %j", (name, expected) => {
    expect(initialsOf(name)).toBe(expected)
  })

  it("hashName is the Omnibus port", () => {
    expect(hashName("")).toBe(0)
    expect(hashName("a")).toBe(97)
    expect(hashName("ab")).toBe(97 * 31 + 98)
  })

  it("chartIndex is deterministic and within 1..6", () => {
    const seen = new Set<number>()
    for (let i = 0; i < 200; i++) {
      const name = `Person ${i}`
      const idx = chartIndex(name)
      expect(idx).toBe(chartIndex(name))
      expect(idx).toBeGreaterThanOrEqual(1)
      expect(idx).toBeLessThanOrEqual(6)
      seen.add(idx)
    }
    expect(seen.size).toBe(6)
  })
})

describe("Avatar behaviour (C47)", () => {
  it.each([
    ["Jan", "J"],
    ["Jan Novák", "JN"],
    ["Jan Bedřich Krejčí", "JB"],
  ])("renders initials for %j", async (name, initials) => {
    const view = await renderComponent(single({ name }))
    const el = screen.getByRole("img", { name })
    expect(el).toHaveTextContent(initials)
    expect(el.querySelector('[aria-hidden="true"]')).toHaveTextContent(initials)
    expectNoRenderErrors(view)
  })

  it("the same name gets the same chart colour", async () => {
    const first = await renderComponent(single({ name: "Petra Svobodová" }))
    const a = avatar(first.container)
    const idx = a.getAttribute("data-chart")
    const bg = a.style.backgroundColor
    first.unmount()
    const second = await renderComponent(single({ name: "Petra Svobodová" }))
    const b = avatar(second.container)
    expect(b.getAttribute("data-chart")).toBe(idx)
    expect(b.style.backgroundColor).toBe(bg)
    expect(idx).toBe(String(chartIndex("Petra Svobodová")))
    expect(bg).toBe(`var(--chart-${idx})`)
  })

  it("image error falls back to initials and a new src loads again", async () => {
    const view = await renderComponent(
      single({ name: "Jan Novák", src: { "@path": "/p" } }, { p: URL_A })
    )
    const img = avatar(view.container)
    expect(img.tagName).toBe("IMG")
    expect(img).toHaveAttribute("alt", "Jan Novák")
    act(() => {
      fireEvent.error(img)
    })
    expect(view.container.querySelector("img")).toBeNull()
    expect(screen.getByRole("img", { name: "Jan Novák" })).toHaveTextContent("JN")
    await view.push([dataModel("/p", URL_B)])
    expect(avatar(view.container)).toHaveAttribute("src", URL_B)
  })

  it("image error without a name shows the person icon", async () => {
    const view = await renderComponent(single({ src: URL_A }))
    act(() => {
      fireEvent.error(avatar(view.container))
    })
    expect(avatar(view.container).querySelector("svg")).not.toBeNull()
  })

  it("ignores an unsafe src and shows initials", async () => {
    const view = await renderComponent(single({ name: "Jan Novák", src: "javascript:alert(1)" }))
    expect(view.container.querySelector("img")).toBeNull()
    expect(avatar(view.container)).toHaveTextContent("JN")
  })

  it.each([
    ["no name", {}],
    ["an empty name", { name: "" }],
    ["a whitespace name", { name: "   " }],
  ])("shows the person icon for %s", async (_label, props) => {
    const view = await renderComponent(single(props))
    const el = avatar(view.container)
    expect(el.querySelector("svg")).toHaveAttribute("aria-hidden", "true")
    expect(el.textContent).toBe("")
    expect(el).toHaveClass("bg-muted", "text-muted-foreground")
    expect(el).not.toHaveAttribute("data-chart")
  })

  it("follows a bound name", async () => {
    const view = await renderComponent(single({ name: { "@path": "/n" } }, { n: "Jan Novák" }))
    expect(screen.getByRole("img", { name: "Jan Novák" })).toHaveTextContent("JN")
    await view.push([dataModel("/n", "Eva Dvořáková")])
    expect(screen.getByRole("img", { name: "Eva Dvořáková" })).toHaveTextContent("ED")
  })

  it.each([
    ["sm", "size-6"],
    ["md", "size-8"],
    ["lg", "size-10"],
  ])("size %s maps to %s", async (size, cls) => {
    const view = await renderComponent(single({ name: "Jan", size }))
    expect(avatar(view.container)).toHaveClass(cls)
  })

  it("defaults to md", async () => {
    const view = await renderComponent(single({ name: "Jan" }))
    expect(avatar(view.container)).toHaveClass("size-8")
  })
})

// architecture.md §10.2: (2) bound read is covered above; (3) two-way write, (4) actions and
// (5) checks do not apply (Avatar has no 2W prop, no action and is not Checkable).
describe("Avatar §10.2", () => {
  it("dispatches nothing on click and is not focusable", async () => {
    const view = await renderComponent(single({ name: "Jan Novák" }))
    fireEvent.click(avatar(view.container))
    expect(view.dispatched).toEqual([])
    expect(view.container.querySelector("[tabindex]")).toBeNull()
  })

  it("uses the name as aria-label and alt", async () => {
    const initials = await renderComponent(single({ name: "Jan Novák" }))
    expect(avatar(initials.container)).toHaveAttribute("aria-label", "Jan Novák")
    initials.unmount()
    await renderComponent(single({ name: "Jan Novák", src: URL_A }))
    expect(screen.getByRole("img", { name: "Jan Novák" }).tagName).toBe("IMG")
  })

  it("uses accessibility.label without a name", async () => {
    await renderComponent(single({ "@accessibility": { label: "Guest" } }))
    expect(screen.getByRole("img", { name: "Guest" })).toHaveAttribute("data-slot", "avatar")
  })

  it.each([
    ["initials", { name: "Jan Novák" }],
    ["image", { name: "Jan Novák", src: URL_A }],
    ["icon", {}],
  ])("has no axe violations for the %s variant", async (_label, props) => {
    const view = await renderComponent(single(props))
    expect(await axe(view.container)).toHaveNoViolations()
  })

  it.each([
    ["cs", "Neznámá osoba"],
    ["en", "Unknown person"],
  ] as const)("labels an anonymous avatar in %s", async (locale, label) => {
    await renderComponent(single({}), { locale })
    expect(screen.getByRole("img", { name: label })).toHaveAttribute("data-slot", "avatar")
  })
})
