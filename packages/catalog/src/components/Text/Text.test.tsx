/// <reference types="node" />
import { readFileSync } from "node:fs"
import { render, screen, waitFor } from "@testing-library/react"
import { expectNoRenderErrors } from "@tswebui/renderer/react/testing"
import { schema } from "@tswebui/schemas/components/Text/schema"
import { compileComponentSchema } from "@tswebui/schemas/schema/testing"
import { describe, expect, it } from "vitest"
import { axe } from "vitest-axe"
import { examplePath } from "../../testing/examplePath"
import { renderComponent } from "../../testing/renderComponent"
import TextDefinition from "./index"
import {
  BLOCK_PARAGRAPH_CLASS,
  escapeNumericListMarkers,
  isPlainText,
  singleLineHeading,
  stripMarkdown,
  toDisplayString,
} from "./markdown"
import TextMarkdown from "./TextMarkdown"

type Message = {
  updateComponents?: { components: { component: string; [prop: string]: unknown }[] }
  [key: string]: unknown
}

// JSON files are outside the tsconfig file list, so the examples are read with fs.
const loadExample = (name: string): Message[] =>
  JSON.parse(readFileSync(examplePath("Text", name), "utf8")) as Message[]

const minimal = loadExample("minimal")
const full = loadExample("full")

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
const SURFACE = "text"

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
  surface([{ id: "root", component: "Text", ...props }], data)

/** The outer element rendered by Text. */
function textElement(container: HTMLElement): HTMLElement {
  const el = container.querySelector<HTMLElement>("h1, h2, h3, h4, h5, p")
  if (el === null) throw new Error("no Text element rendered")
  return el
}

type PropJson = {
  description?: string
  default?: unknown
  enum?: unknown[]
  $ref?: string
  if?: unknown
  then?: { enum?: unknown[] }
}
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
  throw new Error("Text props not found in schema")
}

