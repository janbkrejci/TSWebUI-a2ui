/// <reference types="node" />
import { readFileSync } from "node:fs"
import { act, fireEvent, render, screen } from "@testing-library/react"
import { A2UIClient } from "@tswebui/renderer/core/client"
import { LocalSession } from "@tswebui/renderer/core/transport/local"
import {
  A2UIClientProvider,
  createRegistry,
  defineComponent,
  type RendererConfig,
  RendererProvider,
  ShellHost,
  type WidgetProps,
  WindowPortal,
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
import {
  SIDE_PANEL_MAX_PX,
  SIDE_PANEL_MIN_PX,
  schema,
} from "@tswebui/schemas/components/AppShell/schema"
import { componentSchema } from "@tswebui/schemas/schema/common"
import { compileComponentSchema } from "@tswebui/schemas/schema/testing"
import type { ReactNode } from "react"
import { type Static, Type } from "typebox"
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest"
import { axe } from "vitest-axe"
import { createCatalogClientState } from "../../functions/clientState"
import { createCatalogFunctionRegistry } from "../../functions/impl"
import { getLanguage, LOCALE_STORAGE_KEY, setLocale, toLocaleTag } from "../../runtime/locale"
import { OverlayLayer, OverlayProvider, useOverlayEscape } from "../../runtime/overlay"
import { SIDEBAR_STORAGE_KEY } from "../../runtime/storage"
import { examplePath } from "../../testing/examplePath"
import { componentHarness, renderComponent } from "../../testing/renderComponent"
import AppShellDefinition from "./index"
import { APP_SHELL_TRANSITION_MS, useAppShell } from "./shellContext"
import { clampPx, toPx, toWidth } from "./useSidePanelState"

// architecture.md §10.2 mapping: (1) examples and schema below; (2) bound read of sidebarOpen and
// sidebarCollapsed; (3) 2W writes of both from the shell context actions; (4) actions do not
// apply (AppShell has no Action props); (5) checks do not apply (AppShell is not Checkable), the
// schema rejects `checks`; (6) one main landmark, no added tabindex, DOM focus order kept;
// (7) vitest-axe; (8) AppShell renders library strings only as attributes (the side panel's
// landmark, resize handle and close button names, G10), so cs and en render the same text.

type Message = {
  updateComponents?: { components: { component: string; [prop: string]: unknown }[] }
  [key: string]: unknown
}

// JSON files are outside the tsconfig file list, so the examples are read with fs.
const loadExample = (name: string): Message[] =>
  JSON.parse(readFileSync(examplePath("AppShell", name), "utf8")) as Message[]

const minimal = loadExample("minimal")
const full = loadExample("full")

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
const SURFACE = "shell"

const createSurface = (surfaceId: string) => ({
  version: "1.0",
  createSurface: { surfaceId, catalogId: CATALOG_ID },
})
const dataModel = (path: string, value: unknown, surfaceId = SURFACE) => ({
  version: "1.0",
  updateDataModel: { surfaceId, path, value },
})

function surface(
  components: readonly Record<string, unknown>[],
  data?: Record<string, unknown>,
  surfaceId = SURFACE
): unknown[] {
  const messages: unknown[] = [
    createSurface(surfaceId),
    { version: "1.0", updateComponents: { surfaceId, components } },
  ]
  if (data !== undefined) messages.push(dataModel("/", data, surfaceId))
  return messages
}

// --- Test-local stubs -------------------------------------------------------------------------
// TopBar, Sidebar and Window do not exist yet. These stubs live only in this file, so folder
// discovery never picks them up; the underscore names never collide with real components.

const CONTROLS = "_AppShellTestControls"
const WINDOW = "_AppShellTestWindow"
const LAYER = "_AppShellTestLayer"

const ControlsProps = Type.Object({
  component: Type.Literal(CONTROLS),
  height: Type.Optional(Type.Number({ description: "Height reported by set-height." })),
})
type ControlsDef = Static<typeof ControlsProps>
const controlsSchema = componentSchema(ControlsProps)

function Controls({ props }: WidgetProps<ControlsDef>): ReactNode {
  const shell = useAppShell()
  if (shell === null) return <p>no-shell</p>
  const state = {
    isOpen: shell.isOpen,
    isCollapsed: shell.isCollapsed,
    isMobile: shell.isMobile,
    isTransitioning: shell.isTransitioning,
    topBarHeight: shell.topBarHeight,
    hasTopBar: shell.hasTopBar,
    hasSidebar: shell.hasSidebar,
  }
  return (
    <div>
      <button type="button" onClick={shell.toggle}>
        toggle
      </button>
      <button type="button" onClick={shell.open}>
        open
      </button>
      <button type="button" onClick={shell.close}>
        close
      </button>
      <button type="button" onClick={shell.toggleCollapsed}>
        collapse
      </button>
      <button type="button" onClick={() => shell.setTopBarHeight(props.height ?? 64)}>
        set-height
      </button>
      <output data-testid="shell-state">{JSON.stringify(state)}</output>
    </div>
  )
}

const WindowProps = Type.Object({
  component: Type.Literal(WINDOW),
  title: Type.String({ description: "Window text." }),
})
type WindowDef = Static<typeof WindowProps>
const windowSchema = componentSchema(WindowProps)

function StubWindow({ def, props }: WidgetProps<WindowDef>): ReactNode {
  return (
    <WindowPortal>
      <section data-testid={`win-${def.id}`}>{props.title}</section>
    </WindowPortal>
  )
}

const LayerProps = Type.Object({ component: Type.Literal(LAYER) })
type LayerDef = Static<typeof LayerProps>
const layerSchema = componentSchema(LayerProps)

/** Called by the stub layer's Escape entry. */
const layerEscape = vi.fn()

function EscapeProbe(): ReactNode {
  useOverlayEscape(layerEscape)
  return <span>layer</span>
}

/** A modal layer with an Escape entry nested one level deeper than the side panel's. */
function StubLayer(_: WidgetProps<LayerDef>): ReactNode {
  return (
    <OverlayLayer kind="modal">
      <EscapeProbe />
    </OverlayLayer>
  )
}

const ControlsDefinition = defineComponent({
  name: CONTROLS,
  impl: Controls,
})
const WindowDefinition = defineComponent({ name: WINDOW, impl: StubWindow })
const LayerDefinition = defineComponent({ name: LAYER, impl: StubLayer })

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
    { name: CONTROLS, schema: controlsSchema },
    { name: WINDOW, schema: windowSchema },
    { name: LAYER, schema: layerSchema },
  ]
  stubHarness = {
    registry: createRegistry([
      ...h.components,
      ControlsDefinition,
      WindowDefinition,
      LayerDefinition,
    ]),
    catalog: buildCatalog(schemas),
    bindingMap: buildBindingMap(schemas),
    validator: createCatalogValidator(schemas),
  }
  return stubHarness
}

