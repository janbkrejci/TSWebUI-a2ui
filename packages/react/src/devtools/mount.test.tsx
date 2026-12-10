import { render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { A2UIApp } from "../A2UIApp"
import { httpConnection } from "../connection"
import { createFakeNetwork } from "../testing"
import type { InspectorProps } from "./index"

vi.mock("./index", () => ({
  Inspector: ({ client }: InspectorProps) => (
    <div data-testid="inspector-stub" data-has-client={String(client !== undefined)} />
  ),
}))

const network = createFakeNetwork()

afterEach(() => {
  network.close()
})

const connection = () =>
  httpConnection("/a2ui", { fetch: network.fetch, eventSource: network.eventSource })

describe("devtools", () => {
  it("loads the inspector with the session's client", async () => {
    render(<A2UIApp connection={connection()} devtools />)
    await waitFor(() => expect(screen.getByTestId("inspector-stub")).toBeInTheDocument())
    expect(screen.getByTestId("inspector-stub")).toHaveAttribute("data-has-client", "true")
  })

  it("leaves the inspector out without devtools", async () => {
    render(<A2UIApp connection={connection()} />)
    await waitFor(() => expect(network.requests.length).toBeGreaterThan(0))
    expect(screen.queryByTestId("inspector-stub")).not.toBeInTheDocument()
  })
})
