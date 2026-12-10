/**
 * Protocol inspector over a real `A2UIClient` traffic log: direction and "Errors" filters,
 * outgoing VALIDATION_FAILED, clear, close, and the hotkey-driven wrapper.
 */
import { act, fireEvent, render, screen, within } from "@testing-library/react"
import { BASIC_CATALOG_ID } from "@tswebui/protocol/constants"
import { createValidationFailedMessage } from "@tswebui/protocol/errors"
import type { RendererActionMessage } from "@tswebui/protocol/types"
import { createValidator } from "@tswebui/protocol/validate"
import { A2UIClient, type SessionLike } from "@tswebui/renderer/core/client"
import { describe, expect, it, vi } from "vitest"
import { InspectorPanel } from "./InspectorPanel"
import { Inspector } from "./index"

const validator = createValidator()

const session: SessionLike = {
  initial: () => [],
  send: () => [],
}

const makeClient = () =>
  new A2UIClient({ session, validator, catalogs: [{ catalogId: BASIC_CATALOG_ID }] })

const action: RendererActionMessage = {
  version: "1.0",
  action: {
    name: "save",
    surfaceId: "main",
    sourceComponentId: "btn",
    timestamp: "2026-01-01T00:00:00.000Z",
    context: {},
  },
}

const createSurface = {
  version: "1.0",
  createSurface: { surfaceId: "main", catalogId: BASIC_CATALOG_ID },
}

/** A log with one server, one local, one action and one outgoing VALIDATION_FAILED entry. */
async function seededClient(): Promise<A2UIClient> {
  const client = makeClient()
  client.applyBatch([createSurface])
  client.logLocal({ dir: "local", label: "functionCall openUrl", payload: {} })
  await client.dispatch(action)
  client.reportError(
    createValidationFailedMessage("main", { path: "/components/0", message: "bad" })
  )
  return client
}

const rowLabels = () =>
  within(screen.getByRole("log"))
    .queryAllByRole("button")
    .map((b) => b.textContent ?? "")

const chip = (filter: string) => {
  const el = screen.getByRole("group").querySelector(`[data-filter="${filter}"]`)
  if (!(el instanceof HTMLElement)) throw new Error(`no chip ${filter}`)
  return el
}

function pressInspectorSequence(): void {
  for (const key of ["Control", "Shift", "Control", "Shift"]) {
    const flags = { ctrlKey: key === "Control", shiftKey: key === "Shift" }
    fireEvent.keyDown(window, { key, ...flags })
    fireEvent.keyUp(window, { key })
  }
}

