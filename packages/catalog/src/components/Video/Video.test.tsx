/// <reference types="node" />
import { readFileSync } from "node:fs"
import { act, fireEvent, screen } from "@testing-library/react"
import { expectNoRenderErrors } from "@tswebui/renderer/react/testing"
import { schema } from "@tswebui/schemas/components/Video/schema"
import { compileComponentSchema } from "@tswebui/schemas/schema/testing"
import { describe, expect } from "vitest"
import { axe } from "vitest-axe"
import { examplePath } from "../../testing/examplePath"
import { renderComponent } from "../../testing/renderComponent"
import { it } from "../../testing/testGuard"
import VideoDefinition from "./index"
import { safeMediaUrl } from "./url"

type Message = {
  updateComponents?: { components: { component: string; [prop: string]: unknown }[] }
  [key: string]: unknown
}

// JSON files are outside the tsconfig file list, so the examples are read with fs.
const loadExample = (name: string): Message[] =>
  JSON.parse(readFileSync(examplePath("Video", name), "utf8")) as Message[]

const minimal = loadExample("minimal")
const full = loadExample("full")

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
const SURFACE = "video"
const URL_A = "https://a.example/a.mp4"
const URL_B = "https://b.example/b.mp4"
const POSTER_A = "https://a.example/poster.png"
const POSTER_B = "https://b.example/poster.png"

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
  surface([{ id: "root", component: "Video", ...props }], data)

function videoElement(container: HTMLElement): HTMLVideoElement {
  const el = container.querySelector("video")
  if (el === null) throw new Error("no <video> rendered")
  return el
}

function fallback(container: HTMLElement): HTMLElement {
  const el = container.querySelector<HTMLElement>('[data-slot="media-fallback"]')
  if (el === null) throw new Error("no fallback rendered")
  return el
}

type PropJson = { description?: string; default?: unknown }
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
  throw new Error("Video props not found in schema")
}

describe("Video definition and schema", () => {
  it("is a valid definition named after its folder", () => {
    expect(VideoDefinition.name).toBe("Video")
    expect(typeof VideoDefinition.impl).toBe("function")
  })

  it("matches the C04 props table", () => {
    const part = propsPart(JSON.parse(JSON.stringify(schema)))
    const props = part.properties ?? {}
    expect(part.required).toContain("url")
    for (const name of ["posterUrl", "description"]) {
      expect(part.required ?? []).not.toContain(name)
    }
    for (const name of ["url", "posterUrl", "description"]) {
      expect(props[name]?.description, name).toMatch(/\S/)
      expect(props[name]?.default, name).toBeUndefined()
    }
    expect(props.url?.description).toMatch(/^The URL of the video to display\./)
  })

  it("rejects a missing url and an unknown prop", () => {
    const validate = compileComponentSchema(schema)
    expect(validate({ id: "root", component: "Video" })).toBe(false)
    expect(validate({ id: "root", component: "Video", url: URL_A, autoplay: true })).toBe(false)
  })
})

describe("Video examples", () => {
  it("renders the minimal example as a video", async () => {
    const view = await renderComponent(minimal)
    expect(videoElement(view.container)).toHaveAttribute(
      "src",
      "https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4"
    )
    expectNoRenderErrors(view)
  })

  it("renders the full example with bound url, poster and description", async () => {
    const view = await renderComponent(full)
    const video = videoElement(view.container)
    expect(video).toHaveAttribute(
      "src",
      "https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4"
    )
    expect(video).toHaveAttribute("poster", "https://picsum.photos/id/106/1280/720")
    expect(video).toHaveAttribute("aria-label", "Blooming flower")
    expectNoRenderErrors(view)
  })
})

