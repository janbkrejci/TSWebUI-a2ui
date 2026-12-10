import { screen, within } from "@testing-library/react"
import { describe, expect } from "vitest"
import { axeSerial } from "../../testing/axe"
import {
  dataModel,
  filterBy,
  full,
  guardTestBodies,
  headerTexts,
  it,
  pageButton,
  pageNames,
  rangeNames,
  renderTable,
  rowByKey,
  rowCheckbox,
  selectAll,
  sortButton,
  t3Columns,
  t3Rows,
  t3Table,
  useFakeClock,
  viewToggle,
} from "./test-support"

// Table (C36) T3 tests: pagination, selection and the selection view mode. The §10.2 mapping is in Table.test.tsx.

describe("Table pagination", () => {
  it.each([
    [
      "cs",
      "Řádků na stránku",
      "Stránka 1 z 3",
      "0 z 25 řádků vybráno.",
      ["První", "Předchozí", "Další", "Poslední"],
    ],
    [
      "en",
      "Rows per page",
      "Page 1 of 3",
      "0 of 25 rows selected.",
      ["First", "Previous", "Next", "Last"],
    ],
  ] as const)("shows the bar texts in %s", async (locale, perPage, pageOf, selected, buttons) => {
    await renderTable(t3Table({ columns: t3Columns }, { rows: t3Rows(25) }), { locale })
    expect(screen.getByText(perPage)).toBeInTheDocument()
    expect(screen.getByRole("combobox", { name: perPage })).toHaveTextContent("10")
    expect(screen.getByText(pageOf)).toBeInTheDocument()
    expect(screen.getByText(selected)).toBeInTheDocument()
    for (const name of buttons) {
      const button = pageButton(name)
      expect(within(button).getByText(name)).toHaveClass("sr-only")
    }
    expect(pageNames()).toEqual(rangeNames(1, 10))
  })

  it("fixed page size: one pageSizeOptions value hides the selector and overrides pageSize", async () => {
    await renderTable(
      t3Table({ columns: t3Columns, pageSize: 5, pageSizeOptions: [3] }, { rows: t3Rows(7) }),
      { locale: "en" }
    )
    expect(screen.queryByText("Rows per page")).toBeNull()
    expect(screen.queryByRole("combobox", { name: "Rows per page" })).toBeNull()
    expect(pageNames()).toEqual(rangeNames(1, 3))
    expect(screen.getByText("Page 1 of 3")).toBeInTheDocument()
  })

  it("navigates first, previous, next and last", async () => {
    const view = await renderTable(t3Table({ columns: t3Columns }, { rows: t3Rows(25) }))
    expect(pageButton("První")).toBeDisabled()
    expect(pageButton("Předchozí")).toBeDisabled()
    await view.user.click(pageButton("Další"))
    expect(pageNames()).toEqual(rangeNames(11, 20))
    expect(screen.getByText("Stránka 2 z 3")).toBeInTheDocument()
    await view.user.click(pageButton("Poslední"))
    expect(pageNames()).toEqual(rangeNames(21, 25))
    expect(screen.getByText("Stránka 3 z 3")).toBeInTheDocument()
    expect(pageButton("Další")).toBeDisabled()
    expect(pageButton("Poslední")).toBeDisabled()
    await view.user.click(pageButton("Předchozí"))
    expect(screen.getByText("Stránka 2 z 3")).toBeInTheDocument()
    await view.user.click(pageButton("První"))
    expect(pageNames()).toEqual(rangeNames(1, 10))
  })

  it("changes the page size and keeps the top row", async () => {
    const view = await renderTable(t3Table({ columns: t3Columns }, { rows: t3Rows(25) }))
    const choose = async (size: string) => {
      await view.user.click(screen.getByRole("combobox", { name: "Řádků na stránku" }))
      await view.user.click(screen.getByRole("option", { name: size }))
    }
    await choose("5")
    expect(screen.getByText("Stránka 1 z 5")).toBeInTheDocument()
    expect(pageNames()).toEqual(rangeNames(1, 5))
    await choose("10")
    await view.user.click(pageButton("Další"))
    expect(pageNames()[0]).toBe("Row 11")
    await choose("20")
    expect(screen.getByText("Stránka 1 z 2")).toBeInTheDocument()
    expect(pageNames()).toEqual(rangeNames(1, 20))
  })

  it("offers a custom pageSize and custom pageSizeOptions", async () => {
    const view = await renderTable(
      t3Table({ columns: t3Columns, pageSize: 7 }, { rows: t3Rows(25) })
    )
    expect(screen.getByRole("combobox", { name: "Řádků na stránku" })).toHaveTextContent("7")
    expect(screen.getByText("Stránka 1 z 4")).toBeInTheDocument()
    await view.user.click(screen.getByRole("combobox", { name: "Řádků na stránku" }))
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
      "5",
      "7",
      "10",
      "20",
      "50",
      "100",
    ])
    view.unmount()
    const next = await renderTable(
      t3Table({ columns: t3Columns, pageSize: 3, pageSizeOptions: [6, 3] }, { rows: t3Rows(25) })
    )
    expect(screen.getByText("Stránka 1 z 9")).toBeInTheDocument()
    await next.user.click(screen.getByRole("combobox", { name: "Řádků na stránku" }))
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["3", "6"])
  })

  it.each([
    ["cs", "0 z 0 řádků vybráno.", "Žádné záznamy nenalezeny."],
    ["en", "0 of 0 rows selected.", "No records found."],
  ] as const)(
    "draws no pagination bar for an empty table in %s",
    async (locale, selected, empty) => {
      await renderTable(t3Table({ columns: t3Columns }, { rows: [] }), { locale })
      expect(document.querySelector('[data-slot="table-pagination"]')).toBeNull()
      expect(screen.queryByText(selected)).toBeNull()
      expect(screen.getByText(empty)).toBeInTheDocument()
    }
  )

  it("hides the pagination bar while a filter excludes every row", async () => {
    useFakeClock()
    await renderTable(t3Table({ columns: t3Columns }, { rows: t3Rows(25) }))
    await filterBy("Name", "zzz")
    expect(document.querySelector('[data-slot="table-pagination"]')).toBeNull()
    await filterBy("Name", "Row")
    expect(document.querySelector('[data-slot="table-pagination"]')).not.toBeNull()
    expect(screen.getByText("Stránka 1 z 3")).toBeInTheDocument()
  })

  it("goes back to page 1 on a filter or search change", async () => {
    useFakeClock()
    const view = await renderTable(t3Table({ columns: t3Columns }, { rows: t3Rows(25) }))
    await view.user.click(pageButton("Poslední"))
    expect(screen.getByText("Stránka 3 z 3")).toBeInTheDocument()
    await filterBy("Name", "Row")
    expect(screen.getByText("Stránka 1 z 3")).toBeInTheDocument()
    await view.user.click(pageButton("Poslední"))
    await view.user.type(screen.getByRole("textbox", { name: "Hledat..." }), "Row")
    expect(screen.getByText("Stránka 1 z 3")).toBeInTheDocument()
    expect(pageNames()).toEqual(rangeNames(1, 10))
  })

  it("keeps the page on a rows update and clamps it when rows shrink", async () => {
    const view = await renderTable(t3Table({ columns: t3Columns }, { rows: t3Rows(25) }))
    await view.user.click(pageButton("Další"))
    await view.push([dataModel("/rows", t3Rows(30))])
    expect(screen.getByText("Stránka 2 z 3")).toBeInTheDocument()
    await view.user.click(pageButton("Poslední"))
    await view.push([dataModel("/rows", t3Rows(12))])
    expect(screen.getByText("Stránka 2 z 2")).toBeInTheDocument()
    expect(pageNames()).toEqual(rangeNames(11, 12))
  })

  it("shows every row and no bar when paginated is false", async () => {
    await renderTable(t3Table({ columns: t3Columns, paginated: false }, { rows: t3Rows(25) }))
    expect(pageNames()).toHaveLength(25)
    expect(document.querySelector('[data-slot="table-pagination"]')).toBeNull()
    expect(screen.queryByRole("button", { name: "Další" })).toBeNull()
  })
})

