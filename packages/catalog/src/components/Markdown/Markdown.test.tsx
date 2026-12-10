/// <reference types="node" />
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { act, screen, waitFor } from "@testing-library/react"
import { expectNoRenderErrors } from "@tswebui/renderer/react/testing"
import { schema } from "@tswebui/schemas/components/Markdown/schema"
import { compileComponentSchema } from "@tswebui/schemas/schema/testing"
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import { axe } from "vitest-axe"
import { examplePath } from "../../testing/examplePath"
import { renderComponent } from "../../testing/renderComponent"
import { codeLanguage, hastText, toContentString } from "./content"
import MarkdownDefinition from "./index"

type Message = {
  updateComponents?: { components: { component: string; [prop: string]: unknown }[] }
  [key: string]: unknown
}

const here = dirname(fileURLToPath(import.meta.url))

// JSON files are outside the tsconfig file list, so the examples are read with fs.
const loadExample = (name: string): Message[] =>
  JSON.parse(readFileSync(examplePath("Markdown", name), "utf8")) as Message[]

const minimal = loadExample("minimal")
const full = loadExample("full")

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
const SURFACE = "markdown"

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
  surface([{ id: "root", component: "Markdown", ...props }], data)

const CODE = "```ts\nconst x = 1\n```"

function wrapper(container: HTMLElement): HTMLElement {
  const el = container.querySelector<HTMLElement>('[data-slot="markdown"]')
  if (el === null) throw new Error("no Markdown wrapper rendered")
  return el
}

async function codeBlock(container: HTMLElement): Promise<HTMLElement> {
  return waitFor(() => {
    const el = container.querySelector<HTMLElement>('[data-slot="markdown-code"]')
    if (el === null) throw new Error("no code block yet")
    return el
  })
}

type PropJson = { description?: string; default?: unknown }
type SchemaJson = { required?: string[]; properties?: Record<string, PropJson> }

/** Finds the object part of the component schema that declares `content`. */
function propsPart(node: unknown): SchemaJson {
  const queue: unknown[] = [node]
  while (queue.length > 0) {
    const current = queue.shift()
    if (current === null || typeof current !== "object") continue
    const obj = current as SchemaJson & { allOf?: unknown[] }
    if (obj.properties?.content !== undefined) return obj
    if (Array.isArray(obj.allOf)) queue.push(...obj.allOf)
  }
  throw new Error("Markdown props not found in schema")
}

const win = window as Window & { __mdXss?: number }
const originalSecure = Object.getOwnPropertyDescriptor(window, "isSecureContext")
const originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard")

function setSecure(value: boolean): void {
  Object.defineProperty(window, "isSecureContext", { configurable: true, value })
}

function stubClipboard(writeText: (text: string) => Promise<void>): void {
  setSecure(true)
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } })
}

function stubExecCommand(result: boolean) {
  const exec = vi.fn((_command: string) => result)
  Object.defineProperty(document, "execCommand", { configurable: true, value: exec })
  return exec
}

// Transform and load the lazy chunk once up front: under a full parallel run the first dynamic
// import can exceed the 1 s findBy timeout. React.lazy then resolves from the module cache.
beforeAll(async () => {
  await import("./MarkdownRender")
}, 30_000)

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  if (originalSecure === undefined) Reflect.deleteProperty(window, "isSecureContext")
  else Object.defineProperty(window, "isSecureContext", originalSecure)
  if (originalClipboard === undefined) Reflect.deleteProperty(navigator, "clipboard")
  else Object.defineProperty(navigator, "clipboard", originalClipboard)
  Reflect.deleteProperty(document, "execCommand")
  Reflect.deleteProperty(win, "__mdXss")
})

describe("Markdown definition and schema", () => {
  it("is a valid definition named after its folder", () => {
    expect(MarkdownDefinition.name).toBe("Markdown")
    expect(typeof MarkdownDefinition.impl).toBe("function")
  })

  it("matches the C06 props table", () => {
    const part = propsPart(JSON.parse(JSON.stringify(schema)))
    expect(part.required).toContain("content")
    expect(Object.keys(part.properties ?? {}).sort()).toEqual(["component", "content"])
    expect(part.properties?.content?.description).toMatch(/\S/)
    expect(part.properties?.content?.default).toBeUndefined()
  })

  it("rejects a missing content and an unknown prop", () => {
    const validate = compileComponentSchema(schema)
    expect(validate({ id: "root", component: "Markdown" })).toBe(false)
    expect(validate({ id: "root", component: "Markdown", content: "x", value: "y" })).toBe(false)
  })
})

