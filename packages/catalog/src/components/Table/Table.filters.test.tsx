import { act, fireEvent, screen } from "@testing-library/react"
import { afterEach, describe, expect, onTestFinished, vi } from "vitest"
import { type Language, setLocale } from "../../runtime/locale"
import { axeSerial } from "../../testing/axe"
import { FILTER_DEBOUNCE_MS } from "./filter-controls"
import {
  advance,
  columnTexts,
  filterBy,
  filterInput,
  full,
  guardTestBodies,
  header,
  headerTexts,
  it,
  renderTable,
  sortButton,
  table,
  useFakeClock,
} from "./test-support"

// Table (C36) T2 tests: sorting, collation, column filters, boolean and combobox filters,
// global search, predefinedFilters, defaultSorting, ARIA and axe. The §10.2 mapping is in Table.test.tsx.

afterEach(() => {
  vi.restoreAllMocks()
})

describe("Table sorting", () => {
  const columns = [
    { key: "name", title: "Name" },
    { key: "amount", title: "Amount", type: "number", align: "right" },
    { key: "due", title: "Due", type: "date" },
    { key: "fixed", title: "Fixed", sortable: false },
  ]
  const rows = [
    { id: 1, name: "Bob", amount: "12", due: "2026-10-16", fixed: "x" },
    { id: 2, name: "alice", amount: 3, due: "2025-01-01", fixed: "y" },
    { id: 3, name: "Carl", amount: null, due: "", fixed: "z" },
    { id: 4, name: "Dan", amount: "1 234,5", due: "2026-02-01", fixed: "w" },
  ]

  it("cycles asc → desc → none with aria-sort and icons", async () => {
    const view = await renderTable(table({ columns }, { rows }), { locale: "en" })
    const th = header("Name")
    expect(th).not.toHaveAttribute("aria-sort")
    expect(sortButton("Name").querySelector("svg")).toHaveClass("opacity-0")
    await view.user.click(sortButton("Name"))
    expect(columnTexts(0)).toEqual(["alice", "Bob", "Carl", "Dan"])
    expect(th).toHaveAttribute("aria-sort", "ascending")
    expect(sortButton("Name").querySelector("svg")).not.toHaveClass("opacity-0")
    await view.user.click(sortButton("Name"))
    expect(columnTexts(0)).toEqual(["Dan", "Carl", "Bob", "alice"])
    expect(th).toHaveAttribute("aria-sort", "descending")
    await view.user.click(sortButton("Name"))
    expect(columnTexts(0)).toEqual(["Bob", "alice", "Carl", "Dan"])
    expect(th).not.toHaveAttribute("aria-sort")
  })

  it("sorts numbers tolerantly with empty cells first asc and last desc", async () => {
    const view = await renderTable(table({ columns }, { rows }), { locale: "en" })
    await view.user.click(sortButton("Amount"))
    expect(columnTexts(0)).toEqual(["Carl", "alice", "Bob", "Dan"])
    await view.user.click(sortButton("Amount"))
    expect(columnTexts(0)).toEqual(["Dan", "Bob", "alice", "Carl"])
    // The icon comes before the label in a right-aligned column.
    const button = sortButton("Amount")
    expect(button.firstElementChild?.tagName.toLowerCase()).toBe("svg")
  })

  it("sorts dates", async () => {
    const view = await renderTable(table({ columns }, { rows }), { locale: "en" })
    await view.user.click(sortButton("Due"))
    expect(columnTexts(0)).toEqual(["Carl", "alice", "Dan", "Bob"])
  })

  it("has no sort button for a non-sortable column or table", async () => {
    const view = await renderTable(table({ columns }, { rows }))
    expect(header("Fixed").querySelector('[data-slot="table-sort"]')).toBeNull()
    view.unmount()
    await renderTable(table({ columns, sortable: false }, { rows }))
    expect(screen.queryByRole("button", { name: "Name" })).toBeNull()
    expect(headerTexts()).toEqual(["Name", "Amount", "Due", "Fixed"])
  })

  it("is reachable by Tab and toggles with Enter", async () => {
    const view = await renderTable(
      table({ columns, showSearch: false, filterable: false, showColumnSelector: false }, { rows })
    )
    await view.user.tab()
    expect(document.activeElement).toBe(sortButton("Name"))
    await view.user.keyboard("{Enter}")
    expect(header("Name")).toHaveAttribute("aria-sort", "ascending")
  })
})