describe("Text definition and schema", () => {
  it("is a valid definition named after its folder", () => {
    expect(TextDefinition.name).toBe("Text")
    expect(typeof TextDefinition.impl).toBe("function")
  })

  it("matches the C01 props table", () => {
    const part = propsPart(JSON.parse(JSON.stringify(schema)))
    const props = part.properties ?? {}
    expect(part.required).toContain("text")
    expect(part.required).not.toContain("variant")
    // variant and tone are DynamicStrings whose literal form keeps the enum (G3).
    for (const name of ["variant", "tone"]) {
      expect(props[name]?.$ref, name).toMatch(/#\/\$defs\/DynamicString$/)
      expect(props[name]?.if, name).toEqual({ type: "string" })
    }
    expect(props.variant?.then?.enum).toEqual(["caption", "body"])
    expect(props.variant?.default).toBe("body")
    expect(props.tone?.then?.enum).toEqual([
      "default",
      "muted",
      "info",
      "success",
      "warning",
      "danger",
    ])
    expect(props.tone?.default).toBe("default")
    expect(props.align?.enum).toEqual(["start", "center", "end"])
    expect(props.align?.default).toBe("start")
    expect(props.truncate?.default).toBe(false)
    for (const name of ["text", "variant", "tone", "align", "truncate"]) {
      expect(props[name]?.description, name).toMatch(/\S/)
    }
    expect(props.text?.description).toMatch(/^The text content to display\./)
    expect(props.variant?.description).toMatch(/^A hint for the base text style:/)
  })

  it("rejects an unknown variant", () => {
    const validate = compileComponentSchema(schema)
    expect(validate({ id: "root", component: "Text", text: "x", variant: "display" })).toBe(false)
  })

  it("rejects an unknown literal tone", () => {
    const validate = compileComponentSchema(schema)
    expect(validate({ id: "root", component: "Text", text: "x", tone: "loud" })).toBe(false)
  })

  it("accepts enum literals, data bindings and string function calls for variant and tone", () => {
    const validate = compileComponentSchema(schema)
    const call = { "@call": "formatString", args: { value: "${/t}" } }
    for (const prop of ["variant", "tone"]) {
      expect(
        validate({ id: "root", component: "Text", text: "x", [prop]: { "@path": "/v" } })
      ).toBe(true)
      expect(validate({ id: "root", component: "Text", text: "x", [prop]: call })).toBe(true)
    }
    expect(validate({ id: "root", component: "Text", text: "x", variant: "caption" })).toBe(true)
    expect(validate({ id: "root", component: "Text", text: "x", tone: "danger" })).toBe(true)
  })
})

describe("Text examples", () => {
  it("renders the minimal example as a paragraph", async () => {
    const view = await renderComponent(minimal)
    const el = textElement(view.container)
    expect(el.tagName).toBe("P")
    expect(el).toHaveTextContent("Hello, world")
    expectNoRenderErrors(view)
  })

  it("renders the full example as a truncated h1 with Markdown", async () => {
    const view = await renderComponent(full)
    const el = textElement(view.container)
    expect(el.tagName).toBe("H1")
    // Markdown is rendered by the lazily loaded TextMarkdown chunk.
    await waitFor(() => expect(el.querySelector("strong")).toHaveTextContent("back"))
    expect(el.title).toBe("Welcome back")
    expect(el).toHaveClass("text-info", "text-center", "truncate")
    expectNoRenderErrors(view)
  })
})

describe("Text behaviour (C01 AT1–AT8)", () => {
  it.each([1, 2, 3, 4, 5] as const)(
    "AT1 a level %i Markdown heading renders a heading of that level",
    async (level) => {
      const view = await renderComponent(single({ text: `${"#".repeat(level)} Title` }))
      const heading = screen.getByRole("heading", { level })
      expect(heading.tagName).toBe(`H${level}`)
      expect(heading).toHaveTextContent("Title")
      expectNoRenderErrors(view)
    }
  )

  it.each(["caption", "body"] as const)("AT1 variant %s renders a paragraph", async (variant) => {
    const view = await renderComponent(single({ text: "Para", variant }))
    const el = textElement(view.container)
    expect(el.tagName).toBe("P")
    expect(screen.queryByRole("heading")).toBeNull()
    if (variant === "caption") expect(el).toHaveClass("text-muted-foreground")
    else expect(el).not.toHaveClass("text-muted-foreground")
    expectNoRenderErrors(view)
  })

  it("AT2 bound text re-renders after updateDataModel", async () => {
    const view = await renderComponent(single({ text: { "@path": "/msg" } }, { msg: "one" }))
    expect(textElement(view.container)).toHaveTextContent("one")
    await view.push([dataModel("/msg", "two")])
    expect(textElement(view.container)).toHaveTextContent("two")
    expectNoRenderErrors(view)
  })

  it("AT3 formatString interpolates ${/a}", async () => {
    const view = await renderComponent(
      single(
        {
          text: { "@call": "formatString", args: { value: "Hi ${/a}" } },
        },
        { a: "Ann" }
      )
    )
    expect(textElement(view.container)).toHaveTextContent("Hi Ann")
    await view.push([dataModel("/a", "Bob")])
    expect(textElement(view.container)).toHaveTextContent("Hi Bob")
    expectNoRenderErrors(view)
  })

  it("AT4 renders the inline Markdown subset", async () => {
    const strong = await renderComponent(single({ text: "a **x** b" }))
    expect(strong.container.querySelector("strong")).toHaveTextContent("x")
    expectNoRenderErrors(strong)
    strong.unmount()

    const em = await renderComponent(single({ text: "*y*" }))
    expect(em.container.querySelector("em")).toHaveTextContent("y")
    em.unmount()

    const code = await renderComponent(single({ text: "`z`" }))
    expect(code.container.querySelector("code")).toHaveTextContent("z")
    code.unmount()

    const br = await renderComponent(single({ text: "a  \nb" }))
    expect(br.container.querySelector("br")).not.toBeNull()
    br.unmount()

    const ul = await renderComponent(single({ text: "- one\n- two" }))
    expect(screen.getByRole("list")).toBeInTheDocument()
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["one", "two"])
    expect(textElement(ul.container).querySelector("ul, ol, li, div, p")).toBeNull()
    expectNoRenderErrors(ul)
    ul.unmount()

    const ol = await renderComponent(single({ text: "1. first\n2. second" }))
    expect(screen.getAllByRole("listitem")).toHaveLength(2)
    expectNoRenderErrors(ol)
  })

  it("AT5 links render as plain text and images are dropped", async () => {
    const view = await renderComponent(single({ text: "see [a](http://x) ![pic](http://x/p.png)" }))
    const el = textElement(view.container)
    expect(el.querySelector("a")).toBeNull()
    expect(el.querySelector("img")).toBeNull()
    expect(el).toHaveTextContent("see a")
    expect(el.textContent).not.toContain("pic")
    expectNoRenderErrors(view)
  })

  it("AT6 raw HTML and <script> stay inert", async () => {
    const win = window as Window & { __textInjected?: number }
    const view = await renderComponent(
      single({ text: "a <b>b</b> <script>window.__textInjected = 1</script> c" })
    )
    const el = textElement(view.container)
    expect(view.container.querySelector("script")).toBeNull()
    expect(el.querySelector("b")).toBeNull()
    expect(win.__textInjected).toBeUndefined()
    expectNoRenderErrors(view)
  })

  it("AT7 truncate sets the plain full text as title", async () => {
    const view = await renderComponent(single({ text: "Long **text**", truncate: true }))
    const el = textElement(view.container)
    expect(el.title).toBe("Long text")
    expect(el).toHaveClass("truncate")
    expectNoRenderErrors(view)
  })

  it("AT7 no title without truncate", async () => {
    const view = await renderComponent(single({ text: "Long **text**" }))
    expect(textElement(view.container).hasAttribute("title")).toBe(false)
  })

  it("AT8 missing text renders empty without throwing", async () => {
    const view = await renderComponent(single({ text: { "@path": "/missing" } }, {}))
    const el = textElement(view.container)
    expect(el.tagName).toBe("P")
    expect(el.textContent).toBe("")
    expectNoRenderErrors(view)
  })

  it.each([
    [null, ""],
    [42, "42"],
    [true, "true"],
  ] as const)("AT8 data model value %s renders %j", async (value, expected) => {
    const view = await renderComponent(single({ text: { "@path": "/v" } }, { v: value }))
    expect(textElement(view.container).textContent).toBe(expected)
    expectNoRenderErrors(view)
  })
})

