/// <reference types="node" />
import { readFileSync } from "node:fs"
import { act, screen, waitFor, within } from "@testing-library/react"
import { openInNewWindow } from "@tswebui/renderer/core/functions/basic/openUrl"
import { type RendererConfig, RendererProvider } from "@tswebui/renderer/react"
import {
  expectNoRenderErrors,
  type RenderA2UIResult,
  renderA2UI,
} from "@tswebui/renderer/react/testing"
import { schema } from "@tswebui/schemas/components/Sidebar/schema"
import { compileComponentSchema } from "@tswebui/schemas/schema/testing"
import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest"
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
import { SIDEBAR_STORAGE_KEY } from "../../runtime/storage"
import { examplePath } from "../../testing/examplePath"
import { componentHarness, renderComponent } from "../../testing/renderComponent"
import { APP_SHELL_TRANSITION_MS } from "../AppShell/shellContext"
import SidebarDefinition from "./index"
import { findActiveSection, itemScope, itemsPathOf, normalizeNav } from "./items"

// architecture.md §10.2 mapping: (1) examples and schema below; (2) bound read of `items` and
// `activeItem`; (3) 2W write of `activeItem` on an item click; (4) exact payloads of
// navigateAction (with `item` and an item-scope path) and of an item's own action; (5) checks do
// not apply (Sidebar is not Checkable), the schema rejects `checks`; (6) keyboard and ARIA: nav
// landmark with a name, native buttons in tab order, aria-current="page", the accordion toggle
// (a plain toggle button, section titles are not document headings, aria-expanded / aria-controls, Enter and Space, inert folded content), the
// collapsed rail names its icon buttons and shows tooltips; (7) vitest-axe for the panel, the
// rail and the accordion; (8) cs and en labels of the nav landmark, the menu and collapse buttons.

type Message = {
  updateComponents?: { components: { component: string; [prop: string]: unknown }[] }
  [key: string]: unknown
}

// JSON files are outside the tsconfig file list, so the examples are read with fs.
const loadExample = (name: string): Message[] =>
  JSON.parse(readFileSync(examplePath("Sidebar", name), "utf8")) as Message[]

const minimal = loadExample("minimal")
const full = loadExample("full")

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
const SURFACE = "sidebar-test"

const dataModel = (path: string, value: unknown) => ({
  version: "1.0",
  updateDataModel: { surfaceId: SURFACE, path, value },
})

function surface(components: readonly Record<string, unknown>[], data?: unknown): unknown[] {
  const messages: unknown[] = [
    { version: "1.0", createSurface: { surfaceId: SURFACE, catalogId: CATALOG_ID } },
    { version: "1.0", updateComponents: { surfaceId: SURFACE, components } },
  ]
  if (data !== undefined) messages.push(dataModel("/", data))
  return messages
}

/** A standalone Sidebar as the root. */
const sidebarOnly = (
  props: Record<string, unknown>,
  extra: readonly Record<string, unknown>[] = [],
  data?: unknown
) => surface([{ id: "root", component: "Sidebar", ...props }, ...extra], data)

/** Renders a Sidebar outside an AppShell, which its `allowedParents` excludes. */
const renderAlone: typeof renderComponent = (messages, options) =>
  renderComponent(messages, { ...options, checkComposition: false })

/** An AppShell with the Sidebar "nav", a Text content and an optional TopBar. */
function inShell(
  navProps: Record<string, unknown>,
  options: {
    topBar?: boolean
    data?: unknown
    extra?: readonly Record<string, unknown>[]
    /** Extra AppShell root props, for example `{ sidebarCollapsed: true }`. */
    shell?: Record<string, unknown>
  } = {}
): unknown[] {
  return surface(
    [
      {
        id: "root",
        component: "AppShell",
        content: "main",
        sidebar: "nav",
        ...(options.topBar === true ? { topBar: "bar" } : {}),
        ...(options.shell ?? {}),
      },
      { id: "nav", component: "Sidebar", ...navProps },
      { id: "main", component: "Text", text: "Content" },
      ...(options.topBar === true ? [{ id: "bar", component: "TopBar", title: "App" }] : []),
      ...(options.extra ?? []),
    ],
    options.data
  )
}

const FLAT = [
  { id: "home", label: "Home", icon: "home" },
  { id: "orders", label: "Orders", badge: "3" },
  { id: "reports", label: "Reports", disabled: true },
]

const SECTIONS = [
  {
    title: "Main",
    items: [
      { id: "home", label: "Home" },
      { id: "orders", label: "Orders" },
    ],
  },
  { title: "More", items: [{ id: "settings", label: "Settings" }] },
]

const NAVIGATE = {
  event: { name: "navigate", context: { label: { "@path": "label" } } },
}

const actionMessage = (name: string, context: Record<string, unknown>, source = "root") => ({
  version: "1.0",
  action: {
    name,
    surfaceId: SURFACE,
    sourceComponentId: source,
    timestamp: expect.any(String),
    context,
  },
})

/** Like `renderComponent`, with a URL opener so `openUrl` reaches `window.open`. */
async function renderWithOpener(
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
    openUrl: openInNewWindow,
  }
  const wrapper = ({ children }: { children?: ReactNode }) => (
    <RendererProvider config={config}>
      <OverlayProvider>{children}</OverlayProvider>
    </RendererProvider>
  )
  return renderA2UI(messages, {
    registry,
    catalog,
    bindingMap,
    functions,
    locale: toLocaleTag(locale),
    wrapper,
    checkComposition: false,
  })
}

