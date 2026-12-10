import { act, cleanup, fireEvent, screen, within } from "@testing-library/react"
import { expectNoRenderErrors } from "@tswebui/renderer/react/testing"
import { afterEach, describe, expect, onTestFinished, vi } from "vitest"
import { axeSerial } from "../../testing/axe"
import {
  bodyRows,
  columnMenu,
  columnOption,
  columnSearch,
  columnTexts,
  dataModel,
  filterBy,
  guardTestBodies,
  header,
  it,
  moveButtons,
  norm,
  optionTexts,
  renderTable,
  resizeHandle,
  rowByKey,
  rowCheckbox,
  selectorTrigger,
  shownColumn,
  shownHeaders,
  sortButton,
  t3Table,
  table,
  useFakeClock,
} from "./test-support"

// Table (C36) T5 and T6 tests: column selector, resizing, reordering, pinned columns and the
// sticky header. The §10.2 mapping is in Table.test.tsx.

afterEach(() => {
  vi.restoreAllMocks()
})

describe("Table columnLayout (2W)", () => {
  const columns = [
    { key: "code", title: "Code" },
    { key: "name", title: "Name" },
    { key: "city", title: "City", visible: false },
    { key: "secret", title: "Secret", unshowable: true },
    { key: "amount", title: "Amount", type: "number", decimalPlaces: 0 },
  ]
  const rows = [
    { id: 1, code: "A", name: "Alice", city: "Praha", secret: "s1", amount: 1 },
    { id: 2, code: "B", name: "Bob", city: "Brno", secret: "s2", amount: 2 },
  ]
  const props = {
    columns,
    unhideableColumns: ["code"],
    showSearch: false,
    columnLayout: { "@path": "/layout" },
  }

  it("applies a bound list as visibility and order and writes nothing on mount", async () => {
    const view = await renderTable(
      table(props, { rows, layout: ["amount", "nope", "city", "secret"] })
    )
    // Unknown and unshowable keys are ignored; the unlisted unhideable column stays shown.
    expect(shownHeaders()).toEqual(["Amount", "City", "Code"])
    expect(view.data("/layout")).toEqual(["amount", "nope", "city", "secret"])
  })

  it("writes the list on a column selector toggle", async () => {
    const view = await renderTable(table(props, { rows }))
    expect(view.data("/layout")).toBeUndefined()
    await view.user.click(selectorTrigger())
    await view.user.click(columnOption("Name"))
    expect(view.data("/layout")).toEqual(["code", "amount"])
    await view.user.click(columnOption("City"))
    expect(view.data("/layout")).toEqual(["code", "city", "amount"])
    expect(shownHeaders()).toEqual(["Code", "City", "Amount"])
  })

  it("writes the list on a header move", async () => {
    const view = await renderTable(table(props, { rows, layout: ["name", "code"] }))
    expect(shownHeaders()).toEqual(["Name", "Code"])
    await view.user.click(moveButtons("Name").right)
    expect(shownHeaders()).toEqual(["Code", "Name"])
    expect(view.data("/layout")).toEqual(["code", "name"])
  })

  it("follows later writes; null restores the declared layout, a non-array is ignored", async () => {
    const view = await renderTable(table(props, { rows }))
    await view.push([dataModel("/layout", ["name", "amount"])])
    expect(shownHeaders()).toEqual(["Name", "Amount", "Code"])
    await view.push([dataModel("/layout", "bogus")])
    expect(shownHeaders()).toEqual(["Name", "Amount", "Code"])
    await view.push([dataModel("/layout", null)])
    expect(shownHeaders()).toEqual(["Code", "Name", "Amount"])
  })
})

