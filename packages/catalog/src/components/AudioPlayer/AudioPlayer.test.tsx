/// <reference types="node" />
import { readFileSync } from "node:fs"
import { act, fireEvent, screen } from "@testing-library/react"
import { expectNoRenderErrors } from "@tswebui/renderer/react/testing"
import { schema } from "@tswebui/schemas/components/AudioPlayer/schema"
import { compileComponentSchema } from "@tswebui/schemas/schema/testing"
import { describe, expect, it } from "vitest"
import { axe } from "vitest-axe"
import { examplePath } from "../../testing/examplePath"
import { renderComponent } from "../../testing/renderComponent"
import AudioPlayerDefinition from "./index"

type Message = {
  updateComponents?: { components: { component: string; [prop: string]: unknown }[] }
  [key: string]: unknown
}

// JSON files are outside the tsconfig file list, so the examples are read with fs.
const loadExample = (name: string): Message[] =>
  JSON.parse(readFileSync(examplePath("AudioPlayer", name), "utf8")) as Message[]

const minimal = loadExample("minimal")
const full = loadExample("full")

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
const SURFACE = "audio"
const URL_A = "https://a.example/a.mp3"
const URL_B = "https://b.example/b.mp3"
const EXAMPLE_URL = "https://interactive-examples.mdn.mozilla.net/media/cc0-audio/t-rex-roar.mp3"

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
  surface([{ id: "root", component: "AudioPlayer", ...props }], data)

function audioElement(container: HTMLElement): HTMLAudioElement {
  const el = container.querySelector("audio")
  if (el === null) throw new Error("no <audio> rendered")
  return el
}

function fallback(container: HTMLElement): HTMLElement {
  const el = container.querySelector<HTMLElement>('[data-slot="media-fallback"]')
  if (el === null) throw new Error("no fallback rendered")
  return el
}

function caption(container: HTMLElement): HTMLElement {
  const el = container.querySelector<HTMLElement>('[data-slot="audio-caption"]')
  if (el === null) throw new Error("no caption rendered")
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
  throw new Error("AudioPlayer props not found in schema")
}

describe("AudioPlayer definition and schema", () => {
  it("is a valid definition named after its folder", () => {
    expect(AudioPlayerDefinition.name).toBe("AudioPlayer")
    expect(typeof AudioPlayerDefinition.impl).toBe("function")
  })

  it("matches the C05 props table", () => {
    const part = propsPart(JSON.parse(JSON.stringify(schema)))
    const props = part.properties ?? {}
    expect(part.required).toContain("url")
    expect(part.required ?? []).not.toContain("description")
    for (const name of ["url", "description"]) {
      expect(props[name]?.default, name).toBeUndefined()
    }
    expect(props.url?.description).toMatch(/^The URL of the audio to be played\./)
    expect(props.description?.description).toMatch(
      /^A description of the audio, such as a title or summary\./
    )
  })

  it("rejects a missing url and an unknown prop", () => {
    const validate = compileComponentSchema(schema)
    expect(validate({ id: "root", component: "AudioPlayer" })).toBe(false)
    expect(validate({ id: "root", component: "AudioPlayer", url: URL_A, loop: true })).toBe(false)
  })
})

describe("AudioPlayer examples", () => {
  it("renders the minimal example as an audio player", async () => {
    const view = await renderComponent(minimal)
    expect(audioElement(view.container)).toHaveAttribute("src", EXAMPLE_URL)
    expectNoRenderErrors(view)
  })

  it("renders the full example with bound url and caption", async () => {
    const view = await renderComponent(full)
    const audio = audioElement(view.container)
    expect(audio).toHaveAttribute("src", EXAMPLE_URL)
    expect(audio).toHaveAttribute("aria-label", "T-rex roar")
    expect(caption(view.container)).toHaveTextContent("T-rex roar")
    expectNoRenderErrors(view)
  })
})

