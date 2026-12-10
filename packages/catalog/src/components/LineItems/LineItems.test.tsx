import { fireEvent, screen, within } from "@testing-library/react"
import { expectNoRenderErrors, type RenderA2UIResult } from "@tswebui/renderer/react/testing"
import { schema } from "@tswebui/schemas/components/LineItems/schema"
import { compileComponentSchema } from "@tswebui/schemas/schema/testing"
import { describe, expect, it, vi } from "vitest"
import { renderComponent } from "../../testing/renderComponent"
import LineItemsDefinition from "./index"

// architecture.md §10.2 mapping (the generic suite covers the examples, schema compile, axe and
// cs/en rendering): (1) schema props; (2) rows from the data model, grid ARIA; (3) add, remove and
// move writes; (4) cell writes incl. decimal and money; (5) changeAction contexts; (6) Form submit
// checks, the server errors map at a cell, dirty/touched; (7) keyboard; (8) readOnly and disabled.

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
const SURFACE = "lineItems"

const dataModel = (path: string, value: unknown) => ({
  version: "1.0",
  updateDataModel: { surfaceId: SURFACE, path, value },
})

function surface(components: readonly Record<string, unknown>[], data?: Record<string, unknown>) {
  const messages: unknown[] = [
    { version: "1.0", createSurface: { surfaceId: SURFACE, catalogId: CATALOG_ID } },
    { version: "1.0", updateComponents: { surfaceId: SURFACE, components } },
  ]
  if (data !== undefined) messages.push(dataModel("/", data))
  return messages
}

const NAME = { key: "name", title: "Name", type: "text" }
const QTY = { key: "qty", title: "Qty", type: "number" }

const ROWS = [
  { name: "A", qty: 1 },
  { name: "B", qty: 2 },
  { name: "C", qty: 3 },
]

/** A LineItems root labelled "Lines", bound to /lines. */
const grid = (
  props: Record<string, unknown> = {},
  lines: unknown = ROWS.map((r) => ({ ...r })),
  extra: Record<string, unknown> = {}
) =>
  surface(
    [
      {
        id: "root",
        component: "LineItems",
        label: "Lines",
        value: { "@path": "/lines" },
        columns: [NAME, QTY],
        ...props,
      },
    ],
    { lines, ...extra }
  )

/** A Form over /form with the grid at /form/lines and a Send button. */
const inForm = (
  gridProps: Record<string, unknown>,
  lines: unknown,
  formProps: Record<string, unknown> = {},
  extra: Record<string, unknown> = {}
) =>
  surface(
    [
      {
        id: "root",
        component: "Form",
        rows: [{ items: [{ child: "lines" }] }],
        footer: [{ child: "send" }],
        dataPath: "/form",
        ...formProps,
      },
      {
        id: "lines",
        component: "LineItems",
        label: "Lines",
        value: { "@path": "/form/lines" },
        columns: [NAME, QTY],
        ...gridProps,
      },
      {
        id: "send",
        component: "Button",
        formRole: "submit",
        child: "sendLabel",
        action: { event: { name: "send" } },
      },
      { id: "sendLabel", component: "Text", text: "Send" },
    ],
    { form: { lines }, ...extra }
  )

/** The cell editor of `column` in 1-based row `n` (en names). */
const cell = (column: string, n: number): HTMLElement =>
  screen.getByRole("textbox", { name: `${column}, row ${n}` })

/** Intl uses NBSP (U+00A0) and NNBSP (U+202F) in cs grouping and currency; compare with spaces. */
const plain = (text: string): string => text.replace(/[  ]/g, " ")

const names = (view: RenderA2UIResult, path = "/lines"): unknown[] =>
  (view.data(path) as { name?: unknown }[]).map((r) => r.name)

const contexts = (view: RenderA2UIResult, name = "linesChanged") =>
  view.dispatched.filter((m) => m.action.name === name).map((m) => m.action.context)

const CHANGE = { changeAction: { event: { name: "linesChanged" } } }

type PropsPart = { required?: string[]; properties?: Record<string, { description?: string }> }

function propsPart(node: unknown): PropsPart {
  const queue: unknown[] = [node]
  while (queue.length > 0) {
    const current = queue.shift()
    if (current === null || typeof current !== "object") continue
    const obj = current as PropsPart & { allOf?: unknown[] }
    if (obj.properties?.columns !== undefined) return obj
    if (Array.isArray(obj.allOf)) queue.push(...obj.allOf)
  }
  throw new Error("LineItems props not found in schema")
}

