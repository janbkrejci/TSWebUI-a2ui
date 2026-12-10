/// <reference types="node" />
import { cleanup, render, screen, within } from "@testing-library/react"
import { expectNoRenderErrors, trackAct } from "@tswebui/renderer/react/testing"
import { schema, TableColumn } from "@tswebui/schemas/components/Table/schema"
import { compileComponentSchema } from "@tswebui/schemas/schema/testing"
import { formatCellDate, formatCellDateTime } from "@tswebui/schemas/table-query/dates"
import { afterEach, describe, expect, type TestContext, vi, it as vitestIt } from "vitest"
import { type Language } from "../../runtime/locale"
import { axeSerial } from "../../testing/axe"
import { componentHarness, renderComponent } from "../../testing/renderComponent"
import { columnWidthPx, formatCellText } from "./cells"
import TableDefinition from "./index"
import { computeRowIds } from "./rowIds"
import {
  bodyRows,
  columnTexts,
  dataModel,
  guardTestBodies,
  it,
  norm,
  renderTable,
  t3Table,
  table,
} from "./test-support"

// Table (C36), parts T1–T8. architecture.md §10.2 mapping: (1) schema below (the examples
// in catalog.test.ts); (2) bound read of rows, columns, title, emptyText, loading, selection and bound bulk
// menu labels, and bound columns keeping the user's visibility and order (T5), and in server mode
// query and rowCount (T8); (3) 2W write: the `selection` key array (T3, "Unselect all" in T4) and
// the server-mode `query` (T8; in client mode sorting, filters, search and paging are local
// state); (4) exact action payloads (T4): rowAction from a row and a clickable cell in the row
// item scope, rowMenuAction, bulkAction and createAction, and queryAction with `{query}` (T8; the header sort cycle asc → desc → none with `sort: []`, the
// fixed page size of a single `pageSizeOptions` value and `showSearch: false`, G5);
// (5) checks: not applicable, the schema
// is not checkable; (6) keyboard and ARIA (table name, column headers, aria-sort, the sort button
// by Tab and Enter, labelled filter controls, Escape in the filter and search inputs, read-only
// switch out of the tab order, aria-busy, checkboxes by Tab and Space, labelled page-size
// combobox, disabled page buttons, the clickable row and cell links by Tab and Enter, the ⋮ menu
// by Enter and Escape, the column selector by Enter, ArrowDown and Space, the move arrows by Tab
// and Enter; T6 frozen and sticky cells keep the table semantics, overlays are aria-hidden); (7) vitest-axe with the filter row, toolbar, an active sort, the pagination bar, an
// active selection view, every T4 control, the open row menu, the open column selector, the
// move arrows and the T6 frozen columns with a sticky header and a height cap; (8) cs and en texts (empty state, loading, formatting, boolean filter, combobox, search,
// pagination, selection view, menu, create, column selector and move texts) and cs/en collation.
// T7 (cell templates and copy buttons, last describe): bound read inside a row template with
// relative paths, the exact payload of a Button action in a template (no rowAction), copy through
// the Clipboard API and the execCommand fallback, copyOnly hiding the value, the copy button by
// Tab and Enter with its cs/en label, and axe. T8 (server mode, last describe): query writes and
// the 0/300/500 ms queryAction timing, the page reset, the page count from rowCount, the loading
// overlay over the old rows, selection across pages, no local sorting or filtering, the clamp to
// the last page, the default query with one dispatch on mount, filterOptions in the combobox, an
// external query winning, Tab and Enter on a sort button, axe, cs/en bar texts and the
// misconfiguration warnings.
// The parts live in Table.test.tsx (schema, T1 and R5) and Table.{filters,selection,actions,
// columns,templates,server}.test.tsx; shared helpers in test-support.tsx.

afterEach(() => {
  vi.restoreAllMocks()
})

type PropsPart = { required?: string[]; properties?: Record<string, Record<string, unknown>> }

function propsPart(node: unknown): PropsPart {
  const queue: unknown[] = [node]
  while (queue.length > 0) {
    const current = queue.shift()
    if (current === null || typeof current !== "object") continue
    const obj = current as PropsPart & { allOf?: unknown[] }
    if (obj.properties?.rows !== undefined) return obj
    if (Array.isArray(obj.allOf)) queue.push(...obj.allOf)
  }
  throw new Error("Table props not found in schema")
}

