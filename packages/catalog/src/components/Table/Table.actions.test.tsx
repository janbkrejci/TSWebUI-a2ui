import { screen, within } from "@testing-library/react"
import { expectNoRenderErrors } from "@tswebui/renderer/react/testing"
import { afterEach, describe, expect, vi } from "vitest"
import { axeSerial } from "../../testing/axe"
import {
  byName,
  cellLink,
  columnTexts,
  dispatchedActions,
  filterInput,
  full,
  guardTestBodies,
  it,
  moveButtons,
  pageButton,
  quietWarn,
  renderTable,
  rowByKey,
  rowCheckbox,
  t3Columns,
  t3Rows,
  t3Table,
  t4Columns,
  t4Rows,
  table,
} from "./test-support"

// Table (C36) T4 tests: row click, clickable columns, click filter, row menu, bulk menu,
// create button, keyboard, validation and axe; the row icon actions (G7, `rowActions`). The §10.2 mapping is in Table.test.tsx.

afterEach(() => {
  vi.restoreAllMocks()
})

describe("Table row click", () => {
  it("dispatches rowAction in the row item scope with rowKey and row", async () => {
    quietWarn()
    const view = await renderTable(
      table(
        {
          columns: t4Columns,
          defaultSorting: byName,
          rowAction: {
            event: {
              name: "open",
              context: { n: { "@path": "name" }, abs: { "@path": "/x" }, rowKey: "author" },
            },
          },
        },
        { rows: t4Rows, x: 7 }
      )
    )
    // Sorted by name: Alpha (data index 2) is the first body row.
    expect(columnTexts(0)[0]).toBe("Alpha")
    expect(rowByKey(2)).toHaveAttribute("tabindex", "0")
    expect(rowByKey(2)).toHaveClass("cursor-pointer")
    await view.user.click(within(rowByKey(2)).getByText("Alpha"))
    const actions = dispatchedActions(view)
    expect(actions).toHaveLength(1)
    expect(actions[0]?.name).toBe("open")
    expect(actions[0]?.sourceComponentId).toBe("root")
    expect(actions[0]?.context).toEqual({ n: "Alpha", abs: 7, rowKey: 2, row: t4Rows[2] })
    expectNoRenderErrors(view)
  })

  it("is inert without rowAction", async () => {
    quietWarn()
    const view = await renderTable(table({ columns: t4Columns }, { rows: t4Rows }))
    expect(rowByKey(1)).not.toHaveAttribute("tabindex")
    expect(rowByKey(1)).not.toHaveClass("cursor-pointer")
    await view.user.click(within(rowByKey(1)).getByText("Bravo"))
    expect(view.dispatched).toEqual([])
  })

  it("does not fire on a checkbox click", async () => {
    const view = await renderTable(
      t3Table({ columns: t3Columns, rowAction: { event: { name: "open" } } }, { rows: t3Rows(3) })
    )
    await view.user.click(rowCheckbox(2))
    expect(rowCheckbox(2).checked).toBe(true)
    expect(view.dispatched).toEqual([])
  })
})

