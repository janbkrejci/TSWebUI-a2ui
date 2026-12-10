/// <reference types="node" />
import { readFileSync } from "node:fs"
import { act, fireEvent, screen } from "@testing-library/react"
import { expectNoRenderErrors } from "@tswebui/renderer/react/testing"
import { schema } from "@tswebui/schemas/components/Preview/schema"
import { compileComponentSchema } from "@tswebui/schemas/schema/testing"
import { describe, expect, it } from "vitest"
import { axe } from "vitest-axe"
import { examplePath } from "../../testing/examplePath"
import { renderComponent } from "../../testing/renderComponent"
import PreviewDefinition from "./index"
import { isPdfSrc, resolveKind, safePreviewUrl } from "./url"

// architecture.md §10.2: (2) bound read is covered below; (3) two-way write, (4) actions,
// (5) checks and keyboard handling do not apply (Preview has no 2W prop, no action, no input).

type Message = {
  updateComponents?: { components: { component: string; [prop: string]: unknown }[] }
  [key: string]: unknown
}

// JSON files are outside the tsconfig file list, so the examples are read with fs.
const loadExample = (name: string): Message[] =>
  JSON.parse(readFileSync(examplePath("Preview", name), "utf8")) as Message[]

const minimal = loadExample("minimal")
const full = loadExample("full")

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
const SURFACE = "preview"
const IMG_A = "https://a.example/a.png"
const IMG_B = "https://b.example/b.png"
const PDF_A = "https://x.example/a.pdf?v=1"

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
  surface([{ id: "root", component: "Preview", ...props }], data)

function imgElement(container: HTMLElement): HTMLImageElement {
  const el = container.querySelector("img")
  if (el === null) throw new Error("no <img> rendered")
  return el
}

function iframeElement(container: HTMLElement): HTMLIFrameElement {
  const el = container.querySelector("iframe")
  if (el === null) throw new Error("no <iframe> rendered")
  return el
}

function fallback(container: HTMLElement): HTMLElement {
  const el = container.querySelector<HTMLElement>('[data-slot="preview-empty"]')
  if (el === null) throw new Error("no fallback rendered")
  return el
}

type PropJson = { description?: string; default?: unknown; enum?: unknown[] }
type SchemaJson = { required?: string[]; properties?: Record<string, PropJson> }

/** Finds the object part of the component schema that declares `kind`. */
function propsPart(node: unknown): SchemaJson {
  const queue: unknown[] = [node]
  while (queue.length > 0) {
    const current = queue.shift()
    if (current === null || typeof current !== "object") continue
    const obj = current as SchemaJson & { allOf?: unknown[] }
    if (obj.properties?.kind !== undefined) return obj
    if (Array.isArray(obj.allOf)) queue.push(...obj.allOf)
  }
  throw new Error("Preview props not found in schema")
}

const PROPS = ["src", "kind", "height", "caption", "emptyText"]

describe("Preview definition and schema", () => {
  it("is a valid definition named after its folder", () => {
    expect(PreviewDefinition.name).toBe("Preview")
    expect(typeof PreviewDefinition.impl).toBe("function")
  })

  it("matches the C09 props table", () => {
    const part = propsPart(JSON.parse(JSON.stringify(schema)))
    const props = part.properties ?? {}
    for (const name of PROPS) {
      expect(part.required ?? []).not.toContain(name)
      expect(props[name]?.description, name).toMatch(/\S/)
    }
    expect(props.kind?.default).toBe("auto")
    expect(props.kind?.enum).toEqual(["auto", "image", "pdf"])
    for (const name of ["src", "height", "caption", "emptyText"]) {
      expect(props[name]?.default, name).toBeUndefined()
    }
  })

  it("accepts a number or string height and rejects invalid values", () => {
    const validate = compileComponentSchema(schema)
    expect(validate({ id: "root", component: "Preview", height: 200 })).toBe(true)
    expect(validate({ id: "root", component: "Preview", height: "50vh" })).toBe(true)
    expect(validate({ id: "root", component: "Preview", kind: "video" })).toBe(false)
    expect(validate({ id: "root", component: "Preview", autoplay: true })).toBe(false)
  })
})

