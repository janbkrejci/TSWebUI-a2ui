/**
 * The client's message validation (RD14, P3): `validate` loads the Ajv catalog validator lazily
 * and reports an invalid batch; without it the validator module is never loaded. Its own file:
 * the page caches one validator, so the load count depends on this file's test order.
 */
import { act, render, screen, waitFor } from "@testing-library/react"
import { TSWEBUI_CATALOG_ID } from "@tswebui/protocol/constants"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { A2UIApp } from "./A2UIApp"
import { httpConnection } from "./connection"
import { createFakeNetwork, type FakeNetwork } from "./testing"

const created = vi.hoisted(() => ({ count: 0 }))

vi.mock("@tswebui/schemas/build/browser", async (importActual) => {
  const actual = await importActual<typeof import("@tswebui/schemas/build/browser")>()
  return {
    ...actual,
    createCatalogValidator: (...args: Parameters<typeof actual.createCatalogValidator>) => {
      created.count++
      return actual.createCatalogValidator(...args)
    },
  }
})

/** A Text whose `text` is a number: the store renders it, the catalog schema refuses it. */
const invalidBatch = [
  { version: "1.0", createSurface: { surfaceId: "main", catalogId: TSWEBUI_CATALOG_ID } },
  {
    version: "1.0",
    updateComponents: {
      surfaceId: "main",
      components: [{ id: "root", component: "Text", text: 42 }],
    },
  },
]

let network: FakeNetwork

beforeEach(() => {
  network = createFakeNetwork()
  window.history.replaceState(null, "", "/")
})

afterEach(() => {
  network.close()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

const connection = () =>
  httpConnection("/a2ui", { fetch: network.fetch, eventSource: network.eventSource })

async function deliver(batch: readonly unknown[]): Promise<void> {
  await waitFor(() => expect(network.sources.length).toBeGreaterThan(0))
  await act(async () => {
    const source = network.latest()
    if (source.readyState !== 1) source.open()
    source.emit(batch)
  })
}

/** The error codes the client reported to the agent. */
const reportedErrors = () =>
  network.requests.flatMap((request) => {
    const body = request.body as { messages?: { error?: { code: string } }[] } | undefined
    return (body?.messages ?? []).flatMap((m) => (m.error === undefined ? [] : [m.error.code]))
  })

// Order matters: the first two tests run before anything loaded the page's validator.
describe("A2UIApp validate", () => {
  it("without validate the validator is never loaded and every batch is applied", async () => {
    render(<A2UIApp connection={connection()} validate={false} />)
    await deliver(invalidBatch)
    expect(await screen.findByText("42")).toBeInTheDocument()
    expect(reportedErrors()).toEqual([])
    expect(created.count).toBe(0)
  })

  it("a production build ignores validate with one warning and loads no validator", async () => {
    vi.stubEnv("DEV", false)
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    render(<A2UIApp connection={connection()} validate />)
    await deliver(invalidBatch)
    expect(await screen.findByText("42")).toBeInTheDocument()
    expect(reportedErrors()).toEqual([])
    expect(created.count).toBe(0)
    expect(warn).toHaveBeenCalledWith(
      "[a2ui] validate needs a development build; messages are not validated"
    )
  })

  it("validate loads the validator once and reports an invalid batch", async () => {
    render(<A2UIApp connection={connection()} validate />)
    await deliver(invalidBatch)
    await waitFor(() => expect(reportedErrors()).toEqual(["VALIDATION_FAILED"]))
    expect(screen.queryByText("42")).toBeNull()
    expect(created.count).toBe(1)
  })

  it("validate is on by default in a development build", async () => {
    render(<A2UIApp connection={connection()} />)
    await deliver(invalidBatch)
    await waitFor(() => expect(reportedErrors()).toEqual(["VALIDATION_FAILED"]))
    // The page keeps the one validator it loaded.
    expect(created.count).toBe(1)
  })
})