describe("Table collation", () => {
  const values = ["cukr", "čaj", "chata", "hrad", "dům", "Cyril"]
  const columns = [{ key: "word", title: "Word" }]
  const rows = values.map((word, id) => ({ id, word }))

  it("sorts by Czech rules in cs and re-sorts after a locale switch", async () => {
    const view = await renderTable(table({ columns }, { rows }), { locale: "cs" })
    await view.user.click(sortButton("Word"))
    const cs = columnTexts(0)
    expect(cs).toEqual([...values].sort(new Intl.Collator("cs", { sensitivity: "accent" }).compare))
    expect(cs.indexOf("čaj")).toBeGreaterThan(cs.indexOf("cukr"))
    expect(cs.indexOf("čaj")).toBeGreaterThan(cs.indexOf("Cyril"))
    expect(cs.indexOf("chata")).toBeGreaterThan(cs.indexOf("hrad"))
    act(() => setLocale("en"))
    const en = columnTexts(0)
    expect(en).toEqual([...values].sort(new Intl.Collator("en", { sensitivity: "accent" }).compare))
    expect(en.indexOf("chata")).toBeLessThan(en.indexOf("cukr"))
  })
})

describe("Table column filters", () => {
  const columns = [
    { key: "name", title: "Name" },
    { key: "amount", title: "Amount", type: "number" },
    { key: "due", title: "Due", type: "date" },
    { key: "at", title: "At", type: "datetime" },
    { key: "fixed", title: "Fixed", filterable: false },
  ]
  const rows = [
    { id: 1, name: "alice", amount: 15, due: "2026-10-16", at: "2026-10-16T08:00:00" },
    { id: 2, name: "Bob", amount: 4, due: "2026-10-01", at: "2026-10-01T09:30:00" },
    { id: 3, name: "anne", amount: 40, due: "2025-03-05", at: "2025-03-05T10:00:00" },
    { id: 4, name: "", amount: null, due: "", at: "" },
    { id: 5, name: "Eve", amount: "12,5", due: "2026-11-20", at: "2026-11-20T12:00:00" },
  ]
  const names = () => columnTexts(0)

  it("debounces the text filter by 500 ms", async () => {
    await renderTable(table({ columns }, { rows }))
    // A strict fake clock (no real-time drift), so the 1 ms boundary is deterministic under load.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
    onTestFinished(() => {
      vi.useRealTimers()
    })
    fireEvent.change(filterInput("Name"), { target: { value: "ali" } })
    await advance(FILTER_DEBOUNCE_MS - 1)
    expect(names()).toHaveLength(5)
    await advance(1)
    expect(names()).toEqual(["alice"])
  })

  it.each([
    ["*", ["alice", "Bob", "anne", "Eve"]],
    ["!*", [""]],
    ["!a", ["Bob", "", "Eve"]],
    ["^a", ["alice", "anne"]],
    ["e$", ["alice", "anne", "Eve"]],
    ["a*e", ["alice", "anne"]],
  ])("text token %s", async (token, expected) => {
    useFakeClock()
    await renderTable(table({ columns }, { rows }))
    await filterBy("Name", token)
    expect(names()).toEqual(expected)
  })

  it.each([
    ["10..20", ["alice", "Eve"]],
    ["..5", ["Bob"]],
    ["4", ["Bob", "anne"]],
  ])("number filter %s", async (token, expected) => {
    useFakeClock()
    await renderTable(table({ columns }, { rows }))
    await filterBy("Amount", token)
    expect(names()).toEqual(expected)
  })

  it.each([
    ["2026", ["alice", "Bob", "Eve"]],
    ["10.2026", ["alice", "Bob"]],
    ["16.10.2026", ["alice"]],
    ["2026-10-01..2026-10-31", ["alice", "Bob"]],
  ])("date and datetime filter %s", async (token, expected) => {
    useFakeClock()
    const view = await renderTable(table({ columns }, { rows }))
    await filterBy("Due", token)
    expect(names()).toEqual(expected)
    view.unmount()
    await renderTable(table({ columns }, { rows }))
    await filterBy("At", token)
    expect(names()).toEqual(expected)
  })

  it("clears with Escape at once and restores every row", async () => {
    useFakeClock()
    const view = await renderTable(table({ columns }, { rows }))
    await filterBy("Name", "bob")
    expect(names()).toEqual(["Bob"])
    filterInput("Name").focus()
    await view.user.keyboard("{Escape}")
    expect(filterInput("Name")).toHaveValue("")
    expect(names()).toHaveLength(5)
  })

  it("does not throw when unmounted with a pending debounce", async () => {
    useFakeClock()
    const view = await renderTable(table({ columns }, { rows }))
    fireEvent.change(filterInput("Name"), { target: { value: "x" } })
    view.unmount()
    await advance(FILTER_DEBOUNCE_MS * 2)
  })

  it("has no filter for a non-filterable column and no row when filterable is false", async () => {
    const view = await renderTable(table({ columns }, { rows }))
    expect(screen.queryByRole("textbox", { name: "Fixed" })).toBeNull()
    expect(screen.getAllByRole("textbox")).toHaveLength(5)
    view.unmount()
    const next = await renderTable(table({ columns, filterable: false }, { rows }))
    expect(next.container.querySelector('[data-slot="table-filter-row"]')).toBeNull()
  })

  it("shows the empty text when filters exclude every row", async () => {
    useFakeClock()
    await renderTable(table({ columns, emptyText: "Nothing" }, { rows }))
    await filterBy("Name", "zzz")
    expect(screen.getByRole("cell", { name: "Nothing" })).toHaveAttribute("colspan", "5")
  })
})