describe("Preview examples", () => {
  it("renders the minimal example as the fallback", async () => {
    const view = await renderComponent(minimal)
    expect(fallback(view.container)).toBeInTheDocument()
    expectNoRenderErrors(view)
  })

  it("renders the full example with bound src and caption", async () => {
    const view = await renderComponent(full)
    const img = imgElement(view.container)
    expect(img).toHaveAttribute("src", "https://picsum.photos/id/106/1280/720")
    expect(img).toHaveAttribute("alt", "Blooming flower")
    expect(img.style.height).toBe("320px")
    expect(view.container.querySelector("figcaption")).toHaveTextContent("Blooming flower")
    expectNoRenderErrors(view)
  })
})

describe("Preview kind detection", () => {
  it.each([
    "a.pdf",
    "A.PDF",
    "a.pdf?x=1",
    "a.pdf#page=2",
    "/files/doc.pdf?token=a&b=c#p",
    "data:application/pdf;base64,AAAA",
    "DATA:application/pdf;base64,AAAA",
  ])("detects %j as a PDF", (src) => {
    expect(isPdfSrc(src)).toBe(true)
    expect(resolveKind("auto", src)).toBe("pdf")
    expect(resolveKind(undefined, src)).toBe("pdf")
  })

  it.each(["a.png", "a.png?f=b.pdf", "a.png#b.pdf", "a.pdfx", "data:image/png;base64,AAAA"])(
    "detects %j as an image",
    (src) => {
      expect(isPdfSrc(src)).toBe(false)
      expect(resolveKind("auto", src)).toBe("image")
    }
  )

  it("takes an explicit kind as given", () => {
    expect(resolveKind("image", "a.pdf")).toBe("image")
    expect(resolveKind("pdf", "a.png")).toBe("pdf")
  })

  it("renders a PDF URL with a query as an iframe", async () => {
    const view = await renderComponent(single({ src: PDF_A }))
    expect(iframeElement(view.container)).toHaveAttribute("src", PDF_A)
    expect(view.container.querySelector("img")).toBeNull()
    expect(view.container.querySelector('[data-slot="preview"]')).toHaveAttribute(
      "data-kind",
      "pdf"
    )
  })

  it("honours an explicit kind", async () => {
    const asImage = await renderComponent(single({ src: PDF_A, kind: "image" }))
    expect(imgElement(asImage.container)).toHaveAttribute("src", PDF_A)
    asImage.unmount()
    const asPdf = await renderComponent(single({ src: IMG_A, kind: "pdf" }))
    expect(iframeElement(asPdf.container)).toHaveAttribute("src", IMG_A)
  })

  it("uses the default height per kind and applies a given height", async () => {
    const img = await renderComponent(single({ src: IMG_A }))
    expect(imgElement(img.container).style.height).toBe("260px")
    img.unmount()
    const pdf = await renderComponent(single({ src: PDF_A }))
    expect(iframeElement(pdf.container).style.height).toBe("380px")
    pdf.unmount()
    const custom = await renderComponent(single({ src: IMG_A, height: "50vh" }))
    expect(imgElement(custom.container).style.height).toBe("50vh")
  })
})

describe("Preview binding, fallback and reset", () => {
  it("reads a bound src and follows its updates", async () => {
    const view = await renderComponent(single({ src: { "@path": "/s" } }, { s: IMG_A }))
    expect(imgElement(view.container)).toHaveAttribute("src", IMG_A)
    await view.push([dataModel("/s", IMG_B)])
    expect(imgElement(view.container)).toHaveAttribute("src", IMG_B)
  })

  it("shows the fallback on an image error and resets on a new src", async () => {
    const view = await renderComponent(single({ src: { "@path": "/s" } }, { s: IMG_A }), {
      locale: "en",
    })
    act(() => {
      fireEvent.error(imgElement(view.container))
    })
    expect(fallback(view.container)).toHaveTextContent("Nothing to preview")
    expect(view.container.querySelector("img")).toBeNull()
    await view.push([dataModel("/s", IMG_B)])
    expect(imgElement(view.container)).toHaveAttribute("src", IMG_B)
    expect(view.container.querySelector('[data-slot="preview-empty"]')).toBeNull()
  })

  it.each([
    ["a missing src", {}],
    ["an empty src", { src: "" }],
    ["a src bound to a missing path", { src: { "@path": "/missing" } }],
  ])("shows the fallback for %s", async (_label, props) => {
    const view = await renderComponent(single(props, {}))
    expect(fallback(view.container)).toBeInTheDocument()
  })

  it("shows a custom emptyText", async () => {
    const view = await renderComponent(single({ emptyText: "No file" }), { locale: "en" })
    expect(fallback(view.container)).toHaveTextContent("No file")
    expect(fallback(view.container)).not.toHaveTextContent("Nothing to preview")
  })

  it("renders no caption when it is empty", async () => {
    const view = await renderComponent(single({ src: IMG_A, caption: "" }))
    expect(view.container.querySelector("figcaption")).toBeNull()
    expect(imgElement(view.container)).toHaveAttribute("alt", "")
  })
})