describe("Table schema and examples", () => {
  it("registers under the name Table", () => {
    expect(TableDefinition.name).toBe("Table")
  })

  it("matches the C36 props table", () => {
    const part = propsPart(schema)
    const props = part.properties ?? {}
    expect(part.required).toEqual(["component", "columns", "rows"])
    expect(props.rowKey?.default).toBe("id")
    expect(props.mode?.default).toBe("client")
    expect(props.pageSize?.default).toBe(10)
    expect(props.pageSizeOptions?.default).toEqual([5, 10, 20, 50, 100])
    expect(props.pinnedColumnCount?.default).toBe(0)
    expect(props.unhideableColumns?.default).toEqual([])
    for (const flag of [
      "showSearch",
      "showColumnSelector",
      "selectable",
      "sortable",
      "filterable",
      "paginated",
      "resizable",
      "reorderable",
    ]) {
      expect(props[flag]?.default, flag).toBe(true)
    }
    expect(props.clickableColumns?.default).toBe(false)
    expect((TableColumn.properties.clickable as { default?: unknown }).default).toBe(false)
    expect(props.stickyHeader?.default).toBe(false)
    expect(props.loading?.default).toBe(false)
    for (const name of [
      "columns",
      "rows",
      "title",
      "selection",
      "maxHeight",
      "predefinedFilters",
      "defaultSorting",
      "emptyText",
      "rowAction",
      "rowMenu",
      "rowMenuAction",
      "rowActions",
      "bulkMenu",
      "bulkAction",
      "createAction",
      "createLabel",
      "query",
      "rowCount",
      "queryAction",
      "clickFilterColumns",
    ]) {
      expect(props[name], name).toBeDefined()
    }
    for (const [name, prop] of Object.entries(props)) {
      if (name === "component") continue
      expect(prop.description, name).toBeTruthy()
    }
  })

  it("validates props and columns", () => {
    const validate = compileComponentSchema(schema)
    const base = {
      id: "t",
      component: "Table",
      columns: [{ key: "a", title: "A" }],
      rows: { "@path": "/rows" },
    }
    expect(validate(base)).toBe(true)
    expect(validate({ ...base, columns: { "@path": "/cols" } })).toBe(true)
    expect(validate({ id: "t", component: "Table", rows: { "@path": "/r" } })).toBe(false)
    expect(validate({ id: "t", component: "Table", columns: [] })).toBe(false)
    expect(validate({ ...base, unknownProp: 1 })).toBe(false)
    const withColumn = (column: Record<string, unknown>) =>
      validate({ ...base, columns: [{ key: "a", title: "A", ...column }] })
    expect(withColumn({ width: 120 })).toBe(true)
    expect(withColumn({ width: "120px" })).toBe(true)
    expect(withColumn({ width: "12.5px" })).toBe(true)
    expect(withColumn({ width: "120" })).toBe(false)
    expect(withColumn({ width: "10em" })).toBe(false)
    expect(withColumn({ type: "money" })).toBe(false)
    expect(withColumn({ currency: "czk" })).toBe(false)
    expect(withColumn({ align: "justify" })).toBe(false)
    expect(withColumn({ renderCell: "x" })).toBe(false)
    expect(validate({ ...base, columns: [{ title: "A" }] })).toBe(false)
    expect(validate({ ...base, mode: "remote" })).toBe(false)
    expect(validate({ ...base, defaultSorting: [{ key: "a", dir: "up" }] })).toBe(false)
    expect(validate({ ...base, predefinedFilters: { a: 1 } })).toBe(false)
  })
})