describe("Table column selector", () => {
  const columns = [
    { key: "code", title: "Code" },
    { key: "name", title: "Name" },
    { key: "city", title: "City", visible: false },
    { key: "secret", title: "Secret", unshowable: true },
    { key: "amount", title: "Amount", type: "number", decimalPlaces: 0 },
  ]
  const rows = [
    { id: 1, code: "A", name: "Alice", city: "Praha", secret: "s1", amount: 1 },
    { id: 2, code: "B", name: "Bob", city: "Brno", secret: "s2", amount: 2 },
  ]
  const props = { columns, unhideableColumns: ["code"], showSearch: false }

  it("opens a labelled menu with the search focused, in displayed order", async () => {
    const view = await renderTable(table(props, { rows }))
    expect(shownHeaders()).toEqual(["Code", "Name", "Amount"])
    await view.user.click(selectorTrigger())
    expect(within(columnMenu()).getByText("Zobrazení sloupců")).toBeInTheDocument()
    expect(columnSearch()).toHaveFocus()
    expect(optionTexts()).toEqual(["Code", "Name", "City", "Secret", "Amount"])
    expect(columnOption("City")).toHaveAttribute("aria-checked", "false")
    expect(columnOption("Name")).toHaveAttribute("aria-checked", "true")
    await view.user.keyboard("{Escape}")
    expect(screen.queryByRole("dialog")).toBeNull()
    // The list follows a column move in the header.
    await view.user.click(moveButtons("Code").right)
    expect(shownHeaders()).toEqual(["Name", "Code", "Amount"])
    await view.user.click(selectorTrigger())
    expect(optionTexts()).toEqual(["Name", "Code", "City", "Secret", "Amount"])
  })

  it("filters by the search, keeps the focus and clears it with the first Escape", async () => {
    const view = await renderTable(table(props, { rows }))
    await view.user.click(selectorTrigger())
    await view.user.keyboard("aM")
    expect(columnSearch()).toHaveFocus()
    expect(columnSearch()).toHaveValue("aM")
    expect(optionTexts()).toEqual(["Name", "Amount"])
    await view.user.keyboard("{Escape}")
    expect(columnSearch()).toHaveValue("")
    expect(optionTexts()).toHaveLength(5)
    await view.user.keyboard("{Escape}")
    expect(screen.queryByRole("dialog")).toBeNull()
    await view.user.click(selectorTrigger())
    await view.user.keyboard("zzz")
    expect(within(columnMenu()).queryAllByRole("checkbox")).toHaveLength(0)
    // Closing the panel by an outside click also resets the search.
    await view.user.click(screen.getByRole("table"))
    expect(screen.queryByRole("dialog")).toBeNull()
    await view.user.click(selectorTrigger())
    expect(columnSearch()).toHaveValue("")
  })

  it("hides and shows columns and stays open", async () => {
    const view = await renderTable(table(props, { rows }))
    await view.user.click(selectorTrigger())
    await view.user.click(columnOption("Name"))
    expect(columnOption("Name")).toHaveAttribute("aria-checked", "false")
    expect(shownHeaders()).toEqual(["Code", "Amount"])
    expect(shownColumn(1)).toEqual(["1", "2"])
    await view.user.click(columnOption("City"))
    expect(columnOption("City")).toHaveAttribute("aria-checked", "true")
    expect(shownHeaders()).toEqual(["Code", "City", "Amount"])
    expect(shownColumn(1)).toEqual(["Praha", "Brno"])
  })

  it("never hides an unhideable column nor shows an unshowable one", async () => {
    const view = await renderTable(table(props, { rows }))
    await view.user.click(selectorTrigger())
    const code = columnOption("Code")
    const secret = columnOption("Secret")
    expect(code).toBeDisabled()
    expect(code).toHaveAttribute("aria-checked", "true")
    expect(secret).toBeDisabled()
    expect(secret).toHaveAttribute("aria-checked", "false")
    expect(secret).toHaveClass("opacity-50")
    expect(code).not.toHaveClass("opacity-50")
    fireEvent.click(code)
    fireEvent.click(secret)
    expect(shownHeaders()).toEqual(["Code", "Name", "Amount"])
    expect(screen.queryByText("s1")).toBeNull()
  })

  it("marks filtered columns with a filter icon", async () => {
    useFakeClock()
    const view = await renderTable(table(props, { rows }))
    await filterBy("Name", "Al")
    await view.user.click(selectorTrigger())
    const marked = within(columnMenu())
      .getAllByRole("checkbox")
      .filter((item) => item.querySelector('[data-slot="table-column-filtered"]') !== null)
      .map((item) => norm(item.textContent))
    expect(marked).toEqual(["Name"])
  })

  it("clears all filters but keeps untouched predefined ones and the search", async () => {
    useFakeClock()
    const filterColumns = [
      { key: "name", title: "Name" },
      { key: "city", title: "City" },
      { key: "active", title: "Active", type: "boolean" },
    ]
    const filterRows = [
      { id: 1, name: "Alice", city: "Praha", active: true },
      { id: 2, name: "Anna", city: "Brno", active: true },
      { id: 3, name: "Bob", city: "Praha", active: false },
    ]
    const view = await renderTable(
      table(
        { columns: filterColumns, predefinedFilters: { active: "true", city: "Praha" } },
        { rows: filterRows }
      )
    )
    expect(columnTexts(0)).toEqual(["Alice"])
    await view.user.click(selectorTrigger())
    expect(within(columnMenu()).queryByRole("button", { name: "Vymazat všechny filtry" })).toBe(
      null
    )
    await view.user.keyboard("{Escape}")
    await filterBy("City", "")
    await filterBy("Name", "A")
    expect(columnTexts(0)).toEqual(["Alice", "Anna"])
    fireEvent.change(screen.getByRole("textbox", { name: "Hledat..." }), {
      target: { value: "a" },
    })
    await view.user.click(selectorTrigger())
    await view.user.click(
      within(columnMenu()).getByRole("button", { name: "Vymazat všechny filtry" })
    )
    expect(screen.getByRole("textbox", { name: "Name", hidden: true })).toHaveValue("")
    expect(screen.getByRole("textbox", { name: "City", hidden: true })).toHaveValue("")
    expect(screen.getByRole("combobox", { name: "Active", hidden: true })).toHaveTextContent("Ano")
    expect(screen.getByRole("textbox", { name: "Hledat...", hidden: true })).toHaveValue("a")
    expect(shownColumn(0)).toEqual(["Alice", "Anna"])
    // The menu stays open; with only the untouched predefined filter left the item is gone.
    expect(within(columnMenu()).queryByRole("button", { name: "Vymazat všechny filtry" })).toBe(
      null
    )
  })

  it("opens from the keyboard and toggles an item with ArrowDown and Space", async () => {
    const view = await renderTable(table(props, { rows }))
    selectorTrigger().focus()
    await view.user.keyboard("{Enter}")
    expect(columnSearch()).toHaveFocus()
    await view.user.keyboard("{ArrowDown}")
    // Code is unhideable (disabled), so the first enabled item takes the focus.
    expect(columnOption("Name")).toHaveFocus()
    await view.user.keyboard(" ")
    expect(columnOption("Name")).toHaveAttribute("aria-checked", "false")
    expect(shownHeaders()).toEqual(["Code", "Amount"])
  })

  it("has no trigger with showColumnSelector false", async () => {
    await renderTable(table({ ...props, showColumnSelector: false }, { rows }))
    expect(screen.queryByRole("button", { name: "Sloupce" })).toBeNull()
  })

  it("keeps the user's visibility and order when bound columns change", async () => {
    const view = await renderTable(
      table(
        { columns: { "@path": "/cols" }, showSearch: false },
        { cols: columns.slice(0, 3), rows }
      )
    )
    await view.user.click(moveButtons("Code").right)
    await view.user.click(selectorTrigger())
    await view.user.click(columnOption("Code"))
    await view.user.keyboard("{Escape}")
    expect(shownHeaders()).toEqual(["Name"])
    await view.push([
      dataModel("/cols", [...columns.slice(0, 3), { key: "zip", title: "Zip", visible: false }]),
    ])
    expect(shownHeaders()).toEqual(["Name"])
    await view.user.click(selectorTrigger())
    expect(optionTexts()).toEqual(["Name", "Code", "City", "Zip"])
    expect(columnOption("Zip")).toHaveAttribute("aria-checked", "false")
  })

  it("has no axe violations with the selector open", async () => {
    useFakeClock()
    const view = await renderTable(table(props, { rows }))
    await filterBy("Name", "Al")
    await view.user.click(selectorTrigger())
    const panel = columnMenu()
    expect(panel).toHaveAccessibleName("Zobrazení sloupců")
    expect(
      within(panel).getByRole("button", { name: "Vymazat všechny filtry" })
    ).toBeInTheDocument()
    expect(panel.querySelector('[data-slot="table-column-filtered"]')).not.toBeNull()
    // The page is not a landmark region in the test harness (as the row menu test).
    expect(
      await axeSerial(document.body, { rules: { region: { enabled: false } } })
    ).toHaveNoViolations()
  })

  it("speaks English", async () => {
    useFakeClock()
    const view = await renderTable(table(props, { rows }), { locale: "en" })
    await filterBy("Name", "Al")
    await view.user.click(selectorTrigger("Columns"))
    expect(within(columnMenu()).getByText("View columns")).toBeInTheDocument()
    expect(columnSearch("Search columns...")).toHaveAttribute("placeholder", "Search columns...")
    expect(
      within(columnMenu()).getByRole("button", { name: "Clear all filters" })
    ).toBeInTheDocument()
    await view.user.keyboard("{Escape}")
    expect(moveButtons("Name").left).toHaveAccessibleName("Move column left")
    expect(moveButtons("Name").right).toHaveAccessibleName("Move column right")
  })
})