// --- Viewport and storage ---------------------------------------------------------------------

let originalWidth = 0

function setWidthSilently(px: number): void {
  Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: px })
}

beforeEach(() => {
  originalWidth = window.innerWidth
  setWidthSilently(1024)
  localStorage.removeItem(SIDEBAR_STORAGE_KEY)
})

afterEach(() => {
  setWidthSilently(originalWidth)
  localStorage.removeItem(SIDEBAR_STORAGE_KEY)
  vi.restoreAllMocks()
})

// --- Helpers ----------------------------------------------------------------------------------

const slot = (name: string): HTMLElement | null =>
  document.querySelector<HTMLElement>(`[data-slot="${name}"]`)

const aside = (): HTMLElement => {
  const el = slot("sidebar")
  if (el === null) throw new Error("no sidebar")
  return el
}

const itemLabels = (): string[] =>
  [...document.querySelectorAll<HTMLElement>('[data-slot="sidebar-item"]')].map(
    (b) => b.querySelector(".truncate")?.textContent ?? ""
  )

const current = (): string[] =>
  [...document.querySelectorAll<HTMLElement>('[aria-current="page"]')].map(
    (b) => b.querySelector(".truncate")?.textContent ?? ""
  )

type PropJson = { description?: string; default?: unknown }
type SchemaJson = { required?: string[]; properties?: Record<string, PropJson> }

/** Finds the object part of the component schema that declares the Sidebar props. */
function propsPart(node: unknown): SchemaJson {
  const queue: unknown[] = [node]
  while (queue.length > 0) {
    const cur = queue.shift()
    if (cur === null || typeof cur !== "object") continue
    const obj = cur as SchemaJson & { allOf?: unknown[] }
    if (obj.properties?.navigateAction !== undefined) return obj
    if (Array.isArray(obj.allOf)) queue.push(...obj.allOf)
  }
  throw new Error("Sidebar props not found in schema")
}

const PROP_NAMES = [
  "items",
  "activeItem",
  "navigateAction",
  "collapsibleSections",
  "logo",
  "footer",
]

// --- Tests ------------------------------------------------------------------------------------

describe("Sidebar definition and schema", () => {
  it("is a valid definition named after its folder", () => {
    expect(SidebarDefinition.name).toBe("Sidebar")
    expect(typeof SidebarDefinition.impl).toBe("function")
  })

  it("matches the C45 props table", () => {
    const part = propsPart(JSON.parse(JSON.stringify(schema)))
    const props = part.properties ?? {}
    expect([...(part.required ?? [])].filter((n) => n !== "component")).toEqual(["items"])
    for (const name of PROP_NAMES) expect(props[name]?.description, name).toMatch(/\S/)
    expect(props.collapsibleSections?.default).toBe(false)
  })

  it("the full example uses every prop", () => {
    const defs = [...minimal, ...full]
      .flatMap((m) => m.updateComponents?.components ?? [])
      .filter((d) => d.component === "Sidebar")
    expect(defs.length).toBe(2)
    const min = defs[0] as Record<string, unknown>
    expect(Object.keys(min).sort()).toEqual(["component", "id", "items"])
    const nav = defs[1] as Record<string, unknown>
    for (const name of PROP_NAMES) expect(nav, name).toHaveProperty(name)
  })

  it("rejects missing items, unknown keys, checks and bad items", () => {
    const validate = compileComponentSchema(schema)
    const ok = { id: "nav", component: "Sidebar", items: FLAT }
    expect(validate(ok), JSON.stringify(validate.errors)).toBe(true)
    expect(validate({ ...ok, items: SECTIONS })).toBe(true)
    expect(validate({ ...ok, items: { "@path": "/nav" } })).toBe(true)
    expect(validate({ id: "nav", component: "Sidebar" })).toBe(false)
    expect(validate({ ...ok, bogus: 1 })).toBe(false)
    expect(validate({ ...ok, "@checks": [] })).toBe(false)
    expect(validate({ ...ok, items: [{ id: "a", label: "A", href: "/" }] })).toBe(false)
    expect(validate({ ...ok, items: [{ id: "", label: "A" }] })).toBe(false)
    expect(validate({ ...ok, items: [{ id: "a", label: "A", icon: "noSuchIcon" }] })).toBe(false)
    expect(validate({ ...ok, logo: { href: "/" } })).toBe(false)
  })

  it("binding map lists the prop kinds", () => {
    const bindings = componentHarness().bindingMap.Sidebar ?? []
    const kind = (path: string) => bindings.find((b) => b.path === path)?.kind
    expect(kind("activeItem")).toBe("dynamic")
    expect(kind("navigateAction")).toBe("action")
    expect(kind("footer")).toBe("childId")
  })
})