describe("Table selection", () => {
  it("selects the current page from the header with an indeterminate state", async () => {
    const view = await renderTable(t3Table({ columns: t3Columns }, { rows: t3Rows(25) }))
    const header = selectAll()
    expect(header.checked).toBe(false)
    expect(header.indeterminate).toBe(false)
    await view.user.click(header)
    for (let n = 1; n <= 10; n++) expect(rowCheckbox(n).checked).toBe(true)
    expect(rowByKey(1)).toHaveAttribute("data-state", "selected")
    expect(selectAll().checked).toBe(true)
    expect(selectAll().indeterminate).toBe(false)
    expect(screen.getByText("10 z 25 řádků vybráno.")).toBeInTheDocument()
    await view.user.click(pageButton("Další"))
    expect(selectAll().checked).toBe(false)
    expect(selectAll().indeterminate).toBe(false)
    await view.user.click(rowCheckbox(12))
    expect(selectAll().checked).toBe(false)
    expect(selectAll().indeterminate).toBe(true)
    await view.user.click(selectAll())
    expect(selectAll().checked).toBe(true)
    expect(selectAll().indeterminate).toBe(false)
    expect(screen.getByText("20 z 25 řádků vybráno.")).toBeInTheDocument()
    await view.user.click(selectAll())
    expect(selectAll().checked).toBe(false)
    expect(screen.getByText("10 z 25 řádků vybráno.")).toBeInTheDocument()
  })

  it("reads and writes the bound selection (2W)", async () => {
    const view = await renderTable(
      t3Table(
        { columns: t3Columns, selection: { "@path": "/selection" } },
        { rows: t3Rows(25), selection: [2, 5] }
      )
    )
    expect(rowCheckbox(2).checked).toBe(true)
    expect(rowCheckbox(5).checked).toBe(true)
    expect(rowCheckbox(3).checked).toBe(false)
    await view.user.click(rowCheckbox(3))
    expect(view.data("/selection")).toEqual([2, 5, 3])
    await view.user.click(rowCheckbox(2))
    expect(view.data("/selection")).toEqual([5, 3])
    await view.push([dataModel("/selection", [1])])
    expect(rowCheckbox(1).checked).toBe(true)
    expect(rowCheckbox(3).checked).toBe(false)
    expect(rowCheckbox(5).checked).toBe(false)
    expect(screen.getByText("1 z 25 řádků vybráno.")).toBeInTheDocument()
  })

  it("keeps keys of rows not in the data", async () => {
    const view = await renderTable(
      t3Table(
        { columns: t3Columns, selection: { "@path": "/sel" } },
        { rows: t3Rows(5), sel: [999, 2] }
      )
    )
    expect(screen.getByText("1 z 5 řádků vybráno.")).toBeInTheDocument()
    await view.user.click(rowCheckbox(3))
    expect(view.data("/sel")).toEqual([999, 2, 3])
  })

  it("writes string rowKey values and the index for rows without a key", async () => {
    const view = await renderTable(
      t3Table(
        { columns: t3Columns, rowKey: "code", selection: { "@path": "/sel" } },
        {
          rows: [{ code: "A", name: "a" }, { name: "no key" }],
          sel: ["A"],
        }
      )
    )
    expect(rowCheckbox("A").checked).toBe(true)
    await view.user.click(rowCheckbox("1"))
    expect(view.data("/sel")).toEqual(["A", 1])
  })

  it("selects locally when selection is unbound", async () => {
    const view = await renderTable(t3Table({ columns: t3Columns }, { rows: t3Rows(5) }))
    await view.user.click(rowCheckbox(4))
    expect(rowCheckbox(4).checked).toBe(true)
    expect(view.data("/selection")).toBeUndefined()
  })

  it("has no checkboxes and no selected count when selectable is false", async () => {
    await renderTable(t3Table({ columns: t3Columns, selectable: false }, { rows: t3Rows(5) }))
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0)
    expect(screen.queryByText(/řádků vybráno/)).toBeNull()
    expect(headerTexts()).toEqual(["Name"])
  })

  it("is reachable by Tab and toggles with Space", async () => {
    const view = await renderTable(
      t3Table(
        {
          columns: t3Columns,
          showSearch: false,
          filterable: false,
          showColumnSelector: false,
          reorderable: false,
        },
        { rows: t3Rows(3) }
      )
    )
    await view.user.tab()
    expect(document.activeElement).toBe(selectAll())
    await view.user.tab()
    expect(document.activeElement).toBe(sortButton("Name"))
    await view.user.tab()
    expect(document.activeElement).toBe(rowCheckbox(1))
    await view.user.keyboard(" ")
    expect(rowCheckbox(1).checked).toBe(true)
    expect(selectAll().indeterminate).toBe(true)
    await view.user.tab()
    await view.user.tab()
    await view.user.tab()
    expect(document.activeElement).toBe(screen.getByRole("combobox", { name: "Řádků na stránku" }))
    // Page buttons are disabled with a single page, so they leave the tab order.
    expect(pageButton("Další")).toHaveAttribute("disabled")
  })
})

