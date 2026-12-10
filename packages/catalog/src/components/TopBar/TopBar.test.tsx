/// <reference types="node" />
import { readFileSync } from "node:fs"
import { act, screen, waitFor, within } from "@testing-library/react"
import { A2UIClient } from "@tswebui/renderer/core/client"
import {
  CONNECTION_STATES,
  type ConnectionState,
  ConnectionStatus,
} from "@tswebui/renderer/core/connection"
import { LocalSession } from "@tswebui/renderer/core/transport/local"
import {
  A2UIClientProvider,
  createRegistry,
  defineComponent,
  type RendererConfig,
  RendererProvider,
  type WidgetProps,
} from "@tswebui/renderer/react"
import {
  expectNoRenderErrors,
  type RenderA2UIResult,
  renderA2UI,
} from "@tswebui/renderer/react/testing"
import {
  buildBindingMap,
  buildCatalog,
  createCatalogValidator,
} from "@tswebui/schemas/build/browser"
import { schema } from "@tswebui/schemas/components/TopBar/schema"
import { componentSchema } from "@tswebui/schemas/schema/common"
import { compileComponentSchema } from "@tswebui/schemas/schema/testing"
import type { ReactNode } from "react"
import { Type } from "typebox"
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
import { setSkin } from "../../runtime/skin"
import { SIDEBAR_STORAGE_KEY } from "../../runtime/storage"
import {
  getThemePreference,
  setThemePreference,
  THEME_STORAGE_KEY,
  type ThemePreference,
} from "../../runtime/theme"
import { getTimeZone, setTimeZone } from "../../runtime/timeZone"
import { examplePath } from "../../testing/examplePath"
import { componentHarness, renderComponent } from "../../testing/renderComponent"
import { useAppShell } from "../AppShell/shellContext"
import TopBarDefinition from "./index"

// architecture.md §10.2 mapping: (1) examples and schema below; (2) bound read of `title` and
// `logo.imageUrl`; (3) 2W: a bound `locale` (a server write switches the language without
// localeChangeAction, the toggle writes it and then fires the action); theme stays a client store
// and an unbound toggle leaves the data model unchanged; (4) exact payloads
// of homeAction, themeChangeAction and localeChangeAction; (5) checks do not apply (TopBar is not
// Checkable), the schema rejects `checks`; (6) keyboard and ARIA: banner landmark, tab order,
// dropdown keyboard; (7) vitest-axe; (8) cs and en labels of the trigger, toggles and connection.

type Message = {
  updateComponents?: { components: { component: string; [prop: string]: unknown }[] }
  [key: string]: unknown
}

// JSON files are outside the tsconfig file list, so the examples are read with fs.
const loadExample = (name: string): Message[] =>
  JSON.parse(readFileSync(examplePath("TopBar", name), "utf8")) as Message[]

const minimal = loadExample("minimal")
const full = loadExample("full")

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
const SURFACE = "bar-test"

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

/** A TopBar with id "bar" as the root. */
const barOnly = (
  props: Record<string, unknown> = {},
  extra: readonly Record<string, unknown>[] = [],
  data?: unknown
) => surface([{ id: "root", component: "TopBar", ...props }, ...extra], data)

const THEME_ACTION = {
  event: {
    name: "themeChanged",
    context: { theme: { "@call": "getTheme" } },
  },
}
const LOCALE_ACTION = {
  event: {
    name: "localeChanged",
    context: { locale: { "@call": "getLocale" } },
  },
}

// --- Test-local stubs -------------------------------------------------------------------------
// Sidebar (C45) does not exist yet. These stubs live only in this file, so folder discovery never
// picks them up; the underscore names never collide with real components.

const SIDEBAR = "_TopBarTestSidebar"
const STATE = "_TopBarTestState"

const sidebarSchema = componentSchema(Type.Object({ component: Type.Literal(SIDEBAR) }))
const stateSchema = componentSchema(Type.Object({ component: Type.Literal(STATE) }))

function StubSidebar(): ReactNode {
  return <nav aria-label="Stub sidebar">Sidebar</nav>
}

function StubState(_: WidgetProps<{ component: string }>): ReactNode {
  const shell = useAppShell()
  const state = shell === null ? null : { isOpen: shell.isOpen, topBarHeight: shell.topBarHeight }
  return <output data-testid="shell-state">{JSON.stringify(state)}</output>
}

const SidebarDefinition = defineComponent({
  name: SIDEBAR,
  impl: StubSidebar,
})
const StateDefinition = defineComponent({ name: STATE, impl: StubState })

type StubHarness = {
  readonly registry: ReturnType<typeof createRegistry>
  readonly catalog: ReturnType<typeof buildCatalog>
  readonly bindingMap: ReturnType<typeof buildBindingMap>
  readonly validator: ReturnType<typeof createCatalogValidator>
}
let stubHarness: StubHarness | undefined

function getStubHarness(): StubHarness {
  if (stubHarness !== undefined) return stubHarness
  const h = componentHarness()
  const schemas = [
    ...h.schemas,
    { name: SIDEBAR, schema: sidebarSchema },
    { name: STATE, schema: stateSchema },
  ]
  stubHarness = {
    registry: createRegistry([...h.components, SidebarDefinition, StateDefinition]),
    catalog: buildCatalog(schemas),
    bindingMap: buildBindingMap(schemas),
    validator: createCatalogValidator(schemas),
  }
  return stubHarness
}

const clients: A2UIClient[] = []

type RenderOptions = {
  readonly locale?: Language
  readonly theme?: ThemePreference
  /** Wraps the surfaces in an `A2UIClientProvider` with this connection source. */
  readonly connection?: ConnectionStatus
}