function rendererConfig(): RendererConfig {
  const { registry, bindingMap } = getStubHarness()
  return {
    registry,
    bindingMap,
    functions: createCatalogFunctionRegistry(),
    clientState: createCatalogClientState(),
  }
}

/** Like `renderComponent`, with the stubs registered. */
async function renderWithStubs(messages: readonly unknown[]): Promise<RenderA2UIResult> {
  const { registry, catalog, bindingMap } = getStubHarness()
  const previous = getLanguage()
  setLocale("cs")
  onTestFinished(() => {
    setLocale(previous)
    localStorage.removeItem(LOCALE_STORAGE_KEY)
  })
  const config = rendererConfig()
  const wrapper = ({ children }: { children?: ReactNode }) => (
    <RendererProvider config={config}>
      <OverlayProvider>{children}</OverlayProvider>
    </RendererProvider>
  )
  return renderA2UI(messages, {
    registry,
    catalog,
    bindingMap,
    functions: config.functions,
    locale: toLocaleTag("cs"),
    wrapper,
  })
}

const clients: A2UIClient[] = []

/** Mounts the messages under ShellHost (shell mode once an AppShell surface has its root). */
async function mountShellHost(
  initial: readonly unknown[],
  host: { readonly embedded?: boolean; readonly heading?: ReactNode } = {}
) {
  const { catalog, validator } = getStubHarness()
  const session = new LocalSession({ initial })
  const client = new A2UIClient({
    session,
    validator,
    catalogs: [{ catalogId: catalog.catalogId }],
  })
  clients.push(client)
  const view = render(
    <A2UIClientProvider client={client} session={session}>
      <RendererProvider config={rendererConfig()}>
        <OverlayProvider>
          <ShellHost {...host} />
        </OverlayProvider>
      </RendererProvider>
    </A2UIClientProvider>
  )
  await act(async () => {
    await client.init()
  })
  return { client, view }
}

// --- Viewport and storage ---------------------------------------------------------------------

let originalWidth = 0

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

function setWidthSilently(px: number): void {
  Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: px })
}

function setWidth(px: number): void {
  setWidthSilently(px)
  act(() => {
    window.dispatchEvent(new Event("resize"))
  })
}

// --- Helpers ----------------------------------------------------------------------------------

const shellEl = (): HTMLElement => {
  const el = document.querySelector<HTMLElement>('[data-slot="app-shell"]')
  if (el === null) throw new Error("no app shell")
  return el
}
const inset = (): HTMLElement => {
  const el = document.querySelector<HTMLElement>('[data-slot="app-shell-inset"]')
  if (el === null) throw new Error("no inset")
  return el
}
const region = (): HTMLElement => {
  const el = document.querySelector<HTMLElement>('[data-slot="app-shell-content"]')
  if (el === null) throw new Error("no content region")
  return el
}
type ShellState = {
  isOpen: boolean
  isCollapsed: boolean
  isMobile: boolean
  isTransitioning: boolean
  topBarHeight: number
  hasTopBar: boolean
  hasSidebar: boolean
}
const state = (): ShellState =>
  JSON.parse(screen.getByTestId("shell-state").textContent ?? "{}") as ShellState

/** An AppShell with a sidebar (Text), stub controls as content and optional extra props. */
function shellDef(
  props: Record<string, unknown> = {},
  data?: Record<string, unknown>,
  extra: readonly Record<string, unknown>[] = []
): unknown[] {
  return surface(
    [
      { id: "root", component: "AppShell", content: "ctl", sidebar: "nav", ...props },
      { id: "ctl", component: CONTROLS },
      { id: "nav", component: "Text", text: "Navigation" },
      ...extra,
    ],
    data
  )
}

const sideAside = (): HTMLElement => {
  const el = document.querySelector<HTMLElement>('[data-slot="app-shell-side-panel"]')
  if (el === null) throw new Error("no side panel")
  return el
}

const panelWidth = (): string => sideAside().style.getPropertyValue("--app-shell-side-panel-width")

const stored = (): string | null => localStorage.getItem(SIDEBAR_STORAGE_KEY)

type PropJson = { description?: string; default?: unknown }
type SchemaJson = { required?: string[]; properties?: Record<string, PropJson> }

/** Finds the object part of the component schema that declares `content`. */
function propsPart(node: unknown): SchemaJson {
  const queue: unknown[] = [node]
  while (queue.length > 0) {
    const current = queue.shift()
    if (current === null || typeof current !== "object") continue
    const obj = current as SchemaJson & { allOf?: unknown[] }
    if (obj.properties?.content !== undefined && obj.properties?.sidebarOpen !== undefined) {
      return obj
    }
    if (Array.isArray(obj.allOf)) queue.push(...obj.allOf)
  }
  throw new Error("AppShell props not found in schema")
}

const PROP_NAMES = [
  "content",
  "topBar",
  "sidebar",
  "windows",
  "sidebarOpen",
  "sidebarCollapsed",
  "mobileBreakpoint",
  "sidebarWidth",
  "collapsedWidth",
  "sidePanel",
  "sidePanelOpen",
  "sidePanelWidth",
]

// --- Tests ------------------------------------------------------------------------------------