describe("Table selection view mode", () => {
  const props = { columns: t3Columns, selection: { "@path": "/selection" } }

  it("cycles all → selected → unselected across pages (B40)", async () => {
    const view = await renderTable(t3Table(props, { rows: t3Rows(25), selection: [1, 2, 15] }))
    expect(viewToggle()).toHaveAttribute("title", "Zobrazit všechny řádky")
    await view.user.click(viewToggle())
    expect(viewToggle()).toHaveAttribute("title", "Zobrazeny pouze vybrané")
    expect(pageNames()).toEqual(["Row 1", "Row 2", "Row 15"])
    expect(screen.getByText("Stránka 1 z 1")).toBeInTheDocument()
    // The selected count is not narrowed by the view.
    expect(screen.getByText("3 z 25 řádků vybráno.")).toBeInTheDocument()
    await view.user.click(viewToggle())
    expect(viewToggle()).toHaveAttribute("title", "Zobrazeny pouze nevybrané")
    expect(screen.getByText("Stránka 1 z 3")).toBeInTheDocument()
    expect(pageNames()[0]).toBe("Row 3")
    expect(pageNames()).toHaveLength(10)
    await view.user.click(pageButton("Poslední"))
    expect(pageNames()).toEqual(["Row 24", "Row 25"])
    await view.user.click(viewToggle())
    expect(viewToggle()).toHaveAttribute("title", "Zobrazit všechny řádky")
    expect(screen.getByText("Stránka 1 z 3")).toBeInTheDocument()
    expect(pageNames()).toEqual(rangeNames(1, 10))
  })

  it("has English titles", async () => {
    const view = await renderTable(t3Table(props, { rows: t3Rows(5), selection: [1] }), {
      locale: "en",
    })
    const toggle = () => viewToggle("Toggle selection view")
    expect(toggle()).toHaveAttribute("title", "Show all rows")
    await view.user.click(toggle())
    expect(toggle()).toHaveAttribute("title", "Showing selected only")
    await view.user.click(toggle())
    expect(toggle()).toHaveAttribute("title", "Showing unselected only")
  })

  it("is hidden without a selection and falls back to all rows when emptied", async () => {
    const view = await renderTable(t3Table(props, { rows: t3Rows(25), selection: [] }))
    expect(screen.queryByRole("button", { name: "Přepnout zobrazení výběru" })).toBeNull()
    await view.user.click(rowCheckbox(2))
    await view.user.click(viewToggle())
    expect(pageNames()).toEqual(["Row 2"])
    await view.user.click(rowCheckbox(2))
    expect(screen.queryByRole("button", { name: "Přepnout zobrazení výběru" })).toBeNull()
    expect(pageNames()).toEqual(rangeNames(1, 10))
    expect(view.data("/selection")).toEqual([])
  })

  it("sits in the header when the filter row is hidden", async () => {
    await renderTable(t3Table({ ...props, filterable: false }, { rows: t3Rows(5), selection: [1] }))
    const firstHeader = screen.getAllByRole("columnheader")[0] as HTMLElement
    expect(within(firstHeader).getByRole("button", { name: "Přepnout zobrazení výběru" })).toBe(
      viewToggle()
    )
  })

  it("has no axe violations with a selection and the selected view", async () => {
    const view = await renderTable(t3Table(props, { rows: t3Rows(25), selection: [1, 2, 15] }))
    await view.user.click(viewToggle())
    expect(await axeSerial(view.container)).toHaveNoViolations()
  })

  it("shows the toggle and the bar in the full example", async () => {
    await renderTable(full, { locale: "en" })
    expect(rowCheckbox("A-003").checked).toBe(true)
    expect(viewToggle("Toggle selection view")).toBeInTheDocument()
    expect(screen.getByText("1 of 2 rows selected.")).toBeInTheDocument()
    expect(screen.getByRole("combobox", { name: "Rows per page" })).toHaveTextContent("5")
  })
})

