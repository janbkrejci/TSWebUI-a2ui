/// <reference types="node" />
import { readFileSync } from "node:fs"
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { expectNoRenderErrors } from "@tswebui/renderer/react/testing"
import { TOOLBAR_SEARCH_DEBOUNCE_MS } from "@tswebui/schemas/components/Toolbar/constants"
import { schema } from "@tswebui/schemas/components/Toolbar/schema"
import { compileComponentSchema } from "@tswebui/schemas/schema/testing"
import { describe, expect, it, onTestFinished, vi } from "vitest"
import { axeSerial } from "../../testing/axe"
import { examplePath } from "../../testing/examplePath"
import { renderComponent } from "../../testing/renderComponent"
import { TableToolbarContext } from "../Table/toolbar-context"
import ToolbarDefinition from "./index"
import { Toolbar } from "./Toolbar"

// architecture.md §10.2 mapping: (1) examples and schema; (2) bound read of `search`; (3) 2W write
// of `search` while typing; (4) `searchAction` with the trimmed `search` after 300 ms, on Enter
// and on clear; (5) not Checkable, the schema rejects `checks`; (6) role toolbar with its label,
// Enter / Escape in the search; (7) axe; (8) cs and en placeholder and clear label. Plus the
// TableToolbarContext (search, controls, selection).

type Message = Record<string, unknown>
const loadExample = (name: string): Message[] =>
  JSON.parse(readFileSync(examplePath("Toolbar", name), "utf8")) as Message[]

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
const SURFACE = "toolbar"

function surface(props: Record<string, unknown>, data?: Record<string, unknown>): unknown[] {
  const messages: unknown[] = [
    { version: "1.0", createSurface: { surfaceId: SURFACE, catalogId: CATALOG_ID } },
    {
      version: "1.0",
      updateComponents: {
        surfaceId: SURFACE,
        components: [
          { id: "root", component: "Toolbar", children: ["a"], ...props },
          { id: "a", component: "Button", child: "aText", action: { event: { name: "a" } } },
          { id: "aText", component: "Text", text: "Lead" },
          { id: "b", component: "Button", child: "bText", action: { event: { name: "b" } } },
          { id: "bText", component: "Text", text: "Tail" },
        ],
      },
    },
  ]
  if (data !== undefined) {
    messages.push({
      version: "1.0",
      updateDataModel: { surfaceId: SURFACE, path: "/", value: data },
    })
  }
  return messages
}

const searchProps = {
  search: { "@path": "/q" },
  searchAction: { event: { name: "search", context: { list: "orders" } } },
}

function fakeTimers(): void {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
  onTestFinished(() => {
    vi.useRealTimers()
  })
}

const actions = (view: { dispatched: readonly { action: unknown }[] }) =>
  view.dispatched.map((d) => d.action as { name: string; context: Record<string, unknown> })

describe("Toolbar definition and schema", () => {
  it("is a valid definition named after its folder", () => {
    expect(ToolbarDefinition.name).toBe("Toolbar")
    expect(typeof ToolbarDefinition.impl).toBe("function")
  })

  it("requires children and rejects unknown props and checks", () => {
    const validate = compileComponentSchema(schema)
    expect(validate({ id: "root", component: "Toolbar", children: [] })).toBe(true)
    expect(validate({ id: "root", component: "Toolbar" })).toBe(false)
    expect(validate({ id: "root", component: "Toolbar", children: [], search: "x" })).toBe(false)
    expect(validate({ id: "root", component: "Toolbar", children: [], checks: [] })).toBe(false)
  })
})