describe("Sidebar examples", () => {
  it("renders the minimal example inside an AppShell", async () => {
    const view = await renderComponent(minimal)
    expect(itemLabels()).toEqual(["Home", "Orders"])
    expectNoRenderErrors(view)
  })

  it("renders as a static panel outside an AppShell", async () => {
    const view = await renderAlone(sidebarOnly({ items: FLAT }))
    expect(aside()).toHaveClass("relative")
    expect(aside().style.width).toBe("16rem")
    expect(slot("sidebar-backdrop")).toBeNull()
    expect(slot("sidebar-floating-trigger")).toBeNull()
    expect(slot("sidebar-header")).toBeNull()
    expectNoRenderErrors(view)
  })

  it("renders the full example inside an AppShell", async () => {
    const view = await renderComponent(full)
    // Section titles name their lists but are not document headings.
    expect(screen.getByRole("list", { name: "Main" })).toBeInTheDocument()
    expect(screen.getByRole("list", { name: "More" })).toBeInTheDocument()
    expect(screen.queryByRole("heading", { name: "Main" })).toBeNull()
    expect(screen.getByRole("navigation", { name: "Main navigation" })).toBeInTheDocument()
    expect(itemLabels()).toEqual(["Home", "Orders", "Reports", "Documentation"])
    expect(current()).toEqual(["Orders"])
    expect(within(aside()).getByText("TSWebUI")).toBeInTheDocument()
    expect(within(aside()).getByText("Signed in as Jana")).toBeInTheDocument()
    expect(slot("sidebar-badge")?.textContent).toBe("3")
    expectNoRenderErrors(view)
  })
})

describe("normalizeNav", () => {
  it("turns an item action into the internal shape: escaped keys lose one @", () => {
    const go = { functionCall: { "@call": "navigate", args: { path: "/orders" } } }
    const nav = normalizeNav(
      [
        { id: "a", action: go },
        { id: "b", action: { event: { name: "go", context: { n: { "@@key": 1 } } } } },
      ],
      "s/n",
      () => {}
    )
    expect(nav.sections[0]?.items.map((i) => i.action)).toEqual([
      go,
      { event: { name: "go", context: { n: { "@key": 1 } } } },
    ])
  })

  it("drops items without an id and duplicates, and falls back to the id", () => {
    const warn = vi.fn()
    const nav = normalizeNav(
      [{ id: "a", label: "A" }, { label: "No id" }, { id: "a", label: "Dup" }, { id: "b" }],
      "s/n",
      warn
    )
    expect(nav.sectioned).toBe(false)
    expect(nav.sections[0]?.items.map((i) => [i.id, i.label, i.suffix])).toEqual([
      ["a", "A", "0"],
      ["b", "b", "3"],
    ])
    expect(warn).toHaveBeenCalledTimes(2)
  })

  it("keeps the section and item indices and handles non-arrays", () => {
    const nav = normalizeNav(SECTIONS, "s/n", () => {})
    expect(nav.sectioned).toBe(true)
    expect(nav.sections.map((s) => s.title)).toEqual(["Main", "More"])
    expect(nav.sections[1]?.items[0]?.suffix).toBe("1/items/0")
    expect(normalizeNav(undefined, "s/n", () => {}).sections).toEqual([])
  })

  it("builds the item scope from the items binding", () => {
    expect(itemsPathOf({ items: { "@path": "/nav" } })).toBe("/nav")
    expect(itemsPathOf({ items: [] })).toBeUndefined()
    expect(itemScope("/nav/", "1/items/0")).toBe("/nav/1/items/0")
    expect(itemScope("/", "2")).toBe("/2")
    expect(itemScope(undefined, "2")).toBeUndefined()
  })

  it("finds the section index of an item", () => {
    const sectioned = normalizeNav(SECTIONS, "s/n", () => {})
    expect(findActiveSection(sectioned, "orders")).toBe(0)
    expect(findActiveSection(sectioned, "settings")).toBe(1)
    expect(findActiveSection(sectioned, "nope")).toBeUndefined()
    expect(findActiveSection(sectioned, undefined)).toBeUndefined()
    expect(
      findActiveSection(
        normalizeNav(FLAT, "s/n", () => {}),
        "home"
      )
    ).toBeUndefined()
  })
})

describe("Sidebar flat and sectioned lists", () => {
  it("renders a flat list in order without headings", async () => {
    const view = await renderAlone(sidebarOnly({ items: FLAT }))
    expect(itemLabels()).toEqual(["Home", "Orders", "Reports"])
    expect(screen.queryAllByRole("heading")).toEqual([])
    expect(screen.getByRole("button", { name: "Reports" })).toBeDisabled()
    expectNoRenderErrors(view)
  })

  it("renders sections with their titles and items", async () => {
    const view = await renderAlone(sidebarOnly({ items: SECTIONS }))
    const lists = screen.getAllByRole("list")
    expect(lists).toHaveLength(2)
    expect(lists[0]).toHaveAccessibleName("Main")
    expect(
      within(lists[0] as HTMLElement)
        .getAllByRole("button")
        .map((b) => b.textContent)
    ).toEqual(["Home", "Orders"])
    expect(within(lists[1] as HTMLElement).getByRole("button")).toHaveTextContent("Settings")
    expectNoRenderErrors(view)
  })

  it("re-renders bound items after a data model update", async () => {
    const view = await renderAlone(
      sidebarOnly({ items: { "@path": "/nav" } }, [], { nav: SECTIONS })
    )
    expect(itemLabels()).toEqual(["Home", "Orders", "Settings"])
    await view.push([dataModel("/nav", [{ id: "x", label: "Only" }])])
    expect(itemLabels()).toEqual(["Only"])
    expect(screen.queryAllByRole("heading")).toEqual([])
    expectNoRenderErrors(view)
  })

  it("drops invalid bound items with a warning", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const view = await renderAlone(
      sidebarOnly({ items: { "@path": "/nav" } }, [], {
        nav: [{ id: "a", label: "A" }, { label: "No id" }, { id: "a", label: "Dup" }, { id: "b" }],
      })
    )
    expect(itemLabels()).toEqual(["A", "b"])
    expect(warn).toHaveBeenCalled()
    expectNoRenderErrors(view)
  })
})