describe("Table selection bar", () => {
  const bulk = {
    columns: t3Columns,
    selection: { "@path": "/selection" },
    rowMenu: [{ id: "edit", label: "Edit" }],
    bulkMenu: [{ id: "archive", label: "Archive" }],
    bulkAction: { event: { name: "bulk" } },
  }

  it("keeps only the sr-only label in the actions header, the bulk menu in the toolbar", async () => {
    const view = await renderTable(t3Table(bulk, { rows: t3Rows(12), selection: [] }), {
      locale: "en",
    })
    await view.user.click(rowCheckbox(1))
    const actionsHeader = screen.getByRole("columnheader", { name: "Actions" })
    expect(actionsHeader.querySelector("button")).toBeNull()
    expect(actionsHeader.querySelector('[data-slot="table-bulk-menu"]')).toBeNull()
    const menu = document.querySelector('[data-slot="table-bulk-menu"]') as HTMLElement
    expect(menu.closest('[data-slot="table-selection-bar"]')).not.toBeNull()
    // The select-all checkbox stays in the header and the row menus stay on the rows.
    expect(selectAll("Select all")).toBeInTheDocument()
    expect(within(rowByKey(1)).getByRole("button", { name: "Open menu" })).toBeInTheDocument()
  })

  it("counts the selected keys across pages", async () => {
    const view = await renderTable(t3Table(bulk, { rows: t3Rows(12), selection: [1, 11] }))
    expect(screen.getByText("2 vybráno")).toBeInTheDocument()
    await view.user.click(selectAll())
    expect(screen.getByText("11 vybráno")).toBeInTheDocument()
  })
})

// Last top-level statement on purpose: vitest runs afterEach hooks in reverse order, so the body
// guard runs before the hooks above and before the setup file's cleanup.
guardTestBodies()