/** Like `renderComponent`, with the stubs registered and an optional client provider. */
async function renderBar(
  messages: readonly unknown[],
  options: RenderOptions = {}
): Promise<RenderA2UIResult> {
  const { registry, catalog, bindingMap, validator } = getStubHarness()
  const locale = options.locale ?? "cs"
  const previousLanguage = getLanguage()
  const previousPreference = getThemePreference()
  setLocale(locale)
  setThemePreference(options.theme ?? "light")
  onTestFinished(() => {
    setThemePreference(previousPreference)
    setLocale(previousLanguage)
    localStorage.removeItem(THEME_STORAGE_KEY)
    localStorage.removeItem(LOCALE_STORAGE_KEY)
  })
  const functions = createCatalogFunctionRegistry()
  const config: RendererConfig = {
    registry,
    bindingMap,
    functions,
    clientState: createCatalogClientState(),
  }
  const connection = options.connection
  let dummy: A2UIClient | undefined
  if (connection !== undefined) {
    dummy = new A2UIClient({
      session: new LocalSession({ initial: [] }),
      validator,
      catalogs: [{ catalogId: catalog.catalogId }],
    })
    clients.push(dummy)
  }
  const wrapper = ({ children }: { children?: ReactNode }) => {
    const inner = (
      <RendererProvider config={config}>
        <OverlayProvider>{children}</OverlayProvider>
      </RendererProvider>
    )
    return dummy === undefined ? (
      inner
    ) : (
      <A2UIClientProvider client={dummy} connection={connection}>
        {inner}
      </A2UIClientProvider>
    )
  }
  return renderA2UI(messages, {
    registry,
    catalog,
    bindingMap,
    functions,
    locale: toLocaleTag(locale),
    wrapper,
    // Most tests render the bar alone, outside the AppShell its `allowedParents` asks for.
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
  for (const client of clients.splice(0)) client.dispose()
})

// --- Helpers ----------------------------------------------------------------------------------

const slot = (name: string): HTMLElement | null =>
  document.querySelector<HTMLElement>(`[data-slot="${name}"]`)

const header = (): HTMLElement => {
  const el = slot("top-bar")
  if (el === null) throw new Error("no top bar")
  return el
}

const shellState = (): { isOpen: boolean; topBarHeight: number } =>
  JSON.parse(screen.getByTestId("shell-state").textContent ?? "null") as {
    isOpen: boolean
    topBarHeight: number
  }

const actionMessage = (name: string, context: Record<string, unknown>, source = "bar") => ({
  version: "1.0",
  action: {
    name,
    surfaceId: SURFACE,
    sourceComponentId: source,
    timestamp: expect.any(String),
    context,
  },
})

/** An AppShell with the TopBar "bar", a stub sidebar unless `sidebar` is false, and stub state. */
function shellWithBar(
  barProps: Record<string, unknown> = {},
  options: { sidebar?: boolean; extra?: readonly Record<string, unknown>[]; data?: unknown } = {}
): unknown[] {
  return surface(
    [
      {
        id: "root",
        component: "AppShell",
        content: "state",
        topBar: "bar",
        ...(options.sidebar === false ? {} : { sidebar: "side" }),
      },
      { id: "bar", component: "TopBar", ...barProps },
      { id: "side", component: SIDEBAR },
      { id: "state", component: STATE },
      ...(options.extra ?? []),
    ],
    options.data
  )
}

const text = (id: string, value: string) => ({ id, component: "Text", text: value })

type PropJson = { description?: string; default?: unknown }
type SchemaJson = { required?: string[]; properties?: Record<string, PropJson> }

/** Finds the object part of the component schema that declares the TopBar props. */
function propsPart(node: unknown): SchemaJson {
  const queue: unknown[] = [node]
  while (queue.length > 0) {
    const current = queue.shift()
    if (current === null || typeof current !== "object") continue
    const obj = current as SchemaJson & { allOf?: unknown[] }
    if (obj.properties?.showThemeToggle !== undefined) return obj
    if (Array.isArray(obj.allOf)) queue.push(...obj.allOf)
  }
  throw new Error("TopBar props not found in schema")
}

const PROP_NAMES = [
  "title",
  "logo",
  "homeAction",
  "start",
  "center",
  "end",
  "showSidebarTrigger",
  "showThemeToggle",
  "showLocaleToggle",
  "locale",
  "timeZone",
  "height",
  "bordered",
  "showConnectionStatus",
  "themeChangeAction",
  "localeChangeAction",
  "centerCollapse",
  "narrowHidden",
  "account",
]

// --- Tests ------------------------------------------------------------------------------------

describe("TopBar definition and schema", () => {
  it("is a valid definition named after its folder", () => {
    expect(TopBarDefinition.name).toBe("TopBar")
    expect(typeof TopBarDefinition.impl).toBe("function")
  })

  it("matches the C44 props table", () => {
    const part = propsPart(JSON.parse(JSON.stringify(schema)))
    const props = part.properties ?? {}
    expect([...(part.required ?? [])].filter((n) => n !== "component")).toEqual([])
    for (const name of PROP_NAMES) expect(props[name]?.description, name).toMatch(/\S/)
    expect(props.showSidebarTrigger?.default).toBe(true)
    expect(props.showThemeToggle?.default).toBe(false)
    expect(props.showLocaleToggle?.default).toBe(false)
    expect(props.height?.default).toBe(56)
    expect(props.bordered?.default).toBe(true)
    expect(props.showConnectionStatus?.default).toBe(true)
  })

  it("the full example uses every prop", () => {
    const defs = [...minimal, ...full]
      .flatMap((m) => m.updateComponents?.components ?? [])
      .filter((d) => d.component === "TopBar")
    expect(defs.length).toBe(2)
    const min = defs[0] as Record<string, unknown>
    expect(Object.keys(min).sort()).toEqual(["component", "id"])
    const bar = defs[1] as Record<string, unknown>
    for (const name of PROP_NAMES) expect(bar, name).toHaveProperty(name)
  })

  it("rejects unknown keys, checks, a bad logo and a negative height", () => {
    const validate = compileComponentSchema(schema)
    const ok = { id: "bar", component: "TopBar" }
    expect(validate(ok)).toBe(true)
    expect(validate({ ...ok, bogus: 1 })).toBe(false)
    expect(validate({ ...ok, "@checks": [] })).toBe(false)
    expect(validate({ ...ok, height: -1 })).toBe(false)
    expect(validate({ ...ok, logo: { href: "/" } })).toBe(false)
    expect(validate({ ...ok, logo: { icon: "noSuchIcon" } })).toBe(false)
    expect(validate({ ...ok, locale: { "@path": "/app/locale" } })).toBe(true)
    // locale is only a binding; a literal language is rejected.
    expect(validate({ ...ok, locale: "en" })).toBe(false)
    expect(validate({ ...ok, timeZone: { "@path": "/shell/timeZone" } })).toBe(true)
    expect(validate({ ...ok, timeZone: "Europe/Prague" })).toBe(false)
  })

  it("binding map lists the prop kinds", () => {
    const bindings = componentHarness().bindingMap.TopBar ?? []
    const kind = (path: string) => bindings.find((b) => b.path === path)?.kind
    expect(kind("title")).toBe("dynamic")
    expect(kind("locale")).toBe("dynamic")
    expect(kind("timeZone")).toBe("dynamic")
    for (const path of ["start", "center", "end"]) expect(kind(path), path).toBe("childList")
    for (const path of ["homeAction", "themeChangeAction", "localeChangeAction"]) {
      expect(kind(path), path).toBe("action")
    }
  })
})

describe("TopBar examples", () => {
  it("renders the minimal example", async () => {
    const view = await renderComponent(minimal)
    const bar = header()
    expect(bar.tagName).toBe("HEADER")
    expect(bar).toHaveClass("sticky", "top-0", "z-50", "border-b")
    expect(bar.style.height).toBe("56px")
    expect(slot("top-bar-logo")).toBeNull()
    expect(slot("top-bar-center")).toBeNull()
    expect(slot("top-bar-sidebar-trigger")).toBeNull()
    expectNoRenderErrors(view)
  })

  it("renders the full example", async () => {
    const view = await renderComponent(full)
    expect(header().style.height).toBe("64px")
    expect(screen.getByRole("button", { name: "TSWebUI" })).toBeInTheDocument()
    expect(slot("top-bar-start")).toHaveTextContent("Orders")
    expect(slot("top-bar-center")).toContainElement(
      screen.getByRole("searchbox", { name: "Search" })
    )
    expect(slot("top-bar-center")).not.toHaveTextContent("Search")
    expect(slot("top-bar-end")).toHaveTextContent("Help")
    // With account the language and theme choices live in the account menu.
    expect(screen.queryByRole("button", { name: "Přepnout motiv" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Jazyk: Česky" })).toBeNull()
    expect(screen.getByRole("button", { name: "Účet: Jana Nováková" })).toHaveTextContent("JN")
    // No sidebar in the example, so no trigger; no client provider, so no connection status.
    expect(slot("top-bar-sidebar-trigger")).toBeNull()
    expect(slot("top-bar-connection")).toBeNull()
    expect(
      document.querySelector<HTMLElement>('[data-slot="app-shell-content"]')?.style.height
    ).toBe("calc(100vh - 64px)")
    expectNoRenderErrors(view)
  })
})

describe("TopBar behaviour (C44 AT)", () => {
  it("AT slots render", async () => {
    const view = await renderBar(
      shellWithBar(
        { start: ["s1"], center: ["c1"], end: ["e1", "e2"], height: 64, title: "App" },
        {
          sidebar: false,
          extra: [
            text("s1", "Start A"),
            text("c1", "Center A"),
            text("e1", "End A"),
            text("e2", "End B"),
          ],
        }
      )
    )
    expect(slot("top-bar-start")).toHaveTextContent("AppStart A")
    expect(slot("top-bar-center")).toHaveTextContent("Center A")
    expect(slot("top-bar-center")).toHaveClass("flex-1", "justify-center")
    expect(slot("top-bar-end")).toHaveTextContent("End AEnd B")
    expect(slot("top-bar-end")).toHaveClass("ml-auto")
    expect(header().style.height).toBe("64px")
    expect(shellState().topBarHeight).toBe(64)
    expectNoRenderErrors(view)
    view.unmount()

    await renderBar(barOnly({ start: ["s1"], bordered: false }, [text("s1", "Only start")]))
    expect(slot("top-bar-center")).toBeNull()
    expect(slot("top-bar-start")).toHaveTextContent("Only start")
    expect(header()).not.toHaveClass("border-b")
    expect(header().style.height).toBe("56px")
  })

  it("AT bound title and logo.imageUrl re-render on updateDataModel", async () => {
    const view = await renderBar(
      barOnly(
        { title: { "@path": "/app/title" }, logo: { imageUrl: { "@path": "/app/logo" } } },
        [],
        {
          app: { title: "First", logo: "data:image/png;base64,AAAA" },
        }
      )
    )
    const logo = () => slot("top-bar-logo") as HTMLElement
    expect(logo()).toHaveTextContent("First")
    expect(logo().querySelector("img")).toHaveAttribute("src", "data:image/png;base64,AAAA")
    expect(logo().querySelector("img")).toHaveAttribute("alt", "")
    await view.push([dataModel("/app", { title: "Second", logo: "data:image/png;base64,BBBB" })])
    expect(logo()).toHaveTextContent("Second")
    expect(logo().querySelector("img")).toHaveAttribute("src", "data:image/png;base64,BBBB")
    expect(logo().tagName).toBe("DIV")
    expectNoRenderErrors(view)
  })

  it("shows the skin's logo instead of the icon, but not instead of an image", async () => {
    const image = () => slot("top-bar-logo")?.querySelector("img")?.getAttribute("src")
    const skinLogo = "data:image/png;base64,BBBB"
    onTestFinished(() => act(() => setSkin(null)))
    const bar = await renderBar(barOnly({ logo: { icon: "home" } }))
    expect(image()).toBeUndefined()
    act(() => setSkin({ id: "brand", name: "Brand", logo: skinLogo }))
    expect(image()).toBe(skinLogo)
    expect(slot("top-bar-logo")?.querySelector("svg")).toBeNull()
    bar.unmount()

    const plain = await renderBar(barOnly())
    expect(image()).toBe(skinLogo)
    plain.unmount()

    await renderBar(barOnly({ logo: { imageUrl: "data:image/png;base64,AAAA" } }))
    expect(image()).toBe("data:image/png;base64,AAAA")
  })

  it("renders a logo icon when no image is set", async () => {
    await renderBar(barOnly({ logo: { icon: "home" } }))
    const logo = slot("top-bar-logo") as HTMLElement
    expect(logo.querySelector("svg")).toHaveAttribute("aria-hidden", "true")
    expect(logo.querySelector("img")).toBeNull()
  })

  it("AT trigger toggles the shell state", async () => {
    const view = await renderBar(shellWithBar())
    const trigger = () => slot("top-bar-sidebar-trigger") as HTMLElement
    expect(trigger()).toHaveAccessibleName("Zavřít menu")
    expect(trigger()).toHaveAttribute("aria-expanded", "true")
    expect(shellState().isOpen).toBe(true)
    await view.user.click(trigger())
    expect(shellState().isOpen).toBe(false)
    expect(trigger()).toHaveAccessibleName("Otevřít menu")
    expect(trigger()).toHaveAttribute("aria-expanded", "false")
    await view.user.click(trigger())
    expect(shellState().isOpen).toBe(true)
    expect(view.dispatched).toHaveLength(0)
    view.unmount()

    // English labels.
    const en = await renderBar(shellWithBar(), { locale: "en" })
    expect(trigger()).toHaveAccessibleName("Close menu")
    en.unmount()

    // No trigger without a sidebar, outside an AppShell, or when switched off.
    const noSidebar = await renderBar(shellWithBar({}, { sidebar: false }))
    expect(slot("top-bar-sidebar-trigger")).toBeNull()
    noSidebar.unmount()
    const outside = await renderBar(barOnly())
    expect(slot("top-bar-sidebar-trigger")).toBeNull()
    outside.unmount()
    await renderBar(shellWithBar({ showSidebarTrigger: false }))
    expect(slot("top-bar-sidebar-trigger")).toBeNull()
  })

  it("AT theme toggle changes the client store and fires only themeChangeAction", async () => {
    const view = await renderBar(
      barOnly(
        {
          showThemeToggle: true,
          showLocaleToggle: true,
          themeChangeAction: THEME_ACTION,
          localeChangeAction: LOCALE_ACTION,
        },
        [],
        { keep: 1 }
      )
    )
    const trigger = screen.getByRole("button", { name: "Přepnout motiv" })
    await view.user.click(trigger)
    const menu = screen.getByRole("menu")
    const items = within(menu).getAllByRole("menuitemradio")
    expect(items.map((i) => i.textContent)).toEqual(["Světlý", "Tmavý", "Podle systému"])
    expect(within(menu).getByRole("menuitemradio", { name: "Světlý" })).toHaveAttribute(
      "aria-checked",
      "true"
    )
    // Selecting the current preference changes nothing and dispatches nothing.
    await view.user.click(within(menu).getByRole("menuitemradio", { name: "Světlý" }))
    expect(view.dispatched).toHaveLength(0)

    await view.user.click(screen.getByRole("button", { name: "Přepnout motiv" }))
    await view.user.click(screen.getByRole("menuitemradio", { name: "Tmavý" }))
    expect(getThemePreference()).toBe("dark")
    expect(document.documentElement.classList.contains("dark")).toBe(true)
    expect(view.dispatched).toEqual([actionMessage("themeChanged", { theme: "dark" }, "root")])
    // Theme is a client store, not the data model.
    expect(view.data("/")).toEqual({ keep: 1 })

    await view.user.click(screen.getByRole("button", { name: "Přepnout motiv" }))
    expect(screen.getByRole("menuitemradio", { name: "Tmavý" })).toHaveAttribute(
      "aria-checked",
      "true"
    )
    await view.user.click(screen.getByRole("menuitemradio", { name: "Podle systému" }))
    expect(getThemePreference()).toBe("system")
    expect(view.dispatched).toHaveLength(2)
    expect(view.dispatched.map((m) => m.action.name)).toEqual(["themeChanged", "themeChanged"])
    expectNoRenderErrors(view)
  })

  it("theme labels in English and no dispatch without themeChangeAction", async () => {
    const view = await renderBar(barOnly({ showThemeToggle: true }), { locale: "en" })
    await view.user.click(screen.getByRole("button", { name: "Toggle theme" }))
    expect(screen.getAllByRole("menuitemradio").map((i) => i.textContent)).toEqual([
      "Light",
      "Dark",
      "System",
    ])
    await view.user.click(screen.getByRole("menuitemradio", { name: "Dark" }))
    expect(getThemePreference()).toBe("dark")
    expect(view.dispatched).toHaveLength(0)
  })

  it("AT locale toggle switches other components and fires localeChangeAction with the new locale", async () => {
    const view = await renderBar(
      surface(
        [
          { id: "root", component: "Column", children: ["bar", "busy"] },
          {
            id: "bar",
            component: "TopBar",
            showThemeToggle: true,
            showLocaleToggle: true,
            themeChangeAction: THEME_ACTION,
            localeChangeAction: LOCALE_ACTION,
          },
          {
            id: "busy",
            component: "Button",
            child: "busyLabel",
            loading: true,
            action: { event: { name: "noop" } },
          },
          text("busyLabel", "Save"),
        ],
        { keep: 1 }
      )
    )
    expect(screen.getByText("Načítání…")).toBeInTheDocument()
    const trigger = screen.getByRole("button", { name: "Jazyk: Česky" })
    expect(trigger.querySelector('[data-flag="cs"]')).not.toBeNull()
    await view.user.click(trigger)
    const menu = screen.getByRole("menu")
    expect(
      within(menu)
        .getAllByRole("menuitemradio")
        .map((i) => i.textContent)
    ).toEqual(["Česky", "English"])
    expect(within(menu).getByRole("menuitemradio", { name: "Česky" })).toHaveAttribute(
      "aria-checked",
      "true"
    )
    await view.user.click(within(menu).getByRole("menuitemradio", { name: "English" }))

    expect(getLanguage()).toBe("en")
    expect(document.documentElement.lang).toBe("en-GB")
    expect(screen.getByText("Loading…")).toBeInTheDocument()
    expect(screen.queryByText("Načítání…")).toBeNull()
    const next = screen.getByRole("button", { name: "Language: English" })
    expect(next.querySelector('[data-flag="en"]')).not.toBeNull()
    expect(screen.getByRole("button", { name: "Toggle theme" })).toBeInTheDocument()
    expect(view.dispatched).toEqual([actionMessage("localeChanged", { locale: "en-GB" })])
    expect(view.data("/")).toEqual({ keep: 1 })

    // Selecting the current language dispatches nothing.
    await view.user.click(next)
    await view.user.click(screen.getByRole("menuitemradio", { name: "English" }))
    expect(view.dispatched).toHaveLength(1)

    // Back to Czech.
    await view.user.click(screen.getByRole("button", { name: "Language: English" }))
    await view.user.click(screen.getByRole("menuitemradio", { name: "Česky" }))
    expect(getLanguage()).toBe("cs")
    expect(view.dispatched.at(-1)).toEqual(actionMessage("localeChanged", { locale: "cs-CZ" }))
    expect(view.dispatched.map((m) => m.action.name)).not.toContain("themeChanged")
    expectNoRenderErrors(view)
  })

  /** A Column with a TopBar bound to /app/locale and a loading Button (library strings). */
  const boundLocaleSurface = (locale: unknown, extraBar: Record<string, unknown> = {}) =>
    surface(
      [
        { id: "root", component: "Column", children: ["bar", "busy"] },
        {
          id: "bar",
          component: "TopBar",
          showLocaleToggle: true,
          locale: { "@path": "/app/locale" },
          localeChangeAction: LOCALE_ACTION,
          ...extraBar,
        },
        {
          id: "busy",
          component: "Button",
          child: "busyLabel",
          loading: true,
          action: { event: { name: "noop" } },
        },
        text("busyLabel", "Save"),
      ],
      { app: { locale } }
    )

  it("AT server write to the bound locale switches the language without localeChangeAction", async () => {
    const view = await renderBar(boundLocaleSurface("cs"))
    expect(getLanguage()).toBe("cs")
    expect(screen.getByText("Načítání…")).toBeInTheDocument()

    await view.push([dataModel("/app/locale", "en")])
    expect(getLanguage()).toBe("en")
    expect(document.documentElement.lang).toBe("en-GB")
    expect(screen.getByText("Loading…")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Language: English" })).toBeInTheDocument()
    expect(view.dispatched).toEqual([])

    await view.push([dataModel("/app/locale", "cs")])
    expect(getLanguage()).toBe("cs")
    expect(screen.getByText("Načítání…")).toBeInTheDocument()
    expect(view.dispatched).toEqual([])
    expectNoRenderErrors(view)
  })

  it("bound locale on mount wins over the client language", async () => {
    const view = await renderBar(boundLocaleSurface("en"), { locale: "cs" })
    expect(getLanguage()).toBe("en")
    expect(screen.getByText("Loading…")).toBeInTheDocument()
    expect(view.dispatched).toEqual([])
    expectNoRenderErrors(view)
  })

  it("bound locale works without the toggle", async () => {
    const view = await renderBar(boundLocaleSurface("cs", { showLocaleToggle: false }))
    expect(slot("top-bar-locale-toggle")).toBeNull()
    await view.push([dataModel("/app/locale", "en")])
    expect(getLanguage()).toBe("en")
    expect(view.dispatched).toEqual([])
    expectNoRenderErrors(view)
  })

  it("AT toggle writes the bound locale and fires localeChangeAction", async () => {
    const view = await renderBar(
      boundLocaleSurface("cs", {
        localeChangeAction: {
          event: {
            name: "localeChanged",
            context: {
              locale: { "@call": "getLocale" },
              lang: { "@path": "/app/locale" },
            },
          },
        },
      })
    )
    await view.user.click(screen.getByRole("button", { name: "Jazyk: Česky" }))
    await view.user.click(screen.getByRole("menuitemradio", { name: "English" }))
    expect(getLanguage()).toBe("en")
    expect(view.data("/app/locale")).toBe("en")
    // The binding is written before the dispatch, so the context sees the new language.
    expect(view.dispatched).toEqual([
      actionMessage("localeChanged", { locale: "en-GB", lang: "en" }),
    ])
    expect(screen.getByText("Loading…")).toBeInTheDocument()

    // Selecting the current language writes and dispatches nothing.
    await view.user.click(screen.getByRole("button", { name: "Language: English" }))
    await view.user.click(screen.getByRole("menuitemradio", { name: "English" }))
    expect(view.dispatched).toHaveLength(1)
    expectNoRenderErrors(view)
  })

  it("invalid bound locale changes nothing", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined)
    onTestFinished(() => {
      warn.mockRestore()
    })
    const view = await renderBar(boundLocaleSurface("cs"))
    for (const value of ["de", "en-GB", "EN", 42, null, ""]) {
      await view.push([dataModel("/app/locale", value)])
      expect(getLanguage(), String(value)).toBe("cs")
      // Writing null deletes the value.
      expect(view.data("/app/locale")).toBe(value ?? undefined)
      expect(screen.getByText("Načítání…")).toBeInTheDocument()
    }
    expect(view.dispatched).toEqual([])
    const localeWarnings = warn.mock.calls.filter((c) =>
      String(c[0]).includes('is not "cs" or "en"')
    )
    expect(localeWarnings).toHaveLength(1)

    // A valid value still applies afterwards.
    await view.push([dataModel("/app/locale", "en")])
    expect(getLanguage()).toBe("en")
    expect(view.dispatched).toEqual([])
    expectNoRenderErrors(view)
  })

  it("TZ8 server writes to the bound timeZone set the client zone; invalid ones are ignored", async () => {
    const zoneBefore = getTimeZone()
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined)
    onTestFinished(() => {
      warn.mockRestore()
      setTimeZone(zoneBefore)
    })
    const view = await renderBar(
      surface(
        [
          { id: "root", component: "Column", children: ["bar"] },
          { id: "bar", component: "TopBar", timeZone: { "@path": "/shell/timeZone" } },
        ],
        { shell: { timeZone: "America/New_York" } }
      )
    )
    expect(getTimeZone()).toBe("America/New_York")
    await view.push([dataModel("/shell/timeZone", "Asia/Tokyo")])
    expect(getTimeZone()).toBe("Asia/Tokyo")
    for (const value of ["Mars/Base", 42, null, ""]) {
      await view.push([dataModel("/shell/timeZone", value)])
      expect(getTimeZone(), String(value)).toBe("Asia/Tokyo")
    }
    const zoneWarnings = warn.mock.calls.filter((c) =>
      String(c[0]).includes("is not an IANA time zone")
    )
    expect(zoneWarnings).toHaveLength(1)
    await view.push([dataModel("/shell/timeZone", "UTC")])
    expect(getTimeZone()).toBe("UTC")
    expect(view.dispatched).toEqual([])
    expectNoRenderErrors(view)
  })

  it("two locale toggles render unique flag clipPath ids", async () => {
    await renderBar(
      surface([
        { id: "root", component: "Column", children: ["a", "b"] },
        { id: "a", component: "TopBar", showLocaleToggle: true },
        { id: "b", component: "TopBar", showLocaleToggle: true },
      ]),
      { locale: "en" }
    )
    const ids = [...document.querySelectorAll("clipPath")].map((c) => c.id)
    expect(ids).toHaveLength(4)
    expect(new Set(ids).size).toBe(4)
    for (const id of ids) expect(id).toMatch(/^[a-zA-Z0-9_-]+$/)
  })

  const LABELS: Record<Language, Record<ConnectionState, string>> = {
    cs: {
      connecting: "Připojování",
      online: "Připojeno",
      reconnecting: "Obnovování spojení",
      offline: "Odpojeno",
    },
    en: {
      connecting: "Connecting",
      online: "Online",
      reconnecting: "Reconnecting",
      offline: "Offline",
    },
  }

  it.each(["cs", "en"] as const)("AT connection states (%s)", async (locale) => {
    const connection = new ConnectionStatus("connecting")
    const view = await renderBar(barOnly(), { locale, connection })
    for (const state of CONNECTION_STATES) {
      act(() => {
        connection.set(state)
      })
      const status = screen.getByRole("status")
      expect(status).toHaveAttribute("data-slot", "top-bar-connection")
      expect(status).toHaveAttribute("data-state", state)
      expect(status).toHaveTextContent(LABELS[locale][state])
      const dot = status.querySelector('[aria-hidden="true"]')
      // Quiet while connecting or online (screen-reader text only), a pill otherwise.
      if (state === "online" || state === "connecting") {
        expect(status).toHaveClass("sr-only")
        expect(dot).toBeNull()
      } else {
        expect(status).not.toHaveClass("sr-only")
        expect(dot).not.toBeNull()
      }
    }
    expect(slot("top-bar-end")?.contains(screen.getByRole("status"))).toBe(true)
    expectNoRenderErrors(view)
  })

  it("connection status uses token colours and can be hidden", async () => {
    const connection = new ConnectionStatus("online")
    const view = await renderBar(barOnly(), { connection })
    const dot = () => slot("top-bar-connection")?.querySelector('[aria-hidden="true"]')
    expect(dot()).toBeNull()
    expect(slot("top-bar-connection")).toHaveClass("sr-only")
    act(() => {
      connection.set("offline")
    })
    expect(dot()).toHaveClass("bg-destructive")
    act(() => {
      connection.set("reconnecting")
    })
    expect(dot()).toHaveClass("bg-warning", "motion-reduce:animate-none")
    view.unmount()

    const hidden = await renderBar(barOnly({ showConnectionStatus: false }), {
      connection: new ConnectionStatus("online"),
    })
    expect(slot("top-bar-connection")).toBeNull()
    hidden.unmount()

    // Without an A2UIClientProvider there is no connection to show.
    await renderBar(barOnly())
    expect(slot("top-bar-connection")).toBeNull()
  })

  it("AT homeAction makes the logo a button that dispatches it", async () => {
    const view = await renderBar(
      surface([
        { id: "root", component: "Column", children: ["bar"] },
        {
          id: "bar",
          component: "TopBar",
          title: "Acme",
          logo: { icon: "home" },
          homeAction: { event: { name: "goHome", context: { page: "home" } } },
        },
      ])
    )
    const home = screen.getByRole("button", { name: "Acme" })
    expect(home).toHaveAttribute("type", "button")
    expect(home).toHaveAttribute("data-slot", "top-bar-logo")
    await view.user.click(home)
    expect(view.dispatched).toEqual([actionMessage("goHome", { page: "home" })])
    home.focus()
    await view.user.keyboard("{Enter}")
    expect(view.dispatched).toHaveLength(2)
    await view.user.keyboard(" ")
    expect(view.dispatched).toHaveLength(3)
    expectNoRenderErrors(view)
    view.unmount()

    await renderBar(barOnly({ title: "Acme" }))
    expect(screen.queryByRole("button", { name: "Acme" })).toBeNull()
    expect(slot("top-bar-logo")?.tagName).toBe("DIV")
  })

  it("warns once when a home button has no title", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined)
    onTestFinished(() => {
      warn.mockRestore()
    })
    await renderBar(barOnly({ logo: { icon: "home" }, homeAction: { event: { name: "goHome" } } }))
    expect(slot("top-bar-logo")?.tagName).toBe("BUTTON")
    expect(warn.mock.calls.filter((c) => String(c[0]).includes("homeAction"))).toHaveLength(1)
  })
})

