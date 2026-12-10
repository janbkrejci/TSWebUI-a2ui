import { act, render, screen, waitFor } from "@testing-library/react"
import { defineBindingMap } from "@tswebui/protocol/bindingMap"
import { BASIC_CATALOG_ID } from "@tswebui/protocol/constants"
import type { RendererActionMessage } from "@tswebui/protocol/types"
import { type CatalogJson, createValidator } from "@tswebui/protocol/validate"
import type { ReactNode } from "react"
import { afterEach, describe, expect, it } from "vitest"
import { axe } from "vitest-axe"
import { A2UIClient, type SessionLike } from "../core/client"
import { type ConnectionAware, ConnectionStatus } from "../core/connection"
import { createBasicFunctionRegistry } from "../core/functions/basic/index"
import { Surface } from "../core/surface"
import { LocalSession } from "../core/transport/local"
import {
  A2UIClientProvider,
  useA2UIClient,
  useConnectionState,
  usePendingActions,
} from "./clientContext"
import { RendererProvider } from "./hooks"
import { createRegistry, defineComponent } from "./registry"
import {
  classifySurfaces,
  ShellContentSlot,
  ShellHeadingSlot,
  ShellHost,
  type ShellHostProps,
  useShellEmbedded,
} from "./ShellHost"
import type { WidgetProps } from "./types"
import { WindowLayerOutlet, WindowLayerProvider, WindowPortal } from "./windowLayer"

const CATALOG_ID = "https://example.com/shellhost-test/catalog.json"

const catalog: CatalogJson = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: CATALOG_ID,
  catalogId: CATALOG_ID,
  $defs: {
    anyComponent: {
      type: "object",
      properties: {
        id: { type: "string" },
        component: { enum: ["AppShell", "Window", "Text"] },
      },
      required: ["id", "component"],
      additionalProperties: true,
    },
    anyFunction: { $ref: `${BASIC_CATALOG_ID}#/$defs/anyFunction` },
  },
}

const validator = createValidator({ catalogs: [catalog] })

const AppShell = defineComponent({
  name: "AppShell",
  impl: ({ api, children }: WidgetProps) => (
    <div data-testid={`shell-${api.surfaceId}`} style={{ position: "relative" }}>
      <main data-testid={`region-${api.surfaceId}`} style={{ position: "relative" }}>
        <ShellHeadingSlot />
        <span data-testid={`embedded-${api.surfaceId}`}>{String(useShellEmbedded())}</span>
        <div data-testid={`own-${api.surfaceId}`}>{children}</div>
        <ShellContentSlot />
      </main>
    </div>
  ),
})

const Window = defineComponent({
  name: "Window",
  impl: ({ def, props }: WidgetProps<{ title?: unknown }>) => (
    <WindowPortal>
      <section data-testid={`win-${def.id}`}>{String(props.title ?? "")}</section>
    </WindowPortal>
  ),
})

const Text = defineComponent({
  name: "Text",
  impl: ({ props }: WidgetProps<{ text?: unknown }>) => (
    <p>
      {String(props.text ?? "")}
      <ShellHeadingSlot />
    </p>
  ),
})

const registry = createRegistry([AppShell, Window, Text] as never[])
const rendererConfig = {
  registry,
  bindingMap: defineBindingMap({
    AppShell: [{ path: "children", kind: "childList" }],
    Window: [{ path: "title", kind: "dynamic" }],
    Text: [{ path: "text", kind: "dynamic" }],
  }),
  functions: createBasicFunctionRegistry(),
}

const createSurface = (surfaceId: string) => ({
  version: "1.0",
  createSurface: { surfaceId, catalogId: CATALOG_ID },
})
const components = (surfaceId: string, list: object[]) => ({
  version: "1.0",
  updateComponents: { surfaceId, components: list },
})
const deleteSurface = (surfaceId: string) => ({
  version: "1.0",
  deleteSurface: { surfaceId },
})
const textRoot = (surfaceId: string, text = surfaceId) =>
  components(surfaceId, [{ id: "root", component: "Text", text }])
const shellRoot = (surfaceId: string, children: object[] = []) =>
  components(surfaceId, [
    { id: "root", component: "AppShell", children: children.map((c) => (c as { id: string }).id) },
    ...children,
  ])

const clients: A2UIClient[] = []
afterEach(() => {
  for (const client of clients.splice(0)) client.dispose()
})

function newClient(session: SessionLike): A2UIClient {
  const client = new A2UIClient({ session, validator, catalogs: [{ catalogId: CATALOG_ID }] })
  clients.push(client)
  return client
}