describe("Table column resizing", () => {
  const columns = [
    { key: "name", title: "Name", width: 200 },
    { key: "city", title: "City", width: 150 },
  ]
  const rows = [{ id: 1, name: "Alice", city: "Praha" }]
  const widthOf = (name: string): string => header(name).style.width
  const tableWidth = (): string => screen.getByRole("table").style.width

  function drag(handle: HTMLElement, from: number, to: number): void {
    fireEvent.mouseDown(handle, { clientX: from })
    fireEvent.mouseMove(document, { clientX: to })
  }

  it("resizes while dragging and resets on a double click", async () => {
    await renderTable(table({ columns }, { rows }))
    expect(widthOf("Name")).toBe("200px")
    expect(tableWidth()).toBe("350px")
    drag(resizeHandle("Name"), 100, 160)
    expect(widthOf("Name")).toBe("260px")
    expect(tableWidth()).toBe("410px")
    expect(resizeHandle("Name")).toHaveAttribute("data-resizing", "true")
    fireEvent.mouseUp(document, { clientX: 160 })
    expect(widthOf("Name")).toBe("260px")
    expect(resizeHandle("Name")).not.toHaveAttribute("data-resizing")
    fireEvent.doubleClick(resizeHandle("Name"))
    expect(widthOf("Name")).toBe("200px")
    expect(tableWidth()).toBe("350px")
  })

  it("with stickyHeader the whole handle lies inside its th and a drag from its outer half resizes", async () => {
    await renderTable(table({ columns, stickyHeader: true }, { rows }))
    const handle = resizeHandle("Name")
    // No overhang into the next sticky header cell (its own stacking context covers it).
    expect(handle.className).toContain("right-0")
    expect(handle.className).not.toMatch(/(^|\s)-right-/)
    expect(header("Name").contains(handle)).toBe(true)
    // The outer half of the 8 px handle, at the cell edge.
    drag(handle, 199, 239)
    fireEvent.mouseUp(document, { clientX: 239 })
    expect(widthOf("Name")).toBe("240px")
  })

  it("stops at the minimum width estimate", async () => {
    await renderTable(table({ columns }, { rows }))
    drag(resizeHandle("Name"), 500, 0)
    fireEvent.mouseUp(document, { clientX: 0 })
    // "Name": ceil(4 × 8.5) + 22 sort + 36 arrows + 24 padding.
    expect(widthOf("Name")).toBe("116px")
    expect(header("Name").style.minWidth).toBe("116px")
  })

  it("has no handle when not resizable and none on the select and actions columns", async () => {
    const view = await renderTable(table({ columns, resizable: false }, { rows }))
    expect(view.container.querySelector('[data-slot="table-resize-handle"]')).toBeNull()
    expect(header("Name").style.minWidth).toBe("")
    view.unmount()
    const withDisplay = await renderTable(
      t3Table({ columns, rowMenu: [{ id: "edit", label: "Edit" }], paginated: false }, { rows })
    )
    expect(
      withDisplay.container.querySelectorAll('[data-slot="table-resize-handle"]')
    ).toHaveLength(2)
  })
})

