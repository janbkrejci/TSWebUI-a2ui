import { screen, within } from "@testing-library/react"
import { describe, expect } from "vitest"
import { axeSerial } from "../../testing/axe"
import {
  CATALOG_ID,
  columnTexts,
  dataModel,
  dispatchedActions,
  guardTestBodies,
  it,
  renderTable,
  rowCheckbox,
  SURFACE,
  table,
} from "./test-support"

// Table (C36) toolbar slot and selection bar: the `toolbar` child gets the table's
// search and controls through TableToolbarContext, the selection bar replaces its content, and
// the table's own toolbar keeps the order title, search, Columns, filter row toggle, create.

const columns = [
  { key: "name", title: "Name" },
  { key: "city", title: "City" },
]
const rows = [
  { id: 1, name: "Anna", city: "Brno" },
  { id: 2, name: "Bob", city: "Praha" },
  { id: 3, name: "Cyril", city: "Brno" },
]

/** A Table whose toolbar slot is a Column of a Toolbar (a Select, a Popover) and FilterChips. */
function slotted(
  tableProps: Record<string, unknown>,
  toolbarProps: Record<string, unknown> = {},
  data: Record<string, unknown> = {}
): unknown[] {
  return [
    { version: "1.0", createSurface: { surfaceId: SURFACE, catalogId: CATALOG_ID } },
    {
      version: "1.0",
      updateComponents: {
        surfaceId: SURFACE,
        components: [
          {
            id: "root",
            component: "Table",
            rows: { "@path": "/rows" },
            columns,
            selectable: false,
            paginated: false,
            toolbar: "bar",
            ...tableProps,
          },
          { id: "bar", component: "Column", children: ["tools", "chips"] },
          {
            id: "tools",
            component: "Toolbar",
            children: ["saved"],
            end: ["filter"],
            "@accessibility": { label: "List tools" },
            ...toolbarProps,
          },
          {
            id: "saved",
            component: "Button",
            child: "savedLabel",
            action: { event: { name: "saved" } },
          },
          { id: "savedLabel", component: "Text", text: "Saved" },
          { id: "filter", component: "Popover", label: "Filter", content: "filterBody" },
          { id: "filterBody", component: "Text", text: "conditions" },
          {
            id: "chips",
            component: "FilterChips",
            items: { "@path": "/chips" },
            removeAction: { event: { name: "remove" } },
          },
        ],
      },
    },
    dataModel("/", { rows, chips: [{ value: 1, label: "City: Brno" }], ...data }),
  ]
}

/** The names of the toolbar's controls in document order. */
function toolbarOrder(toolbar: HTMLElement): string[] {
  return [...toolbar.querySelectorAll<HTMLElement>("button, input")].map(
    (el) => el.getAttribute("aria-label") ?? el.textContent?.trim() ?? ""
  )
}

