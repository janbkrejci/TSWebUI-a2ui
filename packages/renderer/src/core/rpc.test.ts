/** Function calls in both directions through A2UIClient (VD7); the official cases run in handle_rpc.test.ts. */
import { BASIC_CATALOG_ID } from "@tswebui/protocol/constants"
import { DEFAULT_CALL_TIMEOUT_MS } from "@tswebui/protocol/rpc"
import type { JsonValue, RendererActionMessage } from "@tswebui/protocol/types"
import { createValidator } from "@tswebui/protocol/validate"
import { describe, expect, it, vi } from "vitest"
import { type ActionError, executeAction, executeActionAsync } from "./actions"
import { CACHE_IDLE_MS, CACHE_SIZE } from "./agentCalls"
import { A2UIClient, type OutgoingMessage } from "./client"
import { BASIC_FUNCTIONS } from "./functions/basic/index"
import { type A2uiFunction, type FunctionError, FunctionRegistry } from "./functions/registry"
import { resolveDynamic } from "./resolve"
import { LocalSession } from "./transport/local"

const version = "1.0"

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

const create = (surfaceId = "main") => ({
  version,
  createSurface: { surfaceId, catalogId: BASIC_CATALOG_ID },
})
const remove = (surfaceId = "main") => ({ version, deleteSurface: { surfaceId } })
const data = (path: string, value: JsonValue) => ({
  version,
  updateDataModel: { surfaceId: "main", path, value },
})
const call = (functionCallId: string, name: string, args: object = {}, surfaceId?: string) => ({
  version,
  callRendererFunction: {
    functionCallId,
    ...(surfaceId === undefined ? {} : { surfaceId }),
    callFunction: { "@call": name, catalogId: BASIC_CATALOG_ID, args },
  },
})
const answer = (functionCallId: string, value: JsonValue) => ({
  version,
  agentFunctionResponse: { functionCallId, value },
})

function setup(options: { now?: () => number; reply?: () => Promise<readonly unknown[]> } = {}) {
  const sent: OutgoingMessage[] = []
  const ran: string[] = []
  const agentMay = (name: string, execute: A2uiFunction["execute"]): A2uiFunction => ({
    name,
    returnType: "any",
    allowedCallers: "rendererOrAgent",
    execute(args, ctx) {
      ran.push(name)
      return execute(args, ctx)
    },
  })
  const echo = agentMay("echo", (args) => args.value)
  const registry = new FunctionRegistry([
    ...BASIC_FUNCTIONS,
    echo,
    { ...agentMay("strict", () => true), argNames: ["a"] },
  ])
  const client = new A2UIClient({
    session: new LocalSession({
      handler: (message) => {
        sent.push(message)
        return options.reply !== undefined && "action" in message ? options.reply() : []
      },
    }),
    validator: createValidator(),
    catalogs: [{ catalogId: BASIC_CATALOG_ID }],
    functions: {
      catalog: (id) => (id === BASIC_CATALOG_ID ? { registry } : undefined),
      getLocale: () => "en",
    },
    ...(options.now === undefined ? {} : { now: options.now }),
  })
  const answers = () =>
    sent.flatMap((m) => ("rendererFunctionResponse" in m ? [m.rendererFunctionResponse] : []))
  const asked = () => sent.flatMap((m) => ("callAgentFunction" in m ? [m.callAgentFunction] : []))
  return { client, sent, ran, answers, asked }
}