describe("Table growing column (RD16)", () => {
  const columns = [
    { key: "id", title: "Id", type: "number", decimalPlaces: 0, width: 120, align: "right" },
    { key: "name", title: "Name", width: 240, grow: true },
    { key: "city", title: "City", width: 150, grow: true },
  ]
  const rows = [{ id: 1, name: "Alice", city: "Praha" }]

  function drag(handle: HTMLElement, from: number, to: number): void {
    fireEvent.mouseDown(handle, { clientX: from })
    fireEvent.mouseMove(document, { clientX: to })
    fireEvent.mouseUp(document, { clientX: to })
  }
  const filterCells = (view: { container: HTMLElement }): HTMLElement[] => [
    ...view.container.querySelectorAll<HTMLElement>('[data-slot="table-filter-cell"]'),
  ]

  it("leaves the first growing column without a width, its width as the minimum", async () => {
    const view = await renderTable(table({ columns, selectable: false }, { rows }))
    expect(header("Name").style.width).toBe("")
    expect(header("Name").style.minWidth).toBe("240px")
    // Only the first growing column grows; the others keep their width.
    expect(header("City").style.width).toBe("150px")
    expect(header("Id").style.width).toBe("120px")
    // The filter row follows the header.
    const [idCell, nameCell, cityCell] = filterCells(view)
    expect(idCell?.style.width).toBe("120px")
    expect(nameCell?.style.width).toBe("")
    expect(nameCell?.style.minWidth).toBe("240px")
    expect(cityCell?.style.width).toBe("150px")
    // The table still counts the minimum, so it never gets narrower than all columns.
    expect(screen.getByRole("table").style.width).toBe("510px")
  })

  it("gets a width once the user resizes it", async () => {
    await renderTable(table({ columns, selectable: false }, { rows }))
    drag(resizeHandle("Name"), 100, 140)
    expect(header("Name").style.width).toBe("280px")
  })

  it("keeps the width of a pinned growing column", async () => {
    await renderTable(table({ columns, selectable: false, pinnedColumnCount: 2 }, { rows }))
    expect(header("Name").style.width).toBe("240px")
  })
})