describe("Sidebar active item and aria-current", () => {
  it("marks a literal active item", async () => {
    await renderAlone(sidebarOnly({ items: FLAT, activeItem: "orders" }))
    expect(current()).toEqual(["Orders"])
    expect(screen.getByRole("button", { name: /Orders/ })).toHaveAttribute("data-active", "true")
  })

  it("follows a bound active item", async () => {
    const view = await renderAlone(
      sidebarOnly({ items: FLAT, activeItem: { "@path": "/active" } }, [], { active: "home" })
    )
    expect(current()).toEqual(["Home"])
    await view.push([dataModel("/active", "orders")])
    expect(current()).toEqual(["Orders"])
    await view.push([dataModel("/active", "nope")])
    expect(current()).toEqual([])
  })
})

describe("Sidebar click writes and fires", () => {
  it("writes the bound active item and fires navigateAction in the item scope", async () => {
    const view = await renderAlone(
      sidebarOnly(
        {
          items: { "@path": "/nav/sections" },
          activeItem: { "@path": "/nav/active" },
          navigateAction: NAVIGATE,
        },
        [],
        { nav: { active: "home", sections: SECTIONS } }
      )
    )
    await view.user.click(screen.getByRole("button", { name: "Settings" }))
    expect(view.data("/nav/active")).toBe("settings")
    expect(current()).toEqual(["Settings"])
    expect(view.dispatched).toEqual([
      actionMessage("navigate", { item: "settings", label: "Settings" }),
    ])
  })

  it("resolves relative context paths against a flat bound item", async () => {
    const view = await renderAlone(
      sidebarOnly({ items: { "@path": "/nav" }, navigateAction: NAVIGATE }, [], { nav: FLAT })
    )
    await view.user.click(screen.getByRole("button", { name: /Orders/ }))
    expect(view.dispatched).toEqual([
      actionMessage("navigate", { item: "orders", label: "Orders" }),
    ])
  })

  it("moves a literal active item locally without touching the data model", async () => {
    const view = await renderAlone(
      sidebarOnly(
        { items: FLAT, activeItem: "home", navigateAction: { event: { name: "go" } } },
        [],
        { untouched: true }
      )
    )
    await view.user.click(screen.getByRole("button", { name: /Orders/ }))
    expect(current()).toEqual(["Orders"])
    expect(view.data("/")).toEqual({ untouched: true })
    expect(view.dispatched).toEqual([actionMessage("go", { item: "orders" })])
  })

  it("ignores a disabled item", async () => {
    const view = await renderAlone(
      sidebarOnly(
        { items: FLAT, activeItem: { "@path": "/active" }, navigateAction: NAVIGATE },
        [],
        {
          active: "home",
        }
      )
    )
    await view.user.click(screen.getByRole("button", { name: "Reports" }))
    expect(view.data("/active")).toBe("home")
    expect(view.dispatched).toEqual([])
  })
})

describe("Sidebar item own action", () => {
  const items = [
    {
      id: "docs",
      label: "Docs",
      action: {
        functionCall: { "@call": "openUrl", args: { url: "https://a2ui.org" } },
      },
    },
    {
      id: "help",
      label: "Help",
      action: { event: { name: "help", context: { id: { "@path": "id" } } } },
    },
  ]

  it("an openUrl item action wins over navigateAction", async () => {
    const open = vi.spyOn(window, "open").mockImplementation(() => null)
    const view = await renderWithOpener(
      sidebarOnly(
        {
          items: { "@path": "/nav" },
          activeItem: { "@path": "/active" },
          navigateAction: NAVIGATE,
        },
        [],
        { nav: items }
      )
    )
    await view.user.click(screen.getByRole("button", { name: "Docs" }))
    expect(open).toHaveBeenCalledWith("https://a2ui.org/", "_blank", "noopener,noreferrer")
    expect(view.dispatched).toEqual([])
    expect(view.data("/active")).toBe("docs")
    expectNoRenderErrors(view)
  })

  it("an event item action is sent as is, in the item scope, without `item`", async () => {
    const view = await renderAlone(
      sidebarOnly({ items: { "@path": "/nav" }, navigateAction: NAVIGATE }, [], { nav: items })
    )
    await view.user.click(screen.getByRole("button", { name: "Help" }))
    expect(view.dispatched).toEqual([actionMessage("help", { id: "help" }, "root")])
  })
})

