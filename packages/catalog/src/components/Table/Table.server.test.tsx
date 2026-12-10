import { fireEvent, screen } from "@testing-library/react"
import { expectNoRenderErrors, trackAct } from "@tswebui/renderer/react/testing"
import { QUERY_FILTER_DELAY_MS } from "@tswebui/schemas/components/Table/server-query"
import { afterEach, describe, expect, vi } from "vitest"
import { axeSerial } from "../../testing/axe"
import {
  advance,
  columnTexts,
  dataModel,
  dispatchedActions,
  filterInput,
  guardTestBodies,
  header,
  it,
  pageButton,
  pageNames,
  quietWarn,
  rangeNames,
  renderTable,
  rowCheckbox,
  SURFACE,
  selectAll,
  sortButton,
  strictClock,
  t3Table,
  useFakeClock,
  viewToggle,
} from "./test-support"

// Table (C36) T8 tests: server mode (D5, architecture.md §8.2). The §10.2 mapping is in Table.test.tsx.

afterEach(() => {
  vi.restoreAllMocks()
})

// T8: server mode (D5, architecture.md §8.2).
const srvColumns = [
  { key: "name", title: "Name" },
  { key: "amount", title: "Amount", type: "number" },
  { key: "active", title: "Active", type: "boolean" },
  {
    key: "status",
    title: "Status",
    filterWidget: "combobox",
    filterOptions: ["open", "Closed", "new", "open"],
  },
]
/** One server page: ids from `from`, amounts descending, every status "zzz" (not an option). */
const srvRows = (from: number, count: number) =>
  Array.from({ length: count }, (_, i) => ({
    id: from + i,
    name: `Row ${from + i}`,
    amount: count - i,
    active: i % 2 === 0,
    status: "zzz",
  }))
const q0 = { page: 1, pageSize: 10, sort: [], filters: {}, search: "" }
const loadAction = { event: { name: "load", context: { q: { "@path": "/query" } } } }

/** A server-mode Table with `query`, `rowCount` and `queryAction` bound (T3 defaults on). */
function serverTable(props: Record<string, unknown>, data?: Record<string, unknown>): unknown[] {
  return t3Table(
    {
      mode: "server",
      columns: srvColumns,
      query: { "@path": "/query" },
      rowCount: { "@path": "/rowCount" },
      queryAction: loadAction,
      ...props,
    },
    data
  )
}

const loads = (view: { dispatched: readonly { action: unknown }[] }) =>
  dispatchedActions(view).filter((a) => a.name === "load")

const flush = (): Promise<void> =>
  trackAct(async () => {
    await Promise.resolve()
  })

const searchBox = (): HTMLElement => screen.getByRole("textbox", { name: "Search..." })
const loadingOverlay = (): Element | null => document.querySelector('[data-slot="table-loading"]')
const rootBusy = (): string | null =>
  document.querySelector('[data-slot="table-root"]')?.getAttribute("aria-busy") ?? null

