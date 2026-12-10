import { act, fireEvent, screen, within } from "@testing-library/react"
import { expectNoRenderErrors, trackAct } from "@tswebui/renderer/react/testing"
import { TableColumn } from "@tswebui/schemas/components/Table/schema"
import { afterEach, describe, expect, vi } from "vitest"
import { axeSerial } from "../../testing/axe"
import { COPIED_MS } from "./copy-button"
import {
  advance,
  cellLink,
  columnTexts,
  dataModel,
  dispatchedActions,
  guardTestBodies,
  it,
  quietWarn,
  renderTable,
  rowByKey,
  strictClock,
  table,
} from "./test-support"

// Table (C36) T7 tests: cell templates and copy buttons. The §10.2 mapping is in Table.test.tsx.

afterEach(() => {
  vi.restoreAllMocks()
})

type Restore = () => void
const restores: Restore[] = []

/** Defines a configurable property for one test and restores the original afterwards. */
function stubProperty(target: object, key: string, value: unknown): void {
  const original = Object.getOwnPropertyDescriptor(target, key)
  Object.defineProperty(target, key, { configurable: true, writable: true, value })
  restores.push(() => {
    if (original) Object.defineProperty(target, key, original)
    else Reflect.deleteProperty(target, key)
  })
}

afterEach(() => {
  while (restores.length > 0) restores.pop()?.()
})

/** The Clipboard API in a secure context. Stub after rendering: user-event installs its own. */
function stubClipboardApi(): ReturnType<typeof vi.fn> {
  const writeText = vi.fn().mockResolvedValue(undefined)
  stubProperty(window, "isSecureContext", true)
  stubProperty(navigator, "clipboard", { writeText })
  return writeText
}

/** No Clipboard API: the textarea + `execCommand("copy")` fallback. */
function stubClipboardFallback(result = true): ReturnType<typeof vi.fn> {
  stubProperty(window, "isSecureContext", false)
  stubProperty(navigator, "clipboard", undefined)
  const execCommand = vi.fn(() => result)
  stubProperty(document, "execCommand", execCommand)
  return execCommand
}

/** `messages` with `extra` components added to the root's updateComponents. */
function withComponents(messages: unknown[], extra: Record<string, unknown>[]): unknown[] {
  return messages.map((message) => {
    const m = message as { updateComponents?: { components: unknown[] } }
    if (m.updateComponents === undefined) return message
    return {
      ...m,
      updateComponents: {
        ...m.updateComponents,
        components: [...m.updateComponents.components, ...extra],
      },
    }
  })
}

const copyButtons = (root: ParentNode): HTMLElement[] =>
  Array.from(root.querySelectorAll<HTMLElement>('[data-slot="table-copy"]'))

const copyButtonIn = (key: string | number, n = 0): HTMLElement => {
  const button = copyButtons(rowByKey(key))[n]
  if (button === undefined) throw new Error(`no copy button in row ${key}`)
  return button
}

const t7Rows = [
  { id: 0, name: "Bravo", amount: 1234.5, code: "C-0", secret: "s1" },
  { id: 1, name: "Alpha", amount: 7, code: "C-1", secret: "" },
  { id: 2, name: "Charlie", amount: null, code: null, secret: null },
]

const templateComponents = [
  { id: "nameCell", component: "Text", text: { "@path": "name" } },
  {
    id: "opBtn",
    component: "Button",
    child: "opLabel",
    action: {
      event: { name: "rowOp", context: { n: { "@path": "name" }, abs: { "@path": "/x" } } },
    },
  },
  { id: "opLabel", component: "Text", text: "Op" },
  { id: "amountCell", component: "Text", text: { "@path": "name" } },
]

