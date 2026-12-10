import { renderHook } from "@testing-library/react"
import { BASIC_CATALOG_ID, TSWEBUI_CATALOG_ID } from "@tswebui/protocol/constants"
import type { FetchLike } from "@tswebui/renderer/core/transport/sse"
import { StrictMode } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { httpConnection, originOf } from "./connection"
import {
  CLIENT_CATALOGS,
  createAppSession,
  loadAppValidator,
  NO_VALIDATION,
  useAppSession,
} from "./session"
import { createFakeNetwork } from "./testing"

const network = createFakeNetwork()

afterEach(() => {
  network.close()
  network.sources.length = 0
  network.requests.length = 0
})

describe("createAppSession", () => {
  it("announces the basic and TSWebUI catalogs", () => {
    expect(CLIENT_CATALOGS.map((c) => c.catalogId)).toEqual([BASIC_CATALOG_ID, TSWEBUI_CATALOG_ID])
  })

  it("loads the catalog validator once, and it refuses an invalid message", async () => {
    const load = loadAppValidator()
    expect(loadAppValidator()).toBe(load)
    const validator = await load
    const invalid = {
      version: "1.0",
      updateComponents: {
        surfaceId: "main",
        components: [{ id: "root", component: "Text", text: 42 }],
      },
    }
    expect(validator.validateServerMessage(invalid, TSWEBUI_CATALOG_ID).valid).toBe(false)
    expect(NO_VALIDATION.validateServerMessage(invalid, TSWEBUI_CATALOG_ID).valid).toBe(true)
  })

  it("creates the client without validation unless a validator is given", () => {
    const session = createAppSession({
      connection: httpConnection("http://srv/a2ui", {
        fetch: network.fetch,
        eventSource: network.eventSource,
      }),
    })
    const reportError = vi.spyOn(session.client, "reportError")
    session.client.applyBatch([
      { version: "1.0", createSurface: { surfaceId: "main", catalogId: TSWEBUI_CATALOG_ID } },
      {
        version: "1.0",
        updateComponents: {
          surfaceId: "main",
          components: [{ id: "root", component: "Text", text: 42 }],
        },
      },
    ])
    expect(reportError).not.toHaveBeenCalled()
    session.dispose()
  })

  it("clears the store when the session is lost and closes on dispose", async () => {
    const onNetworkError = vi.fn()
    const session = createAppSession({
      connection: httpConnection("http://srv/a2ui", {
        fetch: network.fetch,
        eventSource: network.eventSource,
        backoffInitialMs: 1,
      }),
      getPath: () => "/orders",
      onNetworkError,
    })
    const reset = vi.spyOn(session.client.store, "reset")
    void session.client.init()
    await vi.waitFor(() => expect(network.sources.length).toBe(1))
    expect(network.requests[0]?.url).toBe("http://srv/a2ui/sessions")
    expect(network.requests[0]?.body).toHaveProperty("path", "/orders")
    const source = network.latest()
    source.open()
    source.readyState = 2
    source.onerror?.(new Event("error"))
    expect(reset).toHaveBeenCalledTimes(1)

    session.dispose()
    expect(session.transport.connection.getState()).toBe("offline")
    expect(onNetworkError).not.toHaveBeenCalled()
  })
})

/** Wraps the fake network with the server's view: which sessions are alive. */
function liveSessions(gate?: Promise<void>) {
  const live = new Set<string>()
  const state = { handshakes: 0, live }
  const fetch: FetchLike = async (url, init) => {
    if (init?.method === "DELETE") {
      live.delete(decodeURIComponent(url.split("/").at(-1) ?? ""))
      return new Response(null, { status: 204 })
    }
    if (url.endsWith("/sessions")) {
      state.handshakes++
      const res = await network.fetch(url, init)
      live.add(((await res.clone().json()) as { sessionId: string }).sessionId)
      await gate
      return res
    }
    return network.fetch(url, init)
  }
  return { state, fetch }
}

describe("useAppSession", () => {
  it("keeps one live session under StrictMode and closes it on unmount", async () => {
    const { state, fetch } = liveSessions()
    const connection = httpConnection("http://srv/a2ui", {
      fetch,
      eventSource: network.eventSource,
    })
    const { result, unmount } = renderHook(() => useAppSession({ connection }), {
      wrapper: StrictMode,
    })
    await vi.waitFor(() => expect(network.sources.length).toBe(1))
    expect(state.handshakes).toBe(1)
    expect(state.live.size).toBe(1)
    expect(result.current).not.toBeNull()
    expect(network.latest().url).toBe(`http://srv/a2ui/sessions/${[...state.live][0]}/stream`)

    unmount()
    await vi.waitFor(() => expect(state.live.size).toBe(0))
    expect(state.handshakes).toBe(1)
  })

  it("deletes a handshake that resolves after dispose", async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const { state, fetch } = liveSessions(gate)
    const session = createAppSession({
      connection: httpConnection("http://srv/a2ui", { fetch, eventSource: network.eventSource }),
    })
    const init = session.client.init()
    await vi.waitFor(() => expect(state.live.size).toBe(1))
    session.dispose()
    release()
    await init
    await vi.waitFor(() => expect(state.live.size).toBe(0))
    expect(state.handshakes).toBe(1)
    expect(network.sources).toHaveLength(0)
  })
})

describe("httpConnection", () => {
  it("keys the session by the endpoint and serves the agent's other services from its origin", () => {
    expect(httpConnection().key).toBe("http:/a2ui")
    expect(httpConnection("/a2ui").agentBaseUrl).toBe("")
    expect(httpConnection("http://agent:8787/a2ui").agentBaseUrl).toBe("http://agent:8787")
    expect(originOf("not a url")).toBe("")
  })
})