describe("Table server mode (T8)", () => {
  it("writes query at once and fires queryAction after 0, 300 and 500 ms", async () => {
    const view = await renderTable(
      serverTable({}, { rows: srvRows(1, 10), rowCount: 95, query: q0 }),
      { locale: "en" }
    )
    expect(loads(view)).toHaveLength(0)
    strictClock()

    // Sort: written and dispatched at once, with the exact payload.
    fireEvent.click(sortButton("Name"))
    await flush()
    const sorted = { ...q0, sort: [{ key: "name", dir: "asc" }] }
    expect(view.data("/query")).toEqual(sorted)
    expect(loads(view)).toHaveLength(1)
    expect(view.dispatched[0]?.action).toMatchObject({
      name: "load",
      surfaceId: SURFACE,
      sourceComponentId: "root",
      context: { q: sorted, query: sorted },
    })
    expect(Object.keys(view.dispatched[0]?.action.context ?? {}).sort()).toEqual(["q", "query"])

    // Page: at once.
    fireEvent.click(pageButton("Next"))
    await flush()
    const paged = { ...sorted, page: 2 }
    expect(view.data("/query")).toEqual(paged)
    expect(loads(view)).toHaveLength(2)
    expect(loads(view)[1]?.context).toEqual({ q: paged, query: paged })

    // Column filter: written at once (page reset), dispatched after 500 ms; two keystrokes fire once.
    fireEvent.change(filterInput("Name"), { target: { value: "R" } })
    await flush()
    expect(view.data("/query")).toEqual({ ...sorted, filters: { name: "R" } })
    await advance(200)
    fireEvent.change(filterInput("Name"), { target: { value: "Ro" } })
    await flush()
    const filtered = { ...sorted, filters: { name: "Ro" } }
    expect(view.data("/query")).toEqual(filtered)
    await advance(499)
    expect(loads(view)).toHaveLength(2)
    await advance(1)
    expect(loads(view)).toHaveLength(3)
    expect(loads(view)[2]?.context).toEqual({ q: filtered, query: filtered })
    await advance(1000)
    expect(loads(view)).toHaveLength(3)

    // Search: after 300 ms.
    fireEvent.change(searchBox(), { target: { value: "x" } })
    await flush()
    const searched = { ...filtered, search: "x" }
    expect(view.data("/query")).toEqual(searched)
    await advance(299)
    expect(loads(view)).toHaveLength(3)
    await advance(1)
    expect(loads(view)).toHaveLength(4)
    expect(loads(view)[3]?.context).toEqual({ q: searched, query: searched })

    // A page click during a pending search fires now with the search, and nothing fires later.
    fireEvent.change(searchBox(), { target: { value: "xy" } })
    await flush()
    fireEvent.click(pageButton("Next"))
    await flush()
    expect(loads(view)).toHaveLength(5)
    expect(loads(view)[4]?.context).toMatchObject({ query: { search: "xy", page: 2 } })
    await advance(1000)
    expect(loads(view)).toHaveLength(5)
    expectNoRenderErrors(view)
  })

  it("resets the page to 1 on a filter or search change only", async () => {
    const start = { ...q0, page: 3 }
    const view = await renderTable(
      serverTable({}, { rows: srvRows(21, 10), rowCount: 95, query: start }),
      { locale: "en" }
    )
    await view.user.click(screen.getByRole("combobox", { name: "Active" }))
    await view.user.click(screen.getByRole("option", { name: "Yes" }))
    expect(view.data("/query")).toEqual({ ...start, page: 1, filters: { active: "true" } })

    await view.push([dataModel("/query", start)])
    await view.user.type(searchBox(), "a")
    expect(view.data("/query")).toEqual({ ...start, page: 1, search: "a" })

    await view.push([dataModel("/query", start)])
    await view.user.click(sortButton("Amount"))
    expect(view.data("/query")).toEqual({ ...start, sort: [{ key: "amount", dir: "asc" }] })

    // Page size 5 keeps the top row (21) on the shown page: page 5.
    await view.user.click(screen.getByRole("combobox", { name: "Rows per page" }))
    await view.user.click(screen.getByRole("option", { name: "5" }))
    expect(view.data("/query")).toMatchObject({ page: 5, pageSize: 5 })
  })

  it("counts the pages from rowCount", async () => {
    const view = await renderTable(
      serverTable({}, { rows: srvRows(1, 10), rowCount: 95, query: q0 }),
      { locale: "en" }
    )
    expect(screen.getByText("Page 1 of 10")).toBeInTheDocument()
    expect(screen.getByText("0 of 95 rows selected.")).toBeInTheDocument()
    expect(pageButton("Previous")).toBeDisabled()
    await view.user.click(pageButton("Last"))
    expect(view.data("/query")).toMatchObject({ page: 10 })
    expect(screen.getByText("Page 10 of 10")).toBeInTheDocument()
    expect(pageButton("Next")).toBeDisabled()
    await view.push([dataModel("/rowCount", 120)])
    expect(screen.getByText("Page 10 of 12")).toBeInTheDocument()
    // No rows, no pagination bar; it comes back with rows.
    await view.push([dataModel("/rowCount", 0), dataModel("/query", q0), dataModel("/rows", [])])
    expect(document.querySelector('[data-slot="table-pagination"]')).toBeNull()
    expect(screen.queryByText("0 of 0 rows selected.")).toBeNull()
    await view.push([dataModel("/rowCount", 5), dataModel("/rows", srvRows(1, 5))])
    expect(screen.getByText("Page 1 of 1")).toBeInTheDocument()
  })

  it("keeps the old rows without its own overlay while queryAction is pending", async () => {
    let release: () => void = () => undefined
    const handler = (message: unknown) => {
      if (typeof message === "object" && message !== null && "action" in message) {
        return new Promise<readonly unknown[]>((resolve) => {
          release = () => resolve([])
        })
      }
      return []
    }
    const view = await renderTable(
      serverTable({}, { rows: srvRows(1, 10), rowCount: 95, query: q0 }),
      { locale: "en", handler }
    )
    expect(loadingOverlay()).toBeNull()
    await view.user.click(pageButton("Next"))
    expect(loadingOverlay()).toBeNull()
    expect(rootBusy()).toBeNull()
    expect(pageNames()).toEqual(rangeNames(1, 10))
    await trackAct(async () => {
      release()
    })
    await flush()
    expect(loadingOverlay()).toBeNull()
    expect(rootBusy()).toBeNull()
    view.unmount()
    await renderTable(
      serverTable({ loading: true }, { rows: srvRows(1, 3), rowCount: 3, query: q0 })
    )
    expect(loadingOverlay()).not.toBeNull()
  })

  it("keeps the selection across pages; select all acts on the current page", async () => {
    const view = await renderTable(
      serverTable(
        { selection: { "@path": "/selection" } },
        { rows: srvRows(1, 10), rowCount: 25, query: q0, selection: [] }
      ),
      { locale: "en" }
    )
    expect(screen.queryByRole("button", { name: "Toggle selection view" })).toBeNull()
    await view.user.click(rowCheckbox(2))
    expect(view.data("/selection")).toEqual([2])
    await view.user.click(pageButton("Next"))
    await view.push([dataModel("/rows", srvRows(11, 10))])
    expect(pageNames()).toEqual(rangeNames(11, 20))
    await view.user.click(rowCheckbox(12))
    expect(view.data("/selection")).toEqual([2, 12])
    expect(screen.getByText("2 of 25 rows selected.")).toBeInTheDocument()
    expect(selectAll("Select all").indeterminate).toBe(true)
    await view.user.click(selectAll("Select all"))
    const page2 = Array.from({ length: 10 }, (_, i) => 11 + i)
    expect([...(view.data("/selection") as number[])].sort((a, b) => a - b)).toEqual([2, ...page2])
    await view.user.click(selectAll("Select all"))
    expect(view.data("/selection")).toEqual([2])
    // The selection view counts every selected key, so a page without a selected row has it too.
    expect(screen.getByRole("button", { name: "Toggle selection view" })).toBeInTheDocument()
  })

  it("never sorts, filters or searches locally", async () => {
    const rows = [
      { id: 1, name: "Carl", amount: 1, active: false, status: "zzz" },
      { id: 2, name: "alice", amount: 3, active: true, status: "zzz" },
      { id: 3, name: "Bob", amount: 2, active: false, status: "zzz" },
    ]
    const view = await renderTable(
      serverTable({ selectable: false }, { rows, rowCount: 3, query: q0 }),
      { locale: "en" }
    )
    const names = () => columnTexts(0)
    expect(names()).toEqual(["Carl", "alice", "Bob"])
    strictClock()
    fireEvent.click(sortButton("Name"))
    await flush()
    expect(header("Name")).toHaveAttribute("aria-sort", "ascending")
    expect(names()).toEqual(["Carl", "alice", "Bob"])
    fireEvent.change(filterInput("Name"), { target: { value: "alice" } })
    await advance(1000)
    expect(names()).toEqual(["Carl", "alice", "Bob"])
    fireEvent.change(searchBox(), { target: { value: "nobody" } })
    await advance(1000)
    expect(names()).toEqual(["Carl", "alice", "Bob"])
    expect(view.data("/query")).toEqual({
      ...q0,
      sort: [{ key: "name", dir: "asc" }],
      filters: { name: "alice" },
      search: "nobody",
    })
  })

  it("clamps the page to the last one when rowCount shrinks", async () => {
    const view = await renderTable(
      serverTable({}, { rows: srvRows(41, 10), rowCount: 95, query: { ...q0, page: 5 } }),
      { locale: "en" }
    )
    expect(loads(view)).toHaveLength(0)
    await view.push([dataModel("/rowCount", 12)])
    await flush()
    expect(view.data("/query")).toEqual({ ...q0, page: 2 })
    expect(loads(view)).toHaveLength(1)
    expect(loads(view)[0]?.context).toMatchObject({ query: { page: 2 } })
    expect(screen.getByText("Page 2 of 2")).toBeInTheDocument()
    // rowCount 0: no clamp (nothing known).
    await view.push([dataModel("/query", { ...q0, page: 4 }), dataModel("/rowCount", 0)])
    await flush()
    expect(view.data("/query")).toEqual({ ...q0, page: 4 })
    expect(loads(view)).toHaveLength(1)
  })

  it("rowCountCapped: shows the count with '+', keeps Next past the counted pages, no Last, no clamp", async () => {
    const view = await renderTable(
      serverTable(
        { selectable: false, rowCountCapped: { "@path": "/capped" } },
        { rows: srvRows(1, 10), rowCount: 10000, capped: true, query: { ...q0, page: 1000 } }
      ),
      { locale: "en" }
    )
    expect(screen.getByText("Page 1000 of 1000+")).toBeInTheDocument()
    expect(screen.getByText("10,000+ rows")).toBeInTheDocument()
    expect(pageButton("Next")).toBeEnabled()
    expect(pageButton("Last")).toBeDisabled()
    await view.user.click(pageButton("Next"))
    expect(view.data("/query")).toMatchObject({ page: 1001 })
    expect(screen.getByText("Page 1001 of 1001+")).toBeInTheDocument()
    await view.push([dataModel("/rowCount", 12)])
    await flush()
    // A lower bound never clamps the page.
    expect(view.data("/query")).toMatchObject({ page: 1001 })
    await view.push([dataModel("/capped", false), dataModel("/query", { ...q0, page: 2 })])
    expect(screen.getByText("Page 2 of 2")).toBeInTheDocument()
    expect(screen.queryByText(/rows$/)).toBeNull()
    expect(pageButton("Next")).toBeDisabled()
  })

  it("rowCountCapped in cs formats the count with the locale", async () => {
    await renderTable(
      serverTable(
        { selectable: false, rowCountCapped: true },
        { rows: srvRows(1, 10), rowCount: 10000, query: q0 }
      )
    )
    expect(screen.getByText("Stránka 1 z 1000+")).toBeInTheDocument()
    expect(screen.getByText(/^10\s000\+ řádků$/)).toBeInTheDocument()
  })

  it("writes the default query on mount and fires queryAction once", async () => {
    const view = await renderTable(
      serverTable(
        {
          pageSize: 20,
          defaultSorting: [
            { key: "amount", dir: "desc" },
            { key: "nope", dir: "asc" },
          ],
          predefinedFilters: { status: "open", nope: "x" },
        },
        { rows: [], rowCount: 0 }
      ),
      { locale: "en" }
    )
    await flush()
    const expected = {
      page: 1,
      pageSize: 20,
      sort: [{ key: "amount", dir: "desc" }],
      filters: { status: "open" },
      search: "",
    }
    expect(view.data("/query")).toEqual(expected)
    expect(loads(view)).toHaveLength(1)
    expect(loads(view)[0]?.context).toEqual({ q: expected, query: expected })
    expect(screen.getByRole("combobox", { name: "Status" })).toHaveTextContent("open")
    await view.push([dataModel("/rows", srvRows(1, 20)), dataModel("/rowCount", 40)])
    await flush()
    expect(loads(view)).toHaveLength(1)
    view.unmount()
    // A non-empty query on mount fires nothing.
    const other = await renderTable(serverTable({}, { rows: [], rowCount: 0, query: q0 }))
    await flush()
    expect(loads(other)).toHaveLength(0)
    expect(other.data("/query")).toEqual(q0)
  })

  it("offers filterOptions in the combobox and fires after 500 ms", async () => {
    const view = await renderTable(
      serverTable({}, { rows: srvRows(1, 3), rowCount: 3, query: q0 }),
      { locale: "en" }
    )
    await view.user.click(screen.getByRole("combobox", { name: "Status" }))
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Closed",
      "new",
      "open",
    ])
    useFakeClock()
    await view.user.click(screen.getByRole("option", { name: "new" }))
    expect(view.data("/query")).toEqual({ ...q0, filters: { status: "new" } })
    expect(loads(view)).toHaveLength(0)
    await advance(QUERY_FILTER_DELAY_MS)
    expect(loads(view)).toHaveLength(1)
  })

  it("lets an external query win and cancels a pending dispatch", async () => {
    const view = await renderTable(
      serverTable({}, { rows: srvRows(1, 10), rowCount: 95, query: q0 }),
      { locale: "en" }
    )
    useFakeClock()
    fireEvent.change(filterInput("Name"), { target: { value: "abc" } })
    await flush()
    expect(view.data("/query")).toMatchObject({ filters: { name: "abc" } })
    const agent = {
      page: 3,
      pageSize: 10,
      sort: [{ key: "amount", dir: "desc" }],
      filters: { name: "zz" },
      search: "s",
    }
    await view.push([dataModel("/query", agent)])
    await advance(QUERY_FILTER_DELAY_MS * 2)
    expect(loads(view)).toHaveLength(0)
    expect(header("Amount")).toHaveAttribute("aria-sort", "descending")
    expect(filterInput("Name")).toHaveValue("zz")
    expect(searchBox()).toHaveValue("s")
    expect(screen.getByText("Page 3 of 10")).toBeInTheDocument()
  })

  it("cycles a header asc → desc → none and starts another column at asc", async () => {
    const view = await renderTable(
      serverTable({}, { rows: srvRows(1, 10), rowCount: 95, query: q0 }),
      { locale: "en" }
    )
    strictClock()
    const asc = [{ key: "name", dir: "asc" }]
    const desc = [{ key: "name", dir: "desc" }]
    const steps = [
      [asc, "ascending"],
      [desc, "descending"],
      [[], null],
    ] as const
    for (const [i, [sort, ariaSort]] of steps.entries()) {
      fireEvent.click(sortButton("Name"))
      await flush()
      expect(view.data("/query")).toEqual({ ...q0, sort })
      expect(loads(view)).toHaveLength(i + 1)
      expect(loads(view)[i]?.context).toEqual({ q: { ...q0, sort }, query: { ...q0, sort } })
      if (ariaSort === null) expect(header("Name")).not.toHaveAttribute("aria-sort")
      else expect(header("Name")).toHaveAttribute("aria-sort", ariaSort)
    }
    expect(loads(view).map((l) => (l.context as { query: { sort: unknown } }).query.sort)).toEqual([
      asc,
      desc,
      [],
    ])

    // Name asc, then Amount: one entry, Amount asc.
    fireEvent.click(sortButton("Name"))
    await flush()
    fireEvent.click(sortButton("Amount"))
    await flush()
    expect(view.data("/query")).toEqual({ ...q0, sort: [{ key: "amount", dir: "asc" }] })
    expect(loads(view)).toHaveLength(5)
    expect(header("Name")).not.toHaveAttribute("aria-sort")
    expect(header("Amount")).toHaveAttribute("aria-sort", "ascending")
    await advance(1000)
    expect(loads(view)).toHaveLength(5)
    expectNoRenderErrors(view)
  })

  it("fixed page size: one pageSizeOptions value hides the selector and is the query pageSize", async () => {
    const pagination = (): Element | null =>
      document.querySelector('[data-slot="table-pagination"]')
    // An empty query gets the fixed size, not pageSize.
    const view = await renderTable(
      serverTable({ pageSize: 10, pageSizeOptions: [25] }, { rows: srvRows(1, 25), rowCount: 95 }),
      { locale: "en" }
    )
    await flush()
    expect(view.data("/query")).toMatchObject({ page: 1, pageSize: 25 })
    expect(loads(view)).toHaveLength(1)
    expect(loads(view)[0]?.context).toMatchObject({ query: { pageSize: 25 } })
    expect(screen.queryByText("Rows per page")).toBeNull()
    expect(pagination()?.querySelector('[role="combobox"]')).toBeNull()
    expect(screen.getByText("Page 1 of 4")).toBeInTheDocument()
    view.unmount()

    // An existing query with another size is corrected and loaded once.
    const other = await renderTable(
      serverTable({ pageSizeOptions: [25] }, { rows: srvRows(1, 10), rowCount: 95, query: q0 }),
      { locale: "en" }
    )
    await flush()
    strictClock()
    expect(other.data("/query")).toEqual({ ...q0, pageSize: 25 })
    expect(loads(other)).toHaveLength(1)
    expect(loads(other)[0]?.context).toEqual({
      q: { ...q0, pageSize: 25 },
      query: { ...q0, pageSize: 25 },
    })
    await advance(1000)
    expect(loads(other)).toHaveLength(1)
    // A later page click keeps the fixed size.
    fireEvent.click(pageButton("Next"))
    await flush()
    expect(loads(other)).toHaveLength(2)
    expect(loads(other)[1]?.context).toMatchObject({ query: { page: 2, pageSize: 25 } })
    expect(screen.queryByText("Rows per page")).toBeNull()
    expectNoRenderErrors(other)
  })

  it("keeps the rows-per-page selector with more than one pageSizeOptions value", async () => {
    await renderTable(
      serverTable({ pageSizeOptions: [10, 25] }, { rows: srvRows(1, 10), rowCount: 95, query: q0 }),
      { locale: "en" }
    )
    expect(screen.getByRole("combobox", { name: "Rows per page" })).toBeInTheDocument()
  })

  it("searchPlaceholder names the search box; without it the library text does", async () => {
    const view = await renderTable(
      serverTable(
        { searchPlaceholder: "Search Customers" },
        { rows: srvRows(1, 10), rowCount: 95, query: q0 }
      ),
      { locale: "en" }
    )
    const box = screen.getByRole("textbox", { name: "Search Customers" })
    expect(box).toHaveAttribute("placeholder", "Search Customers")
    view.unmount()
    await renderTable(serverTable({}, { rows: srvRows(1, 10), rowCount: 95, query: q0 }), {
      locale: "en",
    })
    expect(screen.getByRole("textbox", { name: "Search..." })).toHaveAttribute(
      "placeholder",
      "Search..."
    )
  })

  it("showSearch: false shows no search box and sends search empty", async () => {
    const view = await renderTable(
      serverTable({ showSearch: false }, { rows: srvRows(1, 10), rowCount: 95, query: q0 }),
      { locale: "en" }
    )
    strictClock()
    expect(screen.queryByRole("textbox", { name: "Search..." })).toBeNull()
    fireEvent.click(sortButton("Name"))
    await flush()
    fireEvent.click(pageButton("Next"))
    await flush()
    fireEvent.change(filterInput("Name"), { target: { value: "R" } })
    await flush()
    await advance(QUERY_FILTER_DELAY_MS)
    expect(loads(view)).toHaveLength(3)
    for (const load of loads(view)) {
      expect(load.context).toMatchObject({ query: { search: "" } })
    }
    await advance(1000)
    expect(loads(view)).toHaveLength(3)
  })

  it("sorts by Tab and Enter and has no axe violations", async () => {
    const view = await renderTable(
      serverTable({ selectable: false }, { rows: srvRows(1, 3), rowCount: 3, query: q0 }),
      { locale: "en" }
    )
    sortButton("Name").focus()
    await view.user.keyboard("{Enter}")
    expect(loads(view)).toHaveLength(1)
    expect(header("Name")).toHaveAttribute("aria-sort", "ascending")
    await view.user.tab()
    expect(document.activeElement).not.toBe(sortButton("Name"))
    expect(await axeSerial(view.container)).toHaveNoViolations()
  })

  it.each([
    ["cs", "Stránka 2 z 5", "1 z 45 řádků vybráno."],
    ["en", "Page 2 of 5", "1 of 45 rows selected."],
  ] as const)("shows the bar texts in %s", async (locale, pageOf, selected) => {
    await renderTable(
      serverTable(
        { selection: { "@path": "/selection" } },
        { rows: srvRows(11, 10), rowCount: 45, query: { ...q0, page: 2 }, selection: [99] }
      ),
      { locale }
    )
    expect(screen.getByText(pageOf)).toBeInTheDocument()
    expect(screen.getByText(selected)).toBeInTheDocument()
  })

  it("warns once on a misconfiguration and does not throw", async () => {
    const warn = quietWarn()
    const view = await renderTable(
      t3Table({ mode: "server", columns: srvColumns }, { rows: srvRows(1, 3) })
    )
    await flush()
    const texts = warn.mock.calls.map((c) => String(c[0]))
    expect(texts.some((t) => t.includes("without queryAction"))).toBe(true)
    expect(texts.some((t) => t.includes("unbound query"))).toBe(true)
    expect(texts.some((t) => t.includes("without rowCount"))).toBe(true)
    expect(view.dispatched).toEqual([])
    // The unbound query stays local: the table still pages.
    expect(screen.getByText("Stránka 1 z 1")).toBeInTheDocument()
    expectNoRenderErrors(view)
  })

  it("does not dispatch when unmounted with a pending filter", async () => {
    const view = await renderTable(serverTable({}, { rows: srvRows(1, 3), rowCount: 3, query: q0 }))
    strictClock()
    fireEvent.change(filterInput("Name"), { target: { value: "x" } })
    await flush()
    view.unmount()
    await advance(QUERY_FILTER_DELAY_MS * 2)
    expect(loads(view)).toHaveLength(0)
  })
})