describe("Text numeric dates", () => {
  it("renders a Czech date '5. 10. 2026' as literal text, not as nested lists", async () => {
    const view = await renderComponent(single({ text: "5. 10. 2026" }))
    expect(screen.queryByRole("list")).toBeNull()
    expect(textElement(view.container)).toHaveTextContent(/^5\. 10\. 2026$/)
    expectNoRenderErrors(view)
  })

  it("keeps a real ordered list a list", async () => {
    await renderComponent(single({ text: "1. Milk\n2. Eggs" }))
    expect(screen.getByRole("list")).toBeInTheDocument()
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Milk", "Eggs"])
  })

  it("leaves a date inside a line unchanged", async () => {
    const view = await renderComponent(single({ text: "Date: 5. 10. 2026" }))
    expect(screen.queryByRole("list")).toBeNull()
    expect(textElement(view.container)).toHaveTextContent("Date: 5. 10. 2026")
  })

  it("escapeNumericListMarkers escapes only a line-leading marker followed by a number", () => {
    expect(escapeNumericListMarkers("5. 10. 2026")).toBe("5\\. 10. 2026")
    expect(escapeNumericListMarkers("  3) 4")).toBe("  3\\) 4")
    expect(escapeNumericListMarkers("1. Milk\n2. Eggs")).toBe("1. Milk\n2. Eggs")
    expect(escapeNumericListMarkers("Date: 5. 10. 2026")).toBe("Date: 5. 10. 2026")
    expect(escapeNumericListMarkers("a\n5. 10. 2026")).toBe("a\n5\\. 10. 2026")
  })
})