async function mount(initial: readonly unknown[] = [], hostProps: ShellHostProps = {}) {
  const session = new LocalSession({ initial })
  const client = newClient(session)
  const view = render(
    <A2UIClientProvider client={client} session={session}>
      <RendererProvider config={rendererConfig}>
        <ShellHost {...hostProps} />
      </RendererProvider>
    </A2UIClientProvider>
  )
  await act(async () => {
    await client.init()
  })
  const apply = (...messages: unknown[]) => act(() => client.applyBatch(messages))
  return { client, view, apply }
}

const q = (selector: string): Element | null => document.querySelector(selector)
const all = (selector: string): Element[] => [...document.querySelectorAll(selector)]
const surfaceIds = (container: Element | null): string[] =>
  [...(container?.querySelectorAll('[data-a2ui-placement="content"]') ?? [])].map(
    (el) => el.getAttribute("data-a2ui-surface") ?? ""
  )

describe("classifySurfaces", () => {
  const surface = (id: string, component?: string): Surface => {
    const s = new Surface({ id, catalogId: CATALOG_ID })
    if (component !== undefined) s.upsertComponents([{ id: "root", component }])
    return s
  }

  it("picks the latest AppShell and keeps the rest in creation order", () => {
    const a = surface("a", "Text")
    const s1 = surface("s1", "AppShell")
    const pending = surface("p")
    const s2 = surface("s2", "AppShell")
    const w = surface("w", "Window")
    const result = classifySurfaces([a, s1, pending, s2, w])
    expect(result.shell).toBe(s2)
    expect(result.content).toEqual([a, s1, w])
  })

  it("has no shell without an AppShell root and leaves pending surfaces out", () => {
    const a = surface("a", "Text")
    const pending = surface("p")
    expect(classifySurfaces([pending, a])).toEqual({ shell: undefined, content: [a] })
  })
})