// The selection view in server mode sends the view and the selected keys with
// the query; the agent restricts the rows, the client never filters a page.
describe("Table server mode selection view", () => {
  const viewTable = (data: Record<string, unknown>, props: Record<string, unknown> = {}) =>
    serverTable({ selection: { "@path": "/selection" }, ...props }, data)
  const sel = (keys: readonly (string | number)[], view: "selected" | "unselected") => ({
    selectionView: view,
    selectedKeys: [...keys],
  })

  it("cycles all, selected, unselected and back, sending the view and the keys (en)", async () => {
    const view = await renderTable(
      viewTable({
        rows: srvRows(11, 10),
        rowCount: 25,
        query: { ...q0, page: 2 },
        selection: [2, 15],
      }),
      { locale: "en" }
    )
    const toggle = () => viewToggle("Toggle selection view")
    expect(toggle()).toHaveAttribute("title", "Show all rows")
    expect(toggle()).toHaveAttribute("data-mode", "all")

    await view.user.click(toggle())
    await flush()
    const selected = { ...q0, ...sel([2, 15], "selected") }
    expect(view.data("/query")).toEqual(selected)
    expect(loads(view)).toHaveLength(1)
    expect(loads(view)[0]?.context).toEqual({ q: selected, query: selected })
    expect(toggle()).toHaveAttribute("title", "Showing selected only")
    expect(toggle()).toHaveAttribute("data-mode", "selected")

    await view.push([
      dataModel("/rows", [srvRows(2, 1)[0], srvRows(15, 1)[0]]),
      dataModel("/rowCount", 2),
    ])
    expect(pageNames()).toEqual(["Row 2", "Row 15"])
    expect(screen.getByText("Page 1 of 1")).toBeInTheDocument()

    await view.user.click(toggle())
    await flush()
    const unselected = { ...q0, ...sel([2, 15], "unselected") }
    expect(view.data("/query")).toEqual(unselected)
    expect(loads(view)).toHaveLength(2)
    expect(loads(view)[1]?.context).toEqual({ q: unselected, query: unselected })
    expect(toggle()).toHaveAttribute("title", "Showing unselected only")

    await view.user.click(toggle())
    await flush()
    expect(view.data("/query")).toEqual(q0)
    expect(Object.keys(view.data("/query") as object).sort()).toEqual([
      "filters",
      "page",
      "pageSize",
      "search",
      "sort",
    ])
    expect(loads(view)).toHaveLength(3)
    expect(toggle()).toHaveAttribute("title", "Show all rows")
  })

  it("pages the viewed rows by the pushed rowCount and keeps the view (cs)", async () => {
    const keys = rangeNames(1, 12).map((_, i) => i + 1)
    const query = { ...q0, ...sel(keys, "selected") }
    const view = await renderTable(
      viewTable({ rows: srvRows(1, 10), rowCount: 12, query, selection: keys })
    )
    expect(viewToggle()).toHaveAttribute("title", "Zobrazeny pouze vybrané")
    expect(screen.getByText("Stránka 1 z 2")).toBeInTheDocument()
    expect(loads(view)).toHaveLength(0)
    await view.user.click(pageButton("Další"))
    await flush()
    expect(view.data("/query")).toEqual({ ...query, page: 2 })
    expect(loads(view)).toHaveLength(1)
    expect(loads(view)[0]?.context).toMatchObject({ query: { page: 2, selectionView: "selected" } })
  })

  it("re-sends the keys when the selection changes in a view, keeping the page (cs)", async () => {
    const keys = rangeNames(1, 12).map((_, i) => i + 1)
    const view = await renderTable(
      viewTable({
        rows: srvRows(11, 2),
        rowCount: 12,
        query: { ...q0, page: 2, ...sel(keys, "selected") },
        selection: keys,
      })
    )
    await view.user.click(rowCheckbox(12))
    await flush()
    const kept = keys.slice(0, 11)
    expect(view.data("/selection")).toEqual(kept)
    expect(view.data("/query")).toEqual({ ...q0, page: 2, ...sel(kept, "selected") })
    expect(loads(view)).toHaveLength(1)
    expect(loads(view)[0]?.context).toMatchObject({ query: { page: 2, selectedKeys: kept } })
    await view.push([dataModel("/rows", srvRows(11, 1)), dataModel("/rowCount", 11)])
    await view.user.click(rowCheckbox(11))
    await flush()
    const ten = keys.slice(0, 10)
    expect(view.data("/query")).toEqual({ ...q0, page: 2, ...sel(ten, "selected") })
    expect(loads(view)).toHaveLength(2)
    // The agent answers ten rows: page 2 lies past them and is clamped to page 1.
    await view.push([dataModel("/rowCount", 10)])
    await flush()
    expect(view.data("/query")).toEqual({ ...q0, ...sel(ten, "selected") })
    expect(loads(view)).toHaveLength(3)
    expect(screen.getByText("Stránka 1 z 1")).toBeInTheDocument()
  })

  it("adds a checked row to the keys in the unselected view (en)", async () => {
    const view = await renderTable(
      viewTable({
        rows: srvRows(2, 3),
        rowCount: 24,
        query: { ...q0, ...sel([1], "unselected") },
        selection: [1],
      }),
      { locale: "en" }
    )
    await view.user.click(rowCheckbox(3))
    await flush()
    expect(view.data("/query")).toEqual({ ...q0, ...sel([1, 3], "unselected") })
    expect(loads(view)).toHaveLength(1)
  })

  it("goes back to all rows when the agent clears the selection; bulk sends every key", async () => {
    const view = await renderTable(
      viewTable(
        {
          rows: srvRows(2, 1),
          rowCount: 2,
          query: { ...q0, ...sel([2, 15], "selected") },
          selection: [2, 15],
        },
        {
          bulkMenu: [{ id: "archive", label: "Archive" }],
          bulkAction: { event: { name: "bulk" } },
        }
      ),
      { locale: "en" }
    )
    await view.user.click(screen.getByRole("button", { name: "Bulk actions" }))
    await view.user.click(screen.getByRole("menuitem", { name: "Archive" }))
    const bulk = dispatchedActions(view).filter((a) => a.name === "bulk")
    expect(bulk).toHaveLength(1)
    expect(bulk[0]?.context).toMatchObject({ actionId: "archive", rowKeys: [2, 15] })

    await view.push([dataModel("/selection", [])])
    await flush()
    expect(view.data("/query")).toEqual(q0)
    expect(loads(view)).toHaveLength(1)
    expect(loads(view)[0]?.context).toEqual({ q: q0, query: q0 })
    expect(screen.queryByRole("button", { name: "Toggle selection view" })).toBeNull()
  })

  it("goes back to all rows after its own unselect all (cs)", async () => {
    const view = await renderTable(
      viewTable(
        {
          rows: srvRows(2, 1),
          rowCount: 1,
          query: { ...q0, ...sel([2], "selected") },
          selection: [2],
        },
        { bulkMenu: [{ id: "archive", label: "Archive" }], bulkAction: { event: { name: "bulk" } } }
      )
    )
    await view.user.click(screen.getByRole("button", { name: "Zrušit výběr" }))
    await flush()
    expect(view.data("/selection")).toEqual([])
    expect(view.data("/query")).toEqual(q0)
    expect(loads(view)).toHaveLength(1)
    expect(screen.queryByRole("button", { name: "Přepnout zobrazení výběru" })).toBeNull()
  })

  it("shows a server page in a view as sent, never filtering it locally", async () => {
    const view = await renderTable(
      viewTable(
        {
          rows: srvRows(1, 3),
          rowCount: 3,
          query: { ...q0, ...sel([1], "selected") },
          selection: [1],
        },
        {}
      ),
      { locale: "en" }
    )
    expect(pageNames()).toEqual(["Row 1", "Row 2", "Row 3"])
    expect(rowCheckbox(1).checked).toBe(true)
    expect(rowCheckbox(2).checked).toBe(false)
    expect(loads(view)).toHaveLength(0)
  })
})

// Last top-level statement on purpose: vitest runs afterEach hooks in reverse order, so the body
// guard runs before the hooks above and before the setup file's cleanup.
guardTestBodies()