describe("Text tone and align", () => {
  it.each([
    ["danger", "text-destructive"],
    ["muted", "text-muted-foreground"],
    ["info", "text-info"],
    ["success", "text-success"],
    ["warning", "text-warning"],
  ] as const)("tone %s uses token class %s", async (tone, cls) => {
    const view = await renderComponent(single({ text: "x", tone }))
    expect(textElement(view.container)).toHaveClass(cls)
  })

  it("default tone adds no colour class so colour inherits", async () => {
    const view = await renderComponent(single({ text: "x", tone: "default" }))
    const classes = [...textElement(view.container).classList]
    expect(
      classes.filter((c) => /^text-(muted|info|success|warning|destructive|primary)/.test(c))
    ).toEqual([])
  })

  it.each([
    ["start", "text-start"],
    ["center", "text-center"],
    ["end", "text-end"],
  ] as const)("align %s uses %s", async (align, cls) => {
    const view = await renderComponent(single({ text: "x", align }))
    expect(textElement(view.container)).toHaveClass(cls)
  })
})

const TONE_CLASS = /^text-(muted-foreground|info|success|warning|destructive)$/

describe("Text bound tone and variant (G3)", () => {
  it("bound tone follows updateDataModel", async () => {
    const view = await renderComponent(
      single({ text: "x", tone: { "@path": "/tone" } }, { tone: "danger" })
    )
    expect(textElement(view.container)).toHaveClass("text-destructive")
    await view.push([dataModel("/tone", "success")])
    const el = textElement(view.container)
    expect(el).toHaveClass("text-success")
    expect(el).not.toHaveClass("text-destructive")
    expectNoRenderErrors(view)
  })

  it("bound variant follows updateDataModel", async () => {
    const view = await renderComponent(
      single({ text: "x", variant: { "@path": "/v" } }, { v: "body" })
    )
    expect(textElement(view.container)).not.toHaveClass("text-muted-foreground")
    await view.push([dataModel("/v", "caption")])
    const el = textElement(view.container)
    expect(el.tagName).toBe("P")
    expect(screen.queryByRole("heading")).toBeNull()
    expect(el).toHaveClass("text-muted-foreground")
    expectNoRenderErrors(view)
  })

  it.each([
    ["unknown string", { t: "loud" }],
    ["constructor", { t: "constructor" }],
    ["number", { t: 42 }],
    ["null", { t: null }],
    ["missing path", {}],
  ] as const)("an unknown bound tone (%s) renders the default", async (_name, data) => {
    const view = await renderComponent(single({ text: "x", tone: { "@path": "/t" } }, data))
    const el = textElement(view.container)
    expect(el.tagName).toBe("P")
    expect([...el.classList].filter((c) => TONE_CLASS.test(c))).toEqual([])
    expectNoRenderErrors(view)
  })

  it.each([
    ["unknown string", { v: "display" }],
    ["constructor", { v: "constructor" }],
    ["number", { v: 7 }],
    ["missing path", {}],
  ] as const)("an unknown bound variant (%s) renders body", async (_name, data) => {
    const view = await renderComponent(single({ text: "x", variant: { "@path": "/v" } }, data))
    const el = textElement(view.container)
    expect(el.tagName).toBe("P")
    expect(screen.queryByRole("heading")).toBeNull()
    expect(el).not.toHaveClass("text-muted-foreground")
    expectNoRenderErrors(view)
  })

  it("an unknown bound tone falls back after a valid one", async () => {
    const view = await renderComponent(
      single({ text: "x", tone: { "@path": "/t" } }, { t: "info" })
    )
    expect(textElement(view.container)).toHaveClass("text-info")
    await view.push([dataModel("/t", "loud")])
    expect([...textElement(view.container).classList].filter((c) => TONE_CLASS.test(c))).toEqual([])
    expectNoRenderErrors(view)
  })

  it("tone from a string function call", async () => {
    const view = await renderComponent(
      single(
        {
          text: "x",
          tone: { "@call": "formatString", args: { value: "${/t}" } },
        },
        { t: "warning" }
      )
    )
    expect(textElement(view.container)).toHaveClass("text-warning")
    expectNoRenderErrors(view)
  })
})

