import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { AgentContext, AgentFunctionCall } from "./agent"
import { BASIC_CATALOG_ID, TSWEBUI_CATALOG_ID } from "./constants"
import {
  agentFunctions,
  answerAgentFunction,
  callAgentFunctionMessage,
  DEFAULT_CALL_TIMEOUT_MS,
  PendingCalls,
  RendererCalls,
  RpcError,
  rendererFunctionResponseMessage,
} from "./rpc"
import type { CallRendererFunctionMessage, FunctionResponse } from "./types"
import { createValidator } from "./validate"

const send = () => {}
const response = (functionCallId: string): FunctionResponse => ({ functionCallId, value: 1 })

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe("PendingCalls", () => {
  it("resolves the call the answer belongs to and clears its timer", async () => {
    const calls = new PendingCalls()
    const a = calls.open({ functionCallId: "a" }, send)
    const b = calls.open({ functionCallId: "b" }, send)
    expect(calls.settle({ functionCallId: "b", value: null })).toBe(true)
    expect(calls.settle({ functionCallId: "a", error: { code: "X", message: "no" } })).toBe(true)
    await expect(b).resolves.toBeNull()
    await expect(a).rejects.toMatchObject({ code: "X", message: "no", functionCallId: "a" })
    expect(vi.getTimerCount()).toBe(0)
    expect(calls.settle(response("a"))).toBe(false)
  })

  it("times out, then ignores the late answer", async () => {
    const calls = new PendingCalls()
    const call = calls.open({ functionCallId: "a" }, send)
    vi.advanceTimersByTime(DEFAULT_CALL_TIMEOUT_MS)
    await expect(call).rejects.toMatchObject({ code: "TIMEOUT" })
    expect(calls.settle(response("a"))).toBe(false)
  })

  it("waits without a limit with an infinite timeout", () => {
    const calls = new PendingCalls()
    void calls.open({ functionCallId: "a", timeoutMs: Number.POSITIVE_INFINITY }, send)
    expect(vi.getTimerCount()).toBe(0)
  })

  it("refuses a duplicate id, a missing listener and a call after dispose", async () => {
    const calls = new PendingCalls()
    const first = calls.open({ functionCallId: "a" }, send)
    await expect(calls.open({ functionCallId: "a" }, send)).rejects.toMatchObject({
      code: "DUPLICATE",
    })
    await expect(calls.open({ functionCallId: "b" }, undefined)).rejects.toMatchObject({
      code: "NO_LISTENER",
    })
    calls.dispose()
    await expect(first).rejects.toMatchObject({ code: "CANCELLED" })
    await expect(calls.open({ functionCallId: "c" }, send)).rejects.toMatchObject({
      code: "DISPOSED",
    })
    expect(vi.getTimerCount()).toBe(0)
  })

  it("cancels the calls of one surface", async () => {
    const calls = new PendingCalls()
    const gone = calls.open({ functionCallId: "a", surfaceId: "s1" }, send)
    void calls.open({ functionCallId: "b", surfaceId: "s2" }, send)
    calls.cancel((surfaceId) => surfaceId === "s1")
    await expect(gone).rejects.toMatchObject({ code: "CANCELLED" })
    expect(calls.size).toBe(1)
  })

  it("rejects when sending throws and frees the id", async () => {
    const calls = new PendingCalls()
    const failing = calls.open({ functionCallId: "a" }, () => {
      throw new Error("offline")
    })
    await expect(failing).rejects.toThrow("offline")
    expect(calls.size).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe("answerAgentFunction", () => {
  // The functions below read nothing of the context.
  const ctx = {} as AgentContext
  const ask = (name: string, agent: Parameters<typeof answerAgentFunction>[0]) =>
    answerAgentFunction(
      agent,
      { surfaceId: "s", functionCallId: "c1", callFunction: { "@call": name, args: { n: 2 } } },
      ctx
    ).then((message) => message.agentFunctionResponse)

  const agent = {
    onFunction: agentFunctions({
      double: (args) => Number(args.n) * 2,
      nothing: () => undefined,
      surface: (_args, call: AgentFunctionCall) => call.surfaceId,
      refuse: () => {
        throw new RpcError("INVALID_FUNCTION_CALL", "Give a number")
      },
      boom: () => {
        throw new Error("secret detail")
      },
    }),
  }

  it("answers with the function's value", async () => {
    expect(await ask("double", agent)).toEqual({ functionCallId: "c1", value: 4 })
    expect(await ask("nothing", agent)).toEqual({ functionCallId: "c1", value: null })
    expect(await ask("surface", agent)).toEqual({ functionCallId: "c1", value: "s" })
  })

  it.each(["missing", "constructor", "__proto__"])("does not know %s", async (name) => {
    expect((await ask(name, agent)).error?.code).toBe("UNKNOWN_FUNCTION")
    expect((await ask(name, {})).error?.code).toBe("UNKNOWN_FUNCTION")
  })

  it("keeps the code of an RpcError and hides any other exception", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {})
    expect((await ask("refuse", agent)).error).toEqual({
      code: "INVALID_FUNCTION_CALL",
      message: "Give a number",
    })
    expect(spy).not.toHaveBeenCalled()
    const { error } = await ask("boom", agent)
    expect(error?.code).toBe("EXECUTION_ERROR")
    expect(error?.message).not.toContain("secret")
    expect(spy).toHaveBeenCalledOnce()
    spy.mockRestore()
  })
})

describe("RendererCalls", () => {
  it("sends a valid call and takes its answer or the error about it", async () => {
    const sent: CallRendererFunctionMessage[] = []
    const calls = new RendererCalls((message) => sent.push(message))
    const ok = calls.call("required", { value: "x" }, { catalogId: BASIC_CATALOG_ID })
    const refused = calls.call("getLocale")
    const [first, second] = sent.map((message) => message.callRendererFunction)
    expect(createValidator().validateServerMessage(sent[0], BASIC_CATALOG_ID)).toEqual({
      valid: true,
    })
    expect(second?.callFunction.catalogId).toBe(TSWEBUI_CATALOG_ID)
    const id = String(second?.functionCallId)
    expect(
      calls.settle(rendererFunctionResponseMessage(String(first?.functionCallId), { value: true }))
    ).toBe(true)
    expect(
      calls.settle({ version: "1.0", error: { code: "X", functionCallId: id, message: "bad" } })
    ).toBe(true)
    expect(
      calls.settle({ version: "1.0", error: { code: "X", surfaceId: "s", message: "other" } })
    ).toBe(false)
    await expect(ok).resolves.toBe(true)
    await expect(refused).rejects.toMatchObject({ code: "X", message: "bad" })
  })
})

describe("message builders", () => {
  it("build valid renderer messages", () => {
    const validator = createValidator()
    for (const message of [
      callAgentFunctionMessage({
        surfaceId: "s",
        functionCallId: "c",
        callFunction: { "@call": "anything", args: { a: 1 } },
      }),
      rendererFunctionResponseMessage("c", { value: undefined }),
      rendererFunctionResponseMessage("c", { error: { code: "X", message: "m" } }),
    ]) {
      expect(validator.validateClientMessage(message)).toEqual({ valid: true })
    }
  })
})