describe("Table boolean filter", () => {
  const columns = [
    { key: "name", title: "Name" },
    { key: "flag", title: "Active", type: "boolean" },
  ]
  const rows = [
    { id: 1, name: "t", flag: true },
    { id: 2, name: "ano", flag: "ano" },
    { id: 3, name: "ne", flag: "ne" },
    { id: 4, name: "zero", flag: 0 },
    { id: 5, name: "null", flag: null },
  ]

  it.each([
    ["cs", ["Vše", "Prázdné", "Ano", "Ne"]],
    ["en", ["All", "Empty", "Yes", "No"]],
  ] as const)("filters Yes, No, Empty and All in %s", async (locale, labels) => {
    const view = await renderTable(table({ columns }, { rows }), { locale })
    const [all, empty, yes, no] = labels
    const choose = async (label: string) => {
      await view.user.click(screen.getByRole("combobox", { name: "Active" }))
      await view.user.click(screen.getByRole("option", { name: label }))
    }
    expect(screen.getByRole("combobox", { name: "Active" })).toHaveTextContent(all)
    await choose(yes)
    expect(columnTexts(0)).toEqual(["t", "ano"])
    await choose(no)
    expect(columnTexts(0)).toEqual(["ne", "zero"])
    await choose(empty)
    expect(columnTexts(0)).toEqual(["null"])
    await choose(all)
    expect(columnTexts(0)).toHaveLength(5)
  })
})

describe("Table combobox filter", () => {
  const columns = [
    { key: "code", title: "Code" },
    { key: "customer.name", title: "Customer", filterWidget: "combobox" },
  ]
  const rows = [
    { id: 1, code: "A1", customer: { name: "Globex" } },
    { id: 2, code: "B2", customer: { name: "Acme" } },
    { id: 3, code: "A3", customer: { name: "acme" } },
    { id: 4, code: "B4", customer: { name: "" } },
    { id: 5, code: "A5", customer: { name: "Acme" } },
    { id: 6, code: "B6" },
  ]
  const trigger = () => screen.getByRole("combobox", { name: "Customer" })
  const optionTexts = () => screen.getAllByRole("option").map((o) => o.textContent)

  it("offers sorted distinct values and filters exactly", async () => {
    const view = await renderTable(table({ columns }, { rows }), { locale: "en" })
    expect(trigger()).toHaveTextContent("…")
    await view.user.click(trigger())
    expect(trigger()).toHaveAttribute("aria-expanded", "true")
    // `Acme` and `acme` are collation-equal (accent sensitivity) and keep their data order.
    expect(optionTexts()).toEqual(["Acme", "acme", "Globex"])
    await view.user.click(screen.getByRole("option", { name: "Acme" }))
    expect(columnTexts(0)).toEqual(["B2", "A5"])
    expect(trigger()).toHaveTextContent("Acme")
    // Choosing the current value again clears it.
    await view.user.click(trigger())
    await view.user.click(screen.getByRole("option", { name: "Acme" }))
    expect(columnTexts(0)).toHaveLength(6)
  })

  it("clears with the clear button", async () => {
    const view = await renderTable(table({ columns }, { rows }), { locale: "en" })
    await view.user.click(trigger())
    await view.user.click(screen.getByRole("option", { name: "Globex" }))
    expect(columnTexts(0)).toEqual(["A1"])
    await view.user.click(screen.getByRole("button", { name: "Clear" }))
    expect(columnTexts(0)).toHaveLength(6)
    expect(screen.queryByRole("button", { name: "Clear" })).toBeNull()
  })

  it("narrows the values by the other filters", async () => {
    useFakeClock()
    const view = await renderTable(table({ columns }, { rows }), { locale: "en" })
    await filterBy("Code", "^a")
    await view.user.click(trigger())
    expect(optionTexts()).toEqual(["acme", "Acme", "Globex"])
    await view.user.keyboard("{Escape}")
    await filterBy("Code", "^b")
    await view.user.click(trigger())
    expect(optionTexts()).toEqual(["Acme"])
  })

  it.each([
    ["cs", "Hledat…", "Žádné hodnoty."],
    ["en", "Search…", "No values."],
  ] as const)("uses the library texts in %s", async (locale, placeholder, empty) => {
    const view = await renderTable(table({ columns }, { rows }), { locale })
    await view.user.click(trigger())
    const input = screen.getByPlaceholderText(placeholder)
    await view.user.type(input, "zzz")
    expect(screen.getByText(empty)).toBeInTheDocument()
  })
})

