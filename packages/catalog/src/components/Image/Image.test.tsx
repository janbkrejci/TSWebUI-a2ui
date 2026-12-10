/// <reference types="node" />
import { readFileSync } from "node:fs"
import { act, fireEvent, screen } from "@testing-library/react"
import { expectNoRenderErrors } from "@tswebui/renderer/react/testing"
import { schema } from "@tswebui/schemas/components/Image/schema"
import { compileComponentSchema } from "@tswebui/schemas/schema/testing"
import { describe, expect, it } from "vitest"
import { axe } from "vitest-axe"
import { examplePath } from "../../testing/examplePath"
import { renderComponent } from "../../testing/renderComponent"
import ImageDefinition from "./index"
import { safeImageUrl } from "./url"

type Message = {
  updateComponents?: { components: { component: string; [prop: string]: unknown }[] }
  [key: string]: unknown
}

// JSON files are outside the tsconfig file list, so the examples are read with fs.
const loadExample = (name: string): Message[] =>
  JSON.parse(readFileSync(examplePath("Image", name), "utf8")) as Message[]

const minimal = loadExample("minimal")
const full = loadExample("full")

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
const SURFACE = "image"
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
  surface([{ id: "root", component: "Image", ...props }], data)

function imgElement(container: HTMLElement): HTMLImageElement {
  const el = container.querySelector("img")
  if (el === null) throw new Error("no <img> rendered")
  return el
}

function placeholder(container: HTMLElement): HTMLElement {
  const el = container.querySelector<HTMLElement>('[data-slot="image-placeholder"]')
  if (el === null) throw new Error("no placeholder rendered")
  return el
}

type PropJson = { description?: string; default?: unknown; enum?: unknown[] }
type SchemaJson = { required?: string[]; properties?: Record<string, PropJson> }

/** Finds the object part of the component schema that declares `url`. */
function propsPart(node: unknown): SchemaJson {
  const queue: unknown[] = [node]
  while (queue.length > 0) {
    const current = queue.shift()
    if (current === null || typeof current !== "object") continue
    const obj = current as SchemaJson & { allOf?: unknown[] }
    if (obj.properties?.url !== undefined) return obj
    if (Array.isArray(obj.allOf)) queue.push(...obj.allOf)
  }
  throw new Error("Image props not found in schema")
}

describe("Image definition and schema", () => {
  it("is a valid definition named after its folder", () => {
    expect(ImageDefinition.name).toBe("Image")
    expect(typeof ImageDefinition.impl).toBe("function")
  })

  it("matches the C02 props table", () => {
    const part = propsPart(JSON.parse(JSON.stringify(schema)))
    const props = part.properties ?? {}
    expect(part.required).toContain("url")
    for (const name of ["description", "fit", "variant"]) {
      expect(part.required ?? []).not.toContain(name)
    }
    expect(props.fit?.enum).toEqual(["contain", "cover", "fill", "none", "scaleDown"])
    expect(props.fit?.default).toBe("fill")
    expect(props.variant?.enum).toEqual([
      "icon",
      "avatar",
      "smallFeature",
      "mediumFeature",
      "largeFeature",
      "header",
    ])
    expect(props.variant?.default).toBe("mediumFeature")
    for (const name of ["url", "description", "fit", "variant"]) {
      expect(props[name]?.description, name).toMatch(/\S/)
    }
    expect(props.url?.description).toMatch(/^The URL of the image to display\./)
    expect(props.description?.description).toMatch(/^Accessibility text for the image\./)
    expect(props.fit?.description).toMatch(
      /^Specifies how the image should be resized to fit its container\./
    )
    expect(props.variant?.description).toMatch(/^A hint for the image size and style\./)
  })

  it("rejects an unknown variant, an unknown fit and a missing url", () => {
    const validate = compileComponentSchema(schema)
    expect(validate({ id: "root", component: "Image", url: URL_A, variant: "huge" })).toBe(false)
    expect(validate({ id: "root", component: "Image", url: URL_A, fit: "stretch" })).toBe(false)
    expect(validate({ id: "root", component: "Image" })).toBe(false)
  })
})

