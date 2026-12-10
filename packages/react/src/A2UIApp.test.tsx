import { act, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { getLanguage, setLocale } from "@tswebui/catalog/runtime/locale"
import { setSkin } from "@tswebui/catalog/runtime/skin"
import {
  getTheme,
  getThemePreference,
  setThemePreference,
  THEME_STORAGE_KEY,
} from "@tswebui/catalog/runtime/theme"
import { BASIC_CATALOG_ID, TSWEBUI_CATALOG_ID } from "@tswebui/protocol/constants"
import type { Action } from "@tswebui/protocol/types"
import { createRegistry, defineComponent, type WidgetProps } from "@tswebui/renderer/react"
import { expectNoRenderErrors, renderA2UI } from "@tswebui/renderer/react/testing"
import { buildBindingMap } from "@tswebui/schemas/build/bindingMap"
import { buildCatalog } from "@tswebui/schemas/build/catalog"
import type { ProbeDef } from "@tswebui/schemas/components/_Probe/schema"
import { discoverSchemas } from "@tswebui/schemas/discover"
import { type ReactNode, StrictMode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, onTestFinished } from "vitest"
import { axe } from "vitest-axe"
import { A2UIApp, type A2UIAppProps, isToastedNetworkError } from "./A2UIApp"
import { httpConnection } from "./connection"
import { AppProviders } from "./providers"
import { createAppRendererConfig } from "./rendererConfig"
import { createFakeNetwork, type FakeNetwork, jsonResponse } from "./testing"

const surface = (components: readonly Record<string, unknown>[], surfaceId = "main") => [
  { version: "1.0", createSurface: { surfaceId, catalogId: TSWEBUI_CATALOG_ID } },
  { version: "1.0", updateComponents: { surfaceId, components } },
]

const initialLanguage = getLanguage()
const PAGE_TITLE = "Demo app"
let network: FakeNetwork

beforeEach(() => {
  setLocale("cs")
  network = createFakeNetwork()
  window.history.replaceState(null, "", "/")
  document.title = PAGE_TITLE
})

afterEach(() => {
  network.close()
  setLocale(initialLanguage)
})

const connection = () =>
  httpConnection("/a2ui", {
    fetch: network.fetch,
    eventSource: network.eventSource,
    backoffInitialMs: 5,
  })

function renderApp(base?: string) {
  return render(<A2UIApp connection={connection()} {...(base === undefined ? {} : { base })} />)
}

/** Waits for the stream, opens it and delivers `batch`. */
/** The actions the app posted to the agent, in order. */
const postedActions = () =>
  network.requests.flatMap((request) => {
    const body = request.body as { messages?: { action?: { name: string } }[] } | undefined
    return (body?.messages ?? []).flatMap((m) => (m.action === undefined ? [] : [m.action]))
  })

const navigateWrite = (path: string, surfaceId = "main") => [
  { version: "1.0", updateDataModel: { surfaceId, path: "/$navigate", value: path } },
]

async function deliver(batch: readonly unknown[]): Promise<void> {
  await waitFor(() => expect(network.sources.length).toBeGreaterThan(0))
  await act(async () => {
    const source = network.latest()
    if (source.readyState !== 1) source.open()
    source.emit(batch)
  })
}

describe("A2UIApp boot", () => {
  it("creates the session and renders the agent's surface", async () => {
    const { container } = renderApp()
    await deliver(surface([{ id: "root", component: "Text", text: "Hello" }]))

    expect(await screen.findByText("Hello")).toBeInTheDocument()
    const h1 = screen.getByRole("heading", { level: 1, name: PAGE_TITLE })
    // The heading is the first child of the plain-mode main landmark, next to the surfaces.
    const main = screen.getByRole("main")
    expect(main.firstElementChild).toBe(h1)
    expect(main).toContainElement(screen.getByText("Hello"))

    const handshake = network.requests[0]
    expect(handshake?.url).toBe("/a2ui/sessions")
    expect(handshake?.headers["accept-language"]).toBe("cs-CZ")
    expect(handshake?.body).toMatchObject({
      path: "/",
      metadata: {
        a2uiRendererCapabilities: {
          "1.0": { supportedCatalogIds: [BASIC_CATALOG_ID, TSWEBUI_CATALOG_ID] },
        },
      },
    })
    expect(network.latest().url).toBe("/a2ui/sessions/s1/stream")

    const badge = screen.getByRole("status")
    expect(badge).toHaveAttribute("data-connection-state", "online")
    expect(badge).toHaveTextContent("Připojeno")
    expect(await axe(container)).toHaveNoViolations()
  })

  it("applies the prop skin when it changes; without it the skin stays", () => {
    const radius = () => document.documentElement.style.getPropertyValue("--radius")
    onTestFinished(() => setSkin(null))
    const app = (props: A2UIAppProps) => <A2UIApp connection={agent} {...props} />
    const agent = connection()
    const view = render(app({ skin: { id: "brand", name: "Brand", shape: { radius: 8 } } }))
    expect(radius()).toBe("0.5rem")
    view.rerender(app({}))
    expect(radius()).toBe("0.5rem")
    view.rerender(app({ skin: null }))
    expect(radius()).toBe("")
  })

  it("creates one session under StrictMode", async () => {
    render(
      <StrictMode>
        <A2UIApp connection={connection()} />
      </StrictMode>
    )
    await deliver(surface([{ id: "root", component: "Text", text: "Strict" }]))
    expect(await screen.findByText("Strict")).toBeInTheDocument()
    expect(network.requests.filter((r) => r.url === "/a2ui/sessions")).toHaveLength(1)
    expect(network.sources).toHaveLength(1)
  })

  it("keeps the heading in a main placeholder before the session exists", () => {
    // The first render, before the session effect runs, has no session yet.
    const html = renderToStaticMarkup(<A2UIApp connection={connection()} />)
    expect(html).toContain(
      `<main data-app-placeholder=""><h1 class="sr-only">${PAGE_TITLE}</h1></main>`
    )
  })

  it("sends the client path below the base", async () => {
    window.history.replaceState(null, "", "/admin/orders/42")
    renderApp("/admin")
    await waitFor(() => expect(network.requests.length).toBeGreaterThan(0))
    expect(network.requests[0]?.body).toHaveProperty("path", "/orders/42")
  })

  it("names the page heading with the TopBar title", async () => {
    renderApp()
    await deliver(
      surface([
        { id: "root", component: "AppShell", content: "main", topBar: "bar" },
        { id: "bar", component: "TopBar", title: "Orders" },
        { id: "main", component: "Text", text: "Main content" },
      ])
    )
    expect(await screen.findByRole("heading", { level: 1, name: "Orders" })).toBeInTheDocument()
  })

  it("navigate pushes the path and tells the agent; back tells it again", async () => {
    const user = userEvent.setup()
    renderApp()
    await deliver(
      surface([
        {
          id: "root",
          component: "Button",
          child: "label",
          action: {
            functionCall: { "@call": "navigate", args: { path: "/orders" } },
          },
        },
        { id: "label", component: "Text", text: "Orders" },
      ])
    )
    await user.click(await screen.findByRole("button", { name: "Orders" }))
    expect(window.location.pathname).toBe("/orders")
    const navigations = postedActions
    await waitFor(() => expect(navigations()).toHaveLength(1))
    expect(navigations()[0]).toMatchObject({
      name: "navigate",
      surfaceId: "main",
      sourceComponentId: "root",
      context: { path: "/orders" },
    })
    await act(async () => {
      window.history.back()
      await new Promise((resolve) => window.addEventListener("popstate", resolve, { once: true }))
    })
    await waitFor(() => expect(navigations()).toHaveLength(2))
    expect(navigations()[1]).toMatchObject({ context: { path: "/" } })
  })

  it("follows the agent's /$navigate write without echoing navigate; back tells the agent", async () => {
    renderApp()
    await deliver(surface([{ id: "root", component: "Text", text: "Home" }]))
    expect(await screen.findByText("Home")).toBeInTheDocument()
    await deliver(navigateWrite("/orders"))
    await waitFor(() => expect(window.location.pathname).toBe("/orders"))
    expect(postedActions()).toEqual([])
    await act(async () => {
      window.history.back()
      await new Promise((resolve) => window.addEventListener("popstate", resolve, { once: true }))
    })
    await waitFor(() => expect(postedActions()).toHaveLength(1))
    expect(postedActions()[0]).toMatchObject({ name: "navigate", context: { path: "/" } })
  })

  it("follows the agent's /$navigate write below the base", async () => {
    window.history.replaceState(null, "", "/admin/")
    renderApp("/admin")
    await deliver(surface([{ id: "root", component: "Text", text: "Admin" }]))
    expect(await screen.findByText("Admin")).toBeInTheDocument()
    await deliver(navigateWrite("/orders"))
    await waitFor(() => expect(window.location.pathname).toBe("/admin/orders"))
    expect(postedActions()).toEqual([])
  })

  it("shows one network toast when an action cannot be sent, and dismisses it", async () => {
    const user = userEvent.setup()
    renderApp()
    await deliver(
      surface([
        { id: "root", component: "Button", child: "label", action: { event: { name: "save" } } },
        { id: "label", component: "Text", text: "Save" },
      ])
    )
    network.messageReplies.push(new TypeError("Failed to fetch"))
    await user.click(await screen.findByRole("button", { name: "Save" }))

    const alert = await screen.findByRole("alert")
    expect(alert).toHaveTextContent("Chyba sítě, požadavek se nepodařilo odeslat")
    const region = screen.getByRole("region", { name: "Oznámení" })
    expect(region).toContainElement(alert)

    await user.click(screen.getByRole("button", { name: "Zavřít oznámení" }))
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
  })

  it("shows a toast when the session handshake fails", async () => {
    network.handshakeError = new TypeError("Failed to fetch")
    renderApp()
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Chyba sítě, požadavek se nepodařilo odeslat"
    )
    network.handshakeError = undefined
  })

  it("covers the page with a busy overlay when an action is pending for 300 ms", async () => {
    const user = userEvent.setup()
    renderApp()
    await deliver(
      surface([
        { id: "root", component: "Button", child: "label", action: { event: { name: "save" } } },
        { id: "label", component: "Text", text: "Save" },
      ])
    )
    expect(screen.queryByTestId("busy-overlay")).not.toBeInTheDocument()

    let release: (() => void) | undefined
    network.messageReplies.push(
      () =>
        new Promise<Response>((resolve) => {
          release = () => resolve(jsonResponse([]))
        })
    )
    await user.click(await screen.findByRole("button", { name: "Save" }))

    // Not at once: a quick reply would only flash it.
    expect(screen.queryByTestId("busy-overlay")).not.toBeInTheDocument()
    const overlay = await screen.findByTestId("busy-overlay", {}, { timeout: 2000 })
    expect(overlay).toHaveAttribute("role", "status")
    expect(overlay).toHaveClass("fixed", "inset-0")
    await waitFor(() => expect(release).toBeDefined())
    await act(async () => release?.())
    await waitFor(() => expect(screen.queryByTestId("busy-overlay")).not.toBeInTheDocument())
  })

  it("formatString's getLocale() follows the client locale (cs-CZ)", async () => {
    renderApp()
    await deliver(
      surface([
        {
          id: "root",
          component: "Text",
          text: {
            "@call": "formatString",
            args: { value: "Locale: ${getLocale()}" },
          },
        },
      ])
    )
    expect(await screen.findByText("Locale: cs-CZ")).toBeInTheDocument()
  })

  it("hides the floating connection badge in shell mode (the TopBar shows it)", async () => {
    renderApp()
    await deliver([
      {
        version: "1.0",
        createSurface: { surfaceId: "app-shell", catalogId: TSWEBUI_CATALOG_ID },
      },
      {
        version: "1.0",
        updateComponents: {
          surfaceId: "app-shell",
          components: [
            { id: "root", component: "AppShell", content: "main" },
            { id: "main", component: "Text", text: "Main content" },
          ],
        },
      },
    ])
    expect(await screen.findByText("Main content")).toBeInTheDocument()
    expect(document.querySelector("[data-connection-state]")).toBeNull()
    // The AppShell content region is the main landmark and starts with the page heading.
    const main = screen.getByRole("main")
    expect(main).toContainElement(screen.getByText("Main content"))
    expect(main).toContainElement(screen.getByRole("heading", { level: 1, name: PAGE_TITLE }))
  })

  it("toasts send and handshake failures, not stream drops", () => {
    expect(isToastedNetworkError({ kind: "send", error: null })).toBe(true)
    expect(isToastedNetworkError({ kind: "handshake", error: null })).toBe(true)
    expect(isToastedNetworkError({ kind: "stream", error: null })).toBe(false)
  })
})

