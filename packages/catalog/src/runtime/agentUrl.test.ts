import { renderHook } from "@testing-library/react"
import { createElement, type ReactNode } from "react"
import { describe, expect, it } from "vitest"
import { AgentUrlProvider, resolveAgentUrl, useAgentUrl } from "./agentUrl"

describe("resolveAgentUrl", () => {
  it.each([
    ["/api/uploads", undefined, "/api/uploads"],
    ["/api/uploads", "", "/api/uploads"],
    ["/api/uploads", "  ", "/api/uploads"],
    ["/api/uploads", "http://localhost:8787", "http://localhost:8787/api/uploads"],
    ["/api/uploads", "http://localhost:8787/", "http://localhost:8787/api/uploads"],
    ["api/ruian", "http://a.test//", "http://a.test/api/ruian"],
    ["/api/ruian", "/agent", "/agent/api/ruian"],
    ["https://up.example/x", "http://localhost:8787", "https://up.example/x"],
    ["HTTP://up.example/x", "http://localhost:8787", "HTTP://up.example/x"],
    ["//cdn.example/x", "http://localhost:8787", "//cdn.example/x"],
  ])("%j against %j → %s", (path, base, expected) => {
    expect(resolveAgentUrl(path, base)).toBe(expected)
  })
})

describe("useAgentUrl", () => {
  it("returns the path unchanged without a provider", () => {
    const { result } = renderHook(() => useAgentUrl("/api/uploads"))
    expect(result.current).toBe("/api/uploads")
  })

  it("joins the path to the provided base URL", () => {
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(AgentUrlProvider, { baseUrl: "http://localhost:8787" }, children)
    const { result } = renderHook(() => useAgentUrl("/api/ruian"), { wrapper })
    expect(result.current).toBe("http://localhost:8787/api/ruian")
  })
})