describe("Video behaviour (C04)", () => {
  it("renders the native player with controls at full width", async () => {
    const view = await renderComponent(single({ url: URL_A }))
    const video = videoElement(view.container)
    expect(video).toHaveAttribute("controls")
    expect(video).toHaveAttribute("preload", "metadata")
    expect(video).toHaveAttribute("playsinline")
    expect(video).toHaveClass("w-full")
  })

  it("updates src and remounts the player when the bound url changes", async () => {
    const view = await renderComponent(single({ url: { "@path": "/u" } }, { u: URL_A }))
    const old = videoElement(view.container)
    expect(old).toHaveAttribute("src", URL_A)
    await view.push([dataModel("/u", URL_B)])
    const next = videoElement(view.container)
    expect(next).toHaveAttribute("src", URL_B)
    expect(next).not.toBe(old)
  })

  it("shows the fallback with a link on error and recovers on a new url", async () => {
    const view = await renderComponent(single({ url: { "@path": "/u" } }, { u: URL_A }))
    act(() => {
      fireEvent.error(videoElement(view.container))
    })
    const box = fallback(view.container)
    expect(box.querySelector("a")).toHaveAttribute("href", URL_A)
    expect(view.container.querySelector("video")).toBeNull()
    await view.push([dataModel("/u", URL_B)])
    expect(videoElement(view.container)).toHaveAttribute("src", URL_B)
  })

  it("shows the description in the fallback", async () => {
    const view = await renderComponent(single({ url: "", description: "Clip" }))
    expect(fallback(view.container)).toHaveTextContent("Clip")
  })

  it.each([
    ["an empty url", { url: "" }, {}],
    ["a url bound to a missing path", { url: { "@path": "/missing" } }, {}],
  ])("renders the fallback without a link for %s", async (_label, props, data) => {
    const view = await renderComponent(single(props, data))
    expect(fallback(view.container).querySelector("a")).toBeNull()
    expect(view.container.querySelector("video")).toBeNull()
  })

  it.each([
    "javascript:alert(1)",
    " JaVaScRiPt:alert(1)",
    "java\tscript:x",
    "data:text/html,<b>x</b>",
  ])("does not render %j as a video", async (url) => {
    const view = await renderComponent(single({ url }))
    expect(view.container.querySelector("video")).toBeNull()
    for (const el of view.container.querySelectorAll("[src], [href]")) {
      expect(el.getAttribute("src")).not.toBe(url)
      expect(el.getAttribute("href")).not.toBe(url)
    }
    expect(fallback(view.container)).toBeInTheDocument()
  })

  it("sets a literal posterUrl", async () => {
    const view = await renderComponent(single({ url: URL_A, posterUrl: POSTER_A }))
    expect(videoElement(view.container)).toHaveAttribute("poster", POSTER_A)
  })

  it("follows a bound posterUrl", async () => {
    const view = await renderComponent(
      single({ url: URL_A, posterUrl: { "@path": "/p" } }, { p: POSTER_A })
    )
    expect(videoElement(view.container)).toHaveAttribute("poster", POSTER_A)
    await view.push([dataModel("/p", POSTER_B)])
    expect(videoElement(view.container)).toHaveAttribute("poster", POSTER_B)
  })

  it("drops an unsafe posterUrl", async () => {
    const view = await renderComponent(single({ url: URL_A, posterUrl: "javascript:x" }))
    expect(videoElement(view.container)).not.toHaveAttribute("poster")
  })

  it("labels the player with the description, else with accessibility.label", async () => {
    const withDescription = await renderComponent(
      single({ url: URL_A, description: "Clip", "@accessibility": { label: "Other" } })
    )
    expect(videoElement(withDescription.container)).toHaveAttribute("aria-label", "Clip")
    withDescription.unmount()
    const withLabel = await renderComponent(
      single({ url: URL_A, "@accessibility": { label: "Other" } })
    )
    expect(videoElement(withLabel.container)).toHaveAttribute("aria-label", "Other")
  })
})

describe("safeMediaUrl", () => {
  it.each([
    "https://x.example/a.mp4",
    "http://x.example/a.mp4",
    "blob:https://x.example/1234",
    "data:video/mp4;base64,AAAA",
    "/media/a.mp4",
    "clip.mp4",
  ])("allows %s for video", (url) => {
    expect(safeMediaUrl(url, "video")).toBe(url)
  })

  it("allows data:audio only for audio and data:image only for image", () => {
    expect(safeMediaUrl("data:audio/mpeg;base64,AAAA", "video")).toBeNull()
    expect(safeMediaUrl("data:audio/mpeg;base64,AAAA", "audio")).toBe("data:audio/mpeg;base64,AAAA")
    expect(safeMediaUrl("data:image/png;base64,AAAA", "video")).toBeNull()
    expect(safeMediaUrl("data:image/png;base64,AAAA", "image")).toBe("data:image/png;base64,AAAA")
  })

  it("trims the value", () => {
    expect(safeMediaUrl("  https://x.example/a.mp4 ", "video")).toBe("https://x.example/a.mp4")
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
    expect(safeMediaUrl(url, "video")).toBeNull()
  })

  it.each([undefined, null, 42, {}, ["https://x"]])("rejects the non-string %j", (value) => {
    expect(safeMediaUrl(value, "video")).toBeNull()
  })
})

// architecture.md §10.2: (2) bound read is covered above; (3) two-way write, (4) actions and
// (5) checks do not apply (Video has no 2W prop, no action and is not Checkable).
describe("Video §10.2", () => {
  it("dispatches nothing on click", async () => {
    const view = await renderComponent(single({ url: URL_A, description: "Clip" }))
    fireEvent.click(videoElement(view.container))
    expect(view.dispatched).toEqual([])
  })

  it("gives the player an accessible name and the fallback a status role and link", async () => {
    const view = await renderComponent(single({ url: URL_A, description: "Clip" }))
    expect(screen.getByLabelText("Clip")).toBe(videoElement(view.container))
    act(() => {
      fireEvent.error(videoElement(view.container))
    })
    expect(screen.getByRole("status")).toBe(fallback(view.container))
    expect(screen.getByRole("link", { name: URL_A })).toHaveAttribute("href", URL_A)
  })

  it("has no axe violations for a labelled player", async () => {
    const view = await renderComponent(single({ url: URL_A, description: "Clip" }))
    expect(await axe(view.container)).toHaveNoViolations()
  })

  it("has no axe violations for an unlabelled player", async () => {
    const view = await renderComponent(single({ url: URL_A }))
    expect(await axe(view.container)).toHaveNoViolations()
  })

  it("has no axe violations for the fallback", async () => {
    const view = await renderComponent(single({ url: URL_A }))
    act(() => {
      fireEvent.error(videoElement(view.container))
    })
    expect(await axe(view.container)).toHaveNoViolations()
  })

  it.each([
    ["cs", "Médium nelze přehrát"],
    ["en", "The media cannot be played"],
  ] as const)("shows the fallback text in %s", async (locale, text) => {
    const view = await renderComponent(single({ url: "" }), { locale })
    expect(fallback(view.container)).toHaveTextContent(text)
  })
})