describe("Table clickable columns", () => {
  const rowAction = { event: { name: "open" } }

  it("renders link cells that dispatch rowAction with the column key once", async () => {
    quietWarn()
    const view = await renderTable(
      table({ columns: t4Columns, clickableColumns: true, rowAction }, { rows: t4Rows })
    )
    const link = within(rowByKey(1)).getByRole("button", { name: "B" })
    expect(link).toHaveClass("text-primary")
    // A plain column stays plain.
    expect(within(rowByKey(1)).queryByRole("button", { name: "Bravo" })).toBeNull()
    await view.user.click(link)
    const actions = dispatchedActions(view)
    expect(actions).toHaveLength(1)
    expect(actions[0]?.context).toEqual({ rowKey: 1, row: t4Rows[1], column: "code" })
  })

  it("keeps cells plain when clickableColumns is false", async () => {
    quietWarn()
    const view = await renderTable(table({ columns: t4Columns, rowAction }, { rows: t4Rows }))
    expect(within(rowByKey(1)).queryByRole("button")).toBeNull()
    await view.user.click(within(rowByKey(1)).getByText("B"))
    expect(dispatchedActions(view)[0]?.context).toEqual({ rowKey: 1, row: t4Rows[1] })
  })

  it("keeps cells plain without rowAction or a click filter", async () => {
    quietWarn()
    await renderTable(table({ columns: t4Columns, clickableColumns: true }, { rows: t4Rows }))
    expect(screen.queryByRole("button", { name: "B" })).toBeNull()
  })

  it("wraps a clickable boolean cell without nesting the switch in a button", async () => {
    const columns = [
      { key: "name", title: "Name" },
      { key: "active", title: "Active", type: "boolean", clickable: true },
    ]
    const view = await renderTable(
      table(
        { columns, clickableColumns: true, rowAction },
        { rows: [{ id: 1, name: "a", active: true }] }
      )
    )
    const link = cellLink(1)
    expect(link.tagName).toBe("DIV")
    await view.user.click(within(link).getByRole("switch"))
    expect(dispatchedActions(view)[0]?.context).toEqual({
      rowKey: 1,
      row: { id: 1, name: "a", active: true },
      column: "active",
    })
  })
})

describe("Table click filter", () => {
  it("sets and removes the column filter instead of dispatching", async () => {
    quietWarn()
    const view = await renderTable(
      t3Table(
        {
          columns: t4Columns,
          selectable: false,
          clickableColumns: true,
          clickFilterColumns: ["customer.name"],
          predefinedFilters: { "customer.name": "!Globex" },
          defaultSorting: byName,
          rowAction: { event: { name: "open" } },
        },
        { rows: t4Rows }
      ),
      { locale: "en" }
    )
    expect(filterInput("Customer")).toHaveValue("!Globex")
    expect(columnTexts(0)).toEqual(["Bravo", "Charlie", "Delta"])
    // An empty cell is no link (only the code cell of Charlie is).
    expect(rowByKey(3).querySelectorAll('[data-slot="table-cell-link"]')).toHaveLength(1)
    // The click replaces the predefined filter of the column.
    await view.user.click(within(rowByKey(1)).getByRole("button", { name: "Acme" }))
    expect(filterInput("Customer")).toHaveValue("Acme")
    expect(columnTexts(0)).toEqual(["Bravo", "Delta"])
    expect(view.dispatched).toEqual([])
    // The code column is clickable but not a click filter column: it fires rowAction.
    await view.user.click(within(rowByKey(1)).getByRole("button", { name: "B" }))
    expect(dispatchedActions(view)).toHaveLength(1)
  })

  it("goes back to the first page", async () => {
    quietWarn()
    const view = await renderTable(
      t3Table(
        {
          columns: t4Columns,
          selectable: false,
          pageSize: 2,
          clickableColumns: true,
          clickFilterColumns: ["customer.name"],
          defaultSorting: byName,
        },
        { rows: t4Rows }
      ),
      { locale: "en" }
    )
    await view.user.click(pageButton("Next"))
    expect(columnTexts(0)).toEqual(["Charlie", "Delta"])
    await view.user.click(within(rowByKey(4)).getByRole("button", { name: "Acme" }))
    expect(columnTexts(0)).toEqual(["Bravo", "Delta"])
    expect(screen.getByText("Page 1 of 1")).toBeInTheDocument()
  })
})