describe("LineItems schema", () => {
  it("registers under the name LineItems with the C50 props", () => {
    expect(LineItemsDefinition.name).toBe("LineItems")
    const part = propsPart(schema)
    expect(part.required).toEqual(["component", "label", "value", "columns"])
    for (const name of ["minRows", "maxRows", "newRow", "changeAction", "readOnly", "required"]) {
      expect(part.properties?.[name]?.description, name).toBeTruthy()
    }
  })

  it("validates columns, their types and keys", () => {
    const validate = compileComponentSchema(schema)
    const base = { id: "l", component: "LineItems", label: "L", value: { "@path": "/l" } }
    expect(validate({ ...base, columns: [NAME] })).toBe(true)
    expect(
      validate({
        ...base,
        columns: [
          { key: "d", title: "D", type: "date", min: "2026-01-01" },
          { key: "q", title: "Q", type: "number", valueKind: "decimal", scale: 3, min: 0 },
        ],
      })
    ).toBe(true)
    expect(validate({ ...base, columns: [] })).toBe(false)
    expect(validate({ ...base, columns: [{ ...NAME, type: "image" }] })).toBe(false)
    expect(validate({ ...base, columns: [{ ...NAME, key: "a/b" }] })).toBe(false)
    expect(validate({ ...base, columns: [{ ...NAME, extra: 1 }] })).toBe(false)
    expect(validate({ ...base, columns: [NAME], maxRows: 0 })).toBe(false)
  })
})

describe("LineItems rows", () => {
  it("renders rows from the data model as a labelled grid", async () => {
    const view = await renderComponent(grid(), { locale: "en" })
    const table = screen.getByRole("grid", { name: "Lines" })
    expect(within(table).getByRole("columnheader", { name: "Name" })).toBeInTheDocument()
    expect(cell("Name", 2)).toHaveValue("B")
    expect(cell("Qty", 3)).toHaveValue("3")
    expect(within(table).getAllByRole("gridcell").length).toBeGreaterThan(0)
    expectNoRenderErrors(view)
  })

  it("adds a row with the button, copies newRow and focuses its first cell", async () => {
    const view = await renderComponent(grid({ newRow: { qty: 1 }, ...CHANGE }), { locale: "en" })
    await view.user.click(screen.getByRole("button", { name: "Add row" }))
    expect(view.data("/lines")).toEqual([...ROWS, { qty: 1 }])
    expect(cell("Name", 4)).toHaveFocus()
    expect(contexts(view)).toEqual([{ op: "add", rowIndex: 3 }])
    expect(screen.getByRole("status")).toHaveTextContent("Row 4 added")
  })

  it("Enter on the last row adds a row; maxRows disables adding", async () => {
    const view = await renderComponent(grid({ maxRows: 4 }), { locale: "en" })
    await view.user.click(cell("Name", 3))
    await view.user.keyboard("{Enter}")
    expect(view.data("/lines")).toHaveLength(4)
    expect(screen.getByRole("button", { name: "Add row" })).toBeDisabled()
    await view.user.click(cell("Name", 4))
    await view.user.keyboard("{Enter}")
    expect(view.data("/lines")).toHaveLength(4)
  })

  it("removes a row; minRows disables removing", async () => {
    const view = await renderComponent(grid({ minRows: 2, ...CHANGE }), { locale: "en" })
    await view.user.click(screen.getByRole("button", { name: "Remove row 2" }))
    expect(names(view)).toEqual(["A", "C"])
    expect(contexts(view)).toEqual([{ op: "remove", rowIndex: 1 }])
    expect(screen.getByRole("button", { name: "Remove row 1" })).toBeDisabled()
  })

  it("Alt+Arrow on the grip moves the row and keeps focus on it", async () => {
    const view = await renderComponent(grid(CHANGE), { locale: "en" })
    screen.getByRole("button", { name: "Move row 1" }).focus()
    await view.user.keyboard("{Alt>}{ArrowDown}{/Alt}")
    expect(names(view)).toEqual(["B", "A", "C"])
    expect(screen.getByRole("button", { name: "Move row 2" })).toHaveFocus()
    await view.user.keyboard("{Alt>}{ArrowUp}{/Alt}")
    expect(names(view)).toEqual(["A", "B", "C"])
    expect(contexts(view)).toEqual([
      { op: "move", rowIndex: 1, from: 0 },
      { op: "move", rowIndex: 0, from: 1 },
    ])
    expect(screen.getByRole("status")).toHaveTextContent("Row moved to position 1")
  })

  it("Alt+Arrow in a cell moves the row", async () => {
    const view = await renderComponent(grid(), { locale: "en" })
    await view.user.click(cell("Name", 3))
    await view.user.keyboard("{Alt>}{ArrowUp}{/Alt}")
    expect(names(view)).toEqual(["A", "C", "B"])
  })

  it("a drag and drop of the grip reorders the rows", async () => {
    const view = await renderComponent(grid(), { locale: "en" })
    const rows = view.container.querySelectorAll<HTMLElement>('tr[data-slot="line-items-row"]')
    rows.forEach((row, i) => {
      vi.spyOn(row, "getBoundingClientRect").mockReturnValue({
        top: i * 40,
        bottom: i * 40 + 40,
        left: 0,
        right: 100,
        width: 100,
        height: 40,
        x: 0,
        y: i * 40,
        toJSON: () => ({}),
      })
    })
    const grip = screen.getByRole("button", { name: "Move row 1" })
    const body = rows[0]?.parentElement as HTMLElement
    fireEvent.dragStart(grip, { dataTransfer: { setData: () => {}, effectAllowed: "" } })
    fireEvent.dragOver(body, { clientY: 110 })
    fireEvent.drop(body, { clientY: 110 })
    expect(names(view)).toEqual(["B", "C", "A"])
  })
})