describe("callRendererFunction", () => {
  it("sees the surface changes before it in the batch and not those after it", () => {
    const { client, answers } = setup()
    client.applyBatch([
      create(),
      data("/a", 1),
      call("c1", "echo", { value: { "@path": "/a" } }, "main"),
      data("/a", 2),
      call("c2", "echo", { value: { "@path": "/a" } }, "main"),
      remove(),
      call("c3", "echo", { value: 1 }, "main"),
    ])
    expect(answers().slice(0, 2)).toEqual([
      { functionCallId: "c1", value: 1 },
      { functionCallId: "c2", value: 2 },
    ])
    expect(answers()[2]?.error?.code).toBe("INVALID_FUNCTION_CALL")
  })

  it("runs nothing when a nested call is refused, and goes on with the batch", () => {
    const { client, ran, answers } = setup()
    client.applyBatch([
      call("c1", "echo", { value: { "@call": "openUrl", args: { url: "https://x.test" } } }),
      call("c2", "echo", { value: [{ "@call": "missing" }] }),
      call("c3", "strict", { a: 1, b: 2 }),
      create(),
    ])
    expect(answers().map((a) => a.error?.code)).toEqual(Array(3).fill("INVALID_FUNCTION_CALL"))
    expect(answers()[2]?.error?.message).toContain("'b'")
    expect(ran).toEqual([])
    expect(client.store.get("main")).toBeDefined()
  })

  it("refuses arguments nested too deeply", () => {
    const { client, answers } = setup()
    let value: object = { "@call": "echo" }
    for (let i = 0; i < 60; i++) value = { "@call": "echo", args: { value } }
    client.applyBatch([call("c1", "echo", { value })])
    expect(answers()[0]?.error?.code).toBe("EXECUTION_ERROR")
  })

  it("keeps escaped keys literal", () => {
    const { client, answers } = setup()
    client.applyBatch([call("c1", "echo", { value: { "@@path": "/a" } })])
    expect(answers()[0]).toEqual({ functionCallId: "c1", value: { "@path": "/a" } })
  })

  it("answers while an action waits for its reply", async () => {
    let release: (value: readonly unknown[]) => void = () => {}
    const { client, answers } = setup({
      reply: () =>
        new Promise((resolve) => {
          release = resolve
        }),
    })
    const action: RendererActionMessage = {
      version,
      action: {
        name: "save",
        surfaceId: "main",
        sourceComponentId: "b",
        timestamp: "2026-01-01T00:00:00.000Z",
        context: {},
      },
    }
    const done = client.dispatch(action)
    expect(client.getPendingCount()).toBe(1)
    client.applyBatch([call("c1", "echo", { value: "now" })])
    expect(answers()).toEqual([{ functionCallId: "c1", value: "now" }])
    expect(client.getPendingCount()).toBe(1)
    release([])
    await done
  })

  it("refuses another version and several payloads, and ignores calls after dispose", () => {
    const { client, sent } = setup()
    client.applyBatch([
      { ...call("c1", "echo"), version: "2.0" },
      { ...call("c2", "echo"), ...remove() },
    ])
    expect(sent).toEqual([
      expect.objectContaining({ error: expect.objectContaining({ functionCallId: "c1" }) }),
      expect.objectContaining({ error: expect.objectContaining({ functionCallId: "c2" }) }),
    ])
    client.dispose()
    client.applyBatch([call("c3", "echo")])
    expect(sent).toHaveLength(2)
  })
})

describe("callAgentFunction", () => {
  it("resolves to the answer, with the surface's catalog on the wire", async () => {
    const { client, asked } = setup()
    client.applyBatch([create()])
    const result = client.callAgentFunction("main", { "@call": "stock", args: { sku: "A" } })
    const [message] = asked()
    expect(message?.callFunction).toEqual({
      "@call": "stock",
      catalogId: BASIC_CATALOG_ID,
      args: { sku: "A" },
    })
    expect(client.getPendingCount()).toBe(0)
    client.applyBatch([answer("unknown", 1), answer(String(message?.functionCallId), 12)])
    await expect(result).resolves.toBe(12)
  })

  it("is cancelled by deleteSurface and by a reset of the transport", async () => {
    const { client } = setup()
    client.applyBatch([create(), create("other")])
    const first = client.callAgentFunction("main", { "@call": "f" })
    const second = client.callAgentFunction("other", { "@call": "f" })
    client.applyBatch([remove()])
    await expect(first).rejects.toMatchObject({ code: "CANCELLED" })
    expect(client.agentCalls.pendingCount).toBe(1)
    client.store.reset()
    await expect(second).rejects.toMatchObject({ code: "CANCELLED" })
    await expect(client.callAgentFunction("main", { "@call": "f" })).rejects.toMatchObject({
      code: "CANCELLED",
    })
  })

  it("refuses a number JSON cannot carry", async () => {
    const { client, asked } = setup()
    client.applyBatch([create()])
    await expect(
      client.callAgentFunction("main", { "@call": "f", args: { n: [Number.NaN] } })
    ).rejects.toMatchObject({ code: "INVALID_FUNCTION_CALL" })
    expect(asked()).toEqual([])
  })
})

