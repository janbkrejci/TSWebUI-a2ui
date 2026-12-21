import { act, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { getLanguage, setLocale } from "@tswebui/catalog/runtime/locale"
import type { A2UIAgent, AgentContext } from "@tswebui/protocol/agent"
import { TSWEBUI_CATALOG_ID } from "@tswebui/protocol/constants"
import { agentFunctions } from "@tswebui/protocol/rpc"
import type {
  ActionPayload,
  AgentToRendererMessage,
  CallRendererFunctionMessage,
} from "@tswebui/protocol/types"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { A2UIApp } from "./A2UIApp"
import type { TransportHooks } from "./connection"
import { InProcessTransport, inProcessConnection } from "./inProcess"

const v = "1.0" as const

const page = (text: string): AgentToRendererMessage[] => [
  { version: v, createSurface: { surfaceId: "main", catalogId: TSWEBUI_CATALOG_ID } },
  {
    version: v,
    updateComponents: {
      surfaceId: "main",
      components: [
        { id: "root", component: "Column", children: ["title", "go"] },
        { id: "title", component: "Text", text },
        {
          id: "go",
          component: "Button",
          child: "go-label",
          action: {
            functionCall: { "@call": "navigate", args: { path: "/orders" } },
          },
        },
        { id: "go-label", component: "Text", text: "Orders" },
      ],
    },
  },
]

const title = (text: string): AgentToRendererMessage[] => [
  {
    version: v,
    updateComponents: { surfaceId: "main", components: [{ id: "title", component: "Text", text }] },
  },
]

function hooks(overrides: Partial<TransportHooks> = {}): TransportHooks {
  return {
    getCapabilities: () => ({ "1.0": { supportedCatalogIds: [TSWEBUI_CATALOG_ID] } }),
    getLocale: () => "cs-CZ",
    getPath: () => "/start",
    onReset: vi.fn(),
    onError: vi.fn(),
    ...overrides,
  }
}

const initialLanguage = getLanguage()

beforeEach(() => {
  setLocale("cs")
  window.history.replaceState(null, "", "/")
})

afterEach(() => {
  vi.useRealTimers()
  setLocale(initialLanguage)
})

describe("inProcessConnection", () => {
  it("keys the connection by the agent", () => {
    const agent: A2UIAgent = { start: () => [], onAction: () => [] }
    expect(inProcessConnection(agent).key).toBe(inProcessConnection(agent).key)
    expect(inProcessConnection({ ...agent }).key).not.toBe(inProcessConnection(agent).key)
    expect(inProcessConnection(agent).agentBaseUrl).toBe("")
  })

  it("renders the agent's page and follows navigation", async () => {
    const seen: string[] = []
    const agent: A2UIAgent = {
      start: (ctx) => {
        seen.push(`start ${ctx.path} ${ctx.locale}`)
        return page("Home")
      },
      onAction: (action) => {
        seen.push(`${action.name} ${String(action.context.path)}`)
        return title(`Page ${String(action.context.path)}`)
      },
    }
    const user = userEvent.setup()
    render(<A2UIApp connection={inProcessConnection(agent)} />)
    // The first render loads the client; under a loaded full run that takes over 1 s.
    expect(await screen.findByText("Home", undefined, { timeout: 10_000 })).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Orders" }))
    expect(await screen.findByText("Page /orders")).toBeInTheDocument()
    expect(window.location.pathname).toBe("/orders")
    expect(seen).toEqual(["start / cs-CZ", "navigate /orders"])
  })
})

describe("InProcessTransport", () => {
  it("passes the session context and copies messages both ways", async () => {
    let context: AgentContext | undefined
    const reply = title("Reply")
    let received: ActionPayload | undefined
    const agent: A2UIAgent = {
      start: (ctx) => {
        context = ctx
        return page("Start")
      },
      onAction: (action) => {
        received = action
        return reply
      },
    }
    const transport = new InProcessTransport(agent, hooks())
    await transport.initial()
    expect(transport.connection.getState()).toBe("online")
    expect(context?.path).toBe("/start")
    expect(context?.locale).toBe("cs-CZ")
    expect(context?.capabilities).toEqual({ "1.0": { supportedCatalogIds: [TSWEBUI_CATALOG_ID] } })

    const action: ActionPayload = {
      name: "go",
      surfaceId: "main",
      sourceComponentId: "root",
      timestamp: new Date(0).toISOString(),
      context: { n: 1 },
    }
    const dataModel = { version: v, surfaces: { main: { x: 1 } } }
    const batch = await transport.send({ version: v, action }, { a2uiRendererDataModel: dataModel })
    expect(batch).toEqual(reply)
    expect(batch).not.toBe(reply)
    expect(received).toEqual(action)
    expect(received).not.toBe(action)
    expect(context?.dataModel).toEqual(dataModel)
  })

  it("answers client errors through onError, else with an empty batch", async () => {
    const error = { code: "X", surfaceId: "main", message: "boom" }
    const withHandler = new InProcessTransport(
      { start: () => [], onAction: () => [], onError: () => title("Fixed") },
      hooks()
    )
    expect(await withHandler.send({ version: v, error })).toEqual(title("Fixed"))
    const without = new InProcessTransport({ start: () => [], onAction: () => [] }, hooks())
    expect(await without.send({ version: v, error })).toEqual([])
  })

  it("reports a throwing agent and goes offline when start fails", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {})
    const onError = vi.fn()
    const failing = new InProcessTransport(
      {
        start: () => {
          throw new Error("no start")
        },
        onAction: () => {
          throw new Error("no action")
        },
      },
      hooks({ onError })
    )
    expect(await failing.initial()).toEqual([])
    expect(failing.connection.getState()).toBe("offline")
    expect(
      await failing.send({
        version: v,
        action: {
          name: "a",
          surfaceId: "s",
          sourceComponentId: "c",
          timestamp: new Date(0).toISOString(),
          context: {},
        },
      })
    ).toEqual([])
    expect(onError.mock.calls.map(([e]) => e.kind)).toEqual(["handshake", "send"])
    spy.mockRestore()
  })

  it("streams pushes and session timers until close", async () => {
    vi.useFakeTimers()
    const spy = vi.spyOn(console, "error").mockImplementation(() => {})
    let ctx: AgentContext | undefined
    const transport = new InProcessTransport(
      {
        start: (c) => {
          ctx = c
          return []
        },
        onAction: () => [],
      },
      hooks()
    )
    await transport.initial()
    const iterator = transport.stream()[Symbol.asyncIterator]()
    const ticks: number[] = []
    ctx?.setTimeout(() => ctx?.push(title("Later")), 10)
    const interval = ctx?.setInterval(() => ticks.push(1), 5) ?? 0
    ctx?.setTimeout(() => {
      throw new Error("timer")
    }, 1)
    await act(async () => {
      vi.advanceTimersByTime(12)
    })
    expect((await iterator.next()).value).toEqual(title("Later"))
    expect(ticks).toHaveLength(2)
    ctx?.clearTimer(interval)
    ctx?.clearTimer(999)
    vi.advanceTimersByTime(20)
    expect(ticks).toHaveLength(2)

    const pending = ctx?.setTimeout(() => ticks.push(9), 5)
    transport.close()
    transport.close()
    expect(pending).toBeGreaterThan(0)
    vi.advanceTimersByTime(20)
    expect(ticks).toHaveLength(2)
    expect(ctx?.signal.aborted).toBe(true)
    expect(ctx?.setTimeout(() => {}, 1)).toBe(0)
    ctx?.push(title("Ignored"))
    expect((await iterator.next()).done).toBe(true)
    expect(transport.connection.getState()).toBe("offline")
    expect(transport.context).toBe(ctx)
    expect(spy).toHaveBeenCalled()
    spy.mockRestore()
  })
})