describe("Table row menu", () => {
  const rowMenu = [
    { id: "edit", label: "Edit", icon: "edit" },
    { id: "del", label: "Delete", icon: "delete", tone: "danger" },
    { id: "info", label: "Info", tone: "info" },
  ]
  const menuTable = (extra: Record<string, unknown> = {}) =>
    table(
      {
        columns: t3Columns,
        rowMenu,
        rowMenuAction: { event: { name: "menu", context: { n: { "@path": "name" }, k: "v" } } },
        rowAction: { event: { name: "open" } },
        ...extra,
      },
      { rows: ["not a row", ...t3Rows(3)] }
    )
  const trigger = (key: number, name = "Otevřít menu"): HTMLElement =>
    within(rowByKey(key)).getByRole("button", { name })

  it("dispatches rowMenuAction with actionId, rowKey and row in the row scope", async () => {
    quietWarn()
    const view = await renderTable(menuTable())
    await view.user.click(trigger(2))
    const menu = screen.getByRole("menu")
    expect(within(menu).getByText("Akce")).toBeInTheDocument()
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((i) => i.textContent)
    ).toEqual(["Edit", "Delete", "Info"])
    expect(within(menu).getByRole("menuitem", { name: "Delete" })).toHaveAttribute(
      "data-variant",
      "destructive"
    )
    expect(within(menu).getByRole("menuitem", { name: "Info" })).toHaveClass("text-info")
    await view.user.click(within(menu).getByRole("menuitem", { name: "Edit" }))
    const actions = dispatchedActions(view)
    // The menu never fires rowAction.
    expect(actions).toHaveLength(1)
    expect(actions[0]?.name).toBe("menu")
    expect(actions[0]?.context).toEqual({
      n: "Row 2",
      k: "v",
      actionId: "edit",
      rowKey: 2,
      row: { id: 2, name: "Row 2" },
    })
    expect(screen.queryByRole("menu")).toBeNull()
  })

  it("opens with Enter, closes with Escape and does not fire rowAction", async () => {
    quietWarn()
    const view = await renderTable(menuTable())
    trigger(1).focus()
    await view.user.keyboard("{Enter}")
    expect(screen.getByRole("menu")).toBeInTheDocument()
    await view.user.keyboard("{Escape}")
    expect(screen.queryByRole("menu")).toBeNull()
    expect(trigger(1)).toHaveFocus()
    await view.user.keyboard("{Enter}")
    await view.user.keyboard("{ArrowDown}{Enter}")
    const actions = dispatchedActions(view)
    expect(actions.map((a) => a.name)).toEqual(["menu"])
  })

  it("has English texts", async () => {
    quietWarn()
    const view = await renderTable(menuTable(), { locale: "en" })
    await view.user.click(trigger(1, "Open menu"))
    expect(within(screen.getByRole("menu")).getByText("Actions")).toBeInTheDocument()
  })

  it("adds no actions column without a menu", async () => {
    quietWarn()
    await renderTable(menuTable({ rowMenu: undefined }))
    expect(document.querySelector('[data-slot="table-actions-cell"]')).toBeNull()
    expect(screen.queryByRole("button", { name: "Otevřít menu" })).toBeNull()
  })

  it("has no axe violations with the menu open", async () => {
    quietWarn()
    const view = await renderTable(menuTable())
    await view.user.click(trigger(1))
    expect(screen.getByRole("menu")).toBeInTheDocument()
    // The menu is portalled to <body> outside any landmark of this bare test page; the app shell
    // provides the landmarks, so the page-level `region` rule does not apply here.
    expect(
      await axeSerial(document.body, { rules: { region: { enabled: false } } })
    ).toHaveNoViolations()
  })
})