describe("Sidebar in an AppShell", () => {
  it("sits below the top bar and shows no logo header with a TopBar", async () => {
    const view = await renderComponent(
      inShell({ items: FLAT, logo: { text: "Brand" } }, { topBar: true })
    )
    expect(aside()).toHaveClass("fixed")
    expect(aside().style.top).toBe("56px")
    expect(aside().style.width).toBe("16rem")
    expect(slot("sidebar-header")).toBeNull()
    expect(slot("sidebar-floating-trigger")).toBeNull()
    expect(screen.queryByText("Brand")).toBeNull()
    expectNoRenderErrors(view)
  })

  it("without a TopBar shows the logo header, the footer and the floating trigger when closed", async () => {
    const view = await renderComponent(
      inShell(
        { items: FLAT, logo: { text: "Brand", icon: "home" }, footer: "foot" },
        { extra: [{ id: "foot", component: "Text", text: "Footer text" }] }
      )
    )
    expect(aside().style.top).toBe("0px")
    expect(within(slot("sidebar-header") as HTMLElement).getByText("Brand")).toBeInTheDocument()
    expect(
      within(slot("sidebar-footer") as HTMLElement).getByText("Footer text")
    ).toBeInTheDocument()
    expect(slot("sidebar-floating-trigger")).toBeNull()

    await view.user.click(screen.getByRole("button", { name: "Zavřít menu" }))
    expect(aside()).toHaveAttribute("data-state", "closed")
    expect(aside().style.width).toBe("0px")
    expect(aside()).toHaveAttribute("inert")
    const floating = slot("sidebar-floating-trigger") as HTMLElement
    await view.user.click(within(floating).getByRole("button", { name: "Otevřít menu" }))
    expect(aside()).toHaveAttribute("data-state", "open")
    expect(aside()).not.toHaveAttribute("inert")
    expect(slot("sidebar-floating-trigger")).toBeNull()
    expectNoRenderErrors(view)
  })

  it("a desktop item click does not close the sidebar", async () => {
    const view = await renderComponent(inShell({ items: FLAT }))
    await view.user.click(screen.getByRole("button", { name: /Orders/ }))
    expect(aside()).toHaveAttribute("data-state", "open")
  })
})

describe("Sidebar mobile overlay", () => {
  const openViaFloating = async (view: RenderA2UIResult): Promise<void> => {
    const floating = slot("sidebar-floating-trigger") as HTMLElement
    await view.user.click(within(floating).getByRole("button"))
    expect(aside()).toHaveAttribute("data-state", "open")
  }

  it("closes on the backdrop, an item and the close button", async () => {
    setWidthSilently(500)
    const view = await renderComponent(
      inShell({ items: FLAT, navigateAction: { event: { name: "go" } } })
    )
    expect(aside()).toHaveAttribute("data-state", "closed")
    expect(aside()).toHaveClass("-translate-x-full", "z-49")
    expect(slot("sidebar-backdrop")).toBeNull()

    await openViaFloating(view)
    expect(aside()).toHaveClass("translate-x-0")
    const backdrop = slot("sidebar-backdrop") as HTMLElement
    expect(backdrop).toHaveAttribute("aria-hidden", "true")
    await view.user.click(backdrop)
    expect(aside()).toHaveAttribute("data-state", "closed")
    expect(slot("sidebar-backdrop")).toBeNull()

    await openViaFloating(view)
    await view.user.click(screen.getByRole("button", { name: /Orders/ }))
    expect(aside()).toHaveAttribute("data-state", "closed")
    expect(view.dispatched).toEqual([actionMessage("go", { item: "orders" }, "nav")])

    await openViaFloating(view)
    await view.user.click(screen.getByRole("button", { name: "Zavřít menu" }))
    expect(aside()).toHaveAttribute("data-state", "closed")
    expectNoRenderErrors(view)
  })

  it("closes on Escape and returns focus to the control that opened it", async () => {
    setWidthSilently(500)
    const view = await renderComponent(inShell({ items: FLAT }, { topBar: true }))
    const opener = screen.getByRole("button", { name: "Otevřít menu" })
    opener.focus()
    await view.user.keyboard("{Enter}")
    expect(aside()).toHaveAttribute("data-state", "open")
    await view.user.tab()
    await view.user.keyboard("{Escape}")
    expect(aside()).toHaveAttribute("data-state", "closed")
    expect(slot("sidebar-backdrop")).toBeNull()
    expect(screen.getByRole("button", { name: "Otevřít menu" })).toHaveFocus()
    expectNoRenderErrors(view)
  })

  it("Escape does nothing on desktop", async () => {
    const view = await renderComponent(inShell({ items: FLAT }))
    expect(aside()).toHaveAttribute("data-state", "open")
    await view.user.keyboard("{Escape}")
    expect(aside()).toHaveAttribute("data-state", "open")
    expectNoRenderErrors(view)
  })

  it("places the backdrop below the top bar", async () => {
    setWidthSilently(500)
    const view = await renderComponent(inShell({ items: FLAT }, { topBar: true }))
    await view.user.click(screen.getByRole("button", { name: "Otevřít menu" }))
    expect(slot("sidebar-backdrop")?.style.top).toBe("56px")
    // The mobile close button is there even with a TopBar.
    expect(within(aside()).getByRole("button", { name: "Zavřít menu" })).toBeInTheDocument()
    expectNoRenderErrors(view)
  })
})