// --- Account menu, collapsing center, narrowHidden -------------------------------

/** Stubs window.matchMedia so `(min-width: 768px)` matches only when `wide`. */
function stubWindowWidth(wide: boolean): void {
  const previous = Object.getOwnPropertyDescriptor(window, "matchMedia")
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: query.includes("min-width: 768px") ? wide : false,
      media: query,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    }),
  })
  onTestFinished(() => {
    if (previous === undefined) Reflect.deleteProperty(window, "matchMedia")
    else Object.defineProperty(window, "matchMedia", previous)
  })
}

const ACCOUNT = {
  name: { "@path": "/user/name" },
  login: { "@path": "/user/login" },
  detail: { "@path": "/user/roles" },
  items: [
    {
      id: "tokens",
      label: "Tokeny API",
      icon: "link",
      action: { event: { name: "tokensOpen" } },
    },
    {
      id: "zone",
      label: { "@path": "/labels/zone" },
      icon: "schedule",
      action: { event: { name: "zoneOpen", context: { from: "menu" } } },
    },
  ],
  company: {
    label: "Firma",
    options: { "@path": "/companies" },
    value: { "@path": "/company" },
    changeAction: {
      event: { name: "companyChanged", context: { company: { "@path": "/company" } } },
    },
  },
  signOut: { id: "out", label: "Odhlásit", action: { event: { name: "signOut" } } },
}