describe("Table cell tooltips (RD16)", () => {
  const columns = [
    { key: "name", title: "Name" },
    { key: "amount", title: "Amount", type: "number", decimalPlaces: 0 },
    { key: "active", title: "Active", type: "boolean" },
    { key: "secret", title: "Secret", copyOnly: true },
  ]
  const rows = [
    {
      id: 1,
      name: "A very long name that the column cuts",
      amount: 1200,
      active: true,
      secret: "s",
    },
    { id: 2, name: "", amount: null, active: false, secret: "t" },
  ]
  const cells = (key: number): HTMLElement[] => [
    ...rowByKey(key).querySelectorAll<HTMLElement>('[data-slot="table-cell"]'),
  ]

  it("gives a text cell its shown text as the title, none to empty or non-text cells", async () => {
    await renderTable(table({ columns, selectable: false }, { rows }))
    const [name, amount, active, secret] = cells(1)
    expect(name?.title).toBe("A very long name that the column cuts")
    expect(norm(amount?.title)).toBe(norm(amount?.textContent))
    expect(active?.hasAttribute("title")).toBe(false)
    expect(secret?.hasAttribute("title")).toBe(false)
    const [emptyName, emptyAmount] = cells(2)
    expect(emptyName?.hasAttribute("title")).toBe(false)
    expect(emptyAmount?.hasAttribute("title")).toBe(false)
  })
})