describe("Sidebar keyboard and ARIA", () => {
  it("items are native buttons in tab order; Enter and Space activate", async () => {
    const view = await renderAlone(
      sidebarOnly(
        { items: FLAT, activeItem: { "@path": "/a" }, navigateAction: { event: { name: "go" } } },
        [],
        {
          a: "",
        }
      )
    )
    expect(screen.getByRole("navigation", { name: "Navigace" })).toBeInTheDocument()
    await view.user.tab()
    expect(screen.getByRole("button", { name: "Home" })).toHaveFocus()
    await view.user.keyboard("{Enter}")
    expect(view.data("/a")).toBe("home")
    await view.user.tab()
    expect(screen.getByRole("button", { name: /Orders/ })).toHaveFocus()
    await view.user.keyboard(" ")
    expect(view.data("/a")).toBe("orders")
    // The disabled item is skipped.
    await view.user.tab()
    expect(screen.getByRole("button", { name: "Reports" })).not.toHaveFocus()
    expect(view.dispatched.map((m) => m.action.context)).toEqual([
      { item: "home" },
      { item: "orders" },
    ])
  })

  it("has no axe violations standalone, on desktop and in the open mobile overlay", async () => {
    const standalone = await renderAlone(
      sidebarOnly({ items: SECTIONS, activeItem: "home", logo: { text: "Brand" } })
    )
    expect(await axe(standalone.container)).toHaveNoViolations()
    standalone.unmount()

    const desktop = await renderComponent(
      inShell({ items: FLAT, activeItem: "home" }, { topBar: true })
    )
    expect(await axe(desktop.container)).toHaveNoViolations()
    desktop.unmount()

    setWidthSilently(500)
    const mobile = await renderComponent(inShell({ items: FLAT, logo: { text: "Brand" } }))
    await act(async () => {
      ;(slot("sidebar-floating-trigger")?.querySelector("button") as HTMLButtonElement).click()
    })
    expect(aside()).toHaveAttribute("data-state", "open")
    expect(await axe(mobile.container)).toHaveNoViolations()
  })
})

describe("Sidebar nav label", () => {
  it("uses accessibility.label as the nav landmark name", async () => {
    await renderAlone(
      sidebarOnly({ items: FLAT, "@accessibility": { label: "Primary navigation" } })
    )
    expect(screen.getByRole("navigation", { name: "Primary navigation" })).toBeInTheDocument()
  })

  it("falls back to the library label for an empty accessibility.label", async () => {
    await renderAlone(sidebarOnly({ items: FLAT, "@accessibility": { label: "" } }))
    expect(screen.getByRole("navigation", { name: "Navigace" })).toBeInTheDocument()
  })
})

describe("Sidebar cs and en", () => {
  it.each([
    ["cs", "Navigace", "Zavřít menu", "Otevřít menu", "Sbalit menu", "Rozbalit menu"],
    ["en", "Navigation", "Close menu", "Open menu", "Collapse menu", "Expand menu"],
  ] as const)("%s labels", async (locale, nav, close, open, collapse, expand) => {
    const view = await renderComponent(inShell({ items: FLAT }), { locale })
    expect(screen.getByRole("navigation", { name: nav })).toBeInTheDocument()
    await view.user.click(screen.getByRole("button", { name: collapse }))
    await view.user.click(screen.getByRole("button", { name: expand }))
    await view.user.click(screen.getByRole("button", { name: close }))
    const floating = slot("sidebar-floating-trigger") as HTMLElement
    expect(within(floating).getByRole("button", { name: open })).toBeInTheDocument()
  })
})

// --- Part 2: collapse trigger, collapsed rail, accordion --------------------------------------

const toggles = (): HTMLElement[] => [
  ...document.querySelectorAll<HTMLElement>('[data-slot="sidebar-section-toggle"]'),
]

const toggle = (name: string): HTMLElement => screen.getByRole("button", { name })

const openContents = (): HTMLElement[] => [
  ...document.querySelectorAll<HTMLElement>(
    '[data-slot="sidebar-section-content"][data-state="open"]'
  ),
]

const labelSpan = (button: HTMLElement): HTMLElement =>
  button.querySelector(".truncate") as HTMLElement

describe("Sidebar collapse trigger", () => {
  it("collapses and expands the shell on desktop", async () => {
    const view = await renderComponent(inShell({ items: FLAT }))
    expect(aside()).toHaveAttribute("data-collapsed", "false")
    expect(aside()).not.toHaveClass("overflow-hidden")
    await view.user.click(screen.getByRole("button", { name: "Sbalit menu" }))
    expect(aside()).toHaveAttribute("data-collapsed", "true")
    expect(aside().style.width).toBe("4rem")
    await view.user.click(screen.getByRole("button", { name: "Rozbalit menu" }))
    expect(aside()).toHaveAttribute("data-collapsed", "false")
    expect(aside().style.width).toBe("16rem")
    expectNoRenderErrors(view)
  })

  it("is absent standalone, on mobile and when the sidebar is closed", async () => {
    const standalone = await renderAlone(sidebarOnly({ items: FLAT }))
    expect(slot("sidebar-collapse-trigger")).toBeNull()
    standalone.unmount()

    const desktop = await renderComponent(inShell({ items: FLAT }))
    await desktop.user.click(screen.getByRole("button", { name: "Zavřít menu" }))
    expect(slot("sidebar-collapse-trigger")).toBeNull()
    desktop.unmount()

    setWidthSilently(500)
    const mobile = await renderComponent(inShell({ items: FLAT }))
    await mobile.user.click(
      within(slot("sidebar-floating-trigger") as HTMLElement).getByRole("button")
    )
    expect(aside()).toHaveAttribute("data-state", "open")
    expect(slot("sidebar-collapse-trigger")).toBeNull()
  })
})