const ACCOUNT_DATA = {
  user: { name: "Jana Nováková", login: "jana", roles: "Administrátor, Prodej" },
  labels: { zone: "Časové pásmo" },
  companies: [
    { value: "1", label: "Acme" },
    { value: "2", label: "Beta" },
  ],
  company: "1",
}

const accountBar = (extra: Record<string, unknown> = {}) =>
  barOnly(
    {
      showThemeToggle: true,
      showLocaleToggle: true,
      themeChangeAction: THEME_ACTION,
      localeChangeAction: LOCALE_ACTION,
      account: ACCOUNT,
      ...extra,
    },
    [],
    ACCOUNT_DATA
  )

describe("TopBar account menu", () => {
  it("the avatar shows initials and the menu holds header, items, language, theme and sign-out in order", async () => {
    stubWindowWidth(true)
    const view = await renderBar(accountBar())
    expect(slot("top-bar-locale-toggle")).toBeNull()
    expect(slot("top-bar-theme-toggle")).toBeNull()
    const trigger = screen.getByRole("button", { name: "Účet: Jana Nováková" })
    expect(trigger).toHaveAttribute("data-slot", "top-bar-account")
    expect(trigger).toHaveAttribute("aria-haspopup", "menu")
    expect(trigger).toHaveTextContent("JN")
    // The avatar is last in the end slot.
    expect(slot("top-bar-end")?.lastElementChild).toBe(trigger)
    await view.user.click(trigger)
    const menu = screen.getByRole("menu")
    expect(menu).toHaveAttribute("data-slot", "top-bar-account-menu")
    const head = menu.querySelector('[data-slot="top-bar-account-header"]')
    expect(head).toHaveTextContent("Jana Nováková")
    expect(head).toHaveTextContent("jana")
    expect(head).toHaveTextContent("Administrátor, Prodej")
    const entries = [...menu.querySelectorAll('[role="menuitem"], [role="menuitemradio"]')].map(
      (el) => el.textContent
    )
    expect(entries).toEqual([
      "Tokeny API",
      "Časové pásmo",
      "Česky",
      "English",
      "Světlý",
      "Tmavý",
      "Podle systému",
      "Odhlásit",
    ])
    expect(menu.querySelector('[data-slot="top-bar-account-locale"]')).toHaveTextContent("Jazyk")
    expect(menu.querySelector('[data-slot="top-bar-account-theme"]')).toHaveTextContent("Motiv")
    // The company group shows only on a narrow window.
    expect(menu.querySelector('[data-slot="top-bar-account-company"]')).toBeNull()
    expect(menu.querySelector('[data-item-id="out"]')).toHaveTextContent("Odhlásit")
    expectNoRenderErrors(view)
  })

  it("choosing an item dispatches its action; sign-out too", async () => {
    const view = await renderBar(accountBar())
    await view.user.click(screen.getByRole("button", { name: "Účet: Jana Nováková" }))
    await view.user.click(screen.getByRole("menuitem", { name: "Časové pásmo" }))
    expect(screen.queryByRole("menu")).toBeNull()
    expect(view.dispatched).toEqual([actionMessage("zoneOpen", { from: "menu" }, "root")])
    // The window the item opens keeps the focus: the closing menu does not return it to the avatar.
    expect(screen.getByRole("button", { name: "Účet: Jana Nováková" })).not.toHaveFocus()
    await view.user.click(screen.getByRole("button", { name: "Účet: Jana Nováková" }))
    await view.user.click(screen.getByRole("menuitem", { name: "Odhlásit" }))
    expect(view.dispatched.at(-1)).toEqual(actionMessage("signOut", {}, "root"))
  })

  it("language and theme in the menu run the same paths as the toggles", async () => {
    const view = await renderBar(accountBar({ locale: { "@path": "/app/locale" } }), {
      locale: "cs",
    })
    await view.user.click(screen.getByRole("button", { name: "Účet: Jana Nováková" }))
    await view.user.click(screen.getByRole("menuitemradio", { name: "English" }))
    expect(getLanguage()).toBe("en")
    expect(view.data("/app/locale")).toBe("en")
    expect(view.dispatched).toEqual([actionMessage("localeChanged", { locale: "en-GB" }, "root")])
    await view.user.click(screen.getByRole("button", { name: "Account: Jana Nováková" }))
    expect(screen.getByRole("menuitemradio", { name: "English" })).toHaveAttribute(
      "aria-checked",
      "true"
    )
    await view.user.click(screen.getByRole("menuitemradio", { name: "Dark" }))
    expect(getThemePreference()).toBe("dark")
    expect(view.dispatched.at(-1)).toEqual(actionMessage("themeChanged", { theme: "dark" }, "root"))
  })

  it("on a narrow window the menu offers the company; a choice writes it, then fires changeAction", async () => {
    stubWindowWidth(false)
    const view = await renderBar(accountBar())
    await view.user.click(screen.getByRole("button", { name: "Účet: Jana Nováková" }))
    const group = screen.getByRole("menu").querySelector('[data-slot="top-bar-account-company"]')
    expect(group).toHaveTextContent("Firma")
    expect(screen.getByRole("menuitemradio", { name: "Acme" })).toHaveAttribute(
      "aria-checked",
      "true"
    )
    await view.user.click(screen.getByRole("menuitemradio", { name: "Beta" }))
    expect(view.data("/company")).toBe("2")
    expect(view.dispatched).toEqual([
      actionMessage("companyChanged", { company: "2", value: "2" }, "root"),
    ])
  })

  it("without account the standalone toggles stay and no avatar shows", async () => {
    await renderBar(barOnly({ showThemeToggle: true, showLocaleToggle: true }))
    expect(slot("top-bar-account")).toBeNull()
    expect(slot("top-bar-locale-toggle")).not.toBeNull()
    expect(slot("top-bar-theme-toggle")).not.toBeNull()
  })

  it("an account without a name shows a person icon and a plain label", async () => {
    await renderBar(barOnly({ account: { name: "" } }))
    expect(screen.getByRole("button", { name: "Účet" })).not.toHaveTextContent(/\S/)
  })

  it("narrowHidden wraps the listed children so they hide below 768 px", async () => {
    await renderBar(
      barOnly({ end: ["pick", "other"], narrowHidden: ["pick"] }, [
        text("pick", "Company picker"),
        text("other", "Other"),
      ])
    )
    const wrapped = screen
      .getByText("Company picker")
      .closest('[data-slot="top-bar-narrow-hidden"]')
    expect(wrapped).toHaveClass("hidden", "md:contents")
    expect(screen.getByText("Other").closest('[data-slot="top-bar-narrow-hidden"]')).toBeNull()
  })
})