describe("function calls", () => {
  it("run in both directions", async () => {
    let ctx: AgentContext | undefined
    const transport = new InProcessTransport(
      {
        start: (c) => {
          ctx = c
          return []
        },
        onAction: () => [],
        onFunction: agentFunctions({ double: (args) => Number(args.n) * 2 }),
      },
      hooks()
    )
    await transport.initial()
    const call = { surfaceId: "s", functionCallId: "c1" }
    expect(
      await transport.send({
        version: v,
        callAgentFunction: { ...call, callFunction: { "@call": "double", args: { n: 2 } } },
      })
    ).toEqual([{ version: v, agentFunctionResponse: { functionCallId: "c1", value: 4 } }])

    const iterator = transport.stream()[Symbol.asyncIterator]()
    const locale = ctx?.callRenderer("getLocale")
    const [pushed] = (await iterator.next()).value as [CallRendererFunctionMessage]
    const { functionCallId } = pushed.callRendererFunction
    await transport.send({
      version: v,
      rendererFunctionResponse: { functionCallId, value: "cs-CZ" },
    })
    await expect(locale).resolves.toBe("cs-CZ")

    const open = ctx?.callRenderer("getLocale")
    transport.close()
    await expect(open).rejects.toMatchObject({ code: "CANCELLED" })
  })

  it("the app answers a call of the agent's first batch", async () => {
    let result: Promise<unknown> | undefined
    render(
      <A2UIApp
        connection={inProcessConnection({
          start: (ctx) => {
            result = ctx.callRenderer("getLocale")
            return page("Home")
          },
          onAction: () => [],
        })}
      />
    )
    // The first render loads the client; under a loaded full run that takes over 1 s.
    expect(await screen.findByText("Home", undefined, { timeout: 10_000 })).toBeInTheDocument()
    await expect(result).resolves.toBe("cs-CZ")
  })
})

describe("in-process agent via waitFor", () => {
  it("shows pushes from the agent", async () => {
    let ctx: AgentContext | undefined
    render(
      <A2UIApp
        connection={inProcessConnection({
          start: (c) => {
            ctx = c
            return page("Before")
          },
          onAction: () => [],
        })}
      />
    )
    expect(await screen.findByText("Before")).toBeInTheDocument()
    act(() => ctx?.push(title("After")))
    await waitFor(() => expect(screen.getByText("After")).toBeInTheDocument())
  })
})