describe("an agentOnly function called from the UI", () => {
  function setupAgentOnly() {
    const { client, asked } = setup()
    client.applyBatch([create()])
    const surface = client.store.get("main")
    if (surface === undefined) throw new Error("no surface")
    const execute = vi.fn(() => "secret")
    const errors: FunctionError[] = []
    const ctx = {
      registry: new FunctionRegistry([
        { name: "secret", returnType: "any", allowedCallers: "agentOnly", execute },
      ]),
      locale: "en",
      surface,
      agent: client.agentCalls,
      reportError: (error: FunctionError) => errors.push(error),
    }
    const source = { surface, sourceComponentId: "b", scope: "/" }
    const expectRefused = async () => {
      await flush()
      expect(execute).not.toHaveBeenCalled()
      expect(errors.map((e) => e.message)).toEqual([
        expect.stringContaining("cannot be called by renderer"),
      ])
      expect(asked()).toEqual([])
    }
    return { ctx, source, expectRefused }
  }

  it("is refused in a binding", async () => {
    const { ctx, expectRefused } = setupAgentOnly()
    expect(resolveDynamic({ "@call": "secret", args: {} }, "/", ctx)).toBeUndefined()
    await expectRefused()
  })

  it("is refused in an action", async () => {
    const { ctx, source, expectRefused } = setupAgentOnly()
    executeAction({ functionCall: { "@call": "secret", args: {} } }, source, {}, ctx)
    await expectRefused()
  })

  it("is refused in an action before the agent is asked for its arguments", async () => {
    const { ctx, source, expectRefused } = setupAgentOnly()
    const functionCall = { "@call": "secret", args: { value: { "@call": "onAgent", args: {} } } }
    const done = executeActionAsync({ functionCall }, source, {}, ctx)
    await expectRefused()
    await done
  })
})

describe("a userMessage the agent computes", () => {
  async function run(value: JsonValue) {
    const { client, sent, asked } = setup()
    client.applyBatch([create()])
    const surface = client.store.get("main")
    if (surface === undefined) throw new Error("no surface")
    const refused: ActionError[] = []
    const done = executeActionAsync(
      { event: { name: "go", userMessage: { "@call": "onAgent", args: {} } } },
      { surface, sourceComponentId: "b", scope: "/" },
      { metadata: { extensions: { trace: 1 } } },
      {
        registry: new FunctionRegistry(BASIC_FUNCTIONS),
        locale: "en",
        surface,
        agent: client.agentCalls,
        reportActionError: (error) => refused.push(error),
      }
    )
    await flush()
    client.applyBatch([answer(String(asked()[0]?.functionCallId), value)])
    const outcome = await done
    return { outcome, refused, errors: sent.filter((message) => "error" in message) }
  }

  it("is sent with the metadata", async () => {
    const { outcome, refused } = await run("Hello")
    if (outcome.kind !== "event") throw new Error(`expected event, got ${outcome.kind}`)
    expect(outcome.message.action).toMatchObject({
      userMessage: "Hello",
      metadata: { extensions: { trace: 1 } },
    })
    expect(refused).toEqual([])
  })

  it("refuses an answer that is not a string, with no EXPRESSION_ERROR", async () => {
    const { outcome, refused, errors } = await run(5)
    expect(outcome.kind).toBe("ignored")
    expect(refused.map((error) => error.code)).toEqual(["INVALID_ACTION"])
    expect(errors).toEqual([])
  })
})