describe("TopBar centerCollapse", () => {
  const searchBar = (centerCollapse: boolean) =>
    barOnly(
      { center: ["q"], centerCollapse, end: ["e1"] },
      [
        {
          id: "q",
          component: "TextField",
          label: "Hledat",
          hideLabel: true,
          shortcut: "mod+k",
          value: { "@path": "/q" },
        },
        text("e1", "End"),
      ],
      { q: "" }
    )

  it("on a wide window the center shows and there is no search icon", async () => {
    stubWindowWidth(true)
    await renderBar(searchBar(true))
    expect(slot("top-bar-center")).not.toHaveClass("hidden")
    expect(slot("top-bar-search-toggle")).toBeNull()
  })

  it("on a narrow window the icon opens the center over the bar; Escape closes it", async () => {
    stubWindowWidth(false)
    const view = await renderBar(searchBar(true))
    expect(slot("top-bar-center")).toHaveClass("hidden")
    const toggle = screen.getByRole("button", { name: "Hledat" })
    expect(toggle).toHaveAttribute("data-slot", "top-bar-search-toggle")
    expect(toggle).toHaveAttribute("aria-expanded", "false")
    await view.user.click(toggle)
    const overlay = slot("top-bar-search-overlay")
    expect(overlay).not.toBeNull()
    expect(overlay).not.toHaveClass("hidden")
    expect(toggle).toHaveAttribute("aria-expanded", "true")
    const field = screen.getByRole("textbox", { name: "Hledat" })
    expect(field).toHaveFocus()
    expect(
      within(overlay as HTMLElement).getByRole("button", { name: "Zavřít hledání" })
    ).toBeInTheDocument()
    await view.user.keyboard("{Escape}")
    expect(slot("top-bar-search-overlay")).toBeNull()
    expect(slot("top-bar-center")).toHaveClass("hidden")
    await waitFor(() => expect(toggle).toHaveFocus())
  })

  it("the field's shortcut reveals the collapsed center and focuses the field", async () => {
    stubWindowWidth(false)
    const view = await renderBar(searchBar(true))
    await view.user.keyboard("{Control>}k{/Control}")
    expect(slot("top-bar-search-overlay")).not.toBeNull()
    await waitFor(() => expect(screen.getByRole("textbox", { name: "Hledat" })).toHaveFocus())
    await view.user.click(screen.getByRole("button", { name: "Zavřít hledání" }))
    expect(slot("top-bar-search-overlay")).toBeNull()
  })

  it("without centerCollapse a narrow window keeps the center", async () => {
    stubWindowWidth(false)
    await renderBar(searchBar(false))
    expect(slot("top-bar-center")).not.toHaveClass("hidden")
    expect(slot("top-bar-search-toggle")).toBeNull()
  })
})