describe("InspectorPanel", () => {
  it("shows the outgoing VALIDATION_FAILED and the Errors filter keeps it", async () => {
    const client = await seededClient()
    render(<InspectorPanel log={client} onClose={vi.fn()} />)

    expect(rowLabels().some((l) => l.includes("error VALIDATION_FAILED"))).toBe(true)
    expect(rowLabels().some((l) => l.includes("functionCall openUrl"))).toBe(true)

    fireEvent.click(chip("errors"))
    expect(chip("errors")).toHaveAttribute("aria-pressed", "true")
    expect(chip("all")).toHaveAttribute("aria-pressed", "false")
    const labels = rowLabels()
    expect(labels).toHaveLength(1)
    expect(labels[0]).toContain("error VALIDATION_FAILED")
    expect(labels.some((l) => l.includes("functionCall openUrl"))).toBe(false)

    const entry = screen.getByRole("log").querySelector('[data-error="true"]')
    expect(entry).toHaveAttribute("data-dir", "client")

    const row = within(screen.getByRole("log")).getByRole("button")
    expect(row).toHaveAttribute("aria-expanded", "false")
    fireEvent.click(row)
    expect(row).toHaveAttribute("aria-expanded", "true")
    const payload = screen.getByRole("log").querySelector("pre")?.textContent ?? ""
    expect(payload).toContain('"VALIDATION_FAILED"')
    expect(payload).toContain('"1.0"')
  })

  it("lists rejected server messages under Errors", () => {
    const client = makeClient()
    client.applyBatch([{ version: "1.0", bogus: {} }])
    render(<InspectorPanel log={client} onClose={vi.fn()} />)
    fireEvent.click(chip("errors"))
    const errors = client.getLogs().filter((e) => e.error === true)
    expect(errors.length).toBeGreaterThan(0)
    expect(rowLabels()).toHaveLength(errors.length)
    expect(chip("errors").textContent).toContain(String(errors.length))
  })

  it("direction filters show only their entries with matching counts", async () => {
    const client = await seededClient()
    render(<InspectorPanel log={client} onClose={vi.fn()} />)
    const logs = client.getLogs()
    expect(chip("all").textContent).toContain(String(logs.length))
    for (const dir of ["server", "client", "local"] as const) {
      const expected = logs.filter((e) => e.dir === dir)
      expect(expected.length).toBeGreaterThan(0)
      fireEvent.click(chip(dir))
      expect(chip(dir).textContent).toContain(String(expected.length))
      const entries = screen.getByRole("log").querySelectorAll("[data-dir]")
      expect(entries).toHaveLength(expected.length)
      for (const el of entries) expect(el).toHaveAttribute("data-dir", dir)
    }
    expect(rowLabels().some((l) => l.includes("functionCall openUrl"))).toBe(true)
  })

  it("Clear hides existing entries and later entries still appear", async () => {
    const client = await seededClient()
    render(<InspectorPanel log={client} onClose={vi.fn()} />)
    fireEvent.click(screen.getByRole("button", { name: /clear|vymazat/i }))
    expect(rowLabels()).toHaveLength(0)
    expect(screen.getByRole("log").textContent).toMatch(/no traffic|žádný provoz/i)
    expect(client.getLogs().length).toBeGreaterThan(0)

    act(() => client.logLocal({ dir: "local", label: "bind /name", payload: {} }))
    const labels = rowLabels()
    expect(labels).toHaveLength(1)
    expect(labels[0]).toContain("bind /name")
  })

  it("Data shows the current data of every surface and follows its changes", () => {
    const client = makeClient()
    client.applyBatch([createSurface])
    client.store.get("main")?.data.set("/name", "Jana")
    render(<InspectorPanel log={client} onClose={vi.fn()} />)
    fireEvent.click(chip("data"))
    expect(chip("data")).toHaveAttribute("aria-pressed", "true")
    expect(chip("all")).toHaveAttribute("aria-pressed", "false")
    expect(screen.getByRole("region", { name: "main" })).toHaveTextContent('"name": "Jana"')

    act(() => client.store.get("main")?.data.set("/name", "Petr"))
    expect(screen.getByRole("region", { name: "main" })).toHaveTextContent('"name": "Petr"')

    fireEvent.click(chip("all"))
    expect(rowLabels().some((label) => label.includes("createSurface"))).toBe(true)
  })

  it("has no Data without a store", () => {
    const client = makeClient()
    const log = {
      getLogs: () => client.getLogs(),
      subscribeLogs: (listener: () => void) => client.subscribeLogs(listener),
    }
    render(<InspectorPanel log={log} onClose={vi.fn()} />)
    expect(screen.getByRole("group").querySelector('[data-filter="data"]')).toBeNull()
  })

  it("the close button calls onClose", () => {
    const onClose = vi.fn()
    render(<InspectorPanel log={makeClient()} onClose={onClose} />)
    fireEvent.click(screen.getByRole("button", { name: /^(close|zavřít) inspe/i }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it("resets the view state when the log source changes", async () => {
    const first = await seededClient()
    const { rerender } = render(<InspectorPanel log={first} onClose={vi.fn()} />)
    fireEvent.click(chip("errors"))
    const second = makeClient()
    second.logLocal({ dir: "local", label: "functionCall openUrl", payload: {} })
    rerender(<InspectorPanel log={second} onClose={vi.fn()} />)
    expect(chip("all")).toHaveAttribute("aria-pressed", "true")
    expect(rowLabels()).toHaveLength(1)
  })
})

describe("Inspector", () => {
  it("renders nothing until the key sequence, and Escape closes it", async () => {
    const client = await seededClient()
    const subscribe = vi.spyOn(client, "subscribeLogs")
    const { container } = render(<Inspector client={client} />)
    expect(container).toBeEmptyDOMElement()
    expect(subscribe).not.toHaveBeenCalled()

    act(() => pressInspectorSequence())
    // The first open loads the panel.
    expect(await screen.findByTestId("protocol-inspector")).toBeInTheDocument()
    expect(rowLabels().some((l) => l.includes("error VALIDATION_FAILED"))).toBe(true)

    act(() => {
      fireEvent.keyDown(window, { key: "Escape" })
    })
    expect(screen.queryByTestId("protocol-inspector")).toBeNull()
  })

  it("the close button hides the panel", () => {
    render(<Inspector client={makeClient()} />)
    act(() => pressInspectorSequence())
    fireEvent.click(screen.getByRole("button", { name: /^(close|zavřít) inspe/i }))
    expect(screen.queryByTestId("protocol-inspector")).toBeNull()
  })
})