describe("Table cell templates and copy (T7)", () => {
  it("renders a template per row with relative bindings and an action in the row", async () => {
    quietWarn()
    const view = await renderTable(
      withComponents(
        table(
          {
            columns: [
              { key: "name", title: "Name", cell: "nameCell", canBeCopied: true },
              { key: "op", title: "Op col", cell: "opBtn", sortable: false },
              { key: "amount", title: "Amount", type: "number", cell: "amountCell" },
            ],
            defaultSorting: [{ key: "name", dir: "asc" }],
            rowAction: { event: { name: "open" } },
          },
          { rows: t7Rows, x: 7 }
        ),
        templateComponents
      )
    )
    // Sorted by name: each template follows its row (scope = original index).
    expect(columnTexts(0)).toEqual(["Alpha", "Bravo", "Charlie"])
    // The number column shows the template, not the built-in formatting.
    expect(columnTexts(2)).toEqual(["Alpha", "Bravo", "Charlie"])
    expect(rowByKey(0).querySelector('[data-template="true"]')).not.toBeNull()
    // canBeCopied is skipped for a template column.
    expect(copyButtons(view.container)).toHaveLength(0)

    await view.user.click(within(rowByKey(2)).getByRole("button", { name: "Op" }))
    let actions = dispatchedActions(view)
    expect(actions).toHaveLength(1)
    expect(actions[0]?.name).toBe("rowOp")
    expect(actions[0]?.sourceComponentId).toBe("opBtn")
    expect(actions[0]?.context).toEqual({ n: "Charlie", abs: 7 })

    // Plain template text still counts as a row click.
    await view.user.click(within(rowByKey(1)).getAllByText("Alpha")[0] as HTMLElement)
    actions = dispatchedActions(view)
    expect(actions).toHaveLength(2)
    expect(actions[1]?.name).toBe("open")

    // Sorting the other way reorders the templates with their rows.
    await view.user.click(screen.getByRole("button", { name: "Name" }))
    expect(columnTexts(0)).toEqual(["Charlie", "Bravo", "Alpha"])

    // Bound read inside the template.
    await view.push([dataModel("/rows/1/name", "Alfa")])
    expect(within(rowByKey(1)).getAllByText("Alfa")).toHaveLength(2)
    expectNoRenderErrors(view)
  })

  it("ignores an invalid cell from bound columns with one warning", async () => {
    const warn = quietWarn()
    const view = await renderTable(
      table(
        { columns: { "@path": "/cols" } },
        {
          cols: [{ key: "amount", title: "Amount", type: "number", decimalPlaces: 0, cell: 5 }],
          rows: [{ id: 0, amount: 1500 }],
        }
      ),
      { locale: "en" }
    )
    expect(columnTexts(0)).toEqual(["1,500"])
    expect(view.container.querySelector('[data-template="true"]')).toBeNull()
    expect(warn.mock.calls.filter((c) => String(c[0]).includes("cell"))).toHaveLength(1)
  })

  it("copies the raw value through the Clipboard API", async () => {
    quietWarn()
    const view = await renderTable(
      table(
        {
          columns: [{ key: "amount", title: "Amount", type: "number", canBeCopied: true }],
          rowAction: { event: { name: "open" } },
        },
        { rows: t7Rows }
      ),
      { locale: "en" }
    )
    const writeText = stubClipboardApi()
    // Strict fake clock (no real-time drift) for the exact COPIED_MS boundary: the drifting
    // `useFakeClock()` let wall time under parallel load run the reset out before advance().
    strictClock()
    const button = copyButtonIn(0)
    expect(button).toHaveAttribute("aria-label", "Copy to clipboard")
    expect(button).toHaveAttribute("data-copied", "false")
    await trackAct(async () => {
      fireEvent.click(button)
    })
    expect(writeText).toHaveBeenCalledWith("1234.5")
    expect(button).toHaveAttribute("data-copied", "true")
    expect(button.querySelector(".text-success")).not.toBeNull()
    expect(dispatchedActions(view)).toHaveLength(0)
    await advance(COPIED_MS - 1)
    expect(button).toHaveAttribute("data-copied", "true")
    await advance(1)
    expect(button).toHaveAttribute("data-copied", "false")
  })

  it("copies through the execCommand fallback", async () => {
    quietWarn()
    await renderTable(
      table({ columns: [{ key: "code", title: "Code", canBeCopied: true }] }, { rows: t7Rows })
    )
    const execCommand = stubClipboardFallback()
    const button = copyButtonIn(1)
    await trackAct(async () => {
      fireEvent.click(button)
    })
    expect(execCommand).toHaveBeenCalledWith("copy")
    expect(document.body.querySelector("textarea")).toBeNull()
    expect(button).toHaveAttribute("data-copied", "true")
  })

  it("stays uncopied when the fallback fails", async () => {
    quietWarn()
    await renderTable(
      table({ columns: [{ key: "code", title: "Code", canBeCopied: true }] }, { rows: t7Rows })
    )
    const execCommand = stubClipboardFallback(false)
    const button = copyButtonIn(0)
    await trackAct(async () => {
      fireEvent.click(button)
    })
    expect(execCommand).toHaveBeenCalledWith("copy")
    expect(button).toHaveAttribute("data-copied", "false")
  })

  it("copyOnly hides the value and shows an always visible button", async () => {
    quietWarn()
    const view = await renderTable(
      table(
        {
          columns: [
            { key: "name", title: "Name" },
            { key: "secret", title: "Secret", copyOnly: true, clickable: true },
            { key: "code", title: "Code", canBeCopied: true },
          ],
          clickableColumns: true,
          rowAction: { event: { name: "open" } },
        },
        { rows: t7Rows }
      )
    )
    expect(screen.queryByText("s1")).toBeNull()
    expect(columnTexts(1)).toEqual(["", "", ""])
    // Only a non-empty value gets a button; a copyOnly column is never a link.
    expect(copyButtons(rowByKey(0))).toHaveLength(2)
    expect(copyButtons(rowByKey(1))).toHaveLength(1)
    expect(copyButtons(rowByKey(2))).toHaveLength(0)
    expect(view.container.querySelector('[data-slot="table-cell-link"]')).toBeNull()
    const secret = copyButtonIn(0, 0)
    expect(secret).not.toHaveClass("opacity-0")
    // canBeCopied shows on row hover (and focus-visible) only.
    expect(copyButtonIn(0, 1)).toHaveClass("opacity-0", "group-hover/row:opacity-100")
    const writeText = stubClipboardApi()
    await trackAct(async () => {
      fireEvent.click(secret)
    })
    expect(writeText).toHaveBeenCalledWith("s1")
    expect(dispatchedActions(view)).toHaveLength(0)
  })

  it("reaches the copy button by Tab, copies with Enter and labels it in cs", async () => {
    quietWarn()
    const view = await renderTable(
      table(
        {
          columns: [{ key: "code", title: "Code", canBeCopied: true, clickable: true }],
          clickableColumns: true,
          rowAction: { event: { name: "open" } },
        },
        { rows: t7Rows.slice(0, 1) }
      )
    )
    const writeText = stubClipboardApi()
    const button = copyButtonIn(0)
    expect(button).toHaveAccessibleName("Kopírovat do schránky")
    // The link and the copy button are siblings, never nested.
    const link = cellLink(0)
    expect(link.contains(button)).toBe(false)
    expect(link.closest("td")?.contains(button)).toBe(true)
    act(() => link.focus())
    await view.user.tab()
    expect(button).toHaveFocus()
    await trackAct(async () => {
      await view.user.keyboard("{Enter}")
    })
    expect(writeText).toHaveBeenCalledWith("C-0")
    expect(dispatchedActions(view)).toHaveLength(0)
    expect(button).toHaveAttribute("data-copied", "true")
  })

  it("passes axe with templates, copy buttons and copy links", async () => {
    quietWarn()
    const view = await renderTable(
      withComponents(
        table(
          {
            columns: [
              { key: "name", title: "Name", cell: "nameCell" },
              { key: "op", title: "Op col", cell: "opBtn" },
              { key: "amount", title: "Amount", type: "number", canBeCopied: true },
              { key: "secret", title: "Secret", copyOnly: true },
              { key: "code", title: "Code", canBeCopied: true, clickable: true },
            ],
            clickableColumns: true,
            rowAction: { event: { name: "open" } },
          },
          { rows: t7Rows, x: 1 }
        ),
        templateComponents
      ),
      { locale: "en" }
    )
    expectNoRenderErrors(view)
    expect(await axeSerial(view.container)).toHaveNoViolations()
  })

  it("declares cell, canBeCopied and copyOnly on the column", () => {
    const props = TableColumn.properties as Record<string, { default?: unknown }>
    expect(props.cell).toBeDefined()
    expect(props.canBeCopied?.default).toBe(false)
    expect(props.copyOnly?.default).toBe(false)
  })
})

// Last top-level statement on purpose: vitest runs afterEach hooks in reverse order, so the body
// guard runs before the hooks above and before the setup file's cleanup.
guardTestBodies()