describe("A2UIApp renderer config", () => {
  const withProbe = discoverSchemas({ includeInternal: true })
  const catalog = buildCatalog(withProbe)
  const bindingMap = buildBindingMap(withProbe)

  /** Test-local _Probe: shows the label and dispatches its action on click. */
  function ActionProbe({ props, api }: WidgetProps<ProbeDef>): ReactNode {
    return (
      <div>
        <span data-testid="label">{props.label ?? ""}</span>
        <button type="button" onClick={() => void api.dispatch(props.action as Action | undefined)}>
          go
        </button>
      </div>
    )
  }

  const registry = createRegistry([defineComponent({ name: "_Probe", impl: ActionProbe })])

  const messages = surface(
    [
      {
        id: "root",
        component: "_Probe",
        label: {
          "@call": "formatString",
          args: { value: "Theme: ${getTheme()}" },
        },
        action: {
          functionCall: { "@call": "setTheme", args: { preference: "dark" } },
        },
      },
    ],
    "s"
  )

  const initialPreference = getThemePreference()

  beforeEach(() => {
    setThemePreference("light")
  })

  afterEach(() => {
    setThemePreference(initialPreference)
    localStorage.removeItem(THEME_STORAGE_KEY)
  })

  it("a functionCall setTheme action switches the app theme", async () => {
    const config = createAppRendererConfig({ registry, bindingMap })
    // AppProviders' RendererProvider overrides the harness's static one with the app config.
    const h = await renderA2UI(messages, {
      registry,
      catalog,
      bindingMap,
      functions: config.functions,
      wrapper: ({ children }: { children?: ReactNode }) => (
        <AppProviders config={config}>{children}</AppProviders>
      ),
    })
    expect(screen.getByTestId("label")).toHaveTextContent("Theme: light")
    expect(document.documentElement.classList.contains("dark")).toBe(false)

    await h.user.click(screen.getByRole("button", { name: "go" }))

    expect(getTheme()).toBe("dark")
    expect(document.documentElement.classList.contains("dark")).toBe(true)
    expect(document.documentElement.style.colorScheme).toBe("dark")
    expect(screen.getByTestId("label")).toHaveTextContent("Theme: dark")
    expect(h.dispatched).toEqual([])
    expectNoRenderErrors(h)
  })
})