describe("Toolbar examples", () => {
  it("renders the minimal example as a toolbar row", async () => {
    const view = await renderComponent(loadExample("minimal"))
    const toolbar = screen.getByRole("toolbar")
    expect(toolbar).toHaveAttribute("data-slot", "toolbar")
    expect(toolbar).toHaveClass("flex-nowrap")
    expect(within(toolbar).getByRole("button", { name: "Add" })).toBeInTheDocument()
    expect(within(toolbar).queryByRole("searchbox")).toBeNull()
    expectNoRenderErrors(view)
  })

  it("renders the full example with leading items, search and end items", async () => {
    const view = await renderComponent(loadExample("full"), { locale: "en" })
    const toolbar = screen.getByRole("toolbar", { name: "Orders toolbar" })
    const search = within(toolbar).getByRole("searchbox", { name: "Search orders…" })
    const exportButton = within(toolbar).getByRole("button", { name: "Export" })
    expect(
      search.compareDocumentPosition(exportButton) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy()
    expectNoRenderErrors(view)
    expect(await axeSerial(view.container)).toHaveNoViolations()
  })

  it("renders the list toolbar example (Table, Toolbar, FilterChips, Popover)", async () => {
    const view = await renderComponent(loadExample("listToolbar"), { locale: "en" })
    const toolbar = screen.getByRole("toolbar", { name: "Orders toolbar" })
    expect(within(toolbar).getByRole("button", { name: "Filter (2)" })).toBeInTheDocument()
    expect(within(toolbar).getByRole("button", { name: "Columns" })).toBeInTheDocument()
    expect(within(toolbar).getByRole("button", { name: "Column filters" })).toBeInTheDocument()
    expect(within(toolbar).getByRole("textbox", { name: "Search..." })).toBeInTheDocument()
    expect(screen.getAllByRole("listitem")).toHaveLength(2)
    expectNoRenderErrors(view)
  })
})

describe("Toolbar search", () => {
  it("reads the bound text and writes every keystroke (2W)", async () => {
    const view = await renderComponent(surface(searchProps, { q: "acme" }))
    const input = screen.getByRole("searchbox")
    expect(input).toHaveValue("acme")
    expect(input).toHaveAttribute("type", "search")
    fireEvent.change(input, { target: { value: "acme s" } })
    expect(view.data("/q")).toBe("acme s")
    await view.push([
      { version: "1.0", updateDataModel: { surfaceId: SURFACE, path: "/q", value: "globex" } },
    ])
    expect(input).toHaveValue("globex")
  })

  it("fires searchAction with the trimmed text 300 ms after the last keystroke", async () => {
    const view = await renderComponent(surface(searchProps, { q: "" }))
    // Exact timer boundaries from here on (the render needs real timeouts).
    fakeTimers()
    const input = screen.getByRole("searchbox")
    fireEvent.change(input, { target: { value: " ac" } })
    await act(async () => {
      vi.advanceTimersByTime(TOOLBAR_SEARCH_DEBOUNCE_MS - 1)
    })
    fireEvent.change(input, { target: { value: " acme " } })
    await act(async () => {
      vi.advanceTimersByTime(TOOLBAR_SEARCH_DEBOUNCE_MS - 1)
    })
    expect(actions(view)).toEqual([])
    await act(async () => {
      vi.advanceTimersByTime(1)
    })
    expect(actions(view)).toEqual([
      expect.objectContaining({ name: "search", context: { list: "orders", search: "acme" } }),
    ])
  })

  it("fires at once on Enter and on clear, and Escape clears", async () => {
    const view = await renderComponent(surface(searchProps, { q: "" }), { locale: "en" })
    const input = screen.getByRole("searchbox", { name: "Search…" })
    fireEvent.change(input, { target: { value: "bob" } })
    fireEvent.keyDown(input, { key: "Enter" })
    expect(actions(view).map((a) => a.context.search)).toEqual(["bob"])
    // The pending debounce was cancelled by Enter.
    await act(async () => {
      await new Promise((done) => setTimeout(done, TOOLBAR_SEARCH_DEBOUNCE_MS + 50))
    })
    expect(actions(view)).toHaveLength(1)
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }))
    expect(input).toHaveValue("")
    expect(view.data("/q")).toBe("")
    expect(input).toHaveFocus()
    expect(actions(view).map((a) => a.context.search)).toEqual(["bob", ""])
    fireEvent.change(input, { target: { value: "x" } })
    fireEvent.keyDown(input, { key: "Escape" })
    expect(input).toHaveValue("")
    await waitFor(() => expect(actions(view).map((a) => a.context.search)).toEqual(["bob", "", ""]))
    expect(screen.queryByRole("button", { name: "Clear search" })).toBeNull()
  })

  it("speaks Czech", async () => {
    await renderComponent(surface(searchProps, { q: "x" }))
    expect(screen.getByRole("searchbox", { name: "Hledat…" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Vymazat hledání" })).toBeInTheDocument()
  })

  it("puts the end items after the search", async () => {
    await renderComponent(surface({ ...searchProps, end: ["b"] }, { q: "" }))
    const toolbar = screen.getByRole("toolbar")
    const order = [...toolbar.querySelectorAll("button, input")].map(
      (el) => el.getAttribute("aria-label") ?? el.textContent
    )
    expect(order).toEqual(["Lead", "Hledat…", "Tail"])
  })
})

describe("Toolbar in a Table (TableToolbarContext)", () => {
  const def = { id: "t", component: "Toolbar", children: [] }
  const api = {
    surfaceId: "s",
    componentId: "t",
    scope: "",
    isBound: () => false,
    write: () => undefined,
    dispatch: async () => undefined,
    renderChild: () => null,
    renderChildren: () => [],
    validation: { errors: [], visible: false },
    resolve: <T,>(v: unknown) => v as T,
    data: () => undefined,
  } as unknown as Parameters<typeof Toolbar>[0]["api"]

  it("shows the table's search and appends its controls; the selection replaces both", () => {
    const view = render(
      <TableToolbarContext.Provider
        value={{
          search: <input aria-label="table search" />,
          controls: <button type="button">Columns</button>,
          selection: null,
        }}
      >
        <Toolbar def={def} props={{ component: "Toolbar", children: [] }} api={api} />
      </TableToolbarContext.Provider>
    )
    const toolbar = screen.getByRole("toolbar")
    expect(within(toolbar).getByRole("textbox", { name: "table search" })).toBeInTheDocument()
    expect(within(toolbar).getByRole("button", { name: "Columns" })).toBeInTheDocument()
    view.rerender(
      <TableToolbarContext.Provider
        value={{
          search: <input aria-label="table search" />,
          controls: <button type="button">Columns</button>,
          selection: <span>2 selected</span>,
        }}
      >
        <Toolbar def={def} props={{ component: "Toolbar", children: [] }} api={api} />
      </TableToolbarContext.Provider>
    )
    expect(toolbar).toHaveAttribute("data-selection", "true")
    expect(toolbar).toHaveTextContent(/^2 selected$/)
    view.unmount()
  })
})
