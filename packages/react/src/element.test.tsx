import { act, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { httpConnection } from "./connection"
import { type A2UIElement, DEFAULT_ELEMENT_NAME, defineA2UIElement } from "./element"
import { createFakeNetwork, type FakeNetwork } from "./testing"

let network: FakeNetwork

beforeEach(() => {
  network = createFakeNetwork()
  window.history.replaceState(null, "", "/")
})

afterEach(() => {
  document.body.replaceChildren()
  network.close()
  vi.unstubAllGlobals()
})

describe("<tswebui-app>", () => {
  it("registers once", () => {
    defineA2UIElement()
    const ctor = customElements.get(DEFAULT_ELEMENT_NAME)
    defineA2UIElement()
    expect(customElements.get(DEFAULT_ELEMENT_NAME)).toBe(ctor)
  })

  it("opens a session on the endpoint attribute below the base", async () => {
    vi.stubGlobal("fetch", network.fetch)
    vi.stubGlobal(
      "EventSource",
      class {
        constructor(url: string) {
          return network.eventSource(url)
        }
      }
    )
    window.history.replaceState(null, "", "/admin/orders")
    defineA2UIElement()
    const element = document.createElement(DEFAULT_ELEMENT_NAME)
    element.setAttribute("endpoint", "/agent")
    element.setAttribute("base", "/admin")
    await act(async () => {
      document.body.append(element)
    })
    // Mounting the element loads the client; under a loaded full run that takes over 1 s.
    await waitFor(() => expect(network.requests.length).toBeGreaterThan(0), { timeout: 10_000 })
    expect(network.requests[0]?.url).toBe("/agent/sessions")
    expect(network.requests[0]?.body).toHaveProperty("path", "/orders")
    expect(element.querySelector("main")).not.toBeNull()
  })

  it("takes a connection property over the attribute", async () => {
    defineA2UIElement()
    const element = document.createElement(DEFAULT_ELEMENT_NAME) as A2UIElement
    element.setAttribute("endpoint", "/ignored")
    element.connection = httpConnection("/via-property", {
      fetch: network.fetch,
      eventSource: network.eventSource,
    })
    expect(element.connection).toBeDefined()
    await act(async () => {
      document.body.append(element)
    })
    // Mounting the element loads the client; under a loaded full run that takes over 1 s.
    await waitFor(() => expect(network.requests.length).toBeGreaterThan(0), { timeout: 10_000 })
    expect(network.requests[0]?.url).toBe("/via-property/sessions")
  })
})