describe("Table global search", () => {
  const columns = [
    { key: "name", title: "Name" },
    { key: "amount", title: "Amount", type: "number" },
    { key: "secret", title: "Secret", filterable: false },
    { key: "note", title: "Note", visible: false },
  ]
  const rows = [
    { id: 1, name: "Alice", amount: 1234.5, secret: "hidden-x", note: "urgent" },
    { id: 2, name: "Bob", amount: 7, secret: "plain", note: "" },
  ]
  const search = (locale: Language = "cs") =>
    screen.getByRole("textbox", { name: locale === "cs" ? "Hledat..." : "Search..." })

  it("filters at once over filterable columns, hidden data and formatted numbers", async () => {
    const view = await renderTable(table({ columns }, { rows }))
    await view.user.type(search(), "1 234,50")
    expect(columnTexts(0)).toEqual(["Alice"])
    await view.user.clear(search())
    await view.user.type(search(), "urgent")
    expect(columnTexts(0)).toEqual(["Alice"])
    await view.user.clear(search())
    await view.user.type(search(), "plain")
    expect(view.container.querySelectorAll("tbody > tr[data-row-key]")).toHaveLength(0)
  })

  it("keeps rows where no cell matches for !x, and Escape clears", async () => {
    const view = await renderTable(table({ columns }, { rows }))
    await view.user.type(search(), "!ali")
    expect(columnTexts(0)).toEqual(["Bob"])
    await view.user.keyboard("{Escape}")
    expect(search()).toHaveValue("")
    expect(columnTexts(0)).toEqual(["Alice", "Bob"])
  })

  it.each(["cs", "en"] as const)(
    "has the %s placeholder and hides with showSearch false",
    async (locale) => {
      const view = await renderTable(table({ columns }, { rows }), { locale })
      expect(search(locale)).toHaveAttribute(
        "placeholder",
        locale === "cs" ? "Hledat..." : "Search..."
      )
      view.unmount()
      await renderTable(table({ columns, showSearch: false }, { rows }), { locale })
      expect(
        screen.queryByRole("textbox", { name: locale === "cs" ? "Hledat..." : "Search..." })
      ).toBeNull()
    }
  )
})