describe("AppShell definition and schema", () => {
  it("is a valid definition named after its folder", () => {
    expect(AppShellDefinition.name).toBe("AppShell")
    expect(typeof AppShellDefinition.impl).toBe("function")
  })

  it("matches the C43 props table", () => {
    const part = propsPart(JSON.parse(JSON.stringify(schema)))
    const props = part.properties ?? {}
    expect([...(part.required ?? [])].filter((n) => n !== "component")).toEqual(["content"])
    for (const name of PROP_NAMES) expect(props[name]?.description, name).toMatch(/\S/)
    expect(props.mobileBreakpoint?.default).toBe(768)
    expect(props.sidebarWidth?.default).toBe("16rem")
    expect(props.collapsedWidth?.default).toBe("4rem")
    expect(props.sidebarCollapsed?.default).toBe(false)
    expect(props.sidebarOpen).not.toHaveProperty("default")
    expect(props.sidePanelWidth?.default).toBe("24rem")
    expect(props.sidePanelOpen).not.toHaveProperty("default")
  })

  it("the full example uses every prop", () => {
    const defs = [...minimal, ...full]
      .flatMap((m) => m.updateComponents?.components ?? [])
      .filter((d) => d.component === "AppShell")
    expect(defs.length).toBe(2)
    const root = defs[1] as Record<string, unknown>
    for (const name of PROP_NAMES) expect(root, name).toHaveProperty(name)
    const min = defs[0] as Record<string, unknown>
    expect(Object.keys(min).sort()).toEqual(["component", "content", "id"])
  })

  it("rejects a missing content, unknown keys and checks", () => {
    const validate = compileComponentSchema(schema)
    const ok = { id: "root", component: "AppShell", content: "c" }
    expect(validate(ok)).toBe(true)
    expect(validate({ id: "root", component: "AppShell" })).toBe(false)
    expect(validate({ ...ok, bogus: 1 })).toBe(false)
    expect(validate({ ...ok, "@checks": [] })).toBe(false)
    expect(validate({ ...ok, mobileBreakpoint: -1 })).toBe(false)
  })

  it("binding map lists the prop kinds", () => {
    const bindings = componentHarness().bindingMap.AppShell ?? []
    const kind = (path: string) => bindings.find((b) => b.path === path)?.kind
    for (const path of ["content", "topBar", "sidebar", "sidePanel"]) {
      expect(kind(path), path).toBe("childId")
    }
    expect(kind("windows")).toBe("childList")
    expect(kind("sidebarOpen")).toBe("dynamic")
    expect(kind("sidebarCollapsed")).toBe("dynamic")
    expect(kind("sidePanelOpen")).toBe("dynamic")
    expect(kind("sidePanelWidth")).toBe("dynamic")
    for (const path of ["mobileBreakpoint", "sidebarWidth", "collapsedWidth"]) {
      expect(["literal", undefined], path).toContain(kind(path))
    }
  })
})

describe("AppShell examples", () => {
  it("renders the minimal example", async () => {
    const view = await renderComponent(minimal)
    expect(view.container).toHaveTextContent("Main content")
    expect(screen.getAllByRole("main")).toHaveLength(1)
    expect(shellEl().getAttribute("data-state")).toBe("open")
    expect(document.querySelector('[data-slot="app-shell-top-bar"]')).toBeNull()
    expect(document.querySelector('[data-slot="app-shell-sidebar"]')).toBeNull()
    expect(inset().style.marginLeft).toBe("0px")
    expectNoRenderErrors(view)
  })

  it("renders the full example with top bar, sidebar, content and windows", async () => {
    const view = await renderComponent(full)
    expect(screen.getByRole("banner")).toHaveTextContent("TSWebUI")
    const nav = screen.getByRole("navigation")
    for (const item of ["Dashboard", "Orders", "Customers"]) expect(nav).toHaveTextContent(item)
    expect(await screen.findByRole("dialog", { name: "Release notes" })).toBeInTheDocument()
    expect(screen.getByRole("main")).toHaveTextContent("Dashboard")
    expect(shellEl().getAttribute("data-state")).toBe("open")
    expect(inset().style.marginLeft).toBe("16rem")
    expect(region().style.height).toBe("calc(100vh - 56px)")
    const panel = screen.getByRole("complementary", { name: "Boční panel" })
    expect(panel).toHaveTextContent("Agent")
    expect(panel).toHaveTextContent("How can I help?")
    expect(screen.getByRole("main")).not.toContainElement(panel)
    expect(shellEl().getAttribute("data-side-panel")).toBe("open")
    expectNoRenderErrors(view)
  })
})