describe("Table bulk menu", () => {
  const bulkTable = (selection: unknown[], extra: Record<string, unknown> = {}) =>
    t3Table(
      {
        columns: t3Columns,
        selection: { "@path": "/selection" },
        bulkMenu: [
          { id: "archive", label: { "@path": "/labels/archive" }, icon: "folder" },
          { id: "mail", label: "Mail" },
        ],
        bulkAction: { event: { name: "bulk", context: { src: "t" } } },
        rowAction: { event: { name: "open" } },
        ...extra,
      },
      { rows: t3Rows(5), selection, labels: { archive: "Archivovat" } }
    )

  it("is shown only while rows are selected, in the toolbar's selection bar", async () => {
    const view = await renderTable(bulkTable([]))
    expect(screen.queryByRole("button", { name: "Hromadné akce" })).toBeNull()
    // No row menu: no actions column; the bulk menu is never in a header cell.
    expect(screen.queryByRole("columnheader", { name: "Akce" })).toBeNull()
    expect(document.querySelector('[data-slot="table-actions-cell"]')).toBeNull()
    await view.user.click(rowCheckbox(2))
    const bar = document.querySelector<HTMLElement>('[data-slot="table-selection-bar"]')
    expect(bar).not.toBeNull()
    expect(bar?.closest('[data-slot="table-toolbar"]')).not.toBeNull()
    expect(bar?.closest("thead")).toBeNull()
    expect(within(bar as HTMLElement).getByText("1 vybráno")).toBeInTheDocument()
    expect(
      within(bar as HTMLElement).getByRole("button", { name: "Hromadné akce" })
    ).toBeInTheDocument()
    // The selection bar replaces the toolbar's content (search, column selector).
    expect(screen.queryByRole("searchbox")).toBeNull()
    expect(screen.queryByRole("textbox", { name: "Hledat..." })).toBeNull()
    expect(document.querySelector('[data-slot="table-column-selector"]')).toBeNull()
  })

  it("dispatches bulkAction with every selected key and the present rows", async () => {
    const view = await renderTable(bulkTable([3, 999, 1]))
    expect(screen.getByText("3 vybráno")).toBeInTheDocument()
    await view.user.click(
      document.querySelector<HTMLElement>('[data-slot="table-bulk-menu"] button') as HTMLElement
    )
    const menu = screen.getByRole("menu")
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((i) => i.textContent)
    ).toEqual(["Archivovat", "Mail"])
    await view.user.click(within(menu).getByRole("menuitem", { name: "Archivovat" }))
    const actions = dispatchedActions(view)
    expect(actions).toHaveLength(1)
    expect(actions[0]?.name).toBe("bulk")
    expect(actions[0]?.context).toEqual({
      src: "t",
      actionId: "archive",
      rowKeys: [3, 999, 1],
      rows: [
        { id: 1, name: "Row 1" },
        { id: 3, name: "Row 3" },
      ],
    })
  })

  it("clears the selection without dispatching and brings the toolbar back", async () => {
    const view = await renderTable(bulkTable([3, 999, 1]), { locale: "en" })
    expect(screen.getByText("3 selected")).toBeInTheDocument()
    await view.user.click(screen.getByRole("button", { name: "Clear selection" }))
    expect(view.data("/selection")).toEqual([])
    expect(rowCheckbox(1).checked).toBe(false)
    expect(screen.queryByRole("button", { name: "Bulk actions" })).toBeNull()
    expect(document.querySelector('[data-slot="table-selection-bar"]')).toBeNull()
    expect(screen.getByRole("button", { name: "Columns" })).toBeInTheDocument()
    expect(view.dispatched).toEqual([])
  })

  it("has no bulk menu when selectable is false", async () => {
    await renderTable(bulkTable([1], { selectable: false }))
    expect(screen.queryByRole("button", { name: "Hromadné akce" })).toBeNull()
    expect(document.querySelector('[data-slot="table-actions-cell"]')).toBeNull()
  })
})