describe("Image examples", () => {
  it("renders the minimal example as an image", async () => {
    const view = await renderComponent(minimal)
    const img = imgElement(view.container)
    expect(img).toHaveAttribute("src", "https://picsum.photos/id/10/600/400")
    expect(img).toHaveClass("object-fill", "max-w-[300px]")
    expectNoRenderErrors(view)
  })

  it("renders the full example with bound url and description", async () => {
    const view = await renderComponent(full)
    const img = imgElement(view.container)
    expect(img).toHaveAttribute("src", "https://picsum.photos/id/1036/1200/800")
    expect(img).toHaveAttribute("alt", "Mountain lake at dawn")
    expect(img).toHaveClass("object-scale-down", "max-h-[400px]")
    expectNoRenderErrors(view)
  })
})

describe("Image behaviour (C02)", () => {
  const VARIANTS: [string, string[]][] = [
    ["icon", ["size-6"]],
    ["avatar", ["size-10", "rounded-full"]],
    ["smallFeature", ["size-[100px]"]],
    ["mediumFeature", ["w-full", "max-w-[300px]"]],
    ["largeFeature", ["w-full", "max-h-[400px]"]],
    ["header", ["w-full", "h-[200px]"]],
  ]

  it.each(VARIANTS)("variant %s has its size classes", async (variant, classes) => {
    const view = await renderComponent(single({ url: URL_A, variant }))
    expect(imgElement(view.container)).toHaveClass("block", ...classes)
  })

  it.each(VARIANTS)(
    "placeholder of variant %s has the same size classes",
    async (variant, classes) => {
      const view = await renderComponent(single({ url: "", variant }))
      expect(placeholder(view.container)).toHaveClass(...classes)
    }
  )

  it("defaults to the mediumFeature variant", async () => {
    const view = await renderComponent(single({ url: URL_A }))
    expect(imgElement(view.container)).toHaveClass("w-full", "max-w-[300px]")
  })

  it.each([
    ["contain", "object-contain"],
    ["cover", "object-cover"],
    ["fill", "object-fill"],
    ["none", "object-none"],
    ["scaleDown", "object-scale-down"],
  ])("fit %s maps to %s", async (fit, cls) => {
    const view = await renderComponent(single({ url: URL_A, fit, variant: "smallFeature" }))
    expect(imgElement(view.container)).toHaveClass(cls)
  })

  it("defaults fit to fill and forces cover for the header variant", async () => {
    const plain = await renderComponent(single({ url: URL_A }))
    expect(imgElement(plain.container)).toHaveClass("object-fill")
    plain.unmount()
    const header = await renderComponent(single({ url: URL_A, variant: "header", fit: "contain" }))
    const img = imgElement(header.container)
    expect(img).toHaveClass("object-cover")
    expect(img).not.toHaveClass("object-contain")
  })

  it("onError shows a placeholder with role=img, aria-label and the photo icon", async () => {
    const view = await renderComponent(single({ url: URL_A, description: "Lake" }))
    act(() => {
      fireEvent.error(imgElement(view.container))
    })
    const ph = screen.getByRole("img", { name: "Lake" })
    expect(ph).toHaveAttribute("data-slot", "image-placeholder")
    expect(ph.querySelector("svg")).toHaveAttribute("aria-hidden", "true")
    expect(view.container.querySelector("img")).toBeNull()
  })

  it.each([
    ["an empty url", { url: "" }, {}],
    ["a url bound to a missing path", { url: { "@path": "/missing" } }, {}],
  ])("renders the placeholder for %s", async (_label, props, data) => {
    const view = await renderComponent(single(props, data))
    expect(placeholder(view.container)).toBeInTheDocument()
    expect(view.container.querySelector("img")).toBeNull()
  })

  it("a new url resets the failure and loads again", async () => {
    const view = await renderComponent(single({ url: { "@path": "/u" } }, { u: URL_A }))
    act(() => {
      fireEvent.error(imgElement(view.container))
    })
    expect(placeholder(view.container)).toBeInTheDocument()
    await view.push([dataModel("/u", URL_B)])
    expect(imgElement(view.container)).toHaveAttribute("src", URL_B)
  })

  it("updates src when the bound url changes", async () => {
    const view = await renderComponent(single({ url: { "@path": "/u" } }, { u: URL_A }))
    expect(imgElement(view.container)).toHaveAttribute("src", URL_A)
    await view.push([dataModel("/u", URL_B)])
    expect(imgElement(view.container)).toHaveAttribute("src", URL_B)
  })

  it("takes alt from a literal description", async () => {
    await renderComponent(single({ url: URL_A, description: "A cat" }))
    expect(screen.getByRole("img", { name: "A cat" })).toHaveAttribute("alt", "A cat")
  })

  it("takes alt from a bound description and follows changes", async () => {
    const view = await renderComponent(
      single({ url: URL_A, description: { "@path": "/alt" } }, { alt: "One" })
    )
    expect(imgElement(view.container)).toHaveAttribute("alt", "One")
    await view.push([dataModel("/alt", "Two")])
    expect(imgElement(view.container)).toHaveAttribute("alt", "Two")
  })

  it("uses an empty alt without a description", async () => {
    const view = await renderComponent(single({ url: URL_A }))
    expect(imgElement(view.container)).toHaveAttribute("alt", "")
  })

  it.each([
    "javascript:alert(1)",
    " JaVaScRiPt:alert(1)",
    "java\tscript:x",
    "data:text/html,<b>x</b>",
    "vbscript:x",
  ])("does not render %j as an image", async (url) => {
    const view = await renderComponent(single({ url }))
    expect(view.container.querySelector("img")).toBeNull()
    for (const el of view.container.querySelectorAll("[src]")) {
      expect(el.getAttribute("src")).not.toBe(url)
    }
    expect(placeholder(view.container)).toBeInTheDocument()
  })
})

