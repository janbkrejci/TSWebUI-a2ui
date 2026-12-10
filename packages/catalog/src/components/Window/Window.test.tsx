/// <reference types="node" />
import { readFileSync } from "node:fs"
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react"
import { type RendererConfig, RendererProvider, WindowLayerProvider } from "@tswebui/renderer/react"
import {
  expectNoRenderErrors,
  type RenderA2UIResult,
  renderA2UI,
} from "@tswebui/renderer/react/testing"
import { schema } from "@tswebui/schemas/components/Window/schema"
import { compileComponentSchema } from "@tswebui/schemas/schema/testing"
import type { ReactNode } from "react"
import { describe, expect, it, onTestFinished, vi } from "vitest"
import { axe } from "vitest-axe"
import { createCatalogClientState } from "../../functions/clientState"
import { createCatalogFunctionRegistry } from "../../functions/impl"
import {
  getLanguage,
  type Language,
  LOCALE_STORAGE_KEY,
  setLocale,
  toLocaleTag,
} from "../../runtime/locale"
import { OverlayProvider } from "../../runtime/overlay"
import { examplePath } from "../../testing/examplePath"
import {
  componentHarness,
  renderComponent as renderComponentBase,
} from "../../testing/renderComponent"
import WindowDefinition from "./index"

// architecture.md §10.2 mapping: (1) examples and schema; (2) bound read of open, state and
// title; (3) 2W writes of state (title buttons, double-click) and open (close); geometry is
// client-local and never written; (4) exact
// closeAction payload, write before dispatch; (5) checks do not apply (Window is not Checkable),
// the schema rejects `checks`; (6) keyboard on title buttons, modal focus trap and Escape, ARIA
// (role, aria-labelledby, aria-modal), Ctrl+F6 window cycling (D31) and the Tab trap in every
// window; (7) vitest-axe; (8) cs and en button labels and title.
// Drag and resize clamping, parent resize, restore and the 24 px cascade run against a mocked Rnd
// in Window.rnd.test.tsx; the geometry helpers and the stack are unit-tested in geometry.test.ts
// and windowStack.test.ts.

type Message = {
  updateComponents?: { components: { component: string; [prop: string]: unknown }[] }
  [key: string]: unknown
}

const loadExample = (name: string): Message[] =>
  JSON.parse(readFileSync(examplePath("Window", name), "utf8")) as Message[]

