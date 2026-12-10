/// <reference types="node" />
// Test-only module: helpers shared by the Table test files (Table.test.tsx and Table.*.test.tsx).
// Never imported by production code.
import { readFileSync } from "node:fs"
import { fireEvent, screen, within } from "@testing-library/react"
import { trackAct } from "@tswebui/renderer/react/testing"
import { onTestFinished, vi } from "vitest"
import { examplePath } from "../../testing/examplePath"
import { renderComponent } from "../../testing/renderComponent"
import { assertLive } from "../../testing/testGuard"
import { FILTER_DEBOUNCE_MS } from "./filter-controls"

export { guardTestBodies, it } from "../../testing/testGuard"

export type Message = Record<string, unknown>

// JSON files are outside the tsconfig file list, so the examples are read with fs.
export const loadExample = (name: string): Message[] =>
  JSON.parse(readFileSync(examplePath("Table", name), "utf8")) as Message[]

export const minimal = loadExample("minimal")
export const full = loadExample("full")

export const CATALOG_ID =
  "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
export const SURFACE = "table"

export const dataModel = (path: string, value: unknown) => ({
  version: "1.0",
  updateDataModel: { surfaceId: SURFACE, path, value },
})

/**
 * A Table root with `props`, and `data` as the whole data model. The T1/T2 tests count body cells
 * by column index and expect every row, so this helper turns the T3 checkbox column and paging
 * off unless `props` says otherwise; the T3 tests use `t3Table`.
 */
export function table(props: Record<string, unknown>, data?: Record<string, unknown>): unknown[] {
  return t3Table({ selectable: false, paginated: false, ...props }, data)
}

/** A Table root with `props` as given (T3 defaults: selectable and paginated). */
export function t3Table(props: Record<string, unknown>, data?: Record<string, unknown>): unknown[] {
  const messages: unknown[] = [
    { version: "1.0", createSurface: { surfaceId: SURFACE, catalogId: CATALOG_ID } },
    {
      version: "1.0",
      updateComponents: {
        surfaceId: SURFACE,
        components: [{ id: "root", component: "Table", rows: { "@path": "/rows" }, ...props }],
      },
    },
  ]
  if (data !== undefined) messages.push(dataModel("/", data))
  return messages
}

/** Text with no-break and narrow no-break spaces normalised to plain spaces. */
export const norm = (text: string | null | undefined): string => (text ?? "").replace(/[  ]/g, " ")

export const bodyRows = (): HTMLElement[] => {
  const groups = screen.getAllByRole("rowgroup")
  const body = groups[groups.length - 1]
  if (body === undefined) throw new Error("no tbody")
  return within(body).getAllByRole("row")
}

/** Text of each body cell of the column at `index`. */
export const columnTexts = (index: number): string[] =>
  bodyRows().map((row) => norm(within(row).getAllByRole("cell")[index]?.textContent))

// ---- T2: sorting, filter row, global search, predefined filters, default sorting ----

/** Header labels of the first header row (the filter row holds no column headers). */
export const headerTexts = (): string[] =>
  screen.getAllByRole("columnheader").map((h) => norm(h.textContent))

export const header = (name: string): HTMLElement => screen.getByRole("columnheader", { name })
export const sortButton = (name: string): HTMLElement => screen.getByRole("button", { name })
export const filterInput = (name: string): HTMLElement => screen.getByRole("textbox", { name })

/** Fakes the timeouts only; the clock follows real time so Testing Library keeps working. */
export function useFakeClock(): void {
  vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["setTimeout", "clearTimeout"] })
  onTestFinished(() => {
    vi.useRealTimers()
  })
}

export async function advance(ms: number): Promise<void> {
  assertLive()
  await trackAct(async () => {
    vi.advanceTimersByTime(ms)
  })
}

/** Types `value` into a debounced filter and lets the debounce run out. */
export async function filterBy(name: string, value: string): Promise<void> {
  assertLive()
  fireEvent.change(filterInput(name), { target: { value } })
  await advance(FILTER_DEBOUNCE_MS)
}

// ---- T3: pagination, selection, selection view mode ----

export const t3Columns = [{ key: "name", title: "Name" }]
export const t3Rows = (count: number) =>
  Array.from({ length: count }, (_, i) => ({ id: i + 1, name: `Row ${i + 1}` }))

/** Names of the body rows (column 1: column 0 holds the checkboxes). */
export const pageNames = (): string[] =>
  screen.queryAllByRole("checkbox", { name: /^(Vybrat řádek|Select row)$/ }).length === 0
    ? columnTexts(0)
    : columnTexts(1)