describe("AppShell behaviour (C43 AT)", () => {
  it("AT desktop and mobile initial state from the mocked width", async () => {
    const desktop = await renderWithStubs(shellDef())
    expect(shellEl().getAttribute("data-state")).toBe("open")
    expect(shellEl().getAttribute("data-mobile")).toBe("false")
    expect(inset().style.marginLeft).toBe("16rem")
    expect(state()).toMatchObject({ isOpen: true, isMobile: false, hasSidebar: true })
    desktop.unmount()

    setWidthSilently(500)
    const mobile = await renderWithStubs(shellDef())
    expect(shellEl().getAttribute("data-state")).toBe("closed")
    expect(shellEl().getAttribute("data-mobile")).toBe("true")
    expect(inset().style.marginLeft).toBe("0px")
    expect(state()).toMatchObject({ isOpen: false, isMobile: true })
    mobile.unmount()

    setWidthSilently(1024)
    const view = await renderWithStubs(shellDef({ mobileBreakpoint: 1200 }))
    expect(shellEl().getAttribute("data-mobile")).toBe("true")
    expect(shellEl().getAttribute("data-state")).toBe("closed")
    expectNoRenderErrors(view)
  })

  it("AT resize closes on entering mobile and restores the last desktop state", async () => {
    const view = await renderWithStubs(shellDef())
    expect(shellEl().getAttribute("data-state")).toBe("open")
    setWidth(500)
    expect(shellEl().getAttribute("data-state")).toBe("closed")
    expect(shellEl().getAttribute("data-mobile")).toBe("true")
    expect(inset().style.marginLeft).toBe("0px")
    setWidth(1024)
    expect(shellEl().getAttribute("data-state")).toBe("open")
    expect(inset().style.marginLeft).toBe("16rem")

    // Closed by the user on desktop: mobile and back keeps it closed.
    await view.user.click(screen.getByRole("button", { name: "toggle" }))
    expect(shellEl().getAttribute("data-state")).toBe("closed")
    setWidth(500)
    setWidth(1024)
    expect(shellEl().getAttribute("data-state")).toBe("closed")
    // A resize within the same mode changes nothing.
    setWidth(1300)
    expect(shellEl().getAttribute("data-state")).toBe("closed")
    expectNoRenderErrors(view)
  })

  it("AT resize writes a bound sidebarOpen", async () => {
    const view = await renderWithStubs(
      shellDef({ sidebarOpen: { "@path": "/ui/open" } }, { ui: { open: true } })
    )
    expect(shellEl().getAttribute("data-state")).toBe("open")
    setWidth(500)
    expect(view.data("/ui/open")).toBe(false)
    expect(shellEl().getAttribute("data-state")).toBe("closed")
    setWidth(1024)
    expect(view.data("/ui/open")).toBe(true)
    expect(shellEl().getAttribute("data-state")).toBe("open")
  })

  it("AT a bound sidebarOpen true is closed once when mounting on mobile", async () => {
    setWidthSilently(500)
    const view = await renderWithStubs(
      shellDef({ sidebarOpen: { "@path": "/ui/open" } }, { ui: { open: true } })
    )
    expect(view.data("/ui/open")).toBe(false)
    expect(shellEl().getAttribute("data-state")).toBe("closed")
    // The user can still open it on mobile.
    await view.user.click(screen.getByRole("button", { name: "open" }))
    expect(view.data("/ui/open")).toBe(true)
    expect(shellEl().getAttribute("data-state")).toBe("open")
  })

  it("AT bound sidebarOpen is two-way", async () => {
    const view = await renderWithStubs(
      shellDef({ sidebarOpen: { "@path": "/ui/open" } }, { ui: { open: true } })
    )
    expect(shellEl().getAttribute("data-state")).toBe("open")
    await view.push([dataModel("/ui/open", false)])
    expect(shellEl().getAttribute("data-state")).toBe("closed")
    expect(inset().style.marginLeft).toBe("0px")
    await view.user.click(screen.getByRole("button", { name: "toggle" }))
    expect(view.data("/ui/open")).toBe(true)
    expect(shellEl().getAttribute("data-state")).toBe("open")
    await view.user.click(screen.getByRole("button", { name: "close" }))
    expect(view.data("/ui/open")).toBe(false)
    await view.user.click(screen.getByRole("button", { name: "open" }))
    expect(view.data("/ui/open")).toBe(true)
    expect(view.dispatched).toHaveLength(0)
    expectNoRenderErrors(view)
  })

  it("AT a literal sidebarOpen seeds local state and is never written", async () => {
    const view = await renderWithStubs(shellDef({ sidebarOpen: false }, { ui: {} }))
    expect(shellEl().getAttribute("data-state")).toBe("closed")
    await view.user.click(screen.getByRole("button", { name: "toggle" }))
    expect(shellEl().getAttribute("data-state")).toBe("open")
    expect(view.data("/ui")).toEqual({})
  })

  it("AT bound sidebarCollapsed is two-way", async () => {
    const view = await renderWithStubs(
      shellDef({ sidebarCollapsed: { "@path": "/ui/collapsed" } }, { ui: { collapsed: true } })
    )
    expect(shellEl().getAttribute("data-collapsed")).toBe("true")
    expect(inset().style.marginLeft).toBe("4rem")
    await view.push([dataModel("/ui/collapsed", false)])
    expect(shellEl().getAttribute("data-collapsed")).toBe("false")
    expect(inset().style.marginLeft).toBe("16rem")
    await view.user.click(screen.getByRole("button", { name: "collapse" }))
    expect(view.data("/ui/collapsed")).toBe(true)
    expect(shellEl().getAttribute("data-collapsed")).toBe("true")
  })

  it("AT collapsed is ignored on mobile", async () => {
    setWidthSilently(500)
    const view = await renderWithStubs(
      shellDef({ sidebarCollapsed: { "@path": "/ui/collapsed" } }, { ui: { collapsed: true } })
    )
    expect(shellEl().getAttribute("data-collapsed")).toBe("false")
    expect(state().isCollapsed).toBe(false)
    await view.user.click(screen.getByRole("button", { name: "collapse" }))
    expect(view.data("/ui/collapsed")).toBe(true)
    expect(state().isCollapsed).toBe(false)
    expect(stored()).toBeNull()
    setWidth(1024)
    expect(shellEl().getAttribute("data-collapsed")).toBe("true")
    expect(state().isCollapsed).toBe(true)
  })

  it("isTransitioning is true for 290 ms after a collapse change", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    onTestFinished(() => {
      vi.useRealTimers()
    })
    const view = await renderWithStubs(shellDef())
    expect(state().isTransitioning).toBe(false)
    await view.user.click(screen.getByRole("button", { name: "collapse" }))
    expect(state()).toMatchObject({ isCollapsed: true, isTransitioning: true })
    expect(shellEl().getAttribute("data-transitioning")).toBe("true")
    act(() => {
      vi.advanceTimersByTime(APP_SHELL_TRANSITION_MS)
    })
    expect(state().isTransitioning).toBe(false)
    // Crossing into mobile changes the effective collapse without a transition.
    setWidth(500)
    expect(state()).toMatchObject({ isCollapsed: false, isTransitioning: false })
  })

  it("AT a user toggle stores the preference and a fresh mount restores it", async () => {
    const first = await renderWithStubs(shellDef())
    // Only the one sidebar key is written by the shell (D15).
    const setItem = vi.spyOn(Storage.prototype, "setItem")
    onTestFinished(() => {
      setItem.mockRestore()
    })
    await first.user.click(screen.getByRole("button", { name: "toggle" }))
    expect(stored()).toBe('{"open":false,"collapsed":false}')
    first.unmount()

    const callsBefore = setItem.mock.calls.length
    const second = await renderWithStubs(shellDef())
    // The second mount sets the test locale; keep only the shell's own writes.
    setItem.mock.calls.splice(callsBefore)
    expect(shellEl().getAttribute("data-state")).toBe("closed")
    await second.user.click(screen.getByRole("button", { name: "open" }))
    await second.user.click(screen.getByRole("button", { name: "collapse" }))
    expect(stored()).toBe('{"open":true,"collapsed":true}')
    second.unmount()
    const keys = new Set(setItem.mock.calls.map((call) => call[0]))
    expect([...keys]).toEqual([SIDEBAR_STORAGE_KEY])
  })

  it("AT a stored preference applies and a bound prop wins over it", async () => {
    localStorage.setItem(SIDEBAR_STORAGE_KEY, '{"open":false,"collapsed":true}')
    const unbound = await renderWithStubs(shellDef())
    expect(shellEl().getAttribute("data-state")).toBe("closed")
    expect(shellEl().getAttribute("data-collapsed")).toBe("true")
    unbound.unmount()

    const bound = await renderWithStubs(
      shellDef(
        { sidebarOpen: { "@path": "/ui/open" }, sidebarCollapsed: { "@path": "/ui/collapsed" } },
        { ui: { open: true, collapsed: false } }
      )
    )
    expect(shellEl().getAttribute("data-state")).toBe("open")
    expect(shellEl().getAttribute("data-collapsed")).toBe("false")
    expect(inset().style.marginLeft).toBe("16rem")
    // Data changes do not write the preference.
    await bound.push([dataModel("/ui/open", false)])
    expect(stored()).toBe('{"open":false,"collapsed":true}')
  })

  it("AT a toggle on mobile does not overwrite the stored preference", async () => {
    localStorage.setItem(SIDEBAR_STORAGE_KEY, '{"open":true,"collapsed":false}')
    setWidthSilently(500)
    const view = await renderWithStubs(shellDef())
    expect(shellEl().getAttribute("data-state")).toBe("closed")
    await view.user.click(screen.getByRole("button", { name: "toggle" }))
    expect(shellEl().getAttribute("data-state")).toBe("open")
    await view.user.click(screen.getByRole("button", { name: "close" }))
    expect(stored()).toBe('{"open":true,"collapsed":false}')
    // Back on desktop the stored desktop state applies.
    setWidth(1024)
    expect(shellEl().getAttribute("data-state")).toBe("open")
  })

  it("AT a corrupt stored value falls back to the defaults", async () => {
    localStorage.setItem(SIDEBAR_STORAGE_KEY, "{")
    const view = await renderWithStubs(shellDef())
    expect(shellEl().getAttribute("data-state")).toBe("open")
    expect(shellEl().getAttribute("data-collapsed")).toBe("false")
    expectNoRenderErrors(view)
  })
})