// architecture.md §10.2: (2) bound read is AT2; (3) two-way write, (4) actions and (5) checks do
// not apply (Text has no 2W prop, no action and is not Checkable); (6)–(8) are covered below.
describe("Text §10.2", () => {
  it("dispatches nothing on click (no actions)", async () => {
    const view = await renderComponent(single({ text: "Click me" }))
    await view.user.click(textElement(view.container))
    expect(view.dispatched).toEqual([])
  })

  it("has no axe violations with headings, lists, code and strong", async () => {
    const view = await renderComponent(
      single({ text: "# Title **bold** and `code`\n\n- one\n- two" })
    )
    expect(await axe(view.container)).toHaveNoViolations()
    expectNoRenderErrors(view)
  })

  it.each(["cs", "en"] as const)("renders the same content in %s", async (locale) => {
    const view = await renderComponent(single({ text: "Ahoj **světe**" }), { locale })
    expect(textElement(view.container)).toHaveTextContent("Ahoj světe")
    expectNoRenderErrors(view)
  })
})

describe("markdown helpers", () => {
  it("toDisplayString converts per spec", () => {
    expect(toDisplayString(undefined)).toBe("")
    expect(toDisplayString(null)).toBe("")
    expect(toDisplayString("a")).toBe("a")
    expect(toDisplayString(0)).toBe("0")
    expect(toDisplayString(false)).toBe("false")
    expect(toDisplayString({ a: 1 })).toBe("")
  })

  it("stripMarkdown removes markers, images and HTML", () => {
    expect(stripMarkdown("# **Bold** and *it* `c`")).toBe("Bold and it c")
    expect(stripMarkdown("[a](http://x) ![p](http://x/p.png)")).toBe("a ")
    expect(stripMarkdown("x <b>y</b>")).toBe("x y")
    expect(stripMarkdown("__u__ _v_")).toBe("u v")
  })
})

describe("Text plain-text fast path and lazy Markdown", () => {
  it.each([
    "Hello",
    "Total: 3 items.",
    "Příliš žluťoučký kůň",
    "a - b",
    "(x) = y",
    "Date 2026-10-30, 10:15",
    "50 % off; see https://example.com",
  ])("isPlainText accepts %j", (source) => {
    expect(isPlainText(source)).toBe(true)
  })

  it.each([
    ["empty", ""],
    ["leading space", " a"],
    ["trailing space", "a "],
    ["newline", "a\nb"],
    ["carriage return", "a\rb"],
    ["tab", "a\tb"],
    ["NUL", "a\u0000b"],
    ["backslash", "a\\b"],
    ["backtick", "a `b`"],
    ["asterisk", "a *b*"],
    ["underscore", "a _b_"],
    ["tilde", "a ~b~"],
    ["open bracket", "a [b"],
    ["close bracket", "a ]b"],
    ["less than", "a <b"],
    ["greater than", "a > b"],
    ["ampersand", "a &amp; b"],
    ["hash", "# a"],
    ["exclamation", "a!"],
    ["pipe", "a | b"],
    ["leading minus", "- a"],
    ["leading plus", "+ a"],
    ["leading equals", "=== a"],
    ["ordered marker with dot", "1. a"],
    ["ordered marker with paren", "12) a"],
  ])("isPlainText rejects %s", (_name, source) => {
    expect(isPlainText(source)).toBe(false)
  })

  it.each([
    ["Hello", false],
    ["Hello", true],
    ["Total: 3 items.", false],
    ["Total: 3 items.", true],
    ["Příliš žluťoučký kůň", false],
    ["Příliš žluťoučký kůň", true],
    ["a - b", false],
    ["a - b", true],
    ["(x) = y", false],
    ["(x) = y", true],
  ] as const)("fast path for %j (truncate %s) matches react-markdown", async (text, truncate) => {
    const markdown = render(
      <p>
        <TextMarkdown source={text} truncate={truncate} />
      </p>
    )
    const expected = markdown.container.querySelector("p")?.innerHTML
    markdown.unmount()
    expect(expected).toBeTruthy()

    const view = await renderComponent(single({ text, truncate }))
    expect(textElement(view.container).innerHTML).toBe(expected)
    expectNoRenderErrors(view)
  })

  it("the block paragraph class is shared with the Markdown renderer", () => {
    const { container } = render(<TextMarkdown source="a **b**" truncate={false} />)
    expect(container.firstElementChild?.className).toBe(BLOCK_PARAGRAPH_CLASS)
  })

  it("renders Markdown once the lazy chunk loads", async () => {
    const view = await renderComponent(single({ text: "Hello **bold** world" }))
    const strong = await screen.findByText("bold", { selector: "strong" })
    expect(textElement(view.container)).toContainElement(strong)
    expect(textElement(view.container)).toHaveTextContent("Hello bold world")
    expectNoRenderErrors(view)
  })
})