describe("Table column reordering", () => {
  const columns = [
    { key: "name", title: "Name" },
    { key: "city", title: "City", align: "center" },
    { key: "amount", title: "Amount", type: "number", decimalPlaces: 0, align: "right" },
  ]
  const rows = [{ id: 1, name: "Alice", city: "Praha", amount: 7 }]

  it("moves a column with the arrows, header and body together", async () => {
    const view = await renderTable(table({ columns }, { rows }))
    await view.user.click(moveButtons("Name").right)
    expect(shownHeaders()).toEqual(["City", "Name", "Amount"])
    expect(shownColumn(1)).toEqual(["Alice"])
    await view.user.click(moveButtons("Amount").left)
    expect(shownHeaders()).toEqual(["City", "Amount", "Name"])
    await view.user.click(moveButtons("Name").left)
    await view.user.click(moveButtons("Name").left)
    expect(shownHeaders()).toEqual(["Name", "City", "Amount"])
    expect(bodyRows()[0]?.textContent).toBe("AlicePraha7")
  })

  it("disables the outer arrows and keeps select and actions first", async () => {
    const view = await renderTable(
      t3Table({ columns, rowMenu: [{ id: "edit", label: "Edit" }], paginated: false }, { rows })
    )
    expect(moveButtons("Name").left).toBeDisabled()
    expect(moveButtons("Name").left).toHaveClass("invisible")
    expect(moveButtons("Name").right).toBeEnabled()
    expect(moveButtons("Amount").right).toBeDisabled()
    await view.user.click(moveButtons("Name").right)
    await view.user.click(moveButtons("Name").right)
    expect(shownHeaders().slice(2)).toEqual(["City", "Amount", "Name"])
    const first = screen.getAllByRole("columnheader")[0]
    expect(first?.querySelector('[data-slot="table-select-all"]')).not.toBeNull()
    const firstRow = bodyRows()[0]
    expect(firstRow?.firstElementChild).toHaveAttribute("data-slot", "table-select-cell")
    expect(firstRow?.children[1]).toHaveAttribute("data-slot", "table-actions-cell")
    expect(moveButtons("City").left).toBeDisabled()
    expect(moveButtons("Name").right).toBeDisabled()
  })

  it("skips a hidden column", async () => {
    const view = await renderTable(
      table(
        {
          columns: [
            { key: "name", title: "Name" },
            { key: "city", title: "City", visible: false },
            { key: "zip", title: "Zip" },
          ],
          showSearch: false,
        },
        { rows: [{ id: 1, name: "Alice", city: "Praha", zip: "110 00" }] }
      )
    )
    expect(moveButtons("Zip").right).toBeDisabled()
    await view.user.click(moveButtons("Name").right)
    expect(shownHeaders()).toEqual(["Zip", "Name"])
    await view.user.click(selectorTrigger())
    expect(optionTexts()).toEqual(["Zip", "City", "Name"])
  })

  it("places the arrows by alignment", async () => {
    await renderTable(table({ columns }, { rows }))
    const before = (a: Element, b: Element): boolean =>
      (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
    const sortOf = (name: string): Element => {
      const sort = header(name).querySelector('[data-slot="table-sort"]')
      if (sort === null) throw new Error("no sort button")
      return sort
    }
    const left = moveButtons("Name")
    expect(before(sortOf("Name"), left.left)).toBe(true)
    expect(before(left.left, left.right)).toBe(true)
    const center = moveButtons("City")
    expect(before(center.left, sortOf("City"))).toBe(true)
    expect(before(sortOf("City"), center.right)).toBe(true)
    const right = moveButtons("Amount")
    expect(before(right.right, sortOf("Amount"))).toBe(true)
    expect(before(right.left, right.right)).toBe(true)
  })

  it("has no arrows when not reorderable", async () => {
    const view = await renderTable(table({ columns, reorderable: false }, { rows }))
    expect(view.container.querySelector('[data-slot^="table-move-"]')).toBeNull()
  })

  it("moves a column from the keyboard and passes axe", async () => {
    const view = await renderTable(
      table({ columns, showSearch: false, filterable: false, showColumnSelector: false }, { rows })
    )
    await view.user.tab()
    expect(sortButton("Name")).toHaveFocus()
    await view.user.tab()
    // The disabled left arrow is skipped.
    expect(moveButtons("Name").right).toHaveFocus()
    expect(moveButtons("Name").right).toHaveAccessibleName("Přesunout sloupec vpravo")
    await view.user.keyboard("{Enter}")
    expect(shownHeaders()).toEqual(["City", "Name", "Amount"])
    expect(await axeSerial(view.container)).toHaveNoViolations()
  })
})

describe("Table pinned columns and sticky header (T6)", () => {
  const pinColumns = [
    { key: "name", title: "Name", width: 120 },
    { key: "city", title: "City", width: 150 },
    { key: "zip", title: "Zip", width: 100 },
  ]
  const pinRows = [
    { id: 1, name: "Alice", city: "Praha", zip: "110 00" },
    { id: 2, name: "Bob", city: "Brno", zip: "602 00" },
  ]
  const pinTable = (extra: Record<string, unknown>, columns: unknown = pinColumns) =>
    t3Table(
      {
        columns,
        resizable: false,
        paginated: false,
        rowMenu: [{ id: "edit", label: "Edit" }],
        ...extra,
      },
      { rows: pinRows }
    )
  const cellsOf = (root: HTMLElement, selector: string): HTMLElement[] =>
    Array.from(root.querySelectorAll<HTMLElement>(selector))
  const labelCells = (root: HTMLElement) => cellsOf(root, '[data-slot="table-header-row"] > th')
  const filterCells = (root: HTMLElement) => cellsOf(root, '[data-slot="table-filter-cell"]')
  const firstBodyCells = (root: HTMLElement) =>
    cellsOf(root, '[data-slot="table-row"]:first-child > td')

  it("offsets the frozen columns by the accumulated widths, select and actions included", async () => {
    const view = await renderTable(pinTable({ pinnedColumnCount: 2 }))
    const lefts = ["0px", "40px", "80px", "200px"]
    for (const [cells, z] of [
      [labelCells(view.container), "20"],
      [filterCells(view.container), "20"],
      [firstBodyCells(view.container), "10"],
    ] as const) {
      expect(cells).toHaveLength(5)
      lefts.forEach((left, i) => {
        const cell = cells[i] as HTMLElement
        expect(cell).toHaveAttribute("data-pinned", "true")
        expect(cell.style.left).toBe(left)
        expect(cell.style.position).toBe("sticky")
        expect(cell.style.zIndex).toBe(z)
        expect(cell).toHaveClass("bg-surface")
        expect(cell.firstElementChild).toHaveAttribute("aria-hidden", "true")
        expect(cell.hasAttribute("data-pinned-last")).toBe(i === 3)
        expect(cell.classList.contains("border-r")).toBe(i === 3)
      })
      expect(cells[4]).not.toHaveAttribute("data-pinned")
      expect(cells[4]?.style.left).toBe("")
      expect(cells[4]?.style.position).toBe("")
    }
  })

  it("freezes by visible position, so a hidden column passes its slot on", async () => {
    const view = await renderTable(
      pinTable({ pinnedColumnCount: 1 }, [
        { ...pinColumns[0], visible: false },
        pinColumns[1],
        pinColumns[2],
      ])
    )
    const cells = labelCells(view.container)
    expect(cells).toHaveLength(4)
    expect(cells[2]).toHaveTextContent("City")
    expect(cells[2]?.style.left).toBe("80px")
    expect(cells[2]).toHaveAttribute("data-pinned-last", "true")
    expect(cells[3]).not.toHaveAttribute("data-pinned")
  })

  it("freezes nothing without a count and everything for a large count", async () => {
    const view = await renderTable(pinTable({}))
    expect(view.container.querySelector("[data-pinned]")).toBeNull()
    cleanup()
    const zero = await renderTable(pinTable({ pinnedColumnCount: 0 }))
    expect(zero.container.querySelector("[data-pinned]")).toBeNull()
    cleanup()
    const all = await renderTable(pinTable({ pinnedColumnCount: 99 }))
    const cells = labelCells(all.container)
    expect(cells.every((cell) => cell.getAttribute("data-pinned") === "true")).toBe(true)
    expect(cells.map((cell) => cell.style.left)).toEqual(["0px", "40px", "80px", "200px", "350px"])
    expect(cells[4]).toHaveAttribute("data-pinned-last", "true")
    expectNoRenderErrors(all)
  })

  it("sticks both header rows, the filter row at the measured label row height", async () => {
    const original = globalThis.ResizeObserver
    const callbacks: ResizeObserverCallback[] = []
    const disconnect = vi.fn()
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(cb: ResizeObserverCallback) {
          callbacks.push(cb)
        }
        observe = vi.fn()
        unobserve = vi.fn()
        disconnect = disconnect
      }
    )
    onTestFinished(() => {
      vi.stubGlobal("ResizeObserver", original)
    })
    let height = 41
    vi.spyOn(HTMLTableRowElement.prototype, "getBoundingClientRect").mockImplementation(
      () => ({ height }) as DOMRect
    )
    const view = await renderTable(
      pinTable({ stickyHeader: true, maxHeight: 300, pinnedColumnCount: 1 })
    )
    const labels = labelCells(view.container)
    for (const cell of labels) {
      expect(cell.style.top).toBe("0px")
      expect(cell.style.position).toBe("sticky")
      expect(cell).toHaveClass("bg-surface")
    }
    // Pinned header cells stack above the sticky ones.
    expect(labels[0]?.style.zIndex).toBe("30")
    expect(labels[4]?.style.zIndex).toBe("20")
    for (const cell of filterCells(view.container)) expect(cell.style.top).toBe("41px")
    expect(callbacks).toHaveLength(1)
    height = 53
    act(() => {
      callbacks[0]?.([], {} as ResizeObserver)
    })
    for (const cell of filterCells(view.container)) expect(cell.style.top).toBe("53px")
    view.unmount()
    expect(disconnect).toHaveBeenCalled()

    cleanup()
    const plain = await renderTable(pinTable({ maxHeight: 300 }))
    for (const cell of [...labelCells(plain.container), ...filterCells(plain.container)]) {
      expect(cell.style.top).toBe("")
    }
    expect(callbacks).toHaveLength(1)
  })

  it("caps the scroll container with maxHeight", async () => {
    const container = (root: HTMLElement): HTMLElement => {
      const el = root.querySelector<HTMLElement>('[data-slot="table-container"]')
      if (el === null) throw new Error("no scroll container")
      return el
    }
    const frame = (root: HTMLElement) => root.querySelector('[data-slot="table-frame"]')
    const px = await renderTable(pinTable({ maxHeight: 300 }))
    expect(container(px.container).style.maxHeight).toBe("300px")
    expect(container(px.container)).toHaveClass("overflow-auto")
    expect(frame(px.container)).toHaveClass("overflow-hidden")
    cleanup()
    const css = await renderTable(pinTable({ maxHeight: "50vh" }))
    expect(container(css.container).style.maxHeight).toBe("50vh")
    cleanup()
    const none = await renderTable(pinTable({}))
    expect(container(none.container).style.maxHeight).toBe("")
    expect(container(none.container)).toHaveClass("overflow-x-auto")
    expect(frame(none.container)).not.toHaveClass("overflow-hidden")
  })

  it("uses separated borders (#65)", async () => {
    const view = await renderTable(pinTable({}))
    expect(view.container.querySelector("table")).toHaveClass("border-separate", "border-spacing-0")
  })

  it("passes axe with frozen columns, a sticky header and a height cap", async () => {
    const view = await renderTable(
      pinTable({ pinnedColumnCount: 2, stickyHeader: true, maxHeight: 300 })
    )
    await view.user.click(rowCheckbox(1))
    expect(rowByKey(1)).toHaveAttribute("data-state", "selected")
    expectNoRenderErrors(view)
    expect(await axeSerial(view.container)).toHaveNoViolations()
  })
})

// Last top-level statement on purpose: vitest runs afterEach hooks in reverse order, so the body
// guard runs before the hooks above and before the setup file's cleanup.
guardTestBodies()