describe("Table predefinedFilters", () => {
  const columns = [
    { key: "name", title: "Name" },
    { key: "active", title: "Active", type: "boolean" },
    { key: "group", title: "Group", visible: false },
    { key: "fixed", title: "Fixed", filterable: false },
  ]
  const rows = [
    { id: 1, name: "alice", active: true, group: "a", fixed: "x" },
    { id: 2, name: "bob", active: false, group: "b", fixed: "y" },
    { id: 3, name: "anne", active: "ano", group: "b", fixed: "z" },
  ]

  it("applies on mount and shows the values in the filter row", async () => {
    await renderTable(
      table({ columns, predefinedFilters: { name: "^a", active: "true" } }, { rows })
    )
    expect(columnTexts(0)).toEqual(["alice", "anne"])
    expect(filterInput("Name")).toHaveValue("^a")
    expect(screen.getByRole("combobox", { name: "Active" })).toHaveTextContent("Ano")
  })

  it("filters a hidden column and ignores unknown and non-filterable keys", async () => {
    // Keys unique to this file: Table warns once per key per module, and the catalog project
    // shares modules across files (isolate: false).
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    await renderTable(
      table({ columns, predefinedFilters: { group: "b", fixed: "x", nope_filter: "1" } }, { rows })
    )
    expect(columnTexts(0)).toEqual(["bob", "anne"])
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('"fixed"'))
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('"nope_filter"'))
  })

  it("updates the rows when the user changes a predefined value", async () => {
    useFakeClock()
    await renderTable(table({ columns, predefinedFilters: { name: "^a" } }, { rows }))
    expect(columnTexts(0)).toEqual(["alice", "anne"])
    await filterBy("Name", "bob")
    expect(columnTexts(0)).toEqual(["bob"])
  })
})

describe("Table defaultSorting", () => {
  const columns = [
    { key: "group", title: "Group" },
    { key: "name", title: "Name" },
    { key: "fixed", title: "Fixed", sortable: false },
  ]
  const rows = [
    { id: 1, group: "b", name: "x", fixed: 1 },
    { id: 2, group: "a", name: "y", fixed: 2 },
    { id: 3, group: "b", name: "z", fixed: 3 },
    { id: 4, group: "a", name: "w", fixed: 4 },
  ]

  it("applies the initial multi-key order and aria-sort", async () => {
    await renderTable(
      table(
        {
          columns,
          defaultSorting: [
            { key: "group", dir: "asc" },
            { key: "name", dir: "desc" },
          ],
        },
        { rows }
      )
    )
    expect(columnTexts(1)).toEqual(["y", "w", "z", "x"])
    expect(header("Group")).toHaveAttribute("aria-sort", "ascending")
    expect(header("Name")).toHaveAttribute("aria-sort", "descending")
  })

  it("ignores unknown and non-sortable keys with a warning", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    await renderTable(
      table(
        {
          columns,
          defaultSorting: [
            { key: "nope_sort", dir: "asc" },
            { key: "fixed", dir: "desc" },
          ],
        },
        { rows }
      )
    )
    expect(columnTexts(1)).toEqual(["x", "y", "z", "w"])
    expect(header("Fixed")).not.toHaveAttribute("aria-sort")
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('"nope_sort"'))
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('"fixed"'))
  })

  it("applies predefined filters and default sorting of the full example", async () => {
    await renderTable(full, { locale: "en" })
    // Column 0 is the checkbox column (T3), column 1 the actions column (T4).
    expect(columnTexts(2)).toEqual(["A-003", "A-001"])
    expect(header("Due")).toHaveAttribute("aria-sort", "ascending")
  })
})

describe("Table T2 ARIA and axe", () => {
  it("labels every filter control with the column title", async () => {
    await renderTable(full, { locale: "en" })
    for (const name of ["Code", "Name", "Amount", "Quantity", "Due"]) {
      expect(filterInput(name)).toBeInTheDocument()
    }
    expect(screen.getByRole("combobox", { name: "Active" })).toBeInTheDocument()
    expect(screen.getByRole("combobox", { name: "Customer" })).toBeInTheDocument()
    expect(screen.queryByRole("textbox", { name: "Updated" })).toBeNull()
    // The first header is the select-all checkbox column (T3), which has no text; the second the
    // actions column (T4) with its sr-only title (the bulk menu is in the toolbar);
    // the last the row actions column (G7) with its sr-only title.
    expect(headerTexts()).toEqual([
      "",
      "Actions",
      "Code",
      "Name",
      "Amount",
      "Quantity",
      "Due",
      "Updated",
      "Active",
      "Customer",
      "Status",
      "SKU",
      "Owner",
      "Progress",
      "Open",
      "Row actions",
    ])
  })

  // A full render and an axe run; the 30 s project timeout covers a loaded parallel verify run.
  it("has no axe violations with an active sort", async () => {
    const view = await renderTable(full, { locale: "en" })
    await view.user.click(sortButton("Amount"))
    expect(await axeSerial(view.container)).toHaveNoViolations()
  })
})