describe("LineItems cells", () => {
  it("typing in a text cell writes the cell of the data model", async () => {
    const view = await renderComponent(grid(), { locale: "en" })
    await view.user.clear(cell("Name", 1))
    expect(view.data("/lines/0/name")).toBeNull()
    await view.user.keyboard("Apple")
    expect(view.data("/lines/0/name")).toBe("Apple")
    expect(view.data("/lines/1")).toEqual({ name: "B", qty: 2 })
  })

  it("cs decimal cell: 1,5 writes 1.500 at scale 3 and blur shows it formatted", async () => {
    const decimal = { key: "qty", title: "Qty", type: "number", valueKind: "decimal", scale: 3 }
    const view = await renderComponent(
      grid({ columns: [NAME, decimal] }, [{ name: "A", qty: null }])
    )
    const input = screen.getByRole("textbox", { name: "Qty, řádek 1" })
    await view.user.click(input)
    await view.user.keyboard("1234,5")
    expect(view.data("/lines/0/qty")).toBe("1234.500")
    await view.user.tab()
    expect(plain((input as HTMLInputElement).value)).toBe("1 234,500")
  })

  it("en decimal cell: the expression 0.1+0.2 with Enter writes exactly 0.300", async () => {
    const decimal = { key: "qty", title: "Qty", type: "number", valueKind: "decimal", scale: 3 }
    const view = await renderComponent(grid({ columns: [NAME, decimal] }, [{ name: "A" }, {}]), {
      locale: "en",
    })
    await view.user.click(cell("Qty", 1))
    await view.user.keyboard("0.1+0.2{Enter}")
    expect(view.data("/lines/0/qty")).toBe("0.300")
  })

  it("cs money cell writes {amount, currency} and blur shows 1 234,50 Kč", async () => {
    const money = { key: "price", title: "Price", type: "money" }
    const view = await renderComponent(grid({ columns: [NAME, money] }, [{ name: "A" }]))
    const input = screen.getByRole("textbox", { name: "Price, řádek 1" })
    await view.user.click(input)
    await view.user.keyboard("1234,5")
    expect(view.data("/lines/0/price")).toEqual({ amount: "1234.50", currency: "CZK" })
    await view.user.tab()
    expect(plain((input as HTMLInputElement).value)).toBe("1 234,50 Kč")
  })

  it("a readonly column shows the server value formatted and has no editor", async () => {
    const subtotal = { key: "sum", title: "Sum", type: "readonly", format: "money" }
    await renderComponent(
      grid({ columns: [NAME, subtotal] }, [{ name: "A", sum: { amount: "12", currency: "EUR" } }]),
      { locale: "en" }
    )
    expect(screen.queryByRole("textbox", { name: "Sum, row 1" })).toBeNull()
    expect(screen.getByText("€12.00")).toBeInTheDocument()
  })

  it("a select cell writes and commits the picked option", async () => {
    const unit = { key: "unit", title: "Unit", type: "select", options: ["pcs", "h"] }
    const view = await renderComponent(
      grid({ columns: [NAME, unit], ...CHANGE }, [{ name: "A" }]),
      {
        locale: "en",
      }
    )
    await view.user.click(screen.getByRole("combobox", { name: "Unit, row 1" }))
    await view.user.click(screen.getByRole("option", { name: "h" }))
    expect(view.data("/lines/0/unit")).toBe("h")
    expect(contexts(view)).toEqual([{ op: "cell", rowIndex: 0, key: "unit", value: "h" }])
  })

  it("a combobox cell sends searchAction with query, rowIndex and key", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const item = {
        key: "item",
        title: "Item",
        type: "combobox",
        options: { "@path": "/items" },
        searchAction: { event: { name: "searchItems" } },
      }
      const view = await renderComponent(
        grid({ columns: [item] }, [{}, { item: "x" }], { items: [{ label: "X", value: "x" }] }),
        { locale: "en" }
      )
      await view.user.click(screen.getByRole("combobox", { name: "Item, row 2" }))
      await view.user.keyboard("lic")
      await vi.advanceTimersByTimeAsync(350)
      const searches = view.dispatched.filter((m) => m.action.name === "searchItems")
      expect(searches.at(-1)?.action.context).toEqual({ query: "lic", rowIndex: 1, key: "item" })
      await view.user.click(screen.getByRole("option", { name: "X" }))
      expect(view.data("/lines/1/item")).toBe("x")
    } finally {
      vi.useRealTimers()
    }
  })

  it("changeAction after a cell commit carries op, rowIndex, key and value", async () => {
    const view = await renderComponent(grid(CHANGE), { locale: "en" })
    await view.user.click(cell("Qty", 2))
    await view.user.keyboard("{Control>}a{/Control}7")
    expect(contexts(view)).toEqual([])
    await view.user.tab()
    expect(contexts(view)).toEqual([{ op: "cell", rowIndex: 1, key: "qty", value: 7 }])
    // An unchanged blur commits nothing.
    await view.user.click(cell("Qty", 2))
    await view.user.tab()
    expect(contexts(view)).toHaveLength(1)
  })
})