describe("Table toolbar slot", () => {
  it("renders the slot instead of the own toolbar, with the table's search and controls", async () => {
    const view = await renderTable(
      slotted({ filterRowToggle: true, createAction: { event: { name: "create" } } }),
      { locale: "en" }
    )
    expect(document.querySelector('[data-slot="table-toolbar"]')).toBeNull()
    const toolbar = screen.getByRole("toolbar", { name: "List tools" })
    expect(toolbarOrder(toolbar)).toEqual([
      "Saved",
      "Search...",
      "Filter",
      "Columns",
      "Column filters",
      "New record",
    ])
    // The chips stand under the toolbar, in the slot.
    expect(screen.getByRole("button", { name: "Remove filter City: Brno" })).toBeInTheDocument()
    // The table's search works from the slot.
    await view.user.type(within(toolbar).getByRole("textbox", { name: "Search..." }), "Bob")
    expect(columnTexts(0)).toEqual(["Bob"])
    // So does the filter row toggle.
    await view.user.click(within(toolbar).getByRole("button", { name: "Column filters" }))
    expect(document.querySelector('[data-slot="table-filter-row"]')).not.toBeNull()
    await view.user.click(within(toolbar).getByRole("button", { name: "New record" }))
    expect(dispatchedActions(view).map((a) => a.name)).toEqual(["create"])
  })

  it("leaves the table's search out when the Toolbar has its own", async () => {
    await renderTable(
      slotted({}, { search: { "@path": "/q" }, searchPlaceholder: "Find" }, { q: "" }),
      { locale: "en" }
    )
    const toolbar = screen.getByRole("toolbar", { name: "List tools" })
    expect(within(toolbar).getByRole("searchbox", { name: "Find" })).toBeInTheDocument()
    expect(within(toolbar).queryByRole("textbox", { name: "Search..." })).toBeNull()
  })

  it("shows no search and no controls when the table has none", async () => {
    await renderTable(slotted({ showSearch: false, showColumnSelector: false }))
    const toolbar = screen.getByRole("toolbar", { name: "List tools" })
    expect(toolbarOrder(toolbar)).toEqual(["Saved", "Filter"])
    expect(toolbar.querySelector('[data-slot="toolbar-table-controls"]')).toBeNull()
  })

  it("keeps the title above the slot and names the table by it", async () => {
    await renderTable(slotted({ title: "People" }))
    expect(screen.getByRole("table", { name: "People" })).toBeInTheDocument()
    const title = document.querySelector('[data-slot="table-title"]') as HTMLElement
    expect(
      title.compareDocumentPosition(screen.getByRole("toolbar")) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy()
  })

  it("replaces the content with the selection bar and brings it back on clear (cs)", async () => {
    const view = await renderTable(
      slotted({
        selectable: true,
        selection: { "@path": "/sel" },
        bulkMenu: [{ id: "archive", label: "Archivovat" }],
        bulkAction: { event: { name: "bulk" } },
      }),
      { locale: "cs" }
    )
    const toolbar = screen.getByRole("toolbar", { name: "List tools" })
    await view.user.click(rowCheckbox(1))
    await view.user.click(rowCheckbox(3))
    expect(toolbar).toHaveAttribute("data-selection", "true")
    expect(toolbarOrder(toolbar)).toEqual(["Hromadné akce", "Zrušit výběr"])
    expect(within(toolbar).getByText("2 vybráno")).toBeInTheDocument()
    // The chips under the toolbar stay.
    expect(screen.getByRole("button", { name: "Odebrat filtr City: Brno" })).toBeInTheDocument()
    await view.user.click(within(toolbar).getByRole("button", { name: "Hromadné akce" }))
    await view.user.click(screen.getByRole("menuitem", { name: "Archivovat" }))
    expect(dispatchedActions(view)[0]).toMatchObject({
      name: "bulk",
      context: { actionId: "archive", rowKeys: [1, 3] },
    })
    await view.user.click(within(toolbar).getByRole("button", { name: "Zrušit výběr" }))
    expect(view.data("/sel")).toEqual([])
    expect(toolbar).not.toHaveAttribute("data-selection")
    expect(toolbarOrder(toolbar)).toEqual(["Saved", "Hledat...", "Filter", "Sloupce"])
  })

  it("shows no selection bar without a bulk menu", async () => {
    const view = await renderTable(slotted({ selectable: true }))
    await view.user.click(rowCheckbox(1))
    expect(document.querySelector('[data-slot="table-selection-bar"]')).toBeNull()
    expect(screen.getByRole("toolbar")).not.toHaveAttribute("data-selection")
  })

  it("passes axe with the slot and the selection bar", async () => {
    const view = await renderTable(
      slotted(
        {
          selectable: true,
          selection: { "@path": "/sel" },
          filterRowToggle: true,
          bulkMenu: [{ id: "archive", label: "Archive" }],
        },
        {},
        { sel: [] }
      ),
      { locale: "en" }
    )
    expect(await axeSerial(view.container)).toHaveNoViolations()
    await view.user.click(rowCheckbox(2))
    expect(await axeSerial(view.container)).toHaveNoViolations()
  })
})

describe("Table own toolbar order", () => {
  it("orders title, search, Columns, the filter row toggle, create", async () => {
    await renderTable(
      table(
        {
          columns,
          title: "People",
          filterRowToggle: true,
          createAction: { event: { name: "create" } },
        },
        { rows }
      ),
      { locale: "en" }
    )
    const toolbar = document.querySelector('[data-slot="table-toolbar"]') as HTMLElement
    expect(toolbar.firstElementChild).toHaveAttribute("data-slot", "table-title")
    expect(toolbarOrder(toolbar)).toEqual(["Search...", "Columns", "Column filters", "New record"])
  })

  it("is replaced by the selection bar while rows are selected", async () => {
    const view = await renderTable(
      table(
        {
          columns,
          title: "People",
          selectable: true,
          bulkMenu: [{ id: "archive", label: "Archive" }],
        },
        { rows }
      ),
      { locale: "en" }
    )
    await view.user.click(rowCheckbox(2))
    const toolbar = document.querySelector('[data-slot="table-toolbar"]') as HTMLElement
    expect(toolbar.querySelector('[data-slot="table-title"]')).toBeNull()
    expect(within(toolbar).getByText("1 selected")).toBeInTheDocument()
    expect(toolbarOrder(toolbar)).toEqual(["Bulk actions", "Clear selection"])
    await view.user.click(within(toolbar).getByRole("button", { name: "Clear selection" }))
    expect(within(toolbar).getByText("People")).toBeInTheDocument()
  })
})

// Last top-level statement on purpose: vitest runs afterEach hooks in reverse order, so the body
// guard runs before the hooks above and before the setup file's cleanup.
guardTestBodies()