describe("Sidebar collapsed rail and tooltips", () => {
  it("hides labels, badges and the logo, names the icon buttons and shows tooltips", async () => {
    const view = await renderComponent(
      inShell({ items: FLAT, logo: { text: "Brand" } }, { shell: { sidebarCollapsed: true } })
    )
    expect(aside()).toHaveAttribute("data-collapsed", "true")
    expect(screen.queryByText("Brand")).toBeNull()
    expect(slot("sidebar-badge")).toBeNull()
    const home = screen.getByRole("button", { name: "Home" })
    expect(labelSpan(home)).toHaveClass("invisible", "max-w-0")
    expect(screen.getByRole("button", { name: "Orders" })).toBeInTheDocument()
    expect(screen.queryByRole("tooltip")).toBeNull()
    await view.user.hover(home)
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Home")
    expectNoRenderErrors(view)
  })

  it("shows no tooltip with labels visible", async () => {
    const view = await renderComponent(inShell({ items: FLAT }))
    const home = screen.getByRole("button", { name: "Home" })
    expect(labelSpan(home)).toHaveClass("visible")
    expect(labelSpan(home)).not.toHaveClass("invisible")
    expect(home).not.toHaveAttribute("aria-label")
    await view.user.hover(home)
    expect(screen.queryByRole("tooltip")).toBeNull()
  })

  it("keeps labels and section titles during the transition, then becomes a rail", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    onTestFinished(() => {
      vi.useRealTimers()
    })
    const view = await renderComponent(inShell({ items: SECTIONS }))
    await view.user.click(screen.getByRole("button", { name: "Sbalit menu" }))
    expect(aside()).toHaveAttribute("data-collapsed", "true")
    const home = screen.getByRole("button", { name: "Home" })
    expect(labelSpan(home)).toHaveClass("visible")
    expect(screen.getByText("Main", { selector: "div" })).not.toHaveClass("sr-only")
    await view.user.hover(home)
    expect(screen.queryByRole("tooltip")).toBeNull()
    await view.user.unhover(home)

    act(() => {
      vi.advanceTimersByTime(APP_SHELL_TRANSITION_MS)
    })
    expect(labelSpan(home)).toHaveClass("invisible")
    expect(screen.getByText("Main", { selector: "div" })).toHaveClass("sr-only")
    expect(screen.getAllByRole("list")[0]).toHaveAccessibleName("Main")
    await view.user.hover(home)
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Home")
    expectNoRenderErrors(view)
  })

  it("shows no tooltip in the rail for items hovered while expanded", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    onTestFinished(() => {
      vi.useRealTimers()
    })
    const view = await renderComponent(inShell({ items: FLAT }))
    for (const name of [/^Home/, /^Orders/]) {
      const item = screen.getByRole("button", { name })
      await view.user.hover(item)
      await view.user.unhover(item)
    }
    await view.user.click(screen.getByRole("button", { name: "Sbalit menu" }))
    act(() => {
      vi.advanceTimersByTime(APP_SHELL_TRANSITION_MS)
    })
    expect(aside()).toHaveAttribute("data-collapsed", "true")
    expect(screen.queryByRole("tooltip")).toBeNull()
    expectNoRenderErrors(view)
  })
})

