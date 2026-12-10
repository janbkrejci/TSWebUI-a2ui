/** Function calls in both directions over the HTTP sessions (VD7). */
import { BASIC_CATALOG_ID, TSWEBUI_CATALOG_ID } from "@tswebui/protocol/constants"
import { agentFunctions, RpcError } from "@tswebui/protocol/rpc"
import type { RendererToAgentMessage } from "@tswebui/protocol/types"
import { describe, expect, it, vi } from "vitest"
import { msg } from "../msg"
import { SessionStore } from "../session"
import type { Batch, Scenario } from "../types"
import { createAgentApp } from "./app"

const version = "1.0"
const json = { "content-type": "application/json" }

const scenario: Scenario = {
  name: "functions",
  start: () => [
    msg.surface("s"),
    msg.components("s", [{ id: "root", component: "Text", text: "" }]),
  ],
  onAction: async (_action, ctx) => [msg.data("s", "/zone", await ctx.callRenderer("getTimeZone"))],
  onFunction: agentFunctions({
    stock: (args) => ({ sku: args.sku ?? null, count: 3 }),
    refuse: () => {
      throw new RpcError("INVALID_FUNCTION_CALL", "No")
    },
  }),
}

async function open() {
  const sessions = new SessionStore()
  const app = createAgentApp({ agent: scenario, sessions })
  const created = await app.request("/a2ui/sessions", {
    method: "POST",
    headers: json,
    body: JSON.stringify({
      metadata: {
        a2uiRendererCapabilities: {
          "1.0": { supportedCatalogIds: [BASIC_CATALOG_ID, TSWEBUI_CATALOG_ID] },
        },
      },
    }),
  })
  const { sessionId } = (await created.json()) as { sessionId: string }
  const post = async (message: RendererToAgentMessage): Promise<Batch> => {
    const res = await app.request(`/a2ui/sessions/${sessionId}/messages`, {
      method: "POST",
      headers: json,
      body: JSON.stringify({ messages: [message] }),
    })
    expect(res.status).toBe(200)
    return (await res.json()) as Batch
  }
  const pushed: Batch = []
  sessions
    .get(sessionId)
    ?.attach(
      { send: (_seq, batch) => void pushed.push(...batch), reset: () => {}, close: () => {} },
      null
    )
  /** The id of the newest pushed `callRendererFunction`. */
  const callId = () =>
    vi.waitFor(() => {
      const last = pushed.at(-1)
      if (last === undefined || !("callRendererFunction" in last)) throw new Error("no call")
      return last.callRendererFunction.functionCallId
    })
  return { sessions, sessionId, post, callId }
}

describe("function calls over HTTP", () => {
  it("an action handler waits for a renderer function", { timeout: 30_000 }, async () => {
    const { post, callId } = await open()
    const reply = post({
      version,
      action: {
        name: "go",
        surfaceId: "s",
        sourceComponentId: "root",
        timestamp: "2026-01-01T00:00:00.000Z",
        context: {},
      },
    })
    const functionCallId = await callId()
    expect(
      await post({ version, rendererFunctionResponse: { functionCallId, value: "UTC" } })
    ).toEqual([])
    expect(await reply).toEqual([msg.data("s", "/zone", "UTC")])
  })

  it("answers the renderer's calls in the POST reply", { timeout: 30_000 }, async () => {
    const { post } = await open()
    const ask = (name: string) =>
      post({
        version,
        callAgentFunction: {
          surfaceId: "s",
          functionCallId: "c1",
          callFunction: { "@call": name, args: { sku: "A" } },
        },
      })
    expect(await ask("stock")).toEqual([msg.functionResult("c1", { sku: "A", count: 3 })])
    expect(await ask("refuse")).toEqual([msg.functionError("c1", "INVALID_FUNCTION_CALL", "No")])
    expect(await ask("other")).toEqual([
      msg.functionError("c1", "UNKNOWN_FUNCTION", "Unknown function: other"),
    ])
  })

  it("the host's call fails with the renderer's error, a timeout or the end of the session", {
    timeout: 30_000,
  }, async () => {
    const { sessions, sessionId, post, callId } = await open()
    const refused = sessions.callRenderer(sessionId, "getLocale")
    const error = { code: "INVALID_FUNCTION_CALL", message: "no" }
    const functionCallId = await callId()
    await Promise.all([
      expect(refused).rejects.toMatchObject(error),
      post({ version, rendererFunctionResponse: { functionCallId, error } }),
    ])
    await expect(
      sessions.callRenderer(sessionId, "getLocale", {}, { timeoutMs: 5 })
    ).rejects.toMatchObject({ code: "TIMEOUT" })
    const waiting = sessions.callRenderer(sessionId, "getLocale")
    sessions.close(sessionId)
    await expect(waiting).rejects.toMatchObject({ code: "CANCELLED" })
    await expect(sessions.callRenderer(sessionId, "getLocale")).rejects.toMatchObject({
      code: "DISPOSED",
    })
  })

  it("a call with invalid arguments is refused before it is sent", {
    timeout: 30_000,
  }, async () => {
    const { sessions, sessionId } = await open()
    await expect(
      sessions.callRenderer(sessionId, "navigate", { path: "no-slash" })
    ).rejects.toThrow("Invalid outgoing batch")
  })
})