// Window is loaded lazily (LazyWindow): every render waits for its chunk, so the tests can query
// the frame right away. LazyWindow.test.tsx covers the suspended first render.
async function settleLazyWindow(): Promise<void> {
  await act(async () => {
    await import("./Window")
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

async function renderComponent(
  ...args: Parameters<typeof renderComponentBase>
): Promise<RenderA2UIResult> {
  const view = await renderComponentBase(...args)
  await settleLazyWindow()
  return view
}

const minimal = loadExample("minimal")
const full = loadExample("full")

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
const SURFACE = "win"

const dataModel = (path: string, value: unknown, surfaceId = SURFACE) => ({
  version: "1.0",
  updateDataModel: { surfaceId, path, value },
})

function surface(
  components: readonly Record<string, unknown>[],
  data?: Record<string, unknown>,
  options: { surfaceId?: string } = {}
) {
  const surfaceId = options.surfaceId ?? SURFACE
  const messages: unknown[] = [
    {
      version: "1.0",
      createSurface: {
        surfaceId,
        catalogId: CATALOG_ID,
      },
    },
    { version: "1.0", updateComponents: { surfaceId, components } },
  ]
  if (data !== undefined) messages.push(dataModel("/", data, surfaceId))
  return messages
}

/** Window root with a Text body "Body". */
function windowDef(
  props: Record<string, unknown>,
  data?: Record<string, unknown>,
  options: { surfaceId?: string } = {}
) {
  return surface(
    [
      { id: "root", component: "Window", child: "body", ...props },
      { id: "body", component: "Text", text: "Body" },
    ],
    data,
    options
  )
}

/** Like `renderComponent`, with a `WindowLayerProvider` (the viewport layer). */
async function renderWithLayer(
  messages: readonly unknown[],
  locale: Language = "cs"
): Promise<RenderA2UIResult> {
  const { registry, catalog, bindingMap } = componentHarness()
  const previous = getLanguage()
  setLocale(locale)
  onTestFinished(() => {
    setLocale(previous)
    localStorage.removeItem(LOCALE_STORAGE_KEY)
  })
  const functions = createCatalogFunctionRegistry()
  const config: RendererConfig = {
    registry,
    bindingMap,
    functions,
    clientState: createCatalogClientState(),
  }
  const wrapper = ({ children }: { children?: ReactNode }) => (
    <RendererProvider config={config}>
      <OverlayProvider>
        <WindowLayerProvider>{children}</WindowLayerProvider>
      </OverlayProvider>
    </RendererProvider>
  )
  const view = await renderA2UI(messages, {
    registry,
    catalog,
    bindingMap,
    functions,
    locale: toLocaleTag(locale),
    wrapper,
  })
  await settleLazyWindow()
  return view
}

const dialog = (): HTMLElement | null => screen.queryByRole("dialog")
/** The react-rnd frame: the positioned element that carries geometry and z-index. */
const frame = (el: HTMLElement): HTMLElement => {
  const parent = el.parentElement
  if (parent === null) throw new Error("no window frame")
  return parent
}
const titlebar = (el: HTMLElement): HTMLElement => {
  const bar = el.querySelector<HTMLElement>('[data-slot="window-titlebar"]')
  if (bar === null) throw new Error("no title bar")
  return bar
}

const CLOSE_ACTION = { event: { name: "closed", context: { open: { "@path": "/open" }, k: "v" } } }

type PropJson = { description?: string; default?: unknown }
type SchemaJson = { required?: string[]; properties?: Record<string, PropJson> }

function propsPart(node: unknown): SchemaJson {
  const queue: unknown[] = [node]
  while (queue.length > 0) {
    const current = queue.shift()
    if (current === null || typeof current !== "object") continue
    const obj = current as SchemaJson & { allOf?: unknown[] }
    if (obj.properties?.child !== undefined && obj.properties.modal !== undefined) return obj
    if (Array.isArray(obj.allOf)) queue.push(...obj.allOf)
  }
  throw new Error("Window props not found in schema")
}

const DEFAULTS: Record<string, unknown> = {
  title: "",
  open: true,
  state: "normal",
  x: 100,
  y: 100,
  width: 400,
  height: 300,
  minWidth: 200,
  minHeight: 100,
  autoFit: true,
  closable: true,
  modal: false,
}
const PROP_NAMES = ["child", ...Object.keys(DEFAULTS), "closeAction"]

describe("Window definition and schema", () => {
  it("is a valid definition named after its folder", () => {
    expect(WindowDefinition.name).toBe("Window")
    expect(typeof WindowDefinition.impl).toBe("function")
  })

  it("matches the C46 props table", () => {
    const part = propsPart(JSON.parse(JSON.stringify(schema)))
    const props = part.properties ?? {}
    expect([...(part.required ?? [])].filter((n) => n !== "component")).toEqual(["child"])
    for (const name of PROP_NAMES) expect(props[name]?.description, name).toMatch(/\S/)
    for (const [name, value] of Object.entries(DEFAULTS)) {
      expect(props[name]?.default, name).toEqual(value)
    }
    for (const value of ["normal", "minimized", "maximized"]) {
      expect(props.state?.description).toContain(value)
    }
  })

  it("the full example uses every prop", () => {
    const defs = [...minimal, ...full]
      .flatMap((m) => m.updateComponents?.components ?? [])
      .filter((d) => d.component === "Window")
    expect(defs.length).toBe(2)
    const root = defs[1] as Record<string, unknown>
    for (const name of PROP_NAMES) expect(root, name).toHaveProperty(name)
    expect(Object.keys(defs[0] as Record<string, unknown>).sort()).toEqual([
      "child",
      "component",
      "id",
    ])
  })

  it("rejects a missing child, unknown keys and checks", () => {
    const validate = compileComponentSchema(schema)
    const ok = { id: "root", component: "Window", child: "c" }
    expect(validate(ok)).toBe(true)
    expect(validate({ id: "root", component: "Window" })).toBe(false)
    expect(validate({ ...ok, bogus: 1 })).toBe(false)
    expect(validate({ ...ok, "@checks": [] })).toBe(false)
    expect(validate({ ...ok, state: { "@path": "/s" }, open: { "@path": "/o" } })).toBe(true)
  })

  it("binding map lists the prop kinds", () => {
    const bindings = componentHarness().bindingMap.Window ?? []
    const kind = (path: string) => bindings.find((b) => b.path === path)?.kind
    expect(kind("child")).toBe("childId")
    for (const path of ["open", "state", "title"]) expect(kind(path), path).toBe("dynamic")
    expect(kind("closeAction")).toBe("action")
  })

  // jsdom has no layout, so react-rnd's parent offset distorts the real translate; positions are
  // asserted against the mocked Rnd in Window.rnd.test.tsx.
  it("the frame starts at the initial size from the props", async () => {
    const view = await renderComponent(windowDef({ x: 7, y: 9, width: 410, height: 290 }))
    const box = frame(screen.getByRole("dialog"))
    expect(box.style.width).toBe("410px")
    expect(box.style.height).toBe("290px")
    expect(box.style.position).toBe("absolute")
    expect(view.data("/")).toEqual({})
    expectNoRenderErrors(view)
  })
})

describe("Window examples", () => {
  it("renders the minimal example as an open dialog", async () => {
    const view = await renderComponent(minimal)
    const el = screen.getByRole("dialog", { name: "Okno" })
    expect(el).toHaveTextContent("Window content")
    expect(el.getAttribute("data-state")).toBe("normal")
    expectNoRenderErrors(view)
  })

  it("renders the full example with title and geometry", async () => {
    const view = await renderComponent(full)
    const el = screen.getByRole("dialog", { name: "Orders" })
    expect(el).toHaveTextContent("Order #1024, 3 items")
    expect(frame(el).style.width).toBe("480px")
    expectNoRenderErrors(view)
  })
})

describe("Window open and state binding (C46 AT)", () => {
  it("§10.2 bound open hides and shows the window from data without closeAction", async () => {
    const view = await renderComponent(
      windowDef({ open: { "@path": "/open" }, closeAction: CLOSE_ACTION }, { open: true })
    )
    expect(dialog()).not.toBeNull()
    await view.push([dataModel("/open", false)])
    expect(dialog()).toBeNull()
    await view.push([dataModel("/open", true)])
    expect(dialog()).not.toBeNull()
    expect(view.dispatched).toEqual([])
    expectNoRenderErrors(view)
  })

  it("bound open with an unset path uses the default true", async () => {
    const view = await renderComponent(windowDef({ open: { "@path": "/open" } }, { other: 1 }))
    expect(dialog()).not.toBeNull()
    expectNoRenderErrors(view)
  })

  it("§10.2 bound state and title follow the data model", async () => {
    const view = await renderComponent(
      windowDef({ state: { "@path": "/s" }, title: { "@path": "/t" } }, { s: "normal", t: "First" })
    )
    const el = screen.getByRole("dialog", { name: "First" })
    await view.push([dataModel("/s", "maximized"), dataModel("/t", "Second")])
    expect(screen.getByRole("dialog", { name: "Second" })).toBe(el)
    expect(el.getAttribute("data-state")).toBe("maximized")
    expect(frame(el).style.width).toBe("100%")
    expect(frame(el).style.height).toBe("100%")
    await view.push([dataModel("/s", "bogus")])
    expect(el.getAttribute("data-state")).toBe("normal")
    expectNoRenderErrors(view)
  })

  it("AT minimize, maximize and restore write state", async () => {
    const view = await renderComponent(windowDef({ state: { "@path": "/s" } }, { s: "normal" }))
    const el = screen.getByRole("dialog")
    await view.user.click(within(el).getByRole("button", { name: "Minimalizovat" }))
    expect(view.data("/s")).toBe("minimized")
    expect(el.getAttribute("data-state")).toBe("minimized")
    const content = el.querySelector('[data-slot="window-content"]')
    expect(content).toHaveAttribute("hidden")
    expect(content).toHaveTextContent("Body")
    expect(within(el).queryByRole("button", { name: "Minimalizovat" })).toBeNull()
    await view.user.click(within(el).getByRole("button", { name: "Obnovit" }))
    expect(view.data("/s")).toBe("normal")
    await view.user.click(within(el).getByRole("button", { name: "Maximalizovat" }))
    expect(view.data("/s")).toBe("maximized")
    expect(el.getAttribute("data-state")).toBe("maximized")
    await view.user.click(within(el).getByRole("button", { name: "Obnovit" }))
    expect(view.data("/s")).toBe("normal")
    expect(view.dispatched).toEqual([])
    expectNoRenderErrors(view)
  })

  it("a literal state changes locally and is never written", async () => {
    const view = await renderComponent(windowDef({ state: "maximized" }, { other: 1 }))
    const before = view.data("/")
    const el = screen.getByRole("dialog")
    expect(el.getAttribute("data-state")).toBe("maximized")
    await view.user.click(within(el).getByRole("button", { name: "Obnovit" }))
    expect(el.getAttribute("data-state")).toBe("normal")
    expect(view.data("/")).toEqual(before)
    expect(view.dispatched).toEqual([])
    expectNoRenderErrors(view)
  })

  it("AT close writes open=false, then fires closeAction", async () => {
    const view = await renderComponent(
      windowDef({ open: { "@path": "/open" }, closeAction: CLOSE_ACTION }, { open: true })
    )
    await view.user.click(screen.getByRole("button", { name: "Zavřít" }))
    expect(dialog()).toBeNull()
    expect(view.data("/open")).toBe(false)
    expect(view.dispatched).toHaveLength(1)
    const action = view.dispatched[0]?.action
    expect(action?.name).toBe("closed")
    expect(action?.sourceComponentId).toBe("root")
    // The context reads /open after the write, so the write came first.
    expect(action?.context).toEqual({ open: false, k: "v" })
    expectNoRenderErrors(view)
  })

  it("unbound open with closeAction only dispatches; the agent decides", async () => {
    const view = await renderComponent(windowDef({ closeAction: CLOSE_ACTION }, { open: true }))
    await view.user.click(screen.getByRole("button", { name: "Zavřít" }))
    expect(view.dispatched).toHaveLength(1)
    expect(dialog()).not.toBeNull()
    expectNoRenderErrors(view)
  })

  it("without a bound open or closeAction close hides locally and logs", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {})
    onTestFinished(() => info.mockRestore())
    const view = await renderComponent(windowDef({}))
    await view.user.click(screen.getByRole("button", { name: "Zavřít" }))
    expect(dialog()).toBeNull()
    expect(info).toHaveBeenCalledTimes(1)
    expect(String(info.mock.calls[0]?.[0])).toContain('"root"')
    expect(view.dispatched).toEqual([])
    expectNoRenderErrors(view)
  })

  it("closable false hides the close button", async () => {
    const view = await renderComponent(windowDef({ closable: false }))
    const el = screen.getByRole("dialog")
    expect(within(el).queryByRole("button", { name: "Zavřít" })).toBeNull()
    expect(within(el).getAllByRole("button")).toHaveLength(4)
    expectNoRenderErrors(view)
  })

  it("AT a title double-click toggles maximize and restores from minimized", async () => {
    const view = await renderComponent(windowDef({ state: { "@path": "/s" } }, { s: "normal" }))
    const el = screen.getByRole("dialog")
    await view.user.dblClick(titlebar(el))
    expect(view.data("/s")).toBe("maximized")
    await view.user.dblClick(titlebar(el))
    expect(view.data("/s")).toBe("normal")
    await view.push([dataModel("/s", "minimized")])
    await view.user.dblClick(titlebar(el))
    expect(view.data("/s")).toBe("normal")
    // A double-click on a control button does not toggle maximize.
    fireEvent.doubleClick(within(el).getByRole("button", { name: "Zavřít" }))
    expect(view.data("/s")).toBe("normal")
    expectNoRenderErrors(view)
  })
})

describe("Window z-order (C46 AT, B50)", () => {
  const twoWindows = () => [
    ...windowDef({ title: "A" }, undefined, { surfaceId: "a" }),
    ...surface(
      [
        { id: "root", component: "Window", child: "btn", title: "B" },
        { id: "btn", component: "Button", child: "btnLabel", action: { event: { name: "x" } } },
        { id: "btnLabel", component: "Text", text: "Inside B" },
      ],
      undefined,
      { surfaceId: "b" }
    ),
  ]
  const z = (el: HTMLElement) => Number(el.getAttribute("data-z-order"))

  it("AT the later window is on top and mousedown raises the lower one", async () => {
    const view = await renderComponent(twoWindows())
    const a = screen.getByRole("dialog", { name: "A" })
    const b = screen.getByRole("dialog", { name: "B" })
    expect(z(b)).toBeGreaterThan(z(a))
    fireEvent.mouseDown(titlebar(a))
    expect(z(a)).toBeGreaterThan(z(b))
    expect(Number(frame(a).style.zIndex)).toBeGreaterThan(Number(frame(b).style.zIndex))
    expect(Number(frame(b).style.zIndex)).toBeGreaterThanOrEqual(40)
    // Focus inside a window raises it too.
    act(() => screen.getByRole("button", { name: "Inside B" }).focus())
    expect(z(b)).toBeGreaterThan(z(a))
    // A state change raises the window.
    fireEvent.click(within(a).getByRole("button", { name: "Maximalizovat" }))
    expect(z(a)).toBeGreaterThan(z(b))
    expectNoRenderErrors(view)
  })

  it("B50 a component id 0 works as a window key", async () => {
    const view = await renderComponent(
      surface([
        { id: "root", component: "Column", children: ["0", "1"] },
        { id: "0", component: "Window", child: "t0", title: "Zero" },
        { id: "1", component: "Window", child: "t1", title: "One" },
        { id: "t0", component: "Text", text: "zero" },
        { id: "t1", component: "Text", text: "one" },
      ])
    )
    const zero = screen.getByRole("dialog", { name: "Zero" })
    const one = screen.getByRole("dialog", { name: "One" })
    expect(z(one)).toBeGreaterThan(z(zero))
    fireEvent.mouseDown(zero)
    expect(z(zero)).toBeGreaterThan(z(one))
    fireEvent.click(within(zero).getByRole("button", { name: "Zavřít" }))
    expect(screen.queryByRole("dialog", { name: "Zero" })).toBeNull()
    expect(z(one)).toBe(0)
    expectNoRenderErrors(view)
  })
})

describe("Window keyboard and ARIA (C46 AT, B10)", () => {
  it("AT Tab reaches the title buttons in order and Enter and Space activate them", async () => {
    const view = await renderComponent(
      windowDef(
        { state: { "@path": "/s" }, open: { "@path": "/open" } },
        { s: "normal", open: true }
      )
    )
    const el = screen.getByRole("dialog")
    for (const name of [
      "Vycentrovat na obrazovku",
      "Přizpůsobit obsahu",
      "Minimalizovat",
      "Maximalizovat",
    ]) {
      await view.user.tab()
      expect(document.activeElement).toBe(within(el).getByRole("button", { name }))
    }
    await view.user.tab()
    expect(document.activeElement).toBe(within(el).getByRole("button", { name: "Zavřít" }))
    await view.user.tab({ shift: true })
    await view.user.keyboard("{Enter}")
    expect(view.data("/s")).toBe("maximized")
    within(el).getByRole("button", { name: "Obnovit" }).focus()
    await view.user.keyboard(" ")
    expect(view.data("/s")).toBe("normal")
    within(el).getByRole("button", { name: "Zavřít" }).focus()
    await view.user.keyboard("{Enter}")
    expect(view.data("/open")).toBe(false)
    expectNoRenderErrors(view)
  })

  it("title buttons are real buttons with labels", async () => {
    const view = await renderComponent(windowDef({ title: "Orders" }))
    const el = screen.getByRole("dialog", { name: "Orders" })
    for (const button of within(el).getAllByRole("button")) {
      expect(button.tagName).toBe("BUTTON")
      expect(button.getAttribute("type")).toBe("button")
      expect(button.getAttribute("aria-label")).toMatch(/\S/)
    }
    expect(el.getAttribute("aria-modal")).toBeNull()
    const titleId = el.getAttribute("aria-labelledby") ?? ""
    expect(document.getElementById(titleId)).toHaveTextContent("Orders")
    expectNoRenderErrors(view)
  })

  it("without title the accessible name is accessibility.label", async () => {
    const view = await renderComponent(windowDef({ "@accessibility": { label: "Pick a file" } }))
    expect(screen.getByRole("dialog", { name: "Pick a file" })).toBeInTheDocument()
    expect(screen.getByText("Pick a file")).toHaveClass("sr-only")
    expectNoRenderErrors(view)
  })

  for (const [locale, labels] of [
    [
      "cs",
      [
        "Okno",
        "Minimalizovat",
        "Maximalizovat",
        "Zavřít",
        "Obnovit",
        "Vycentrovat na obrazovku",
        "Přizpůsobit obsahu",
      ],
    ],
    [
      "en",
      ["Window", "Minimize", "Maximize", "Close", "Restore", "Center on Screen", "Fit to Content"],
    ],
  ] as const) {
    it(`localizes the title fallback and button labels (${locale})`, async () => {
      const view = await renderComponent(windowDef({}), { locale })
      const [untitled, minimize, maximize, close, restore, center, fit] = labels
      const el = screen.getByRole("dialog", { name: untitled })
      for (const name of [minimize, maximize, close, center, fit]) {
        expect(within(el).getByRole("button", { name })).toBeInTheDocument()
      }
      expect(within(el).getByRole("button", { name: center })).toHaveAttribute("title", center)
      expect(within(el).getByRole("button", { name: fit })).toHaveAttribute("title", fit)
      fireEvent.click(within(el).getByRole("button", { name: maximize }))
      expect(within(el).getByRole("button", { name: restore })).toBeInTheDocument()
      expectNoRenderErrors(view)
    })
  }

  it("center and fit buttons exist only in normal state and work from the keyboard", async () => {
    const view = await renderComponent(windowDef({ state: { "@path": "/s" } }, { s: "normal" }))
    const el = screen.getByRole("dialog")
    const center = within(el).getByRole("button", { name: "Vycentrovat na obrazovku" })
    center.focus()
    await view.user.keyboard("{Enter}")
    within(el).getByRole("button", { name: "Přizpůsobit obsahu" }).focus()
    await view.user.keyboard(" ")
    // The parent is not laid out in jsdom, so the size stays; geometry is never written.
    expect(frame(el).style.width).toBe("400px")
    expect(frame(el).style.height).toBe("300px")
    expect(view.data("/")).toEqual({ s: "normal" })
    for (const s of ["minimized", "maximized"]) {
      await view.push([dataModel("/s", s)])
      expect(within(el).queryByRole("button", { name: "Vycentrovat na obrazovku" })).toBeNull()
      expect(within(el).queryByRole("button", { name: "Přizpůsobit obsahu" })).toBeNull()
    }
    expectNoRenderErrors(view)
  })

  it("the frame is visible after the mount measurement, with and without autoFit", async () => {
    for (const autoFit of [true, false]) {
      const view = await renderComponent(windowDef({ autoFit }))
      const box = frame(screen.getByRole("dialog"))
      expect(box.style.opacity).toBe("1")
      expect(box.style.height).toBe("300px")
      expectNoRenderErrors(view)
      view.unmount()
    }
  })

  it("a non-modal window ignores Escape", async () => {
    const view = await renderComponent(
      windowDef({ open: { "@path": "/open" }, closeAction: CLOSE_ACTION }, { open: true })
    )
    within(screen.getByRole("dialog")).getByRole("button", { name: "Minimalizovat" }).focus()
    await view.user.keyboard("{Escape}")
    expect(dialog()).not.toBeNull()
    expect(view.data("/open")).toBe(true)
    expect(view.dispatched).toEqual([])
    expect(document.querySelector('[data-slot="window-backdrop"]')).toBeNull()
    expectNoRenderErrors(view)
  })
})

/** A surface whose Window root (titled `title`) holds a Button labelled `Inside <title>`. */
function buttonWindow(surfaceId: string, title: string, props: Record<string, unknown> = {}) {
  return surface(
    [
      { id: "root", component: "Window", child: "btn", title, ...props },
      { id: "btn", component: "Button", child: "btnLabel", action: { event: { name: "x" } } },
      { id: "btnLabel", component: "Text", text: `Inside ${title}` },
    ],
    undefined,
    { surfaceId }
  )
}

describe("Window manager keyboard (architecture §7.3, D31)", () => {
  const z = (el: HTMLElement) => Number(el.getAttribute("data-z-order"))
  const ctrlF6 = "{Control>}{F6}{/Control}"
  const ctrlShiftF6 = "{Control>}{Shift>}{F6}{/Shift}{/Control}"

  it("AT Ctrl+F6 moves focus to the next window and raises it", async () => {
    const view = await renderComponent([
      ...buttonWindow("a", "A"),
      ...windowDef({ title: "B" }, undefined, { surfaceId: "b" }),
      ...windowDef({ title: "C" }, undefined, { surfaceId: "c" }),
    ])
    const a = screen.getByRole("dialog", { name: "A" })
    const b = screen.getByRole("dialog", { name: "B" })
    const c = screen.getByRole("dialog", { name: "C" })
    const highest = (el: HTMLElement) => expect(z(el)).toBe(Math.max(z(a), z(b), z(c)))
    act(() => screen.getByRole("button", { name: "Inside A" }).focus())
    highest(a)
    await view.user.keyboard(ctrlF6)
    expect(document.activeElement).toBe(b)
    highest(b)
    await view.user.keyboard(ctrlF6)
    expect(document.activeElement).toBe(c)
    highest(c)
    await view.user.keyboard(ctrlF6)
    expect(document.activeElement).toBe(a)
    highest(a)
    await view.user.keyboard(ctrlShiftF6)
    expect(document.activeElement).toBe(c)
    highest(c)
    expectNoRenderErrors(view)
  })

  it("Ctrl+F6 in a modal window keeps focus", async () => {
    const view = await renderComponent([
      ...windowDef({ title: "Plain" }, undefined, { surfaceId: "p" }),
      ...buttonWindow("m", "Modal", { modal: true }),
    ])
    const inside = screen.getByRole("button", { name: "Inside Modal" })
    act(() => inside.focus())
    await view.user.keyboard(ctrlF6)
    expect(document.activeElement).toBe(inside)
    expectNoRenderErrors(view)
  })

  it("Ctrl+F6 with a single window is a no-op", async () => {
    const view = await renderComponent(buttonWindow("a", "A"))
    const inside = screen.getByRole("button", { name: "Inside A" })
    act(() => inside.focus())
    await view.user.keyboard(ctrlF6)
    expect(document.activeElement).toBe(inside)
    expectNoRenderErrors(view)
  })

  it("AT Tab stays inside a non-modal window", async () => {
    const view = await renderComponent([...buttonWindow("a", "A"), ...buttonWindow("b", "B")])
    const a = screen.getByRole("dialog", { name: "A" })
    const b = screen.getByRole("dialog", { name: "B" })
    const first = within(a).getByRole("button", { name: "Vycentrovat na obrazovku" })
    const last = within(a).getByRole("button", { name: "Inside A" })
    act(() => last.focus())
    await view.user.tab()
    expect(document.activeElement).toBe(first)
    await view.user.tab({ shift: true })
    expect(document.activeElement).toBe(last)
    act(() => a.focus())
    await view.user.tab({ shift: true })
    expect(document.activeElement).toBe(last)
    for (let i = 0; i < 8; i += 1) {
      await view.user.tab()
      expect(a.contains(document.activeElement)).toBe(true)
      expect(b.contains(document.activeElement)).toBe(false)
    }
    expectNoRenderErrors(view)
  })
})

describe("Window modal (C46 AT, D18, D23)", () => {
  it("AT modal renders a backdrop, traps focus and returns it on close", async () => {
    const view = await renderComponent(
      surface(
        [
          { id: "root", component: "Column", children: ["outside", "win"] },
          {
            id: "outside",
            component: "Button",
            child: "outsideLabel",
            action: { event: { name: "out" } },
          },
          { id: "outsideLabel", component: "Text", text: "Outside" },
          {
            id: "win",
            component: "Window",
            child: "col",
            modal: true,
            title: "Dialog",
            open: { "@path": "/open" },
            closeAction: CLOSE_ACTION,
          },
          { id: "col", component: "Column", children: ["b1", "b2"] },
          { id: "b1", component: "Button", child: "b1l", action: { event: { name: "b1" } } },
          { id: "b1l", component: "Text", text: "First" },
          { id: "b2", component: "Button", child: "b2l", action: { event: { name: "b2" } } },
          { id: "b2l", component: "Text", text: "Second" },
        ],
        { open: false }
      )
    )
    const outside = screen.getByRole("button", { name: "Outside" })
    outside.focus()
    await view.push([dataModel("/open", true)])
    const el = screen.getByRole("dialog", { name: "Dialog" })
    expect(el.getAttribute("aria-modal")).toBe("true")
    const backdrop = document.querySelector<HTMLElement>('[data-slot="window-backdrop"]')
    expect(backdrop).not.toBeNull()
    expect(backdrop?.nextElementSibling).toBe(frame(el))
    // Focus moves to the first title button.
    const first = within(el).getByRole("button", { name: "Vycentrovat na obrazovku" })
    await waitFor(() => expect(document.activeElement).toBe(first))
    // Shift+Tab on the first wraps to the last, Tab on the last wraps to the first.
    await view.user.tab({ shift: true })
    expect(document.activeElement).toBe(within(el).getByRole("button", { name: "Second" }))
    await view.user.tab()
    expect(document.activeElement).toBe(first)
    for (let i = 0; i < 6; i += 1) {
      await view.user.tab()
      expect(el.contains(document.activeElement)).toBe(true)
    }
    // Focus moved outside programmatically comes back inside.
    outside.focus()
    expect(el.contains(document.activeElement)).toBe(true)
    // Escape closes: write, then dispatch; focus returns to the element focused before.
    await view.user.keyboard("{Escape}")
    expect(dialog()).toBeNull()
    expect(view.data("/open")).toBe(false)
    expect(view.dispatched.map((m) => m.action.name)).toEqual(["closed"])
    expect(view.dispatched[0]?.action.context).toEqual({ open: false, k: "v" })
    expect(document.activeElement).toBe(outside)
    expect(document.querySelector('[data-slot="window-backdrop"]')).toBeNull()
    expectNoRenderErrors(view)
  })

  it("a modal window sorts above a non-modal one opened later", async () => {
    const view = await renderComponent(
      surface([
        { id: "root", component: "Column", children: ["m", "n"] },
        { id: "m", component: "Window", child: "t1", title: "Modal", modal: true },
        { id: "n", component: "Window", child: "t2", title: "Plain" },
        { id: "t1", component: "Text", text: "one" },
        { id: "t2", component: "Text", text: "two" },
      ])
    )
    const m = screen.getByRole("dialog", { name: "Modal" })
    const n = screen.getByRole("dialog", { name: "Plain" })
    fireEvent.mouseDown(n)
    expect(Number(frame(m).style.zIndex)).toBeGreaterThan(Number(frame(n).style.zIndex))
    expectNoRenderErrors(view)
  })

  it("a modal window without tabbable content focuses itself", async () => {
    const view = await renderComponent(
      windowDef({ modal: true, closable: false, state: "minimized" })
    )
    const el = screen.getByRole("dialog")
    // Minimized: only the restore button is tabbable.
    await waitFor(() =>
      expect(document.activeElement).toBe(within(el).getByRole("button", { name: "Obnovit" }))
    )
    await view.user.tab()
    expect(document.activeElement).toBe(within(el).getByRole("button", { name: "Obnovit" }))
    expectNoRenderErrors(view)
  })
})

describe("Window popups", () => {
  it.each([false, true])(
    "portal outside the frame and keep their keys (modal %s)",
    async (modal) => {
      const view = await renderComponent(
        surface([
          { id: "root", component: "Window", title: "Box", child: "city", modal },
          { id: "city", component: "Combobox", label: "City", options: ["Brno", "Praha"] },
        ]),
        { locale: "en" }
      )
      const box = screen.getByRole("dialog", { name: "Box" })
      await view.user.click(screen.getByRole("combobox", { name: "City" }))
      const option = await screen.findByRole("option", { name: "Brno" })
      expect(frame(box).contains(option)).toBe(false)
      const modalLayer = option.closest('[data-slot="window-modal-layer"]')
      expect(modalLayer !== null).toBe(modal)
      // The focus trap of a modal window leaves the focus in the popup; Tab stays the popup's.
      const search = document.activeElement
      expect(search?.tagName).toBe("INPUT")
      await view.user.tab()
      expect(box.contains(document.activeElement)).toBe(false)
      await view.user.keyboard("{Escape}")
      await waitFor(() => expect(screen.queryByRole("option")).toBeNull())
      expect(screen.getByRole("dialog", { name: "Box" })).toBeInTheDocument()
      expectNoRenderErrors(view)
    }
  )
})

describe("Window layer (architecture.md §7.2)", () => {
  it("portals into the window layer with pointer events on the window", async () => {
    const view = await renderWithLayer(windowDef({ title: "Layered" }))
    const el = screen.getByRole("dialog", { name: "Layered" })
    const layer = el.closest("[data-a2ui-window-layer]")
    expect(layer).not.toBeNull()
    expect(view.container.querySelector('[data-a2ui-surface="win"]')?.contains(el)).toBe(false)
    expect(frame(el).style.pointerEvents).toBe("auto")
    expect(document.querySelector('[data-slot="window-backdrop"]')).toBeNull()
    expect(document.querySelector('[data-slot="window-modal-layer"]')).toBeNull()
    expectNoRenderErrors(view)
  })

  it("a modal window portals with its backdrop into a fixed viewport layer on body", async () => {
    const view = await renderWithLayer(
      windowDef({ title: "Modal", modal: true, open: { "@path": "/open" } }, { open: true })
    )
    const el = screen.getByRole("dialog", { name: "Modal" })
    expect(el.closest("[data-a2ui-window-layer]")).toBeNull()
    const host = el.closest<HTMLElement>('[data-slot="window-modal-layer"]')
    expect(host).not.toBeNull()
    expect(host?.parentElement).toBe(document.body)
    expect(host?.style.position).toBe("fixed")
    expect(host?.getAttribute("style")).toContain("inset: 0")
    expect(host?.style.zIndex).toBe("var(--z-modal, 50)")
    expect(host?.style.pointerEvents).toBe("none")
    const backdrop = host?.querySelector<HTMLElement>(':scope > [data-slot="window-backdrop"]')
    expect(backdrop).not.toBeNull()
    expect(backdrop?.className).toContain("absolute inset-0")
    expect(backdrop?.style.pointerEvents).toBe("auto")
    expect(backdrop?.style.zIndex).toBe(frame(el).style.zIndex)
    expect(backdrop?.nextElementSibling).toBe(frame(el))
    await view.push([dataModel("/open", false)])
    expect(dialog()).toBeNull()
    expect(document.querySelector('[data-slot="window-modal-layer"]')).toBeNull()
    expect(document.querySelector('[data-slot="window-backdrop"]')).toBeNull()
    expectNoRenderErrors(view)
  })
})

describe("Window axe", () => {
  it("a normal window has no axe violations", async () => {
    const view = await renderComponent(windowDef({ title: "Orders" }))
    expect(await axe(document.body)).toHaveNoViolations()
    expectNoRenderErrors(view)
  })

  it("a modal window has no axe violations", async () => {
    const view = await renderComponent(windowDef({ modal: true }))
    expect(await axe(document.body)).toHaveNoViolations()
    expectNoRenderErrors(view)
  })
  it("two windows after a Ctrl+F6 switch have no axe violations", async () => {
    const view = await renderComponent([
      ...buttonWindow("a", "A"),
      ...windowDef({ title: "B" }, undefined, { surfaceId: "b" }),
    ])
    act(() => screen.getByRole("button", { name: "Inside A" }).focus())
    await view.user.keyboard("{Control>}{F6}{/Control}")
    expect(document.activeElement).toBe(screen.getByRole("dialog", { name: "B" }))
    expect(await axe(document.body)).toHaveNoViolations()
    expectNoRenderErrors(view)
  })
})