describe("Table create button", () => {
  it("is absent without createAction", async () => {
    await renderTable(table({ columns: t3Columns }, { rows: t3Rows(2) }))
    expect(document.querySelector('[data-slot="table-create"]')).toBeNull()
  })

  it.each([
    ["cs", "Nový záznam"],
    ["en", "New record"],
  ] as const)("has the default label in %s and dispatches createAction", async (locale, text) => {
    const view = await renderTable(
      table(
        {
          columns: t3Columns,
          showSearch: false,
          createAction: { event: { name: "create", context: { kind: "order" } } },
        },
        { rows: t3Rows(2) }
      ),
      { locale }
    )
    await view.user.click(screen.getByRole("button", { name: text }))
    const actions = dispatchedActions(view)
    expect(actions).toHaveLength(1)
    expect(actions[0]?.name).toBe("create")
    expect(actions[0]?.context).toEqual({ kind: "order" })
  })

  it("prefers createLabel", async () => {
    await renderTable(
      table(
        { columns: t3Columns, createAction: { event: { name: "c" } }, createLabel: "Add order" },
        { rows: t3Rows(2) }
      )
    )
    expect(screen.getByRole("button", { name: "Add order" })).toBeInTheDocument()
  })
})

describe("Table T4 keyboard, validation and axe", () => {
  it("reaches the row and the cell link by Tab and fires with Enter", async () => {
    quietWarn()
    const view = await renderTable(
      table(
        {
          columns: t4Columns,
          showSearch: false,
          filterable: false,
          sortable: false,
          showColumnSelector: false,
          reorderable: false,
          clickableColumns: true,
          rowAction: { event: { name: "open" } },
        },
        { rows: t4Rows }
      )
    )
    await view.user.tab()
    expect(rowByKey(1)).toHaveFocus()
    await view.user.keyboard("{Enter}")
    await view.user.tab()
    expect(within(rowByKey(1)).getByRole("button", { name: "B" })).toHaveFocus()
    await view.user.keyboard("{Enter}")
    expect(dispatchedActions(view).map((a) => a.context)).toEqual([
      { rowKey: 1, row: t4Rows[1] },
      { rowKey: 1, row: t4Rows[1], column: "code" },
    ])
  })

  it("drops a column keyed __actions with a warning", async () => {
    const warn = quietWarn()
    await renderTable(
      table(
        {
          // Hidden fillers put the bad column at an index no other test warns about (the
          // warnings are deduplicated per component and index).
          columns: [
            ...t3Columns,
            ...Array.from({ length: 8 }, (_, i) => ({ key: `h${i}`, title: "H", visible: false })),
            { key: "__actions", title: "X" },
          ],
          rowMenu: [{ id: "ok", label: "Ok" }],
        },
        { rows: t3Rows(1) }
      )
    )
    expect(screen.queryByRole("columnheader", { name: "X" })).toBeNull()
    // Name and the actions column. Invalid menu items fail the catalog schema before they reach
    // the component, so their validation is covered by row-actions.test.ts.
    expect(screen.getAllByRole("columnheader")).toHaveLength(2)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("invalid column at 9"))
  })

  it("has no axe violations with every T4 control", async () => {
    quietWarn()
    const view = await renderTable(
      t3Table(
        {
          columns: t4Columns,
          title: "Orders",
          clickableColumns: true,
          clickFilterColumns: ["customer.name"],
          rowAction: { event: { name: "open" } },
          rowMenu: [{ id: "edit", label: "Edit" }],
          rowMenuAction: { event: { name: "menu" } },
          bulkMenu: [{ id: "archive", label: "Archive" }],
          bulkAction: { event: { name: "bulk" } },
          createAction: { event: { name: "create" } },
          selection: { "@path": "/selection" },
        },
        { rows: t4Rows, selection: [1] }
      )
    )
    expect(screen.getByRole("button", { name: "Hromadné akce" })).toBeInTheDocument()
    expect(await axeSerial(view.container)).toHaveNoViolations()
  })

  it("wires the full example", async () => {
    const view = await renderTable(full, { locale: "en" })
    // A-003 is selected: the toolbar slot shows the selection bar until it is cleared.
    expect(screen.getByText("1 selected")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "New order" })).toBeNull()
    await view.user.click(screen.getByRole("button", { name: "Clear selection" }))
    expect(screen.getByRole("button", { name: "New order" })).toBeInTheDocument()
    await view.user.click(within(rowByKey("A-001")).getByRole("button", { name: "A-001" }))
    expect(dispatchedActions(view)[0]).toMatchObject({
      name: "openOrder",
      context: { source: "orders", name: "Desk", rowKey: "A-001", column: "code" },
    })
    await view.user.click(within(rowByKey("A-001")).getByRole("button", { name: "Acme" }))
    expect(screen.getByRole("combobox", { name: "Customer" })).toHaveTextContent("Acme")
    expect(dispatchedActions(view)).toHaveLength(1)
  })
})