describe("AgentCalls.read", () => {
  it("shares one request between identical calls and tells subscribers", async () => {
    const { client, asked } = setup()
    client.applyBatch([create()])
    const surface = client.store.get("main")
    if (surface === undefined) throw new Error("no surface")
    const { agentCalls } = client
    const listener = vi.fn()
    agentCalls.subscribe(listener)
    const read = (args: object) => agentCalls.read(surface, { "@call": "f", args: { ...args } })
    expect(read({ a: 1, b: 2 })).toEqual({ status: "pending" })
    expect(read({ b: 2, a: 1 })).toEqual({ status: "pending" })
    expect(asked(), "nothing is sent while rendering").toEqual([])
    await flush()
    expect(asked()).toHaveLength(1)
    client.applyBatch([answer(String(asked()[0]?.functionCallId), "x")])
    await flush()
    expect(listener).toHaveBeenCalledOnce()
    expect(read({ a: 1, b: 2 })).toEqual({ status: "value", value: "x" })
  })

  it("asks again for an answer older than `since`", async () => {
    const { client, asked } = setup()
    client.applyBatch([create()])
    const surface = client.store.get("main")
    if (surface === undefined) throw new Error("no surface")
    const { agentCalls } = client
    const read = (since?: number) =>
      agentCalls.read(surface, { "@call": "f" }, since === undefined ? {} : { since })
    const reply = (index: number, value: JsonValue) =>
      client.applyBatch([answer(String(asked()[index]?.functionCallId), value)])
    read()
    await flush()
    reply(0, "old")
    await flush()
    const since = agentCalls.mark()
    expect(read(since)).toEqual({ status: "pending" })
    expect(read(since)).toEqual({ status: "pending" })
    await flush()
    expect(asked()).toHaveLength(2)
    reply(1, "new")
    await flush()
    expect(read(since)).toEqual({ status: "value", value: "new" })
    expect(read()).toEqual({ status: "value", value: "new" })
  })

  it("has no verdict about a call nobody answers", async () => {
    vi.useFakeTimers()
    try {
      const { client, sent } = setup()
      client.applyBatch([create()])
      const surface = client.store.get("main")
      if (surface === undefined) throw new Error("no surface")
      const read = () => client.agentCalls.read(surface, { "@call": "f" })
      read()
      await vi.advanceTimersByTimeAsync(DEFAULT_CALL_TIMEOUT_MS + 1)
      expect(client.agentCalls.pendingCount).toBe(0)
      expect(read()).toEqual({ status: "pending" })
      expect(sent.filter((m) => "error" in m)).toHaveLength(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it("drops only idle answers above the cache size", async () => {
    let now = 0
    const { client, asked } = setup({ now: () => now })
    client.applyBatch([create()])
    const surface = client.store.get("main")
    if (surface === undefined) throw new Error("no surface")
    const read = (n: number) => client.agentCalls.read(surface, { "@call": "f", args: { n } })
    for (let n = 0; n <= CACHE_SIZE; n++) read(n)
    await flush()
    read(0)
    await flush()
    expect(asked()).toHaveLength(CACHE_SIZE + 1)
    now = CACHE_IDLE_MS
    read(-1)
    await flush()
    // 0 was read last, so 1 and 2 were the oldest.
    read(0)
    read(1)
    await flush()
    expect(
      asked()
        .slice(CACHE_SIZE + 1)
        .map((c) => c.callFunction.args)
    ).toEqual([{ n: -1 }, { n: 1 }])
    client.dispose()
  })
})