describe("TopBar accessibility", () => {
  it("has one banner landmark and a logical tab order", async () => {
    const view = await renderBar(
      shellWithBar(
        {
          title: "Acme",
          homeAction: { event: { name: "goHome" } },
          start: ["startBtn"],
          showThemeToggle: true,
          showLocaleToggle: true,
        },
        {
          extra: [
            {
              id: "startBtn",
              component: "Button",
              child: "startLabel",
              action: { event: { name: "s" } },
            },
            text("startLabel", "Start action"),
          ],
        }
      )
    )
    expect(screen.getAllByRole("banner")).toHaveLength(1)
    expect(screen.getByRole("banner")).toBe(header())
    const order = [
      screen.getByRole("button", { name: "Zavřít menu" }),
      screen.getByRole("button", { name: "Acme" }),
      screen.getByRole("button", { name: "Start action" }),
      screen.getByRole("button", { name: "Jazyk: Česky" }),
      screen.getByRole("button", { name: "Přepnout motiv" }),
    ]
    for (const el of order) {
      await view.user.tab()
      expect(el).toHaveFocus()
    }
  })

  it("theme dropdown works with the keyboard and returns focus", async () => {
    const view = await renderBar(
      barOnly({ showThemeToggle: true, themeChangeAction: THEME_ACTION })
    )
    const trigger = screen.getByRole("button", { name: "Přepnout motiv" })
    expect(trigger).toHaveAttribute("aria-haspopup", "menu")
    expect(trigger).toHaveAttribute("aria-expanded", "false")
    trigger.focus()
    await view.user.keyboard("{Enter}")
    expect(screen.getByRole("menu")).toBeInTheDocument()
    expect(trigger).toHaveAttribute("aria-expanded", "true")
    await view.user.keyboard("{Escape}")
    expect(screen.queryByRole("menu")).toBeNull()
    expect(trigger).toHaveFocus()

    await view.user.keyboard("{ArrowDown}")
    expect(screen.getByRole("menu")).toBeInTheDocument()
    expect(screen.getByRole("menuitemradio", { name: "Světlý" })).toHaveFocus()
    await view.user.keyboard("{ArrowDown}")
    expect(screen.getByRole("menuitemradio", { name: "Tmavý" })).toHaveFocus()
    await view.user.keyboard("{Enter}")
    expect(screen.queryByRole("menu")).toBeNull()
    expect(getThemePreference()).toBe("dark")
    expect(view.dispatched).toEqual([actionMessage("themeChanged", { theme: "dark" }, "root")])
    expect(trigger).toHaveFocus()
  })

  it("the full configuration has no axe violations, also with a dropdown open", async () => {
    const view = await renderBar(
      shellWithBar(
        {
          title: "Acme",
          logo: { icon: "home" },
          homeAction: { event: { name: "goHome" } },
          start: ["s1"],
          center: ["c1"],
          end: ["e1"],
          showThemeToggle: true,
          showLocaleToggle: true,
        },
        { extra: [text("s1", "Orders"), text("c1", "Center"), text("e1", "End")] }
      ),
      { connection: new ConnectionStatus("reconnecting") }
    )
    expect(slot("top-bar-connection")).not.toBeNull()
    expect(await axe(view.container)).toHaveNoViolations()
    await view.user.click(screen.getByRole("button", { name: "Jazyk: Česky" }))
    expect(screen.getByRole("menu")).toBeInTheDocument()
    // The menu is portalled to <body> outside any landmark of this test page.
    expect(await axe(document.body, { rules: { region: { enabled: false } } })).toHaveNoViolations()
  })
})