describe("Table rowActions (G7)", () => {
  const rowActions = [
    {
      icon: "edit",
      label: "Edit",
      action: { event: { name: "edit", context: { k: "v", n: { "@path": "name" } } } },
    },
    { icon: "delete", label: "Delete", tone: "danger", action: { event: { name: "del" } } },
  ]
  const actionsTable = (extra: Record<string, unknown> = {}) =>
    table(
      {
        columns: t4Columns,
        rowKey: "id",
        rowActions,
        rowAction: { event: { name: "open" } },
        ...extra,
      },
      { rows: t4Rows }
    )
  const actionsCell = (key: number): HTMLElement => {
    const cell = rowByKey(key).querySelector<HTMLElement>('[data-slot="table-row-actions-cell"]')
    if (cell === null) throw new Error(`no row actions cell in row ${key}`)
    return cell
  }

  it("fires the item's action with {key, row} in the row scope and not rowAction", async () => {
    quietWarn()
    const view = await renderTable(actionsTable())
    await view.user.click(within(rowByKey(2)).getByRole("button", { name: "Delete" }))
    let actions = dispatchedActions(view)
    expect(actions).toHaveLength(1)
    expect(actions[0]?.name).toBe("del")
    expect(actions[0]?.sourceComponentId).toBe("root")
    expect(actions[0]?.context).toEqual({ key: 2, row: t4Rows[2] })
    await view.user.click(within(rowByKey(3)).getByRole("button", { name: "Edit" }))
    actions = dispatchedActions(view)
    expect(actions.map((a) => a.name)).toEqual(["del", "edit"])
    // The author context is kept and a relative path resolves against the row.
    expect(actions[1]?.context).toEqual({ k: "v", n: "Charlie", key: 3, row: t4Rows[3] })
    expectNoRenderErrors(view)
  })

  it("labels the buttons and pins the last column to the right", async () => {
    quietWarn()
    await renderTable(actionsTable())
    const row = rowByKey(1)
    const del = within(row).getByRole("button", { name: "Delete" })
    expect(del).toHaveAttribute("title", "Delete")
    expect(del).toHaveClass("text-destructive")
    expect(within(row).getByRole("button", { name: "Edit" })).toHaveAttribute("title", "Edit")
    const cell = actionsCell(1)
    expect(row.lastElementChild).toBe(cell)
    expect(cell).toHaveAttribute("data-pinned-right", "true")
    expect(cell).not.toHaveAttribute("data-pinned")
    expect(cell.style.position).toBe("sticky")
    expect(cell.style.right).toBe("0px")
    const headers = screen.getAllByRole("columnheader")
    expect(headers[headers.length - 1]).toHaveTextContent("Akce řádku")
    expect(headers[headers.length - 1]).toHaveAttribute("data-pinned-right", "true")
  })

  it("has an English header", async () => {
    quietWarn()
    await renderTable(actionsTable(), { locale: "en" })
    expect(screen.getByRole("columnheader", { name: "Row actions" })).toBeInTheDocument()
  })

  it("puts the buttons in the tab order and fires with Enter, not rowAction", async () => {
    quietWarn()
    const view = await renderTable(
      actionsTable({
        columns: t3Columns,
        showSearch: false,
        filterable: false,
        sortable: false,
        showColumnSelector: false,
        reorderable: false,
      })
    )
    await view.user.tab()
    expect(rowByKey(1)).toHaveFocus()
    await view.user.tab()
    expect(within(rowByKey(1)).getByRole("button", { name: "Edit" })).toHaveFocus()
    await view.user.tab()
    const del = within(rowByKey(1)).getByRole("button", { name: "Delete" })
    expect(del).toHaveFocus()
    await view.user.keyboard("{Enter}")
    const actions = dispatchedActions(view)
    expect(actions.map((a) => a.name)).toEqual(["del"])
    expect(actions[0]?.context).toEqual({ key: 1, row: t4Rows[1] })
  })

  it("adds no column for an empty array", async () => {
    quietWarn()
    await renderTable(actionsTable({ rowActions: [] }))
    expect(document.querySelector('[data-slot="table-row-actions-cell"]')).toBeNull()
    expect(screen.queryByRole("columnheader", { name: "Akce řádku" })).toBeNull()
    expect(screen.getAllByRole("columnheader")).toHaveLength(t4Columns.length)
  })

  it("works in server mode with the server rows", async () => {
    quietWarn()
    const serverRows = [
      { id: 41, name: "Row 41" },
      { id: 42, name: "Row 42" },
    ]
    const view = await renderTable(
      table(
        {
          mode: "server",
          columns: t3Columns,
          rowKey: "id",
          rowActions,
          query: { "@path": "/query" },
          rowCount: { "@path": "/rowCount" },
          queryAction: { event: { name: "load" } },
        },
        { rows: serverRows, rowCount: 2 }
      )
    )
    await view.user.click(within(rowByKey(42)).getByRole("button", { name: "Delete" }))
    const del = dispatchedActions(view).filter((a) => a.name === "del")
    expect(del).toHaveLength(1)
    expect(del[0]?.context).toEqual({ key: 42, row: serverRows[1] })
  })

  it("keeps the column last when columns move", async () => {
    quietWarn()
    const view = await renderTable(actionsTable({ reorderable: true }))
    expect(moveButtons("Customer").right).toBeDisabled()
    await view.user.click(moveButtons("Name").right)
    expect(rowByKey(1).lastElementChild).toBe(actionsCell(1))
  })

  it("is never frozen on the left", async () => {
    quietWarn()
    await renderTable(actionsTable({ pinnedColumnCount: 99 }))
    const cell = actionsCell(1)
    expect(cell).toHaveAttribute("data-pinned-right", "true")
    expect(cell).not.toHaveAttribute("data-pinned")
    const first = rowByKey(1).firstElementChild
    expect(first).toHaveAttribute("data-pinned", "true")
  })

  it("has no axe violations with the row menu, selection and a sticky header", async () => {
    quietWarn()
    const view = await renderTable(
      t3Table(
        {
          columns: t4Columns,
          title: "Orders",
          rowKey: "id",
          rowActions,
          rowAction: { event: { name: "open" } },
          rowMenu: [{ id: "more", label: "More" }],
          rowMenuAction: { event: { name: "menu" } },
          stickyHeader: true,
          maxHeight: "300px",
          selection: { "@path": "/selection" },
        },
        { rows: t4Rows, selection: [1] }
      )
    )
    expect(within(rowByKey(1)).getByRole("button", { name: "Edit" })).toBeInTheDocument()
    expect(await axeSerial(view.container)).toHaveNoViolations()
  })

  it("wires the full example", async () => {
    const view = await renderTable(full, { locale: "en" })
    await view.user.click(within(rowByKey("A-001")).getByRole("button", { name: "Delete" }))
    expect(dispatchedActions(view)).toMatchObject([
      { name: "orderDelete", context: { key: "A-001" } },
    ])
  })
})

// Last top-level statement on purpose: vitest runs afterEach hooks in reverse order, so the body
// guard runs before the hooks above and before the setup file's cleanup.
guardTestBodies()
