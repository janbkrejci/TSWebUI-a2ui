import type { AgentMessage } from "@tswebui/protocol/agent"
import { describe, expect, it, vi } from "vitest"
import { errorSurfaceId, hostedAction, hostedError, hostedFunction, startHosted } from "./host"
import { msg } from "./msg"
import type { Scenario, ScenarioContext } from "./types"

function fakeParent() {
  const abort = new AbortController()
  const pushed: AgentMessage[][] = []
  const timers = new Map<number, () => void>()
  let next = 1
  const ctx: ScenarioContext = {
    sessionId: "s1",
    path: "/",
    locale: "cs",
    capabilities: undefined,
    dataModel: undefined,
    push: (messages) => pushed.push([...messages]),
    callRenderer: () => Promise.resolve(null),
    setTimeout: (fn) => {
      timers.set(next, fn)
      return next++
    },
    setInterval: (fn) => {
      timers.set(next, fn)
      return next++
    },
    clearTimer: vi.fn((id: number) => {
      timers.delete(id)
    }),
    signal: abort.signal,
  }
  return { ctx, abort, pushed, timers }
}

const probe: Scenario = {
  name: "probe",
  start: (ctx) => {
    ctx.setInterval(() => ctx.push([msg.data("a", "/tick", ctx.locale)]), 1000)
    return [msg.surface("a"), msg.components("a", [{ id: "root", component: "Text", text: "x" }])]
  },
  onAction: (action) =>
    action.name === "open"
      ? [msg.surface("b")]
      : action.name === "close"
        ? [msg.del("b")]
        : [msg.data(action.surfaceId, "/seen", action.name)],
  onError: (error) => [msg.data(errorSurfaceId(error) ?? "", "/error", error.code)],
}

const action = (name: string, surfaceId: string) => ({
  name,
  surfaceId,
  sourceComponentId: "x",
  timestamp: "2026-10-30T00:00:00Z",
  context: {},
})

describe("startHosted", () => {
  it("tracks surfaces, routes only its own surfaces and deletes them on stop", async () => {
    const { ctx } = fakeParent()
    const { run, messages } = await startHosted(probe, ctx, "en")
    expect(messages[0]).toEqual(msg.surface("a"))
    expect([...run.surfaces]).toEqual(["a"])
    expect(await hostedAction(run, action("open", "a"))).toEqual([msg.surface("b")])
    expect([...run.surfaces]).toEqual(["a", "b"])
    expect(await hostedAction(run, action("close", "a"))).toEqual([msg.del("b")])
    expect(await hostedAction(run, action("x", "other"))).toBeUndefined()
    expect(await hostedAction(undefined, action("x", "a"))).toBeUndefined()
    const error = { code: "E", surfaceId: "a", message: "m" }
    expect(await hostedError(run, error)).toEqual([msg.data("a", "/error", "E")])
    expect(await hostedError(run, { ...error, surfaceId: "other" })).toBeUndefined()
    // A 1.0 generic error about a function call names no surface: nobody's to answer.
    expect(
      await hostedError(run, { code: "E", message: "m", functionCallId: "c1" })
    ).toBeUndefined()
    expect(run.stop()).toEqual([msg.del("a")])
    expect(run.surfaces.size).toBe(0)
  })

  it("uses its own language and ends timers, pushes and the signal on stop", async () => {
    const { ctx, pushed, timers } = fakeParent()
    const { run } = await startHosted(probe, ctx, "en")
    expect(run.ctx.locale).toBe("en")
    run.lang = "cs"
    for (const fn of timers.values()) fn()
    expect(pushed).toEqual([[msg.data("a", "/tick", "cs")]])
    run.stop()
    expect(ctx.clearTimer).toHaveBeenCalledWith(1)
    expect(timers.size).toBe(0)
    expect(run.ctx.signal.aborted).toBe(true)
    run.ctx.push([msg.data("a", "/late", 1)])
    expect(pushed).toHaveLength(1)
    expect(run.ctx.setTimeout(() => undefined, 10)).toBe(0)
  })

  it("aborts its signal with the parent session", async () => {
    const { ctx, abort } = fakeParent()
    const { run } = await startHosted(probe, ctx, "cs")
    abort.abort()
    expect(run.ctx.signal.aborted).toBe(true)
  })
})

describe("function calls", () => {
  it("reach the hosted scenario of the surface, and end with it", async () => {
    const { ctx } = fakeParent()
    const callRenderer = vi.spyOn(ctx, "callRenderer")
    const scenario: Scenario = { ...probe, onFunction: (call) => `${call.name}!` }
    const { run } = await startHosted(scenario, ctx, "cs")
    const call = (surfaceId: string) => ({ name: "f", args: {}, surfaceId })
    await expect(hostedFunction(run, call("a"))).resolves.toBe("f!")
    const unknown = { code: "UNKNOWN_FUNCTION" }
    await expect(hostedFunction(run, call("shell"))).rejects.toMatchObject(unknown)
    await expect(hostedFunction(undefined, call("a"))).rejects.toMatchObject(unknown)
    await run.ctx.callRenderer("getLocale")
    run.stop()
    await expect(run.ctx.callRenderer("getLocale")).rejects.toMatchObject({ code: "DISPOSED" })
    expect(callRenderer).toHaveBeenCalledOnce()
  })
})