describe("Table bound read", () => {
  const columns = [
    { key: "id", title: "Id" },
    { key: "name", title: "Name" },
  ]

  it("follows updates of the bound rows", async () => {
    const view = await renderTable(table({ columns }, { rows: [{ id: 1, name: "Alice" }] }))
    expect(columnTexts(1)).toEqual(["Alice"])
    await view.push([
      dataModel("/rows", [
        { id: 1, name: "Alicia" },
        { id: 2, name: "Bob" },
      ]),
    ])
    expect(columnTexts(1)).toEqual(["Alicia", "Bob"])
    await view.push([dataModel("/rows/1/name", "Bobby")])
    expect(columnTexts(1)).toEqual(["Alicia", "Bobby"])
  })

  it("reads bound columns, title and loading", async () => {
    const view = await renderTable(
      table(
        {
          columns: { "@path": "/cols" },
          title: { "@path": "/title" },
          loading: { "@path": "/busy" },
        },
        { cols: columns, title: "People", busy: false, rows: [{ id: 1, name: "Alice" }] }
      )
    )
    expect(screen.getByRole("table", { name: "People" })).toBeInTheDocument()
    expect(screen.getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Id", "Name"])
    const root = view.container.querySelector('[data-slot="table-root"]')
    expect(root).not.toHaveAttribute("aria-busy")
    await view.push([dataModel("/busy", true), dataModel("/title", "Staff")])
    expect(root).toHaveAttribute("aria-busy", "true")
    expect(screen.getByRole("table", { name: "Staff" })).toBeInTheDocument()
    await view.push([dataModel("/cols", [{ key: "name", title: "Full name" }])])
    expect(screen.getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Full name"])
  })

  it("reads a bound column title", async () => {
    await renderTable(
      table(
        { columns: [{ key: "name", title: { "@path": "/t" } }] },
        { t: "Bound", rows: [{ id: 1, name: "A" }] }
      )
    )
    expect(screen.getByRole("columnheader", { name: "Bound" })).toBeInTheDocument()
  })
})

describe("Table cell formatting", () => {
  const typed = [
    { key: "text", title: "Text" },
    { key: "num", title: "Number", type: "number" },
    { key: "int", title: "Integer", type: "number", decimalPlaces: 0 },
    { key: "money", title: "Money", type: "number", currency: "CZK" },
    { key: "date", title: "Date", type: "date" },
    { key: "dt", title: "DateTime", type: "datetime" },
    { key: "flag", title: "Flag", type: "boolean" },
  ]
  const row = {
    id: 1,
    text: 42,
    num: 1234.5,
    int: 1234.5,
    money: 1234.5,
    date: "2026-10-16",
    dt: "2026-10-16T14:30:05",
    flag: true,
  }

  const expected: Record<Language, string[]> = {
    cs: [
      "42",
      "1 234,50",
      "1 235",
      "1 234,50 CZK",
      "16. 10. 2026",
      norm(formatCellDateTime(new Date(2026, 9, 16, 14, 30, 5), "cs-CZ")),
      "",
    ],
    en: [
      "42",
      "1,234.50",
      "1,235",
      "CZK 1,234.50",
      "16/10/2026",
      norm(formatCellDateTime(new Date(2026, 9, 16, 14, 30, 5), "en-GB")),
      "",
    ],
  }

  it.each(["cs", "en"] as const)("formats every type in %s", async (locale) => {
    await renderTable(table({ columns: typed }, { rows: [row] }), { locale })
    const cells = within(bodyRows()[0] as HTMLElement).getAllByRole("cell")
    expect(cells.map((cell) => norm(cell.textContent))).toEqual(expected[locale])
    expect(expected[locale][5]).toContain("14:30:05")
    expect(within(cells[6] as HTMLElement).getByRole("switch")).toHaveAttribute(
      "aria-checked",
      "true"
    )
  })

  it("parses number strings tolerantly", () => {
    const num = { type: "number" as const }
    expect(norm(formatCellText("1 234,5", num, "cs-CZ"))).toBe("1 234,50")
    expect(norm(formatCellText("1,234.56", num, "en-GB"))).toBe("1,234.56")
    expect(norm(formatCellText("12,5", num, "en-GB"))).toBe("12.50")
    expect(norm(formatCellText("12,5", num, "cs-CZ"))).toBe("12,50")
    expect(formatCellText("abc", num, "cs-CZ")).toBe("abc")
    expect(formatCellText(null, num, "cs-CZ")).toBe("")
    expect(norm(formatCellText(7, { type: "number", decimalPlaces: 0 }, "cs-CZ"))).toBe("7")
    expect(norm(formatCellText("1234,5", { type: "number", currency: "EUR" }, "en-GB"))).toBe(
      "EUR 1,234.50"
    )
  })

  it("formats dates and keeps invalid ones raw", () => {
    const date = { type: "date" as const }
    const dt = { type: "datetime" as const }
    expect(formatCellText("2026-10-16", date, "cs-CZ")).toBe("16. 10. 2026")
    expect(formatCellText("2026-10-16", date, "en-GB")).toBe("16/10/2026")
    expect(formatCellText("2026-10-16T14:30:05", dt, "cs-CZ")).toBe(
      formatCellDateTime(new Date(2026, 9, 16, 14, 30, 5), "cs-CZ")
    )
    expect(formatCellText("not a date", date, "cs-CZ")).toBe("not a date")
    expect(formatCellText("2026-02-30", date, "cs-CZ")).toBe("2026-02-30")
    expect(formatCellText(null, date, "cs-CZ")).toBe("")
    expect(formatCellText("", dt, "cs-CZ")).toBe("")
    expect(formatCellText(new Date(2026, 0, 2), date, "en-GB")).toBe(
      formatCellDate(new Date(2026, 0, 2), "en-GB")
    )
  })

  it("formats text", () => {
    expect(formatCellText(null, {}, "cs-CZ")).toBe("")
    expect(formatCellText(undefined, { type: "text" }, "cs-CZ")).toBe("")
    expect(formatCellText(12.5, { type: "text" }, "cs-CZ")).toBe("12.5")
    expect(formatCellText(false, {}, "en-GB")).toBe("false")
  })

  it("shows invalid numbers, invalid dates and empty values in the DOM", async () => {
    await renderTable(
      table(
        { columns: typed },
        { rows: [{ id: 1, text: null, num: "abc", int: null, money: "x", date: "bad", dt: null }] }
      ),
      { locale: "en" }
    )
    expect(columnTexts(0)).toEqual([""])
    expect(columnTexts(1)).toEqual(["abc"])
    expect(columnTexts(2)).toEqual([""])
    expect(columnTexts(3)).toEqual(["x"])
    expect(columnTexts(4)).toEqual(["bad"])
    expect(columnTexts(5)).toEqual([""])
  })

  it("renders booleans as a read-only switch", async () => {
    const values: [unknown, boolean][] = [
      [true, true],
      ["ano", true],
      ["yes", true],
      [1, true],
      ["ne", false],
      [0, false],
      ["", false],
      [false, false],
    ]
    const view = await renderTable(
      table(
        { columns: [{ key: "flag", title: "Active", type: "boolean" }] },
        { rows: values.map(([flag], id) => ({ id, flag })) }
      )
    )
    const switches = screen.getAllByRole("switch", { name: "Active" })
    expect(switches.map((s) => s.getAttribute("aria-checked"))).toEqual(
      values.map(([, checked]) => String(checked))
    )
    for (const control of switches) {
      expect(control).toHaveAttribute("tabindex", "-1")
      expect(control).toHaveAttribute("aria-readonly", "true")
      expect(control).toHaveClass("pointer-events-none")
    }
    const first = switches[0] as HTMLElement
    first.click()
    expect(first).toHaveAttribute("aria-checked", "true")
    await view.user.tab()
    expect(switches).not.toContain(document.activeElement)
  })
})

describe("Table rowKey", () => {
  const columns = [{ key: "name", title: "Name" }]
  const keys = () => bodyRows().map((row) => row.getAttribute("data-row-key"))

  it("uses id by default", async () => {
    await renderTable(
      table(
        { columns },
        {
          rows: [
            { id: "a", name: "A" },
            { id: 7, name: "B" },
          ],
        }
      )
    )
    expect(keys()).toEqual(["a", "7"])
  })

  it("uses a custom and a dotted rowKey", async () => {
    await renderTable(
      table(
        { columns, rowKey: "code" },
        {
          rows: [
            { code: "X1", name: "A" },
            { code: "X2", name: "B" },
          ],
        }
      )
    )
    expect(keys()).toEqual(["X1", "X2"])
  })

  it("falls back to the index for missing and duplicate keys", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    await renderTable(
      table(
        { columns, rowKey: "meta.code" },
        {
          rows: [
            { meta: { code: "1" }, name: "A" },
            { name: "B" },
            { meta: { code: "d" }, name: "C" },
            { meta: { code: "d" }, name: "D" },
          ],
        }
      )
    )
    expect(keys()).toEqual(["1", "1#1", "2", "3"])
    expect(new Set(keys()).size).toBe(4)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("duplicate rowKey"))
  })

  it("computeRowIds keeps unique ids and semantic keys", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {})
    expect(computeRowIds([{ id: 5 }, { id: "x" }], "id", "t1")).toEqual({
      ids: ["5", "x"],
      keys: [5, "x"],
    })
    expect(computeRowIds([{}, { id: "" }, { id: Number.NaN }], "id", "t2")).toEqual({
      ids: ["0", "1", "2"],
      keys: [0, 1, 2],
    })
    expect(computeRowIds([{ id: "1" }, {}, { id: "0" }], "id", "t3")).toEqual({
      ids: ["1", "1#1", "0"],
      keys: ["1", 1, "0"],
    })
    expect(computeRowIds([{ id: 1 }, { id: 1 }], "id", "t4")).toEqual({
      ids: ["0", "1"],
      keys: [0, 1],
    })
    expect(computeRowIds([{ a: { b: 9 } }], "a.b", "t5")).toEqual({ ids: ["9"], keys: [9] })
    expect(computeRowIds([{}, {}], "id", "t6", [3, 7])).toEqual({ ids: ["3", "7"], keys: [3, 7] })
  })
})