describe("Text headings (VD6)", () => {
  /** The rendered markup once the lazy Markdown chunk (if any) has settled. */
  async function markup(messages: readonly unknown[]): Promise<string> {
    const view = await renderComponent(messages)
    expectNoRenderErrors(view)
    const el = textElement(view.container)
    await waitFor(() => expect(el.textContent).not.toBe(""))
    const html = view.container.innerHTML
    view.unmount()
    return html
  }

  it("a Markdown heading keeps its inline Markdown and wins over variant", async () => {
    const expected = await markup(single({ text: "## Welcome **back**" }))
    expect(expected).toContain("<h2")
    expect(expected).toContain("<strong")
    expect(await markup(single({ text: "## Welcome **back**", variant: "caption" }))).toBe(expected)
  })

  it("###### renders like #####", async () => {
    const view = await renderComponent(single({ text: "###### Small" }))
    expect(textElement(view.container).tagName).toBe("H5")
    expect(textElement(view.container)).toHaveTextContent("Small")
  })

  it("a heading inside a longer text renders as a heading block", async () => {
    const view = await renderComponent(single({ text: "## Summary\nAll **done**." }))
    const heading = await screen.findByRole("heading", { level: 2 })
    expect(heading).toHaveTextContent("Summary")
    expect(heading).toHaveClass("text-[1.5em]")
    expect(textElement(view.container).tagName).toBe("P")
    expect(view.container.querySelector("strong")).toHaveTextContent("done")
    expectNoRenderErrors(view)
  })

  it("truncate keeps the title free of the # markers", async () => {
    const view = await renderComponent(single({ text: "# Long title", truncate: true }))
    const el = textElement(view.container)
    expect(el.tagName).toBe("H1")
    expect(el.title).toBe("Long title")
  })

  it("singleLineHeading recognises one ATX heading line only", () => {
    expect(singleLineHeading("# A")).toEqual({ depth: 1, content: "A" })
    expect(singleLineHeading("### B ###")).toEqual({ depth: 3, content: "B" })
    expect(singleLineHeading("###### C")).toEqual({ depth: 6, content: "C" })
    expect(singleLineHeading("#A")).toBeUndefined()
    expect(singleLineHeading("####### A")).toBeUndefined()
    expect(singleLineHeading("# A\nb")).toBeUndefined()
    expect(singleLineHeading("# ")).toBeUndefined()
    expect(singleLineHeading("text # not")).toBeUndefined()
  })

  it("the schema has no heading variant", () => {
    const validate = compileComponentSchema(schema)
    expect(validate({ id: "root", component: "Text", text: "# x" })).toBe(true)
    expect(validate({ id: "root", component: "Text", text: "x", variant: "h1" })).toBe(false)
  })
})