describe("safeImageUrl", () => {
  it.each([
    "https://x.example/a.png",
    "http://x.example/a.png",
    "blob:https://x.example/1234",
    "data:image/png;base64,iVBORw0KGgo=",
    "/img/a.png",
    "photo.png",
  ])("allows %s", (url) => {
    expect(safeImageUrl(url)).toBe(url)
  })

  it("trims the value", () => {
    expect(safeImageUrl("  https://x.example/a.png ")).toBe("https://x.example/a.png")
  })

  it.each([
    "javascript:alert(1)",
    " JaVaScRiPt:alert(1)",
    "java\tscript:x",
    "java\nscript:x",
    "data:text/html,<b>x</b>",
    "vbscript:x",
    "",
    "   ",
  ])("rejects %j", (url) => {
    expect(safeImageUrl(url)).toBeNull()
  })

  it.each([undefined, null, 42, {}, ["https://x"]])("rejects the non-string %j", (value) => {
    expect(safeImageUrl(value)).toBeNull()
  })
})

// architecture.md §10.2: (2) bound read is covered above; (3) two-way write, (4) actions and
// (5) checks do not apply (Image has no 2W prop, no action and is not Checkable).
describe("Image §10.2", () => {
  it("dispatches nothing on click and is not focusable", async () => {
    const view = await renderComponent(single({ url: URL_A, description: "Lake" }))
    fireEvent.click(imgElement(view.container))
    expect(view.dispatched).toEqual([])
    expect(view.container.querySelector("[tabindex]")).toBeNull()
  })

  it("has no axe violations for an image with alt", async () => {
    const view = await renderComponent(single({ url: URL_A, description: "Lake" }))
    expect(await axe(view.container)).toHaveNoViolations()
  })

  it("has no axe violations for a decorative image", async () => {
    const view = await renderComponent(single({ url: URL_A }))
    expect(await axe(view.container)).toHaveNoViolations()
  })

  it("has no axe violations for the placeholder", async () => {
    const view = await renderComponent(single({ url: "" }))
    expect(await axe(view.container)).toHaveNoViolations()
  })

  it.each([
    ["cs", "Médium nelze přehrát"],
    ["en", "The media cannot be played"],
  ] as const)("labels the placeholder without description in %s", async (locale, label) => {
    await renderComponent(single({ url: "" }), { locale })
    expect(screen.getByRole("img", { name: label })).toHaveAttribute(
      "data-slot",
      "image-placeholder"
    )
  })
})