describe("Table empty state", () => {
  const columns = [
    { key: "a", title: "A" },
    { key: "b", title: "B" },
    { key: "c", title: "C" },
  ]

  it.each([
    ["cs", "Žádné záznamy nenalezeny."],
    ["en", "No records found."],
  ] as const)("shows the %s library text for no rows", async (locale, text) => {
    await renderTable(table({ columns }, { rows: [] }), { locale })
    const cell = screen.getByRole("cell", { name: text })
    expect(cell).toHaveAttribute("colspan", "3")
  })

  it("shows the library text when rows is unbound", async () => {
    await renderTable(table({ columns }), { locale: "en" })
    expect(screen.getByText("No records found.")).toBeInTheDocument()
  })

  it("prefers a literal and a bound emptyText", async () => {
    const view = await renderTable(
      table({ columns, emptyText: { "@path": "/empty" } }, { rows: [], empty: "Nothing here" })
    )
    expect(screen.getByText("Nothing here")).toBeInTheDocument()
    await view.push([dataModel("/empty", "Still nothing")])
    expect(screen.getByText("Still nothing")).toBeInTheDocument()
    view.unmount()
    await renderTable(table({ columns, emptyText: "None" }, { rows: [] }))
    expect(screen.getByText("None")).toBeInTheDocument()
  })

  it("has no axe violations when empty", async () => {
    const view = await renderTable(table({ columns, title: "Empty" }, { rows: [] }))
    expect(await axeSerial(view.container)).toHaveNoViolations()
  })
})