describe("ShellHost", () => {
  it("classifies surfaces once their root exists", async () => {
    const { apply, view } = await mount([createSurface("a")])
    expect(all("[data-a2ui-surface]")).toHaveLength(0)
    await apply(textRoot("a"))
    const node = q('[data-a2ui-surface="a"]')
    expect(node).toHaveAttribute("data-a2ui-placement", "content")
    expect(q('[data-a2ui-placement="plain"]')?.contains(node)).toBe(true)
    expect(await axe(view.container)).toHaveNoViolations()
    await apply(createSurface("s"), shellRoot("s"))
    expect(q('[data-a2ui-surface="s"]')).toHaveAttribute("data-a2ui-placement", "shell")
    expect(q('[data-a2ui-placement="plain"]')).toBeNull()
  })

  it("stacks content surfaces in creation order after the shell's own content", async () => {
    await mount([
      createSurface("a"),
      textRoot("a"),
      createSurface("s"),
      shellRoot("s", [{ id: "own", component: "Text", text: "own content" }]),
      createSurface("b"),
      textRoot("b"),
    ])
    const slot = q("[data-a2ui-shell-slot]")
    expect(surfaceIds(slot)).toEqual(["a", "b"])
    // Content surfaces start a fresh ancestor set: no false cycle below the shell's root.
    expect(screen.getByText("a")).toBeInTheDocument()
    expect(q("[data-a2ui-cycle]")).toBeNull()
    const region = screen.getByTestId("region-s")
    expect(region.contains(slot)).toBe(true)
    const own = screen.getByText("own content")
    expect(
      own.compareDocumentPosition(slot as Node) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy()
  })

  it("uses the latest of two shells and renders the older one as content", async () => {
    await mount([createSurface("s1"), shellRoot("s1"), createSurface("s2"), shellRoot("s2")])
    expect(q('[data-a2ui-surface="s2"]')).toHaveAttribute("data-a2ui-placement", "shell")
    const slot = q("[data-a2ui-shell-slot]")
    expect(surfaceIds(slot)).toEqual(["s1"])
    expect(screen.getByTestId("shell-s1")).toBeInTheDocument()
    expect(all("[data-a2ui-shell-slot]")).toHaveLength(1)
    await waitFor(() => expect(all('[data-a2ui-window-layer="region"]')).toHaveLength(1))
    expect(screen.getByTestId("region-s2").contains(q('[data-a2ui-window-layer="region"]'))).toBe(
      true
    )
  })

  it("falls back to the previous shell, then to plain mode, when shells are deleted", async () => {
    const { apply } = await mount([
      createSurface("s1"),
      shellRoot("s1"),
      createSurface("a"),
      textRoot("a"),
      createSurface("s2"),
      shellRoot("s2"),
      createSurface("b"),
      textRoot("b"),
    ])
    expect(surfaceIds(q("[data-a2ui-shell-slot]"))).toEqual(["s1", "a", "b"])
    await apply(deleteSurface("s2"))
    expect(q('[data-a2ui-surface="s1"]')).toHaveAttribute("data-a2ui-placement", "shell")
    expect(surfaceIds(q("[data-a2ui-shell-slot]"))).toEqual(["a", "b"])
    await apply(deleteSurface("s1"))
    expect(surfaceIds(q('[data-a2ui-placement="plain"]'))).toEqual(["a", "b"])
    expect(q("[data-a2ui-shell-slot]")).toBeNull()
    expect(q('[data-a2ui-window-layer="region"]')).toBeNull()
  })

  it("portals windows into the viewport layer or the shell content region", async () => {
    const { apply } = await mount()
    await apply(
      createSurface("p"),
      components("p", [{ id: "root", component: "Window", title: "plain" }])
    )
    await waitFor(() =>
      expect(
        q('[data-a2ui-window-layer="viewport"]')?.contains(screen.getByTestId("win-root"))
      ).toBe(true)
    )
    await apply(
      createSurface("s"),
      shellRoot("s", [{ id: "w2", component: "Window", title: "in shell" }])
    )
    await waitFor(() => {
      const region = q('[data-a2ui-window-layer="region"]')
      expect(region?.contains(screen.getByTestId("win-root"))).toBe(true)
      expect(region?.contains(screen.getByTestId("win-w2"))).toBe(true)
    })
    expect(screen.getByTestId("region-s").contains(q('[data-a2ui-window-layer="region"]'))).toBe(
      true
    )
    await apply(deleteSurface("s"))
    await waitFor(() =>
      expect(
        q('[data-a2ui-window-layer="viewport"]')?.contains(screen.getByTestId("win-root"))
      ).toBe(true)
    )
    expect(q('[data-a2ui-window-layer="region"]')).toBeNull()
  })

  it("switches the mode when a root changes its type", async () => {
    const { apply } = await mount([createSurface("a"), textRoot("a")])
    expect(q('[data-a2ui-placement="plain"]')).not.toBeNull()
    await apply(shellRoot("a"))
    expect(q('[data-a2ui-surface="a"]')).toHaveAttribute("data-a2ui-placement", "shell")
    await apply(textRoot("a"))
    expect(q('[data-a2ui-surface="a"]')).toHaveAttribute("data-a2ui-placement", "content")
  })

  const heading = <h1>App title</h1>

  it("renders plain mode as the main landmark that starts with the heading", async () => {
    await mount([createSurface("a"), textRoot("a")], { heading })
    const main = screen.getByRole("main")
    expect(main).toHaveAttribute("data-a2ui-placement", "plain")
    expect(main.firstElementChild).toBe(screen.getByRole("heading", { name: "App title" }))
    expect(main.contains(q('[data-a2ui-surface="a"]'))).toBe(true)
  })

  it("renders no main landmark and no heading when embedded in plain mode", async () => {
    await mount([createSurface("a"), textRoot("a")], { heading, embedded: true })
    expect(screen.queryByRole("main")).toBeNull()
    expect(screen.queryByRole("heading")).toBeNull()
    expect(q('[data-a2ui-placement="plain"]')?.tagName).toBe("DIV")
  })

  it("passes the heading to ShellHeadingSlot only in shell mode", async () => {
    const { apply } = await mount([createSurface("a"), textRoot("a")], { heading })
    // Plain mode: the host renders the heading itself, the content surface's slot renders nothing.
    expect(screen.getAllByRole("heading", { name: "App title" })).toHaveLength(1)
    await apply(createSurface("s"), shellRoot("s"))
    const region = screen.getByTestId("region-s")
    expect(screen.getAllByRole("heading", { name: "App title" })).toHaveLength(1)
    expect(region.firstElementChild).toBe(screen.getByRole("heading", { name: "App title" }))
    expect(q('[data-a2ui-placement="plain"]')).toBeNull()
  })

  it("tells the shell whether the host is embedded", async () => {
    await mount([createSurface("s"), shellRoot("s")])
    expect(screen.getByTestId("embedded-s")).toHaveTextContent("false")
  })

  it("tells an embedded shell so and gives it no heading", async () => {
    await mount([createSurface("s"), shellRoot("s")], { heading, embedded: true })
    expect(screen.getByTestId("embedded-s")).toHaveTextContent("true")
    expect(screen.queryByRole("heading")).toBeNull()
  })

  it("opens the windows of an embedded host in the surrounding window layer", async () => {
    const { client, view: alone } = await mount([
      createSurface("w"),
      components("w", [{ id: "root", component: "Window", title: "embedded" }]),
    ])
    alone.unmount()
    const host = (embedded: boolean) => (
      <RendererProvider config={rendererConfig}>
        <WindowLayerProvider>
          <WindowLayerOutlet />
          <ShellHost store={client.store} embedded={embedded} />
        </WindowLayerProvider>
      </RendererProvider>
    )
    const inRegion = () =>
      q('[data-a2ui-window-layer="region"]')?.contains(screen.getByTestId("win-root"))
    const view = render(host(true))
    await waitFor(() => expect(inRegion()).toBe(true))
    view.rerender(host(false))
    await waitFor(() => expect(inRegion()).toBe(false))
  })

  it("throws without a store or a provider", () => {
    const quiet = (event: ErrorEvent) => event.preventDefault()
    window.addEventListener("error", quiet)
    try {
      expect(() =>
        render(
          <RendererProvider config={rendererConfig}>
            <ShellHost />
          </RendererProvider>
        )
      ).toThrow("ShellHost needs a store or an A2UIClientProvider")
    } finally {
      window.removeEventListener("error", quiet)
    }
  })
})

function ConnectionProbe(): ReactNode {
  return <span data-testid="connection">{useConnectionState()}</span>
}

function PendingProbe(): ReactNode {
  return <span data-testid="pending">{usePendingActions()}</span>
}

const connectionText = () => screen.getByTestId("connection").textContent

describe("clientContext", () => {
  it("reports online for a LocalSession and for no session", () => {
    const session = new LocalSession()
    const client = newClient(session)
    const view = render(
      <A2UIClientProvider client={client} session={session}>
        <ConnectionProbe />
      </A2UIClientProvider>
    )
    expect(connectionText()).toBe("online")
    view.rerender(
      <A2UIClientProvider client={client}>
        <ConnectionProbe />
      </A2UIClientProvider>
    )
    expect(connectionText()).toBe("online")
  })

  it("follows the connection state of a transport", () => {
    const connection = new ConnectionStatus("connecting")
    const session: SessionLike & ConnectionAware = {
      initial: () => [],
      send: () => [],
      connection,
    }
    const client = newClient(session)
    const view = render(
      <A2UIClientProvider client={client} session={session}>
        <ConnectionProbe />
      </A2UIClientProvider>
    )
    expect(connectionText()).toBe("connecting")
    act(() => connection.set("online"))
    expect(connectionText()).toBe("online")
    act(() => connection.set("reconnecting"))
    expect(connectionText()).toBe("reconnecting")
    act(() => connection.set("offline"))
    expect(connectionText()).toBe("offline")

    const explicit = new ConnectionStatus("reconnecting")
    view.rerender(
      <A2UIClientProvider client={client} session={session} connection={explicit}>
        <ConnectionProbe />
      </A2UIClientProvider>
    )
    expect(connectionText()).toBe("reconnecting")
    act(() => connection.set("online"))
    expect(connectionText()).toBe("reconnecting")
  })

  it("counts pending actions around a dispatch", async () => {
    let reply: ((batch: readonly unknown[]) => void) | undefined
    const session: SessionLike = {
      initial: () => [],
      send: () =>
        new Promise<readonly unknown[]>((resolve) => {
          reply = resolve
        }),
    }
    const client = newClient(session)
    render(
      <A2UIClientProvider client={client} session={session}>
        <PendingProbe />
      </A2UIClientProvider>
    )
    await act(async () => {
      await client.init()
    })
    expect(screen.getByTestId("pending")).toHaveTextContent("0")
    const message: RendererActionMessage = {
      version: "1.0",
      action: {
        name: "save",
        surfaceId: "main",
        sourceComponentId: "btn",
        timestamp: "2026-01-02T03:04:05.000Z",
        context: {},
      },
    }
    let done: Promise<void> | undefined
    act(() => {
      done = client.dispatch(message)
    })
    expect(screen.getByTestId("pending")).toHaveTextContent("1")
    await act(async () => {
      reply?.([])
      await done
    })
    expect(screen.getByTestId("pending")).toHaveTextContent("0")
  })

  it("throws outside the provider", () => {
    function Probe(): ReactNode {
      useA2UIClient()
      return null
    }
    const quiet = (event: ErrorEvent) => event.preventDefault()
    window.addEventListener("error", quiet)
    try {
      expect(() => render(<Probe />)).toThrow("A2UIClientProvider is missing")
      expect(() => render(<PendingProbe />)).toThrow("A2UIClientProvider is missing")
      expect(() => render(<ConnectionProbe />)).toThrow("A2UIClientProvider is missing")
    } finally {
      window.removeEventListener("error", quiet)
    }
  })
})