describe("AudioPlayer behaviour (C05)", () => {
  it("renders the native player with controls at full width", async () => {
    const view = await renderComponent(single({ url: URL_A }))
    const audio = audioElement(view.container)
    expect(audio).toHaveAttribute("controls")
    expect(audio).toHaveAttribute("preload", "metadata")
    expect(audio).not.toHaveAttribute("playsinline")
    expect(audio).toHaveClass("w-full")
  })

  it("updates src and remounts the player when the bound url changes", async () => {
    const view = await renderComponent(single({ url: { "@path": "/u" } }, { u: URL_A }))
    const old = audioElement(view.container)
    expect(old).toHaveAttribute("src", URL_A)
    await view.push([dataModel("/u", URL_B)])
    const next = audioElement(view.container)
    expect(next).toHaveAttribute("src", URL_B)
    expect(next).not.toBe(old)
  })

  it("shows the fallback with a link on error and recovers on a new url", async () => {
    const view = await renderComponent(single({ url: { "@path": "/u" } }, { u: URL_A }))
    act(() => {
      fireEvent.error(audioElement(view.container))
    })
    expect(fallback(view.container).querySelector("a")).toHaveAttribute("href", URL_A)
    expect(view.container.querySelector("audio")).toBeNull()
    await view.push([dataModel("/u", URL_B)])
    expect(audioElement(view.container)).toHaveAttribute("src", URL_B)
  })

  it("renders the fallback without a link for an empty url", async () => {
    const view = await renderComponent(single({ url: "" }))
    expect(fallback(view.container).querySelector("a")).toBeNull()
    expect(view.container.querySelector("audio")).toBeNull()
  })

  it.each([
    "javascript:alert(1)",
    " JaVaScRiPt:alert(1)",
    "java\tscript:x",
    "data:text/html,<b>x</b>",
    "data:video/mp4;base64,AAAA",
  ])("does not render %j as audio", async (url) => {
    const view = await renderComponent(single({ url }))
    expect(view.container.querySelector("audio")).toBeNull()
    for (const el of view.container.querySelectorAll("[src], [href]")) {
      expect(el.getAttribute("src")).not.toBe(url)
      expect(el.getAttribute("href")).not.toBe(url)
    }
    expect(fallback(view.container)).toBeInTheDocument()
  })

  it("shows the description as a caption above the player and as its label", async () => {
    const view = await renderComponent(single({ url: URL_A, description: "Podcast" }))
    const cap = caption(view.container)
    const audio = audioElement(view.container)
    expect(cap).toHaveTextContent("Podcast")
    expect(cap.compareDocumentPosition(audio) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(audio).toHaveAttribute("aria-label", "Podcast")
  })

  it("follows a bound description", async () => {
    const view = await renderComponent(
      single({ url: URL_A, description: { "@path": "/d" } }, { d: "One" })
    )
    expect(caption(view.container)).toHaveTextContent("One")
    await view.push([dataModel("/d", "Two")])
    expect(caption(view.container)).toHaveTextContent("Two")
    expect(audioElement(view.container)).toHaveAttribute("aria-label", "Two")
  })

  it("renders no caption without a description and uses accessibility.label", async () => {
    const view = await renderComponent(single({ url: URL_A, "@accessibility": { label: "Roar" } }))
    expect(view.container.querySelector('[data-slot="audio-caption"]')).toBeNull()
    expect(audioElement(view.container)).toHaveAttribute("aria-label", "Roar")
  })

  it("keeps the caption above the fallback without repeating it", async () => {
    const view = await renderComponent(single({ url: URL_A, description: "Podcast" }))
    act(() => {
      fireEvent.error(audioElement(view.container))
    })
    const cap = caption(view.container)
    const box = fallback(view.container)
    expect(cap.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(box).not.toHaveTextContent("Podcast")
  })
})

// architecture.md §10.2: (2) bound read is covered above; (3) two-way write, (4) actions and
// (5) checks do not apply (AudioPlayer has no 2W prop, no action and is not Checkable).
describe("AudioPlayer §10.2", () => {
  it("dispatches nothing on click", async () => {
    const view = await renderComponent(single({ url: URL_A, description: "Podcast" }))
    fireEvent.click(audioElement(view.container))
    expect(view.dispatched).toEqual([])
  })

  it("gives the player an accessible name and the fallback a status role and link", async () => {
    const view = await renderComponent(single({ url: URL_A, description: "Podcast" }))
    expect(screen.getByLabelText("Podcast")).toBe(audioElement(view.container))
    act(() => {
      fireEvent.error(audioElement(view.container))
    })
    expect(screen.getByRole("status")).toBe(fallback(view.container))
    expect(screen.getByRole("link", { name: URL_A })).toHaveAttribute("href", URL_A)
  })

  it("has no axe violations for the player", async () => {
    const view = await renderComponent(single({ url: URL_A, description: "Podcast" }))
    expect(await axe(view.container)).toHaveNoViolations()
  })

  it("has no axe violations for the fallback", async () => {
    const view = await renderComponent(single({ url: URL_A, description: "Podcast" }))
    act(() => {
      fireEvent.error(audioElement(view.container))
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