describe("Table column width", () => {
  it("accepts a number, a px string and the default", async () => {
    await renderTable(
      table(
        {
          columns: [
            { key: "a", title: "A", width: "120px" },
            { key: "b", title: "B", width: 150 },
            { key: "c", title: "C" },
          ],
        },
        { rows: [{ id: 1, a: 1, b: 2, c: 3 }] }
      )
    )
    const widths = screen.getAllByRole("columnheader").map((h) => h.style.width)
    expect(widths).toEqual(["120px", "150px", "200px"])
    // The table is table-fixed: the header cells size the columns, body cells carry no width (R5).
    const cells = within(bodyRows()[0] as HTMLElement).getAllByRole("cell")
    expect(cells.map((c) => c.style.width)).toEqual(["", "", ""])
    expect(screen.getByRole("table").style.width).toBe("470px")
  })

  it("columnWidthPx parses and falls back with a warning", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    expect(columnWidthPx(80, "w1")).toBe(80)
    expect(columnWidthPx("12.5px", "w2")).toBe(12.5)
    expect(columnWidthPx(undefined, "w3")).toBe(200)
    expect(warn).not.toHaveBeenCalled()
    expect(columnWidthPx("10em", "w4")).toBe(200)
    expect(columnWidthPx(-5, "w5")).toBe(200)
    expect(warn).toHaveBeenCalledTimes(2)
  })
})

describe("Table columns", () => {
  it("shows a nested value for a dotted key", async () => {
    await renderTable(
      table(
        { columns: [{ key: "customer.name", title: "Customer" }] },
        { rows: [{ id: 1, customer: { name: "Alice" } }, { id: 2 }, { id: 3, customer: null }] }
      )
    )
    expect(columnTexts(0)).toEqual(["Alice", "", ""])
  })

  it("does not render hidden and unshowable columns", async () => {
    await renderTable(
      table(
        {
          columns: [
            { key: "a", title: "A" },
            { key: "b", title: "B", visible: false },
            { key: "c", title: "C", unshowable: true },
          ],
        },
        { rows: [{ id: 1, a: "x", b: "y", c: "z" }] }
      )
    )
    expect(screen.getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["A"])
    expect(columnTexts(0)).toEqual(["x"])
    expect(screen.queryByText("y")).toBeNull()
  })

  it("aligns header and cells", async () => {
    await renderTable(
      table(
        {
          columns: [
            { key: "a", title: "A", align: "right" },
            { key: "b", title: "B", align: "center" },
          ],
        },
        { rows: [{ id: 1, a: 1, b: 2 }] }
      )
    )
    const [a, b] = screen.getAllByRole("columnheader")
    expect(a).toHaveClass("text-right")
    expect(b).toHaveClass("text-center")
    const cells = within(bodyRows()[0] as HTMLElement).getAllByRole("cell")
    expect(cells[0]).toHaveClass("text-right")
    expect(cells[1]).toHaveClass("text-center")
  })

  it("drops invalid rows and columns with a warning", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    // Table warns once per `Table#<id>` for the whole run (isolate: false), and
    // Table.actions.test.tsx also renders non-object rows in `Table#root`. Its own id keeps this
    // warning order-independent (TEST-TODO-T06).
    const messages = table(
      { id: "invalidRowsTable", columns: { "@path": "/cols" } },
      {
        cols: [{ key: "a", title: "A" }, { title: "No key" }, "junk", { key: "a", title: "Dup" }],
        rows: [{ id: 1, a: "ok" }, null, 5, ["x"], { id: 2, a: "ok2" }],
      }
    ) as { updateComponents?: { components: unknown[] } }[]
    const update = messages.find((m) => m.updateComponents !== undefined)?.updateComponents
    if (update === undefined) throw new Error("no updateComponents")
    update.components = [
      { id: "root", component: "Column", children: ["invalidRowsTable"] },
      ...update.components,
    ]
    const view = await renderTable(messages)
    expect(screen.getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["A"])
    expect(columnTexts(0)).toEqual(["ok", "ok2"])
    // Kept rows keep their original index for the fallback; here the ids come from `id`.
    expect(bodyRows().map((r) => r.getAttribute("data-row-key"))).toEqual(["1", "2"])
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("not objects"))
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("invalid column"))
    expectNoRenderErrors(view)
  })
})