describe("Markdown examples", () => {
  it("renders the minimal example", async () => {
    const view = await renderComponent(minimal)
    expect(await screen.findByRole("heading", { level: 1, name: "Hello" })).toBeInTheDocument()
    expect(view.container.querySelector("strong")).toHaveTextContent("Markdown")
    expectNoRenderErrors(view)
  })

  it("renders the bound document of the full example", async () => {
    const view = await renderComponent(full)
    expect(await screen.findByRole("heading", { level: 2 })).toHaveTextContent("Release notes")
    expect(screen.getByRole("table")).toBeInTheDocument()
    const block = await codeBlock(view.container)
    expect(block).toHaveTextContent('const greeting: string = "hello"')
    expectNoRenderErrors(view)
  })
})

describe("Markdown behaviour (C06 AT)", () => {
  it("AT renders headings, lists, tables and task lists inside prose", async () => {
    const view = await renderComponent(
      single({
        content: "# A\n## B\n- x\n- y\n\n1. one\n\n| h1 | h2 |\n|---|---|\n| a | b |\n\n- [x] done",
      })
    )
    expect(await screen.findByRole("heading", { level: 1, name: "A" })).toBeInTheDocument()
    expect(screen.getByRole("heading", { level: 2, name: "B" })).toBeInTheDocument()
    expect(screen.getAllByRole("list").length).toBeGreaterThanOrEqual(3)
    expect(screen.getAllByRole("listitem").map((li) => li.textContent?.trim())).toEqual([
      "x",
      "y",
      "one",
      "done",
    ])
    expect(screen.getByRole("table")).toBeInTheDocument()
    expect(screen.getAllByRole("columnheader").map((th) => th.textContent)).toEqual(["h1", "h2"])
    expect(screen.getAllByRole("cell").map((td) => td.textContent)).toEqual(["a", "b"])
    expect(screen.getByRole("checkbox", { name: "done" })).toBeChecked()
    expect(wrapper(view.container)).toHaveClass("prose", "prose-sm", "max-w-none")
    expectNoRenderErrors(view)
  })

  it("AT links open in a new tab with noopener noreferrer", async () => {
    const view = await renderComponent(single({ content: "[A2UI](https://a2ui.org)" }))
    const link = await screen.findByRole("link", { name: "A2UI" })
    expect(link).toHaveAttribute("href", "https://a2ui.org")
    expect(link).toHaveAttribute("target", "_blank")
    expect(link).toHaveAttribute("rel", "noopener noreferrer")
    expectNoRenderErrors(view)
  })

  it("AT fenced code with a language is highlighted; inline code stays <code>", async () => {
    const view = await renderComponent(single({ content: `Use \`y\` here.\n\n${CODE}` }))
    const block = await codeBlock(view.container)
    expect(block.querySelectorAll(".token").length).toBeGreaterThan(0)
    expect(block.querySelector("pre")).toHaveTextContent("const x = 1")
    const inline = [...view.container.querySelectorAll("code")].find((c) => c.textContent === "y")
    expect(inline).toBeDefined()
    expect(inline?.closest('[data-slot="markdown-code"], pre')).toBeNull()
    expectNoRenderErrors(view)
  })

  it("AT a fence without a language stays a plain pre > code", async () => {
    const view = await renderComponent(single({ content: "```\nplain\n```" }))
    await waitFor(() => expect(view.container.querySelector("pre > code")).not.toBeNull())
    expect(view.container.querySelector("pre > code")).toHaveTextContent("plain")
    expect(view.container.querySelector('[data-slot="markdown-code"]')).toBeNull()
  })

  it("AT copy writes the code via the Clipboard API", async () => {
    const writeText = vi.fn((_text: string) => Promise.resolve())
    const view = await renderComponent(single({ content: CODE }))
    // user-event installs its own clipboard stub at setup, so ours goes in after rendering.
    stubClipboard(writeText)
    const button = await screen.findByRole("button", { name: "Kopírovat" })
    expect(button).toHaveAttribute("data-copied", "false")
    await view.user.click(button)
    expect(writeText).toHaveBeenCalledWith("const x = 1")
    await waitFor(() => expect(button).toHaveAttribute("data-copied", "true"))
    expectNoRenderErrors(view)
  })

  it("AT copy falls back to execCommand without the Clipboard API", async () => {
    setSecure(false)
    const exec = stubExecCommand(true)
    const selected: string[] = []
    vi.spyOn(HTMLTextAreaElement.prototype, "select").mockImplementation(function (
      this: HTMLTextAreaElement
    ) {
      selected.push(this.value)
    })
    const view = await renderComponent(single({ content: CODE }))
    const button = await screen.findByRole("button", { name: "Kopírovat" })
    await view.user.click(button)
    expect(exec).toHaveBeenCalledWith("copy")
    expect(selected).toEqual(["const x = 1"])
    await waitFor(() => expect(button).toHaveAttribute("data-copied", "true"))
  })

  it("AT a failed copy keeps the button idle and does not throw", async () => {
    setSecure(false)
    const exec = stubExecCommand(false)
    const view = await renderComponent(single({ content: CODE }))
    const button = await screen.findByRole("button", { name: "Kopírovat" })
    await view.user.click(button)
    await waitFor(() => expect(exec).toHaveBeenCalledWith("copy"))
    await act(async () => {})
    expect(button).toHaveAttribute("data-copied", "false")
    expectNoRenderErrors(view)
  })

  it("the copied state resets after 2 s and unmounting early is safe", async () => {
    const view = await renderComponent(single({ content: CODE }))
    stubClipboard(() => Promise.resolve())
    const button = await screen.findByRole("button", { name: "Kopírovat" })
    vi.useFakeTimers({ shouldAdvanceTime: true })
    await act(async () => {
      button.click()
    })
    await waitFor(() => expect(button).toHaveAttribute("data-copied", "true"))
    await act(async () => {
      vi.advanceTimersByTime(2000)
    })
    expect(button).toHaveAttribute("data-copied", "false")

    const errors = vi.spyOn(console, "error")
    await act(async () => {
      button.click()
    })
    await waitFor(() => expect(button).toHaveAttribute("data-copied", "true"))
    view.unmount()
    await act(async () => {
      vi.advanceTimersByTime(2000)
    })
    expect(errors).not.toHaveBeenCalled()
  })

  it("AT raw HTML, onerror and javascript: links stay inert", async () => {
    const view = await renderComponent(
      single({
        content:
          '<img src=x onerror="window.__mdXss = 1">\n\n<script>window.__mdXss = 2</script>\n\n[bad](javascript:alert(1))',
      })
    )
    const link = await waitFor(() => {
      const a = [...view.container.querySelectorAll("a")].find((el) => el.textContent === "bad")
      if (a === undefined) throw new Error("link not rendered yet")
      return a
    })
    expect(link.getAttribute("href") ?? "").not.toContain("javascript:")
    expect(link.getAttribute("href") ?? "").toBe("")
    expect(view.container.querySelector("img")).toBeNull()
    expect(view.container.querySelector("script")).toBeNull()
    expect(win.__mdXss).toBeUndefined()
    expectNoRenderErrors(view)
  })

  it("AT bound content updates after updateDataModel", async () => {
    const view = await renderComponent(single({ content: { "@path": "/doc" } }, { doc: "# One" }))
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("One")
    await view.push([dataModel("/doc", "# Two")])
    await waitFor(() => expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Two"))
    expectNoRenderErrors(view)
  })

  it("a missing value renders an empty wrapper", async () => {
    const view = await renderComponent(single({ content: { "@path": "/missing" } }, {}))
    expect(wrapper(view.container).textContent).toBe("")
    expectNoRenderErrors(view)
  })

  it("a number value is stringified", async () => {
    const view = await renderComponent(single({ content: { "@path": "/n" } }, { n: 42 }))
    await waitFor(() => expect(wrapper(view.container)).toHaveTextContent("42"))
    expectNoRenderErrors(view)
  })
})

describe("Markdown code theme (B30)", () => {
  it("uses a light code theme in light mode and a dark one in dark mode", async () => {
    const light = await renderComponent(single({ content: CODE }), { theme: "light" })
    const lightBlock = await codeBlock(light.container)
    expect(lightBlock).toHaveAttribute("data-code-theme", "light")
    const lightBg = lightBlock.querySelector("pre")?.style.background
    light.unmount()

    const dark = await renderComponent(single({ content: CODE }), { theme: "dark" })
    const darkBlock = await codeBlock(dark.container)
    expect(darkBlock).toHaveAttribute("data-code-theme", "dark")
    const darkBg = darkBlock.querySelector("pre")?.style.background
    expect(lightBg).toBeTruthy()
    expect(darkBg).toBeTruthy()
    expect(lightBg).not.toBe(darkBg)
    for (const tag of ["pre", "code"] as const) {
      expect(darkBlock.querySelector(tag)?.style.fontFamily).toBe("var(--font-mono)")
    }
  })

  it("the light theme is prism a11yOneLight (AA contrast), not oneLight", async () => {
    const view = await renderComponent(single({ content: CODE }), { theme: "light" })
    const block = await codeBlock(view.container)
    // a11yOneLight: white background and #111827 text; oneLight uses #fafafa.
    const pre = block.querySelector("pre")
    expect(pre?.style.background).toBe("rgb(255, 255, 255)")
    expect(pre?.style.color).toBe("rgb(17, 24, 39)")
  })
})

// architecture.md §10.2: (2) bound read is covered above; (3) two-way write, (4) actions and
// (5) checks do not apply (Markdown is read-only, has no action and is not Checkable).
describe("Markdown §10.2", () => {
  it("the copy button is reachable by keyboard and visible on focus-visible", async () => {
    const writeText = vi.fn((_text: string) => Promise.resolve())
    const view = await renderComponent(single({ content: CODE }))
    // user-event installs its own clipboard stub at setup, so ours goes in after rendering.
    stubClipboard(writeText)
    const button = await screen.findByRole("button", { name: "Kopírovat" })
    expect(button.className).toContain("focus-visible:opacity-100")
    expect(button.className).toContain("group-hover:opacity-100")
    expect(button.querySelector("svg")).toHaveAttribute("aria-hidden", "true")
    await view.user.tab()
    expect(button).toHaveFocus()
    await view.user.keyboard("{Enter}")
    expect(writeText).toHaveBeenCalledWith("const x = 1")
    expect(view.dispatched).toEqual([])
  })

  it("names a task-list checkbox with its item text; other inputs stay unnamed by it", async () => {
    await renderComponent(full)
    const box = await screen.findByRole("checkbox", { name: /Copy button on code blocks/ })
    expect(box).toBeChecked()
    expect(box.getAttribute("aria-labelledby")).toBe(box.closest("li")?.id)
  })

  it("has no axe violations with heading, list, table, link and code", async () => {
    const view = await renderComponent(
      single({
        content: `# Doc\n\n- one\n- two\n\n| h | v |\n|---|---|\n| a | b |\n\n[link](https://a2ui.org)\n\n${CODE}`,
      })
    )
    await codeBlock(view.container)
    expect(await axe(view.container)).toHaveNoViolations()
    expectNoRenderErrors(view)
  })

  it.each([
    ["cs", "Kopírovat"],
    ["en", "Copy"],
  ] as const)("in %s the copy button is named %s", async (locale, name) => {
    const view = await renderComponent(single({ content: `# Ahoj\n\n${CODE}` }), { locale })
    expect(await screen.findByRole("button", { name })).toBeInTheDocument()
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Ahoj")
    expectNoRenderErrors(view)
  })
})

describe("Markdown lazy split", () => {
  it("keeps the Markdown toolchain out of the eagerly loaded modules", () => {
    for (const file of ["Markdown.tsx", "index.ts", "content.ts"]) {
      const source = readFileSync(join(here, file), "utf8")
      for (const dep of [
        "react-markdown",
        "remark-gfm",
        "react-syntax-highlighter",
        "./CodeBlock",
      ]) {
        expect(source, `${file} imports ${dep}`).not.toContain(`from "${dep}`)
      }
    }
    const widget = readFileSync(join(here, "Markdown.tsx"), "utf8")
    expect(widget).toContain("lazy(")
    expect(widget).toContain('import("./MarkdownRender")')
  })
})

describe("Markdown content helpers", () => {
  it("toContentString converts scalars and drops the rest", () => {
    expect(toContentString("a")).toBe("a")
    expect(toContentString(0)).toBe("0")
    expect(toContentString(false)).toBe("false")
    expect(toContentString(null)).toBe("")
    expect(toContentString(undefined)).toBe("")
    expect(toContentString({ a: 1 })).toBe("")
  })

  it("hastText concatenates nested text", () => {
    expect(
      hastText({
        type: "element",
        tagName: "code",
        children: [
          { type: "text", value: "a" },
          { type: "element", tagName: "span", children: [{ type: "text", value: "b" }] },
        ],
      })
    ).toBe("ab")
  })

  it("codeLanguage reads string and array class names", () => {
    expect(codeLanguage("language-ts")).toBe("ts")
    expect(codeLanguage(["x", "language-js"])).toBe("js")
    expect(codeLanguage("language-c++")).toBe("c++")
    expect(codeLanguage("other")).toBeNull()
    expect(codeLanguage(undefined)).toBeNull()
  })
})