export const rowByKey = (key: string | number): HTMLElement => {
  const row = document.querySelector(`tbody tr[data-row-key="${key}"]`)
  if (!(row instanceof HTMLElement)) throw new Error(`no row ${key}`)
  return row
}
export const rowCheckbox = (key: string | number): HTMLInputElement =>
  within(rowByKey(key)).getByRole("checkbox") as HTMLInputElement
export const selectAll = (name = "Vybrat vše"): HTMLInputElement =>
  screen.getByRole("checkbox", { name }) as HTMLInputElement
export const pageButton = (name: string): HTMLElement => screen.getByRole("button", { name })
export const viewToggle = (name = "Přepnout zobrazení výběru"): HTMLElement =>
  screen.getByRole("button", { name })
export const rangeNames = (from: number, to: number): string[] =>
  Array.from({ length: to - from + 1 }, (_, i) => `Row ${from + i}`)

/** Rows with a non-object at index 0, so the item scope must use the original index. */
export const t4Rows = [
  "not a row",
  { id: 1, name: "Bravo", code: "B", customer: { name: "Acme" } },
  { id: 2, name: "Alpha", code: "A", customer: { name: "Globex" } },
  { id: 3, name: "Charlie", code: "C", customer: { name: "" } },
  { id: 4, name: "Delta", code: "D", customer: { name: "Acme" } },
]
export const t4Columns = [
  { key: "name", title: "Name" },
  { key: "code", title: "Code", clickable: true },
  { key: "customer.name", title: "Customer", clickable: true },
]
export const byName = [{ key: "name", dir: "asc" }]
export const quietWarn = () => vi.spyOn(console, "warn").mockImplementation(() => undefined)
export const dispatchedActions = (view: { dispatched: readonly { action: unknown }[] }) =>
  view.dispatched.map(
    (d) => d.action as { name: string; sourceComponentId: string; context: unknown }
  )
/** The `n`-th link cell of a row. */
export const cellLink = (key: string | number, n = 0): HTMLElement => {
  const link = rowByKey(key).querySelectorAll('[data-slot="table-cell-link"]')[n]
  if (!(link instanceof HTMLElement)) throw new Error(`no cell link in row ${key}`)
  return link
}

// ---- T5: column selector, resizing and reordering ----

/** Header texts, also while an open menu hides the page from assistive technology. */
export const shownHeaders = (): string[] =>
  screen.getAllByRole("columnheader", { hidden: true }).map((h) => norm(h.textContent))
/** Body cell texts of the column at `index`, also while a menu is open. */
export const shownColumn = (index: number): string[] =>
  [...document.querySelectorAll('[data-slot="table-row"]')].map((row) =>
    norm(row.querySelectorAll("td")[index]?.textContent)
  )
export const selectorTrigger = (name = "Sloupce"): HTMLElement =>
  screen.getByRole("button", { name })
export const columnMenu = (): HTMLElement => screen.getByRole("dialog")
export const columnOption = (name: string): HTMLElement =>
  within(columnMenu()).getByRole("checkbox", { name })
export const optionTexts = (): string[] =>
  within(columnMenu())
    .getAllByRole("checkbox")
    .map((item) => norm(item.textContent))
export const columnSearch = (name = "Hledat sloupce..."): HTMLElement =>
  within(columnMenu()).getByRole("textbox", { name })
export const moveButtons = (name: string): { left: HTMLElement; right: HTMLElement } => {
  const th = header(name)
  const left = th.querySelector<HTMLElement>('[data-slot="table-move-left"]')
  const right = th.querySelector<HTMLElement>('[data-slot="table-move-right"]')
  if (left === null || right === null) throw new Error(`no move buttons in ${name}`)
  return { left, right }
}
export const resizeHandle = (name: string): HTMLElement => {
  const handle = header(name).querySelector<HTMLElement>('[data-slot="table-resize-handle"]')
  if (handle === null) throw new Error(`no resize handle in ${name}`)
  return handle
}

/** Fakes the timeouts with no real-time drift, for exact timer boundaries. */
export function strictClock(): void {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
  onTestFinished(() => {
    vi.useRealTimers()
  })
}

/**
 * renderComponent for the Table tests. A body that wakes up after its test timed out throws here
 * instead of mounting a second tree next to the next test's tree.
 */
export const renderTable = (...args: Parameters<typeof renderComponent>) => {
  assertLive()
  return renderComponent(...args)
}
