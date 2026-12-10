import type { AgentContext } from "@tswebui/protocol/agent"
import { describe, expect, it, vi } from "vitest"
import { scenarioContext, withLanguage } from "./language"
import type { Scenario } from "./types"

function context(locale: string): AgentContext & { locale: string } {
  return {
    sessionId: "s1",
    path: "/",
    locale,
    capabilities: undefined,
    dataModel: undefined,
    push: () => {},
    callRenderer: () => Promise.resolve(null),
    setTimeout: () => 1,
    setInterval: () => 1,
    clearTimer: () => {},
    signal: new AbortController().signal,
  }
}

describe("scenarioContext", () => {
  it("maps the locale to cs | en on every read and keeps the rest", () => {
    const base = context("en-US")
    const mapped = scenarioContext(base)
    expect(mapped.locale).toBe("en")
    base.locale = "de-DE"
    expect(mapped.locale).toBe("cs")
    base.locale = ""
    expect(mapped.locale).toBe("cs")
    expect(mapped.sessionId).toBe("s1")
    expect(mapped.signal).toBe(base.signal)
  })
})

describe("withLanguage", () => {
  it("passes the mapped context to every hook", async () => {
    const seen: string[] = []
    const scenario: Scenario = {
      name: "probe",
      start: (ctx) => {
        seen.push(`start:${ctx.locale}`)
        return []
      },
      onAction: (action, ctx) => {
        seen.push(`${action.name}:${ctx.locale}`)
        return []
      },
      onError: vi.fn((_error, ctx) => {
        seen.push(`error:${ctx.locale}`)
        return undefined
      }),
    }
    const agent = withLanguage(scenario)
    const ctx = context("en")
    await agent.start(ctx)
    await agent.onAction(
      { name: "go", surfaceId: "s", sourceComponentId: "root", timestamp: "", context: {} },
      ctx
    )
    await agent.onError?.({ code: "X", message: "m", surfaceId: "s", path: "/" }, ctx)
    expect(seen).toEqual(["start:en", "go:en", "error:en"])
  })

  it("has no onError result when the scenario has none", async () => {
    const agent = withLanguage({ name: "p", start: () => [], onAction: () => [] })
    expect(
      await agent.onError?.({ code: "X", message: "m", surfaceId: "s", path: "/" }, context("cs"))
    ).toBeUndefined()
  })
})