describe("LineItems keyboard", () => {
  it("ArrowDown / ArrowUp move focus within the column", async () => {
    const view = await renderComponent(grid(), { locale: "en" })
    await view.user.click(cell("Qty", 1))
    await view.user.keyboard("{ArrowDown}")
    expect(cell("Qty", 2)).toHaveFocus()
    await view.user.keyboard("{ArrowDown}{ArrowDown}")
    expect(cell("Qty", 3)).toHaveFocus()
    await view.user.keyboard("{ArrowUp}")
    expect(cell("Qty", 2)).toHaveFocus()
  })

  it("Tab and Shift+Tab move between cells", async () => {
    const view = await renderComponent(grid({ reorderable: false }), { locale: "en" })
    await view.user.click(cell("Name", 1))
    await view.user.tab()
    expect(cell("Qty", 1)).toHaveFocus()
    await view.user.tab({ shift: true })
    expect(cell("Name", 1)).toHaveFocus()
  })

  it("Escape restores the value the cell had at focus and commits nothing", async () => {
    const view = await renderComponent(grid(CHANGE), { locale: "en" })
    await view.user.click(cell("Name", 2))
    await view.user.keyboard("xyz")
    expect(view.data("/lines/1/name")).toBe("Bxyz")
    await view.user.keyboard("{Escape}")
    expect(view.data("/lines/1/name")).toBe("B")
    expect(cell("Name", 2)).toHaveValue("B")
    await view.user.tab()
    expect(contexts(view)).toEqual([])
  })

  it("Escape in a number cell restores its value and text", async () => {
    const view = await renderComponent(grid(), { locale: "en" })
    await view.user.click(cell("Qty", 1))
    await view.user.keyboard("{Control>}a{/Control}42")
    expect(view.data("/lines/0/qty")).toBe(42)
    await view.user.keyboard("{Escape}")
    expect(view.data("/lines/0/qty")).toBe(1)
    expect(cell("Qty", 1)).toHaveValue("1")
  })
})