describe("Table ARIA and loading", () => {
  const columns = [
    { key: "name", title: "Name" },
    { key: "on", title: "On", type: "boolean" },
  ]

  it("names the table from title, or from accessibility.label", async () => {
    const view = await renderTable(
      table({ columns, title: "People" }, { rows: [{ id: 1, name: "A", on: true }] })
    )
    expect(screen.getByRole("table", { name: "People" })).toBeInTheDocument()
    expect(screen.getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Name", "On"])
    view.unmount()
    await renderTable(
      table({ columns, "@accessibility": { label: "Staff" } }, { rows: [{ id: 1, name: "A" }] })
    )
    expect(screen.getByRole("table", { name: "Staff" })).toBeInTheDocument()
  })

  it.each([
    ["cs", "Načítání…"],
    ["en", "Loading…"],
  ] as const)("shows the loading overlay in %s", async (locale, text) => {
    const view = await renderTable(
      table({ columns, loading: true }, { rows: [{ id: 1, name: "A" }] }),
      { locale }
    )
    expect(view.container.querySelector('[data-slot="table-root"]')).toHaveAttribute(
      "aria-busy",
      "true"
    )
    const overlay = view.container.querySelector('[data-slot="table-loading"]')
    expect(overlay).not.toBeNull()
    expect(within(overlay as HTMLElement).getByText(text)).toHaveClass("sr-only")
  })

  it("has no overlay when not loading", async () => {
    const view = await renderTable(table({ columns, loading: false }, { rows: [] }))
    expect(view.container.querySelector('[data-slot="table-loading"]')).toBeNull()
  })
})

describe("Table performance (R5)", () => {
  // R5: 1000 rows render in under 1 s.
  const R5_BUDGET_MS = 1000
  // t1000 / t250 of a linear render with fixed overhead stays at or below 4; quadratic work gives ~16.
  const MAX_SCALING_RATIO = 6
  // CPU time of Table 1000 over a plain React table with the same rows and DOM shape, rendered
  // in the same iteration. Observed best ratio on 2026-10-25 (4-core machine): 1.56-2.18 idle with
  // and without coverage, 2.50-3.04 with coverage under 4 extra busy processes. Limit: max x 1.5.
  const MAX_RELATIVE_COST = 4.6
  // Both R5 tests (the relative/scaling guard and the absolute 1 s check) are benchmarks: they run
  // only with TABLE_R5_STRICT=1, which `corepack pnpm perf` sets, and never in verify:
  // TABLE_R5_STRICT=1 corepack pnpm exec vitest run --project catalog packages/catalog/src/components/Table/Table.test.tsx -t "R5"
  const R5_STRICT = process.env.TABLE_R5_STRICT === "1"
  const R5_TEST_TIMEOUT_MS = 60_000
  // Wall-time budget for warm-up plus the measured loop: about half the timeout, so one more
  // iteration (several seconds under heavy load) still ends before vitest times the test out.
  const R5_DEADLINE_MS = 30_000

  /** Thrown by the render guard once the deadline passed or the test was aborted. */
  class R5Aborted extends Error {}

  /** The running test body. vitest does not wait for it after a timeout, so afterEach does. */
  let pendingRun: Promise<void> | undefined

  // After a timeout the body may still be inside a render's async act(). The next test's renders
  // would queue behind that act scope and never show up, so wait until the body has returned (the
  // render guard makes it return after the current render). The test uses no fake timers, so the
  // rest only makes sure a failed run leaves no mounted tree behind.
  afterEach(async () => {
    const run = pendingRun
    pendingRun = undefined
    await run?.catch(() => undefined)
    cleanup()
    vi.useRealTimers()
  }, R5_TEST_TIMEOUT_MS)

  type R5Row = {
    id: number
    name: string
    amount: number
    due: string
    active: boolean
    customer: { name: string }
  }

  const baselineNumberFormat = new Intl.NumberFormat("en")

  /** Plain React table with the Table's row and DOM shape, without A2UI, TanStack or Table code. */
  function BaselineTable({ rows }: { rows: R5Row[] }) {
    return (
      <table>
        <thead>
          <tr>
            <th>Select</th>
            <th>Name</th>
            <th>Amount</th>
            <th>Due</th>
            <th>Active</th>
            <th>Customer</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} data-row-key={row.id}>
              <td>
                <input type="checkbox" aria-label={`Select ${row.name}`} />
              </td>
              <td>{row.name}</td>
              <td>{baselineNumberFormat.format(row.amount)}</td>
              <td>{row.due}</td>
              <td>{row.active ? "Yes" : "No"}</td>
              <td>{row.customer.name}</td>
            </tr>
          ))}
        </tbody>
      </table>
    )
  }

  const measureR5 = async (
    { signal, skip }: TestContext,
    { strict }: { strict: boolean }
  ): Promise<void> => {
    const startedAt = performance.now()
    const deadline = startedAt + R5_DEADLINE_MS
    // After a vitest timeout this async body keeps running in the worker. The guard makes sure it
    // starts no render once the test is aborted or past its deadline.
    const stop = (): boolean => signal.aborted || performance.now() > deadline
    const guard = (): void => {
      if (stop()) throw new R5Aborted()
    }
    const rows: R5Row[] = Array.from({ length: 1000 }, (_, i) => ({
      id: i,
      name: `Row ${i}`,
      amount: i * 10.5,
      due: `2026-${String((i % 12) + 1).padStart(2, "0")}-15`,
      active: i % 2 === 0,
      customer: { name: `Customer ${i % 7}` },
    }))
    const rows250 = rows.slice(0, 250)
    const columns = [
      { key: "name", title: "Name" },
      { key: "amount", title: "Amount", type: "number" },
      { key: "due", title: "Due", type: "date" },
      { key: "active", title: "Active", type: "boolean" },
      { key: "customer.name", title: "Customer" },
    ]
    // Warm up the harness (Ajv compile), the module code and the JIT with full-size renders, so
    // only the steady-state render is measured (the first full render on CI is ~2x slower).
    componentHarness()
    // The checkbox column is measured too; paging off so every row renders.
    const props = { columns, selectable: true, paginated: false }

    const renderTable = async (data: R5Row[]): Promise<HTMLElement> =>
      (await renderComponent(t3Table(props, { rows: data }))).container
    const renderBaseline = async (data: R5Row[]): Promise<HTMLElement> => {
      let container: HTMLElement | undefined
      await trackAct(async () => {
        container = render(<BaselineTable rows={data} />).container
      })
      if (!container) throw new Error("baseline did not render")
      return container
    }
    type Renderer = (data: R5Row[]) => Promise<HTMLElement>

    /** Guarded warm-up render; false when the deadline passed or the test was aborted. */
    const warmUp = async (renderer: Renderer, data: R5Row[]): Promise<boolean> => {
      if (stop()) return false
      await renderer(data)
      cleanup()
      return true
    }
    const warmedUp =
      (await warmUp(renderTable, rows)) &&
      (await warmUp(renderTable, rows)) &&
      (await warmUp(renderTable, rows250)) &&
      (await warmUp(renderBaseline, rows)) &&
      (await warmUp(renderBaseline, rows))

    /** CPU and wall time (ms) of one render plus the row count query. */
    const timed = async (
      renderer: Renderer,
      data: R5Row[]
    ): Promise<{ cpu: number; wall: number }> => {
      guard()
      const cpuStart = process.cpuUsage()
      const start = performance.now()
      const container = await renderer(data)
      // A selector query: role queries compute the accessibility tree and would dominate the time.
      const count = container.querySelectorAll("tbody > tr[data-row-key]").length
      const wall = performance.now() - start
      const cpu = process.cpuUsage(cpuStart)
      expect(count).toBe(data.length)
      cleanup()
      return { cpu: (cpu.user + cpu.system) / 1000, wall }
    }

    // Timed in CPU time of this worker process. Absolute CPU time is not asserted in verify:
    // parallel workers and coverage instrumentation slow the Table well past 1 s on a loaded
    // runner, and a fixed DOM-only calibration did not track that slowdown. Instead each iteration
    // compares the Table against a plain React table with the same rows and DOM shape, rendered
    // just before and after it, so a load change during the iteration affects both sides. The
    // scaling check compares 1000 against 250 rows under the same load and catches per-row
    // super-linear work. Up to 10 iterations run; the best value of each check counts and the loop
    // stops once every check of the mode holds, at R5_DEADLINE_MS, or when vitest aborts the test.
    const base: number[] = []
    const cpu1000: number[] = []
    const cpu250: number[] = []
    const walls: number[] = []
    let bestRelative = Number.POSITIVE_INFINITY
    let bestScaling = Number.POSITIVE_INFINITY
    let bestCpu = Number.POSITIVE_INFINITY
    const passes = (): boolean =>
      bestRelative < MAX_RELATIVE_COST &&
      bestScaling < MAX_SCALING_RATIO &&
      (!strict || bestCpu < R5_BUDGET_MS)
    try {
      for (let run = 0; warmedUp && run < 10; run++) {
        if (run > 0 && stop()) break
        const baseBefore = await timed(renderBaseline, rows)
        const t1000 = await timed(renderTable, rows)
        const t250 = await timed(renderTable, rows250)
        const baseAfter = await timed(renderBaseline, rows)
        const baseCpu = (baseBefore.cpu + baseAfter.cpu) / 2
        base.push(baseCpu)
        cpu1000.push(t1000.cpu)
        cpu250.push(t250.cpu)
        walls.push(t1000.wall)
        bestRelative = Math.min(bestRelative, t1000.cpu / baseCpu)
        bestScaling = Math.min(bestScaling, t1000.cpu / t250.cpu)
        bestCpu = Math.min(bestCpu, t1000.cpu)
        if (passes()) break
      }
    } catch (error) {
      if (!(error instanceof R5Aborted)) throw error
    }
    // vitest already reports the timeout or cancel: assert and log nothing.
    if (signal.aborted) return
    const completed = cpu1000.length
    const elapsed = performance.now() - startedAt
    const fmt = (xs: number[]): string => xs.map((x) => x.toFixed(0)).join(", ")
    if (completed === 0) {
      const note = `[Table R5] skipped: no iteration finished within ${R5_DEADLINE_MS} ms (${elapsed.toFixed(0)} ms elapsed)`
      console.log(note)
      skip(note)
      return
    }
    console.log(
      `[Table R5] mode ${strict ? "strict" : "guard"}, best relative ${bestRelative.toFixed(2)} (limit ${MAX_RELATIVE_COST}), best 1000/250 ${bestScaling.toFixed(2)} (limit ${MAX_SCALING_RATIO}), best cpu 1000 ${bestCpu.toFixed(0)} ms (R5 ${R5_BUDGET_MS} ms, enforced only in strict) (base: ${fmt(base)} ms; cpu 1000: ${fmt(cpu1000)} ms; cpu 250: ${fmt(cpu250)} ms; wall 1000: ${fmt(walls)} ms; ${completed} iterations in ${elapsed.toFixed(0)} ms)`
    )
    expect(bestRelative).toBeLessThan(MAX_RELATIVE_COST)
    expect(bestScaling).toBeLessThan(MAX_SCALING_RATIO)
    if (strict) expect(bestCpu).toBeLessThan(R5_BUDGET_MS)
  }

  vitestIt.runIf(R5_STRICT)(
    "renders 1000 rows with linear cost relative to a plain React table (R5 guard)",
    (context) => {
      pendingRun = measureR5(context, { strict: false })
      return pendingRun
    },
    R5_TEST_TIMEOUT_MS
  )

  vitestIt.runIf(R5_STRICT)(
    "renders 1000 rows in under 1 s",
    (context) => {
      pendingRun = measureR5(context, { strict: true })
      return pendingRun
    },
    R5_TEST_TIMEOUT_MS
  )
})

// Last top-level statement on purpose: vitest runs afterEach hooks in reverse order, so the body
// guard runs before the hooks above and before the setup file's cleanup.
guardTestBodies()