describe("Preview disallowed schemes", () => {
  it.each([
    "javascript:alert(1)",
    " JaVaScRiPt:alert(1)",
    "java\tscript:x",
    "data:text/html,<b>x</b>",
    "file:///etc/passwd",
    "ftp://x/a.pdf",
  ])("renders %j as the fallback", async (src) => {
    const view = await renderComponent(single({ src }))
    expect(fallback(view.container)).toBeInTheDocument()
    expect(view.container.querySelector("img")).toBeNull()
    expect(view.container.querySelector("iframe")).toBeNull()
  })
})

describe("safePreviewUrl", () => {
  it.each([
    "https://x.example/a.png",
    "http://x.example/a.pdf",
    "blob:https://x.example/1234",
    "data:image/png;base64,AAAA",
    "data:application/pdf;base64,AAAA",
    "DATA:Image/png;base64,AAAA",
    "/a.png",
    "doc.pdf",
  ])("allows %s", (url) => {
    expect(safePreviewUrl(url)).toBe(url)
  })

  it("trims the value", () => {
    expect(safePreviewUrl("  https://x.example/a.png ")).toBe("https://x.example/a.png")
  })

  it.each([
    "javascript:alert(1)",
    "java\nscript:x",
    "data:text/html,<b>x</b>",
    "data:video/mp4;base64,AAAA",
    "file:///etc/passwd",
    "ftp://x/a.pdf",
    "",
    "   ",
  ])("rejects %j", (url) => {
    expect(safePreviewUrl(url)).toBeNull()
  })

  it.each([undefined, null, 42, {}])("rejects the non-string %j", (value) => {
    expect(safePreviewUrl(value)).toBeNull()
  })
})

describe("Preview §10.2", () => {
  it("dispatches nothing on click", async () => {
    const view = await renderComponent(single({ src: IMG_A }))
    fireEvent.click(imgElement(view.container))
    expect(view.dispatched).toEqual([])
  })

  it.each([
    ["cs", "Náhled PDF"],
    ["en", "PDF preview"],
  ] as const)("titles the PDF iframe in %s", async (locale, title) => {
    const view = await renderComponent(single({ src: PDF_A }), { locale })
    expect(iframeElement(view.container)).toHaveAttribute("title", title)
    expect(screen.getByTitle(title)).toBe(iframeElement(view.container))
  })

  it.each([
    ["cs", "Není co zobrazit"],
    ["en", "Nothing to preview"],
  ] as const)("shows the fallback text in %s", async (locale, text) => {
    const view = await renderComponent(single({}), { locale })
    expect(fallback(view.container)).toHaveTextContent(text)
  })

  it("gives the fallback a status role and a decorative icon", async () => {
    const view = await renderComponent(single({}))
    expect(screen.getByRole("status")).toBe(fallback(view.container))
    expect(fallback(view.container).querySelector("svg")).toHaveAttribute("aria-hidden", "true")
  })

  it("has no axe violations for an image with a caption", async () => {
    const view = await renderComponent(single({ src: IMG_A, caption: "Photo" }))
    expect(await axe(view.container)).toHaveNoViolations()
  })

  it("has no axe violations for a PDF", async () => {
    const view = await renderComponent(single({ src: PDF_A }))
    // jsdom frames cannot answer axe's frame messages, so the iframe content is not audited.
    expect(await axe(view.container, { iframes: false })).toHaveNoViolations()
  })

  it("has no axe violations for the fallback", async () => {
    const view = await renderComponent(single({}))
    expect(await axe(view.container)).toHaveNoViolations()
  })
})
