/**
 * Mixed catalogs (VD9): one surface with components of the TSWebUI and the official basic catalog,
 * through `A2UIApp` with the real catalog validator and without one, as in production.
 */
import { act, render, screen, waitFor } from "@testing-library/react"
import { BASIC_CATALOG_ID, TSWEBUI_CATALOG_ID } from "@tswebui/protocol/constants"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { A2UIApp } from "./A2UIApp"
import { httpConnection } from "./connection"
import { createFakeNetwork, type FakeNetwork } from "./testing"

let network: FakeNetwork

beforeEach(() => {
  network = createFakeNetwork()
  window.history.replaceState(null, "", "/")
})

afterEach(() => network.close())

async function show(components: readonly object[], catalogId?: string, validate = true) {
  const connection = httpConnection("/a2ui", {
    fetch: network.fetch,
    eventSource: network.eventSource,
  })
  render(<A2UIApp connection={connection} validate={validate} />)
  // The first render loads the catalog validator; under a loaded full run that takes over 1 s.
  await waitFor(() => expect(network.sources.length).toBeGreaterThan(0), { timeout: 10_000 })
  await act(async () => network.latest().open())
  const surface = { surfaceId: "main", ...(catalogId === undefined ? {} : { catalogId }) }
  await emit({ createSurface: { ...surface, components } })
}

const emit = (message: object) =>
  act(async () => network.latest().emit([{ version: "1.0", ...message }]))

/** The error codes the client reported to the agent. */
const reportedErrors = () =>
  network.requests.flatMap((request) => {
    const body = request.body as { messages?: { error?: { code: string } }[] } | undefined
    return (body?.messages ?? []).flatMap((m) => (m.error === undefined ? [] : [m.error.code]))
  })

const root = (...children: string[]) => ({ id: "root", component: "Column", children })
const basic = { "@catalogId": BASIC_CATALOG_ID }
const badge = { id: "badge", component: "Badge", text: "Ours" }

describe("mixed catalogs", { timeout: 20_000 }, () => {
  it("draws basic components on a TSWebUI surface", async () => {
    await show(
      [
        root("text", "button", "badge"),
        { id: "text", component: "Text", text: "Basic text", ...basic },
        {
          id: "button",
          component: "Button",
          child: "label",
          action: { event: { name: "go" } },
          ...basic,
        },
        { id: "label", component: "Text", text: "Go", ...basic },
        badge,
      ],
      TSWEBUI_CATALOG_ID
    )
    expect(await screen.findByText("Basic text")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Go" })).toBeInTheDocument()
    expect(screen.getByText("Ours")).toBeInTheDocument()
    expect(reportedErrors()).toEqual([])
  })

  it("draws TSWebUI components on a basic surface and not without their catalog", async () => {
    await show(
      [root("badge"), { ...badge, "@catalogId": TSWEBUI_CATALOG_ID }],
      BASIC_CATALOG_ID,
      false
    )
    expect(await screen.findByText("Ours")).toBeInTheDocument()
    expect(reportedErrors()).toEqual([])
    await emit({ updateComponents: { surfaceId: "main", components: [badge] } })
    expect(screen.queryByText("Ours")).toBeNull()
    expect(screen.getByText(/unknown component/)).toBeInTheDocument()
  })

  it("a surface without a catalog draws components that name theirs, with their own rules", async () => {
    const own = { "@catalogId": TSWEBUI_CATALOG_ID }
    const field = {
      id: "field",
      component: "TextField",
      label: "Name",
      value: { "@path": "/name" },
      required: true,
    }
    await show([
      { ...root("field", "badge"), ...basic },
      { ...field, ...own },
      { ...badge, ...own },
    ])
    expect(await screen.findByText("Ours")).toBeInTheDocument()
    await emit({ updateDataModel: { surfaceId: "main", path: "/name", value: "Ada" } })
    const input = screen.getByRole("textbox", { name: /Name/ })
    await act(async () => {
      input.focus()
      input.blur()
    })
    expect(input).not.toHaveAttribute("aria-invalid", "true")
    expect(reportedErrors()).toEqual([])
  })

  it("the basic schema decides the props of a basic component", async () => {
    const text = { id: "text", component: "Text", text: "Aligned", align: "end" }
    await show([root("text"), { ...text, ...basic }], TSWEBUI_CATALOG_ID)
    await waitFor(() => expect(reportedErrors()).toEqual(["VALIDATION_FAILED"]))
    expect(screen.queryByText("Aligned")).toBeNull()
  })

  it.each([true, false])("refuses an unknown catalog (validate: %s)", async (validate) => {
    const text = { id: "text", component: "Text", text: "Before" }
    await show([root("text"), text], TSWEBUI_CATALOG_ID, validate)
    expect(await screen.findByText("Before")).toBeInTheDocument()
    const next = { ...text, text: "After", "@catalogId": "https://example.com/none.json" }
    await emit({ updateComponents: { surfaceId: "main", components: [next] } })
    await waitFor(() => expect(reportedErrors()).toEqual(["CATALOG_NOT_FOUND"]))
    expect(screen.getByText("Before")).toBeInTheDocument()
    expect(screen.queryByText("After")).toBeNull()
  })

  it("runs a call in the catalog it names", async () => {
    const call = (name: string, value: unknown) => ({
      "@call": name,
      catalogId: BASIC_CATALOG_ID,
      args: { value },
    })
    const text = call("formatString", "Total ${formatNumber(value: 3)}")
    await show([root("badge"), { ...badge, text }], TSWEBUI_CATALOG_ID)
    expect(await screen.findByText("Total 3")).toBeInTheDocument()
    expect(reportedErrors()).toEqual([])
  })
})