describe("Sidebar accordion sections", () => {
  it("keeps one section open and folds the open one on a second click", async () => {
    const view = await renderAlone(
      sidebarOnly({ items: SECTIONS, activeItem: "settings", collapsibleSections: true })
    )
    expect(toggles()).toHaveLength(2)
    expect(toggle("More")).toHaveAttribute("aria-expanded", "true")
    expect(toggle("Main")).toHaveAttribute("aria-expanded", "false")
    expect(openContents()).toHaveLength(1)

    await view.user.click(toggle("Main"))
    expect(toggle("Main")).toHaveAttribute("aria-expanded", "true")
    expect(toggle("More")).toHaveAttribute("aria-expanded", "false")
    expect(openContents()).toHaveLength(1)

    await view.user.click(toggle("Main"))
    expect(toggle("Main")).toHaveAttribute("aria-expanded", "false")
    expect(openContents()).toHaveLength(0)
    expectNoRenderErrors(view)
  })

  it("hides the items of a folded section from hit-testing and visibility", async () => {
    await renderAlone(
      sidebarOnly({ items: SECTIONS, activeItem: "settings", collapsibleSections: true })
    )
    const closed = document.querySelector(
      '[data-slot="sidebar-section-content"][data-state="closed"]'
    )
    expect(closed).toHaveClass("invisible", "pointer-events-none")
    expect(closed).toHaveAttribute("inert")
    for (const open of openContents()) expect(open).not.toHaveClass("invisible")
  })

  it("opens nothing without an active item in a section", async () => {
    await renderAlone(sidebarOnly({ items: SECTIONS, collapsibleSections: true }))
    expect(openContents()).toHaveLength(0)
  })

  it("auto-opens on an activeItem change without overriding a manual toggle", async () => {
    const view = await renderAlone(
      sidebarOnly(
        { items: SECTIONS, activeItem: { "@path": "/active" }, collapsibleSections: true },
        [],
        { active: "home", other: 1 }
      )
    )
    expect(toggle("Main")).toHaveAttribute("aria-expanded", "true")
    await view.user.click(toggle("Main"))
    expect(toggle("Main")).toHaveAttribute("aria-expanded", "false")

    // Re-renders and a re-push of the same active item keep the manual state.
    await view.push([dataModel("/other", 2)])
    await view.push([dataModel("/active", "home")])
    expect(toggle("Main")).toHaveAttribute("aria-expanded", "false")

    await view.push([dataModel("/active", "settings")])
    expect(toggle("More")).toHaveAttribute("aria-expanded", "true")
    expect(toggle("Main")).toHaveAttribute("aria-expanded", "false")

    await view.push([dataModel("/active", "orders")])
    expect(toggle("Main")).toHaveAttribute("aria-expanded", "true")
    expect(toggle("More")).toHaveAttribute("aria-expanded", "false")
    expectNoRenderErrors(view)
  })

  it("opens the active section when bound items arrive after activeItem", async () => {
    const view = await renderAlone(
      sidebarOnly(
        {
          items: { "@path": "/nav" },
          activeItem: { "@path": "/active" },
          collapsibleSections: true,
        },
        [],
        { active: "settings" }
      )
    )
    expect(toggles()).toHaveLength(0)
    await view.push([dataModel("/nav", SECTIONS)])
    expect(toggle("More")).toHaveAttribute("aria-expanded", "true")
    expect(toggle("Main")).toHaveAttribute("aria-expanded", "false")
  })

  it("an item click in the open section keeps it open", async () => {
    const view = await renderAlone(
      sidebarOnly({ items: SECTIONS, activeItem: "home", collapsibleSections: true })
    )
    await view.user.click(screen.getByRole("button", { name: "Orders" }))
    expect(current()).toEqual(["Orders"])
    expect(toggle("Main")).toHaveAttribute("aria-expanded", "true")
  })

  it("wires aria-expanded, aria-controls, inert and keeps folded items mounted", async () => {
    const view = await renderAlone(
      sidebarOnly({ items: SECTIONS, activeItem: "home", collapsibleSections: true })
    )
    const more = toggle("More")
    expect(more.closest("h3")).toBeNull()
    expect(screen.queryAllByRole("heading")).toEqual([])
    const content = document.getElementById(more.getAttribute("aria-controls") ?? "")
    expect(content).toHaveAttribute("data-slot", "sidebar-section-content")
    expect(content).toHaveAttribute("inert")
    expect(content).toHaveClass("grid-rows-[0fr]")
    const settings = within(content as HTMLElement)
      .getByText("Settings")
      .closest("button")
    expect(settings).toBeInTheDocument()

    await view.user.click(more)
    expect(more).toHaveAttribute("aria-expanded", "true")
    expect(content).not.toHaveAttribute("inert")
    expect(content).toHaveClass("grid-rows-[1fr]")
    expect(within(content as HTMLElement).getByRole("list")).toHaveAccessibleName("More")
    // Same element instance: folding never unmounted it.
    expect(within(content as HTMLElement).getByRole("button", { name: "Settings" })).toBe(settings)
  })

  it("toggles with Enter and Space from the keyboard", async () => {
    const view = await renderAlone(sidebarOnly({ items: SECTIONS, collapsibleSections: true }))
    await view.user.tab()
    expect(toggle("Main")).toHaveFocus()
    await view.user.keyboard("{Enter}")
    expect(toggle("Main")).toHaveAttribute("aria-expanded", "true")
    await view.user.keyboard(" ")
    expect(toggle("Main")).toHaveAttribute("aria-expanded", "false")
  })

  it("in the collapsed rail shows a chevron toggle with a tooltip", async () => {
    const view = await renderComponent(
      inShell(
        { items: SECTIONS, activeItem: "home", collapsibleSections: true },
        { shell: { sidebarCollapsed: true } }
      )
    )
    const more = toggle("More")
    expect(more).toHaveAttribute("aria-label", "More")
    expect(more).toHaveAttribute("aria-expanded", "false")
    expect(more.textContent).toBe("")
    expect(screen.queryAllByRole("heading")).toEqual([])
    await view.user.hover(more)
    expect(await screen.findByRole("tooltip")).toHaveTextContent("More")
    await view.user.click(more)
    expect(more).toHaveAttribute("aria-expanded", "true")
    expect(toggle("Main")).toHaveAttribute("aria-expanded", "false")
    expectNoRenderErrors(view)
  })

  it("without collapsibleSections every section is open and has a plain title", async () => {
    await renderAlone(sidebarOnly({ items: SECTIONS, activeItem: "home" }))
    expect(toggles()).toHaveLength(0)
    expect(openContents()).toHaveLength(2)
    // The title names the list; it is not a document heading.
    expect(screen.queryAllByRole("heading")).toEqual([])
    expect(screen.getByRole("list", { name: "More" })).toBeInTheDocument()
    expect(screen.getByText("More").tagName).toBe("DIV")
  })

  it("a flat list with collapsibleSections renders no toggles", async () => {
    await renderAlone(sidebarOnly({ items: FLAT, collapsibleSections: true }))
    expect(toggles()).toHaveLength(0)
    expect(openContents()).toHaveLength(1)
  })

  it("has no axe violations in the rail, the accordion and the collapsed accordion", async () => {
    const rail = await renderComponent(
      inShell({ items: FLAT, activeItem: "home" }, { shell: { sidebarCollapsed: true } })
    )
    expect(await axe(rail.container)).toHaveNoViolations()
    rail.unmount()

    const accordion = await renderAlone(
      sidebarOnly({ items: SECTIONS, activeItem: "home", collapsibleSections: true })
    )
    expect(await axe(accordion.container)).toHaveNoViolations()
    accordion.unmount()

    const collapsed = await renderComponent(
      inShell(
        { items: SECTIONS, activeItem: "home", collapsibleSections: true },
        { shell: { sidebarCollapsed: true } }
      )
    )
    await waitFor(() => expect(aside()).toHaveAttribute("data-collapsed", "true"))
    expect(await axe(collapsed.container)).toHaveNoViolations()
  })
})