describe("LineItems in a Form", () => {
  it("refuses a submit with an empty required cell and a value under min", async () => {
    const view = await renderComponent(
      inForm(
        {
          columns: [
            { ...NAME, required: true },
            { ...QTY, min: 1 },
          ],
        },
        [
          { name: "A", qty: 1 },
          { name: null, qty: 0 },
        ]
      ),
      { locale: "en" }
    )
    await view.user.click(screen.getByRole("button", { name: "Send" }))
    expect(view.dispatched.filter((m) => m.action.name === "send")).toHaveLength(0)
    expect(cell("Name", 2)).toHaveAttribute("aria-invalid", "true")
    expect(cell("Name", 2)).toHaveAccessibleDescription("This field is required")
    expect(cell("Qty", 2)).toHaveAccessibleDescription("Minimum value is 1")
    expect(cell("Name", 2)).toHaveFocus()
    await view.user.keyboard("Bolt")
    await view.user.click(cell("Qty", 2))
    await view.user.keyboard("{Control>}a{/Control}3")
    await view.user.click(screen.getByRole("button", { name: "Send" }))
    expect(view.dispatched.map((m) => m.action.name)).toEqual(["send"])
    expect(view.dispatched[0]?.action.context).toEqual({
      data: {
        lines: [
          { name: "A", qty: 1 },
          { name: "Bolt", qty: 3 },
        ],
      },
    })
  })

  it("minRows refuses a submit with fewer rows and shows the grid message", async () => {
    const view = await renderComponent(inForm({ minRows: 2 }, [{ name: "A", qty: 1 }]), {
      locale: "en",
    })
    await view.user.click(screen.getByRole("button", { name: "Send" }))
    expect(view.dispatched).toHaveLength(0)
    expect(screen.getByText("Enter at least 2 rows")).toBeInTheDocument()
  })

  it("required refuses a submit without rows", async () => {
    const view = await renderComponent(inForm({ required: true }, []), { locale: "en" })
    expect(screen.getByText("No rows")).toBeInTheDocument()
    await view.user.click(screen.getByRole("button", { name: "Send" }))
    expect(view.dispatched).toHaveLength(0)
    expect(screen.getByText("This field is required")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Add row" })).toHaveFocus()
  })

  it("shows a server error of the errors map at its cell; an edit makes it stale", async () => {
    const view = await renderComponent(
      inForm(
        {},
        ROWS,
        { errors: { "@path": "/form_errors" } },
        {
          form_errors: { "/form/lines/1/qty": "Too many" },
        }
      ),
      { locale: "en" }
    )
    expect(cell("Qty", 2)).toHaveAccessibleDescription("Too many")
    expect(cell("Qty", 2)).toHaveAttribute("aria-invalid", "true")
    expect(cell("Qty", 1)).not.toHaveAttribute("aria-invalid")
    await view.user.click(cell("Qty", 2))
    await view.user.keyboard("{Control>}a{/Control}1")
    expect(screen.queryByText("Too many")).toBeNull()
  })

  it("turns the Form dirty and touched after a cell edit and after an add (G1)", async () => {
    const view = await renderComponent(
      inForm({}, ROWS, {
        dirty: { "@path": "/state/dirty" },
        touched: { "@path": "/state/touched" },
      }),
      { locale: "en" }
    )
    expect(view.data("/state/dirty")).toBeUndefined()
    await view.user.click(cell("Name", 1))
    await view.user.keyboard("x")
    expect(view.data("/state/dirty")).toBe(true)
    await view.user.tab()
    expect(view.data("/state/touched")).toBe(true)

    const second = await renderComponent(
      inForm({}, ROWS, {
        dirty: { "@path": "/state/dirty" },
        touched: { "@path": "/state/touched" },
      }),
      { locale: "en" }
    )
    const add = within(second.container).getByRole("button", { name: "Add row" })
    await second.user.click(add)
    expect(second.data("/state/dirty")).toBe(true)
    expect(second.data("/state/touched")).toBe(true)
  })

  it("Form readOnly: editors are read-only, no add, remove or grip, nothing is written", async () => {
    const view = await renderComponent(inForm(CHANGE, ROWS, { readOnly: true }), { locale: "en" })
    expect(cell("Name", 1)).toHaveAttribute("readonly")
    expect(screen.queryByRole("button", { name: "Add row" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Remove row 1" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Move row 1" })).toBeNull()
    await view.user.click(cell("Name", 1))
    await view.user.keyboard("zz{Enter}")
    await view.user.tab()
    expect(names(view, "/form/lines")).toEqual(["A", "B", "C"])
    expect(view.data("/form/lines")).toHaveLength(3)
    expect(contexts(view)).toEqual([])
  })

  it("Form disabled: editors and row buttons are disabled", async () => {
    await renderComponent(inForm({}, ROWS, { disabled: true }), { locale: "en" })
    expect(cell("Name", 1)).toBeDisabled()
    expect(screen.getByRole("button", { name: "Add row" })).toBeDisabled()
    expect(screen.getByRole("button", { name: "Remove row 1" })).toBeDisabled()
    expect(screen.getByRole("button", { name: "Move row 1" })).toBeDisabled()
  })
})

describe("LineItems errors belong to their row", () => {
  const withErrors = (errors: Record<string, string>) =>
    inForm({}, ROWS, { errors: { "@path": "/form_errors" } }, { form_errors: errors })
  const remove = (n: number) => screen.getByRole("button", { name: `Remove row ${n}` })
  const invalidCells = () =>
    screen
      .getAllByRole("textbox")
      .filter((el) => el.getAttribute("aria-invalid") === "true")
      .map((el) => el.getAttribute("aria-label"))

  const REQUIRED = { columns: [{ ...NAME, required: true }, QTY] }
  const CLIENT = [
    { name: "A", qty: 1 },
    { name: null, qty: 2 },
    { name: null, qty: 3 },
  ]

  it("client: a deleted row takes its error away, the next row stays clean", async () => {
    const view = await renderComponent(inForm(REQUIRED, CLIENT), { locale: "en" })
    await view.user.click(cell("Name", 2))
    await view.user.tab()
    expect(invalidCells()).toEqual(["Name, row 2"])
    await view.user.click(remove(2))
    expect(invalidCells()).toEqual([])
  })

  it("client: the error goes with its row when another is deleted or the row moves", async () => {
    const view = await renderComponent(inForm(REQUIRED, CLIENT), { locale: "en" })
    await view.user.click(cell("Name", 3))
    await view.user.tab()
    await view.user.click(remove(1))
    expect(invalidCells()).toEqual(["Name, row 2"])
    screen.getByRole("button", { name: "Move row 2" }).focus()
    await view.user.keyboard("{Alt>}{ArrowUp}{/Alt}")
    expect(invalidCells()).toEqual(["Name, row 1"])
  })

  it("server: a deleted row takes its error away; the same answer shows again", async () => {
    const errors = { "/form/lines/1/qty": "Too many" }
    const view = await renderComponent(withErrors(errors), { locale: "en" })
    await view.user.click(remove(2))
    expect(invalidCells()).toEqual([])
    expect(view.data("/form_errors")).toEqual({})
    await view.push([dataModel("/form_errors", errors)])
    expect(invalidCells()).toEqual(["Qty, row 2"])
  })

  it("server: the error goes with its row and the one of another field stays", async () => {
    const view = await renderComponent(
      withErrors({ "/form/lines/1/qty": "Too many", "/form/lines": "Check the lines" }),
      { locale: "en" }
    )
    await view.user.click(remove(1))
    expect(invalidCells()).toEqual(["Qty, row 1"])
    screen.getByRole("button", { name: "Move row 1" }).focus()
    await view.user.keyboard("{Alt>}{ArrowDown}{/Alt}")
    expect(cell("Qty", 2)).toHaveAccessibleDescription("Too many")
    expect(invalidCells()).toEqual(["Qty, row 2"])
    expect(view.data("/form_errors")).toEqual({
      "/form/lines/1/qty": "Too many",
      "/form/lines": "Check the lines",
    })
  })

  it("server: an error edited away stays hidden after a move", async () => {
    const view = await renderComponent(withErrors({ "/form/lines/1/qty": "Too many" }), {
      locale: "en",
    })
    await view.user.click(cell("Qty", 2))
    await view.user.keyboard("{Control>}a{/Control}1")
    await view.user.click(remove(1))
    expect(invalidCells()).toEqual([])
  })

  it("server: after a submit a delete keeps the focus on the remove button", async () => {
    const view = await renderComponent(
      withErrors({ "/form/lines/0/qty": "First", "/form/lines/2/qty": "Third" }),
      { locale: "en" }
    )
    await view.user.click(screen.getByRole("button", { name: "Send" }))
    await view.user.click(remove(2))
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(remove(2)).toHaveFocus()
    expect(invalidCells()).toEqual(["Qty, row 1", "Qty, row 2"])
  })
})