describe("Table filter row toggle", () => {
  const columns = [
    { key: "name", title: "Name" },
    { key: "city", title: "City" },
  ]
  const rows = [
    { id: 1, name: "Anna", city: "Brno" },
    { id: 2, name: "Bob", city: "Praha" },
  ]
  const filterRow = (): HTMLElement | null =>
    document.querySelector<HTMLElement>('[data-slot="table-filter-row"]')
  const toggle = (name = "Filtry ve sloupcích"): HTMLElement => screen.getByRole("button", { name })
  const dispatched = (view: { dispatched: readonly { action: unknown }[] }) =>
    view.dispatched.map((d) => d.action as { name: string; context: Record<string, unknown> })

  it("keeps today's row without the toggle and without showFilterRow", async () => {
    await renderTable(table({ columns }, { rows }))
    expect(filterRow()).not.toBeNull()
    expect(screen.queryByRole("button", { name: "Filtry ve sloupcích" })).toBeNull()
  })

  it("starts hidden with the toggle alone and shows and hides the row locally", async () => {
    const view = await renderTable(table({ columns, filterRowToggle: true }, { rows }))
    expect(filterRow()).toBeNull()
    expect(toggle()).toHaveAttribute("aria-pressed", "false")
    await view.user.click(toggle())
    expect(filterRow()).not.toBeNull()
    expect(toggle()).toHaveAttribute("aria-pressed", "true")
    await view.user.click(toggle())
    expect(filterRow()).toBeNull()
  })

  it("has no toggle when the table is not filterable", async () => {
    await renderTable(table({ columns, filterRowToggle: true, filterable: false }, { rows }))
    expect(screen.queryByRole("button", { name: "Filtry ve sloupcích" })).toBeNull()
    expect(filterRow()).toBeNull()
  })

  it("follows the bound showFilterRow, writes it and fires filterRowAction with visible", async () => {
    const view = await renderTable(
      table(
        {
          columns,
          filterRowToggle: true,
          showFilterRow: { "@path": "/ui/row" },
          filterRowAction: { event: { name: "rowToggled", context: { view: "people" } } },
        },
        { rows, ui: { row: true } }
      ),
      { locale: "en" }
    )
    expect(filterRow()).not.toBeNull()
    expect(toggle("Column filters")).toHaveAttribute("aria-pressed", "true")
    await view.user.click(toggle("Column filters"))
    expect(view.data("/ui/row")).toBe(false)
    expect(filterRow()).toBeNull()
    expect(dispatched(view)).toEqual([
      expect.objectContaining({ name: "rowToggled", context: { view: "people", visible: false } }),
    ])
    await view.push([
      { version: "1.0", updateDataModel: { surfaceId: "table", path: "/ui/row", value: true } },
    ])
    expect(filterRow()).not.toBeNull()
  })

  it("hides the row for a bound missing value", async () => {
    await renderTable(table({ columns, showFilterRow: { "@path": "/ui/row" } }, { rows }))
    expect(filterRow()).toBeNull()
  })

  it("clears the column filters when hiding the row", async () => {
    useFakeClock()
    const view = await renderTable(
      table({ columns, filterRowToggle: true, predefinedFilters: { city: "Brno" } }, { rows })
    )
    await view.user.click(toggle())
    expect(columnTexts(0)).toEqual(["Anna"])
    await filterBy("Name", "Ann")
    expect(columnTexts(0)).toEqual(["Anna"])
    await view.user.click(toggle())
    expect(filterRow()).toBeNull()
    expect(columnTexts(0)).toEqual(["Anna", "Bob"])
    await view.user.click(toggle())
    expect((filterInput("Name") as HTMLInputElement).value).toBe("")
    expect((filterInput("City") as HTMLInputElement).value).toBe("")
  })

  it("puts the selection view toggle in the header while the row is hidden", async () => {
    const view = await renderTable(
      table(
        { columns, filterRowToggle: true, selectable: true, selection: { "@path": "/sel" } },
        { rows, sel: [1] }
      )
    )
    const header = document.querySelector('[data-slot="table-header-row"]') as HTMLElement
    expect(header.querySelector('[data-slot="table-selection-view"]')).not.toBeNull()
    await view.user.click(toggle())
    expect(header.querySelector('[data-slot="table-selection-view"]')).toBeNull()
    expect(filterRow()?.querySelector('[data-slot="table-selection-view"]')).not.toBeNull()
  })
})

// Last top-level statement on purpose: vitest runs afterEach hooks in reverse order, so the body
// guard runs before the hooks above and before the setup file's cleanup.
guardTestBodies()