describe("AppShell window layer and surface slot (ShellHost)", () => {
  it("AT windows portal into the content region layer; other surfaces stack after the content", async () => {
    await mountShellHost([
      ...surface([
        {
          id: "root",
          component: "AppShell",
          content: "main",
          sidebar: "nav",
          windows: ["w"],
        },
        { id: "main", component: "Text", text: "Shell content" },
        { id: "nav", component: "Text", text: "Navigation" },
        { id: "w", component: WINDOW, title: "Window body" },
      ]),
      ...surface([{ id: "root", component: "Text", text: "Second surface" }], undefined, "other"),
    ])
    const content = region()
    const layer = document.querySelector('[data-a2ui-window-layer="region"]')
    expect(layer).not.toBeNull()
    expect(content.contains(layer)).toBe(true)
    // The layer is anchored to the non-scrolling region, not to the scroller.
    expect(layer?.parentElement?.getAttribute("data-slot")).toBe("app-shell-scroll")
    expect(content).toHaveClass("relative")

    const win = await screen.findByTestId("win-w")
    expect(win).toHaveTextContent("Window body")
    expect(layer?.contains(win)).toBe(true)
    const viewport = document.querySelector('[data-a2ui-window-layer="viewport"]')
    expect(viewport?.contains(win)).toBe(false)

    const slot = document.querySelector("[data-a2ui-shell-slot]")
    expect(slot).not.toBeNull()
    expect(content.contains(slot)).toBe(true)
    expect(slot).toHaveTextContent("Second surface")
    const own = screen.getByText("Shell content")
    expect(
      own.compareDocumentPosition(slot as Node) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy()
  })

  const shellOnly = () =>
    surface([
      { id: "root", component: "AppShell", content: "main" },
      { id: "main", component: "Text", text: "Shell content" },
    ])

  it("renders the inset as the main landmark that starts with the host heading", async () => {
    await mountShellHost(shellOnly(), { heading: <h1>Page title</h1> })
    const main = await screen.findByRole("main")
    expect(main).toHaveAttribute("data-slot", "app-shell-inset")
    expect(main.firstElementChild).toBe(screen.getByRole("heading", { name: "Page title" }))
    expect(main).toHaveTextContent("Shell content")
  })

  it("renders no main landmark and no heading under an embedded ShellHost", async () => {
    await mountShellHost(shellOnly(), { embedded: true, heading: <h1>Page title</h1> })
    expect(await screen.findByText("Shell content")).toBeInTheDocument()
    expect(screen.queryByRole("main")).toBeNull()
    expect(screen.queryByRole("heading", { name: "Page title" })).toBeNull()
    expect(inset().tagName).toBe("DIV")
  })

  it("without ShellHost the windows render in place and no slot is rendered", async () => {
    const view = await renderComponent(
      surface([
        { id: "root", component: "AppShell", content: "main", windows: ["w"] },
        { id: "main", component: "Text", text: "Main" },
        { id: "w", component: "Text", text: "Window text" },
      ])
    )
    const windows = document.querySelector('[data-slot="app-shell-windows"]')
    expect(windows).toHaveTextContent("Window text")
    expect(document.querySelector("[data-a2ui-shell-slot]")).toBeNull()
    expect(document.querySelector("[data-a2ui-window-layer]")).toBeNull()
    expectNoRenderErrors(view)
  })
})

describe("AppShell content height", () => {
  it("wraps the content in a page that grows to the region and stretches its child", async () => {
    await mountShellHost(
      surface([
        { id: "root", component: "AppShell", content: "main", windows: ["w"] },
        { id: "main", component: "Column", children: ["head", "board"] },
        { id: "head", component: "Text", text: "Board title" },
        { id: "board", component: "Text", text: "Board body", weight: 1 },
        { id: "w", component: WINDOW, title: "Window body" },
      ])
    )
    const body = await screen.findByText("Board body")
    const page = document.querySelector('[data-slot="app-shell-page"]')
    expect(page).not.toBeNull()
    expect(page?.parentElement?.getAttribute("data-slot")).toBe("app-shell-scroll")
    expect(page?.parentElement?.firstElementChild).toBe(page)
    for (const cls of ["flex", "flex-col", "grow", "shrink-0", "basis-auto", "*:grow"]) {
      expect(page).toHaveClass(cls)
    }
    // The weighted child sits in a weight box inside the page; the unweighted header does not.
    const box = page?.querySelector('[data-a2ui-weight="1"]')
    expect(box).not.toBeNull()
    expect(box?.contains(body)).toBe(true)
    expect(box?.contains(screen.getByText("Board title"))).toBe(false)
    // The shell slot and the windows stay after the page, in the scroller.
    const slot = document.querySelector("[data-a2ui-shell-slot]")
    expect(slot).not.toBeNull()
    expect(page?.contains(slot)).toBe(false)
    expect(page?.compareDocumentPosition(slot as Node)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    const win = await screen.findByTestId("win-w")
    expect(page?.contains(win)).toBe(false)
  })

  it("a hidden content component leaves the page empty, so it is hidden", async () => {
    await mountShellHost(
      surface([
        { id: "root", component: "AppShell", content: "main", sidebar: "nav" },
        { id: "main", component: "Text", text: "Hidden content", visible: false },
        { id: "nav", component: "Text", text: "Navigation" },
      ])
    )
    expect(await screen.findByText("Navigation")).toBeInTheDocument()
    const page = document.querySelector('[data-slot="app-shell-page"]')
    expect(page).not.toBeNull()
    expect(page?.childElementCount).toBe(0)
    expect(page).toHaveClass("empty:hidden")
    expect(screen.queryByText("Hidden content")).toBeNull()
  })
})

describe("AppShell shell context", () => {
  it("exposes the top bar and sidebar flags and the top bar height", async () => {
    const view = await renderWithStubs(
      shellDef({ topBar: "top" }, undefined, [{ id: "top", component: "Text", text: "Top" }])
    )
    expect(state()).toMatchObject({ hasTopBar: true, hasSidebar: true, topBarHeight: 56 })
    expect(region().style.height).toBe("calc(100vh - 56px)")
    expect(document.querySelector('[data-slot="app-shell-top-bar"]')).toHaveClass("sticky")
    await view.user.click(screen.getByRole("button", { name: "set-height" }))
    expect(state().topBarHeight).toBe(64)
    expect(region().style.height).toBe("calc(100vh - 64px)")
  })

  it("has no top bar height without a top bar", async () => {
    await renderWithStubs(
      surface([
        { id: "root", component: "AppShell", content: "ctl" },
        { id: "ctl", component: CONTROLS },
      ])
    )
    expect(state()).toMatchObject({ hasTopBar: false, hasSidebar: false, topBarHeight: 0 })
    expect(region().style.height).toBe("calc(100vh - 0px)")
    // Without a sidebar the content has no margin even when open.
    expect(inset().style.marginLeft).toBe("0px")
  })

  it("custom widths drive the margin", async () => {
    await renderWithStubs(
      shellDef({ sidebarWidth: "20rem", collapsedWidth: "3rem", sidebarCollapsed: true })
    )
    expect(inset().style.marginLeft).toBe("3rem")
    expect(shellEl().style.getPropertyValue("--app-shell-sidebar-width")).toBe("20rem")
  })

  it("is null outside an AppShell", async () => {
    await renderWithStubs(surface([{ id: "root", component: CONTROLS }]))
    expect(screen.getByText("no-shell")).toBeInTheDocument()
  })
})

describe("AppShell accessibility and locale", () => {
  const tabMessages = surface([
    { id: "root", component: "AppShell", content: "c", topBar: "t", sidebar: "s" },
    { id: "t", component: "Button", child: "tl", action: { event: { name: "t" } } },
    { id: "tl", component: "Text", text: "Top action" },
    { id: "s", component: "Button", child: "sl", action: { event: { name: "s" } } },
    { id: "sl", component: "Text", text: "Side action" },
    { id: "c", component: "Button", child: "cl", action: { event: { name: "c" } } },
    { id: "cl", component: "Text", text: "Content action" },
  ])

  it("has one main landmark and keeps the DOM focus order", async () => {
    const view = await renderComponent(tabMessages)
    const main = screen.getByRole("main")
    expect(main).toHaveTextContent("Content action")
    expect(main).not.toHaveTextContent("Top action")
    expect(view.container.querySelectorAll("[tabindex]")).toHaveLength(0)
    await view.user.tab()
    expect(screen.getByRole("button", { name: "Top action" })).toHaveFocus()
    await view.user.tab()
    expect(screen.getByRole("button", { name: "Side action" })).toHaveFocus()
    await view.user.tab()
    expect(screen.getByRole("button", { name: "Content action" })).toHaveFocus()
  })

  it("the full example has no axe violations on mobile", async () => {
    setWidthSilently(500)
    const mobile = await renderComponent(full)
    expect(shellEl().getAttribute("data-mobile")).toBe("true")
    expect(sideAside().getAttribute("data-mobile")).toBe("true")
    expect(sideAside().hidden).toBe(false)
    expect(await axe(mobile.container)).toHaveNoViolations()
  })

  it("the full example has no axe violations on desktop with the side panel open", async () => {
    const desktop = await renderComponent(full)
    expect(screen.getByRole("separator")).toBeInTheDocument()
    expect(await axe(desktop.container)).toHaveNoViolations()
  })

  it("renders the same text in cs and en; the side panel names are translated", async () => {
    const cs = await renderComponent(full, { locale: "cs" })
    expect(screen.getByRole("complementary", { name: "Boční panel" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Zavřít panel" })).toBeInTheDocument()
    expect(screen.getByRole("separator", { name: "Změnit šířku panelu" })).toBeInTheDocument()
    const csText = cs.container.textContent
    const csSlots = [...cs.container.querySelectorAll("[data-slot^='app-shell']")].map((el) =>
      el.getAttribute("data-slot")
    )
    cs.unmount()
    const en = await renderComponent(full, { locale: "en" })
    expect(screen.getByRole("complementary", { name: "Side panel" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Close panel" })).toBeInTheDocument()
    expect(screen.getByRole("separator", { name: "Resize panel" })).toBeInTheDocument()
    expect(en.container.textContent).toBe(csText)
    expect(
      [...en.container.querySelectorAll("[data-slot^='app-shell']")].map((el) =>
        el.getAttribute("data-slot")
      )
    ).toEqual(csSlots)
  })
})

describe("AppShell side panel (G10)", () => {
  /** An AppShell with a side panel (Text) and optional extra props. */
  const panelDef = (props: Record<string, unknown> = {}, data?: Record<string, unknown>) =>
    shellDef({ sidePanel: "agent", ...props }, data, [
      { id: "agent", component: "Text", text: "Agent chat" },
    ])
  const handle = (): HTMLElement => screen.getByRole("separator")

  it("renders no panel without sidePanel", async () => {
    await renderWithStubs(shellDef({ sidePanelOpen: true, sidePanelWidth: "300px" }))
    expect(document.querySelector('[data-slot="app-shell-side-panel"]')).toBeNull()
    expect(screen.queryByRole("complementary")).toBeNull()
    expect(screen.queryByRole("separator")).toBeNull()
    expect(shellEl().getAttribute("data-side-panel")).toBe("none")
  })

  it("a bound sidePanelOpen shows and hides the panel, keeping its content mounted", async () => {
    const view = await renderWithStubs(
      panelDef({ sidePanelOpen: { "@path": "/ui/agentOpen" } }, { ui: { agentOpen: true } })
    )
    const panel = screen.getByRole("complementary", { name: "Boční panel" })
    const content = screen.getByText("Agent chat")
    expect(panel).toBe(sideAside())
    expect(shellEl().getAttribute("data-side-panel")).toBe("open")
    await view.push([dataModel("/ui/agentOpen", false)])
    expect(screen.queryByRole("complementary")).toBeNull()
    expect(sideAside().hidden).toBe(true)
    expect(shellEl().getAttribute("data-side-panel")).toBe("closed")
    await view.push([dataModel("/ui/agentOpen", true)])
    expect(screen.getByRole("complementary")).toBe(panel)
    expect(screen.getByText("Agent chat")).toBe(content)
    expectNoRenderErrors(view)
  })

  it("the close button writes false to a bound sidePanelOpen", async () => {
    const view = await renderWithStubs(
      panelDef({ sidePanelOpen: { "@path": "/ui/agentOpen" } }, { ui: { agentOpen: true } })
    )
    await view.user.click(screen.getByRole("button", { name: "Zavřít panel" }))
    expect(view.data("/ui/agentOpen")).toBe(false)
    expect(sideAside().hidden).toBe(true)
    expect(view.dispatched).toHaveLength(0)
  })

  it("a literal sidePanelOpen seeds local state and is never written; absent means open", async () => {
    const literal = await renderWithStubs(panelDef({ sidePanelOpen: false }, { ui: {} }))
    expect(sideAside().hidden).toBe(true)
    literal.unmount()

    const open = await renderWithStubs(panelDef({ sidePanelOpen: true }, { ui: {} }))
    await open.user.click(screen.getByRole("button", { name: "Zavřít panel" }))
    expect(sideAside().hidden).toBe(true)
    expect(open.data("/ui")).toEqual({})
    open.unmount()

    await renderWithStubs(panelDef())
    expect(screen.getByRole("complementary")).toBeInTheDocument()
  })

  it("on desktop the panel sits in flow beside main, so the content narrows", async () => {
    await renderWithStubs(panelDef())
    const panel = sideAside()
    const body = document.querySelector('[data-slot="app-shell-body"]')
    expect(panel.parentElement).toBe(body)
    expect(inset().parentElement).toBe(body)
    expect(inset()).toHaveClass("flex-1")
    expect(panel).not.toHaveClass("fixed")
    expect(panel.getAttribute("data-mobile")).toBe("false")
    expect(panel.style.width).toBe(
      `clamp(${SIDE_PANEL_MIN_PX}px, var(--app-shell-side-panel-width), ${SIDE_PANEL_MAX_PX}px)`
    )
    expect(panelWidth()).toBe("24rem")
    expect(screen.getByRole("main")).not.toContainElement(panel)
    expect(document.querySelector('[data-slot="app-shell-side-panel-backdrop"]')).toBeNull()
    // The sidebar margin still applies.
    expect(inset().style.marginLeft).toBe("16rem")
  })

  it("the keyboard on the resize handle changes the width and writes it", async () => {
    const view = await renderWithStubs(
      panelDef({ sidePanelWidth: { "@path": "/ui/agentWidth" } }, { ui: { agentWidth: "300px" } })
    )
    expect(handle()).toHaveAttribute("aria-valuenow", "300")
    expect(handle()).toHaveAttribute("aria-valuemin", "240")
    expect(handle()).toHaveAttribute("aria-valuemax", "720")
    expect(handle()).toHaveAttribute("aria-orientation", "vertical")
    expect(handle()).toHaveAttribute("aria-controls", sideAside().id)
    handle().focus()
    await view.user.keyboard("{ArrowLeft}")
    expect(view.data("/ui/agentWidth")).toBe("316px")
    expect(handle()).toHaveAttribute("aria-valuenow", "316")
    expect(panelWidth()).toBe("316px")
    await view.user.keyboard("{ArrowRight}")
    expect(view.data("/ui/agentWidth")).toBe("300px")
    await view.user.keyboard("{Shift>}{ArrowLeft}{/Shift}")
    expect(view.data("/ui/agentWidth")).toBe("364px")
    await view.user.keyboard("{ArrowUp}{ArrowDown}")
    expect(view.data("/ui/agentWidth")).toBe("364px")
    await view.user.keyboard("{Home}")
    expect(view.data("/ui/agentWidth")).toBe("240px")
    await view.user.keyboard("{ArrowRight}")
    expect(view.data("/ui/agentWidth")).toBe("240px")
    await view.user.keyboard("{End}")
    expect(view.data("/ui/agentWidth")).toBe("720px")
    expect(handle()).toHaveAttribute("aria-valuenow", "720")
    expect(view.dispatched).toHaveLength(0)
  })

  it("dragging the handle previews live and writes the width once on release", async () => {
    const view = await renderWithStubs(
      panelDef({ sidePanelWidth: { "@path": "/ui/agentWidth" } }, { ui: { agentWidth: "300px" } })
    )
    fireEvent.pointerDown(handle(), { clientX: 700, button: 0 })
    fireEvent.pointerMove(window, { clientX: 600 })
    expect(panelWidth()).toBe("400px")
    expect(handle()).toHaveAttribute("aria-valuenow", "400")
    expect(view.data("/ui/agentWidth")).toBe("300px")
    fireEvent.pointerUp(window, { clientX: 600 })
    expect(view.data("/ui/agentWidth")).toBe("400px")
    expect(panelWidth()).toBe("400px")

    // Past the limits the width clamps.
    fireEvent.pointerDown(handle(), { clientX: 700, button: 0 })
    fireEvent.pointerMove(window, { clientX: -2000 })
    fireEvent.pointerUp(window, { clientX: -2000 })
    expect(view.data("/ui/agentWidth")).toBe("720px")
    fireEvent.pointerDown(handle(), { clientX: 100, button: 0 })
    fireEvent.pointerUp(window, { clientX: 2000 })
    expect(view.data("/ui/agentWidth")).toBe("240px")

    // A secondary button does not start a drag; moves after release change nothing.
    fireEvent.pointerDown(handle(), { clientX: 700, button: 2 })
    fireEvent.pointerMove(window, { clientX: 600 })
    fireEvent.pointerUp(window, { clientX: 600 })
    expect(view.data("/ui/agentWidth")).toBe("240px")
    expect(panelWidth()).toBe("240px")
  })

  it("an unbound width changes locally and writes nothing", async () => {
    const view = await renderWithStubs(panelDef({ sidePanelWidth: "300px" }, { ui: {} }))
    handle().focus()
    await view.user.keyboard("{ArrowLeft}")
    expect(panelWidth()).toBe("316px")
    expect(view.data("/ui")).toEqual({})
  })

  it("width helpers convert, clamp and fall back", async () => {
    expect(toPx("24rem", null)).toBe(384)
    expect(toPx("300px", null)).toBe(300)
    expect(toPx("2000px", null)).toBe(SIDE_PANEL_MAX_PX)
    expect(toPx("30vw", null)).toBe(SIDE_PANEL_MIN_PX)
    expect(clampPx(100)).toBe(SIDE_PANEL_MIN_PX)
    expect(clampPx(300.4)).toBe(300)
    expect(toWidth(" 20rem ")).toBe("20rem")
    expect(toWidth(320)).toBe("320px")
    expect(toWidth("")).toBeUndefined()
    expect(toWidth(Number.NaN)).toBeUndefined()

    await renderWithStubs(
      panelDef({ sidePanelWidth: { "@path": "/ui/agentWidth" } }, { ui: { agentWidth: "2000px" } })
    )
    expect(handle()).toHaveAttribute("aria-valuenow", "720")
    expect(panelWidth()).toBe("2000px")
  })

  it("on mobile the panel is an overlay that Escape closes", async () => {
    setWidthSilently(500)
    const view = await renderWithStubs(
      panelDef({ sidePanelOpen: { "@path": "/ui/agentOpen" } }, { ui: { agentOpen: true } })
    )
    const panel = sideAside()
    expect(panel.getAttribute("data-mobile")).toBe("true")
    expect(panel).toHaveClass("fixed")
    expect(panel.style.width).toBe("min(var(--app-shell-side-panel-width), 100vw)")
    expect(panelWidth()).toBe("24rem")
    expect(document.querySelector('[data-slot="app-shell-side-panel-backdrop"]')).not.toBeNull()
    expect(screen.queryByRole("separator")).toBeNull()
    expect(inset().style.marginLeft).toBe("0px")
    await view.user.keyboard("{Escape}")
    expect(view.data("/ui/agentOpen")).toBe(false)
    expect(sideAside().hidden).toBe(true)
    expect(document.querySelector('[data-slot="app-shell-side-panel-backdrop"]')).toBeNull()
  })

  it("on mobile a backdrop click closes the panel", async () => {
    setWidthSilently(500)
    const view = await renderWithStubs(
      panelDef({ sidePanelOpen: { "@path": "/ui/agentOpen" } }, { ui: { agentOpen: true } })
    )
    const backdrop = document.querySelector<HTMLElement>(
      '[data-slot="app-shell-side-panel-backdrop"]'
    )
    expect(backdrop).not.toBeNull()
    await view.user.click(backdrop as HTMLElement)
    expect(view.data("/ui/agentOpen")).toBe(false)
    expect(sideAside().hidden).toBe(true)
  })

  it("breakpoint crossings do not change the open state", async () => {
    const view = await renderWithStubs(
      panelDef({ sidePanelOpen: { "@path": "/ui/agentOpen" } }, { ui: { agentOpen: true } })
    )
    setWidth(500)
    expect(view.data("/ui/agentOpen")).toBe(true)
    expect(sideAside().hidden).toBe(false)
    expect(sideAside().getAttribute("data-mobile")).toBe("true")
    setWidth(1024)
    expect(sideAside().hidden).toBe(false)
    expect(sideAside().getAttribute("data-mobile")).toBe("false")
  })

  it("Escape on desktop leaves the panel open", async () => {
    const view = await renderWithStubs(
      panelDef({ sidePanelOpen: { "@path": "/ui/agentOpen" } }, { ui: { agentOpen: true } })
    )
    await view.user.keyboard("{Escape}")
    expect(view.data("/ui/agentOpen")).toBe(true)
    expect(sideAside().hidden).toBe(false)
  })

  it("on mobile a deeper overlay takes Escape first", async () => {
    setWidthSilently(500)
    layerEscape.mockClear()
    const view = await renderWithStubs(
      shellDef(
        { sidePanel: "agent", sidePanelOpen: { "@path": "/ui/agentOpen" } },
        { ui: { agentOpen: true } },
        [
          { id: "agent", component: "Text", text: "Agent chat" },
          { id: "layer", component: LAYER },
        ]
      ).map((m) => {
        const msg = m as { updateComponents?: { components: Record<string, unknown>[] } }
        const root = msg.updateComponents?.components.find((c) => c.id === "root")
        if (root !== undefined) root.windows = ["layer"]
        return m
      })
    )
    await view.user.keyboard("{Escape}")
    expect(layerEscape).toHaveBeenCalledTimes(1)
    expect(view.data("/ui/agentOpen")).toBe(true)
    expect(sideAside().hidden).toBe(false)
  })

  it("on mobile an Escape whose default is already prevented does not close the panel", async () => {
    setWidthSilently(500)
    const view = await renderWithStubs(
      panelDef({ sidePanelOpen: { "@path": "/ui/agentOpen" } }, { ui: { agentOpen: true } })
    )
    const prevent = (event: KeyboardEvent): void => {
      if (event.key === "Escape") event.preventDefault()
    }
    document.addEventListener("keydown", prevent, { capture: true })
    onTestFinished(() => {
      document.removeEventListener("keydown", prevent, { capture: true })
    })
    await view.user.keyboard("{Escape}")
    expect(view.data("/ui/agentOpen")).toBe(true)
    expect(sideAside().hidden).toBe(false)
    document.removeEventListener("keydown", prevent, { capture: true })
    await view.user.keyboard("{Escape}")
    expect(view.data("/ui/agentOpen")).toBe(false)
  })
})
