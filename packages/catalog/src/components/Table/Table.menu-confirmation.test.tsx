import { screen, within } from "@testing-library/react"
import { schema } from "@tswebui/schemas/components/Table/schema"
import { compileComponentSchema } from "@tswebui/schemas/schema/testing"
import { afterEach, describe, expect, vi } from "vitest"
import {
  dispatchedActions,
  guardTestBodies,
  it,
  quietWarn,
  renderTable,
  rowByKey,
  t3Columns,
  t3Rows,
  t3Table,
  table,
} from "./test-support"

// Table (C36) rowMenu / bulkMenu items with an optional confirmation dialog: the
// schema, dispatch at once without one, dispatch on confirm with the captured payload with one.

afterEach(() => {
  vi.restoreAllMocks()
})

describe("Table menu item confirmation schema", () => {
  const validate = compileComponentSchema(schema)
  const withMenu = (item: Record<string, unknown>) => ({
    id: "t",
    component: "Table",
    columns: [{ key: "a", title: "A" }],
    rows: { "@path": "/rows" },
    rowMenu: [item],
    bulkMenu: [item],
  })

  it("accepts items with and without a confirmation", () => {
    expect(validate(withMenu({ id: "e", label: "Edit", icon: "edit", tone: "info" }))).toBe(true)
    expect(
      validate(withMenu({ id: "d", label: "D", confirmation: { title: "T", text: "X" } }))
    ).toBe(true)
    expect(
      validate(
        withMenu({
          id: "d",
          label: { "@path": "/l" },
          confirmation: {
            title: { "@path": "/title" },
            text: "X",
            buttons: [
              { label: "No", position: "left" },
              { label: "Later", action: { event: { name: "later" } } },
              { label: "Yes", variant: "destructive", confirm: true },
            ],
          },
        })
      )
    ).toBe(true)
  })

  it("rejects a malformed confirmation", () => {
    expect(validate(withMenu({ id: "d", label: "D", confirmation: { title: "T" } }))).toBe(false)
    expect(
      validate(withMenu({ id: "d", label: "D", confirmation: { title: "T", text: "X", extra: 1 } }))
    ).toBe(false)
    expect(validate(withMenu({ id: "d", label: "D", confirmation: true }))).toBe(false)
    expect(validate(withMenu({ id: "d", label: "D", unknown: 1 }))).toBe(false)
  })
})

describe("Table row menu confirmation", () => {
  const rowMenu = [
    { id: "edit", label: "Edit" },
    {
      id: "del",
      label: "Delete",
      tone: "danger",
      confirmation: { title: "Delete the row?", text: "It cannot be undone." },
    },
    {
      id: "custom",
      label: "Custom",
      confirmation: {
        title: "Custom?",
        text: "Pick one.",
        buttons: [
          { label: "Later", position: "left", action: { event: { name: "later" } } },
          { label: "No" },
          { label: "Yes", variant: "destructive", confirm: true },
        ],
      },
    },
  ]
  const menuTable = () =>
    table(
      {
        columns: t3Columns,
        rowMenu,
        rowMenuAction: { event: { name: "menu", context: { n: { "@path": "name" } } } },
        rowAction: { event: { name: "open" } },
      },
      { rows: t3Rows(3) }
    )
  const choose = async (
    view: Awaited<ReturnType<typeof renderTable>>,
    key: number,
    item: string,
    trigger = "Otevřít menu"
  ) => {
    await view.user.click(within(rowByKey(key)).getByRole("button", { name: trigger }))
    await view.user.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: item }))
  }

  it("dispatches an item without confirmation at once", async () => {
    quietWarn()
    const view = await renderTable(menuTable())
    await choose(view, 1, "Edit")
    expect(screen.queryByRole("alertdialog")).toBeNull()
    expect(dispatchedActions(view).map((a) => a.context)).toEqual([
      { n: "Row 1", actionId: "edit", rowKey: 1, row: { id: 1, name: "Row 1" } },
    ])
  })

  it("opens the dialog and dispatches the captured row on confirm (cs)", async () => {
    quietWarn()
    const view = await renderTable(menuTable())
    await choose(view, 2, "Delete")
    const dialog = screen.getByRole("alertdialog")
    expect(within(dialog).getByText("Delete the row?")).toBeInTheDocument()
    expect(within(dialog).getByText("It cannot be undone.")).toBeInTheDocument()
    expect(
      within(dialog)
        .getAllByRole("button")
        .map((b) => b.textContent)
    ).toEqual(["Zrušit", "Potvrdit"])
    expect(within(dialog).getByRole("button", { name: "Zrušit" })).toHaveFocus()
    expect(dispatchedActions(view)).toHaveLength(0)
    await view.user.click(within(dialog).getByRole("button", { name: "Potvrdit" }))
    expect(screen.queryByRole("alertdialog")).toBeNull()
    const actions = dispatchedActions(view)
    // The dialog never fires rowAction.
    expect(actions).toHaveLength(1)
    expect(actions[0]?.name).toBe("menu")
    expect(actions[0]?.context).toEqual({
      n: "Row 2",
      actionId: "del",
      rowKey: 2,
      row: { id: 2, name: "Row 2" },
    })
  })

  it("shows the default buttons in English", async () => {
    quietWarn()
    const view = await renderTable(menuTable(), { locale: "en" })
    await choose(view, 1, "Delete", "Open menu")
    const dialog = screen.getByRole("alertdialog")
    expect(
      within(dialog)
        .getAllByRole("button")
        .map((b) => b.textContent)
    ).toEqual(["Cancel", "Confirm"])
    await view.user.click(within(dialog).getByRole("button", { name: "Confirm" }))
    expect(dispatchedActions(view).map((a) => a.context)).toEqual([
      { n: "Row 1", actionId: "del", rowKey: 1, row: { id: 1, name: "Row 1" } },
    ])
  })

  it("dispatches nothing on Cancel or Escape", async () => {
    quietWarn()
    const view = await renderTable(menuTable())
    await choose(view, 1, "Delete")
    await view.user.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Zrušit" })
    )
    expect(screen.queryByRole("alertdialog")).toBeNull()
    await choose(view, 1, "Delete")
    expect(screen.getByRole("alertdialog")).toBeInTheDocument()
    await view.user.keyboard("{Escape}")
    expect(screen.queryByRole("alertdialog")).toBeNull()
    expect(dispatchedActions(view)).toHaveLength(0)
  })

  it("uses custom buttons: an own action instead of the parent, confirm for the parent", async () => {
    quietWarn()
    const view = await renderTable(menuTable())
    await choose(view, 3, "Custom")
    const dialog = screen.getByRole("alertdialog")
    expect(
      within(dialog.querySelector('[data-slot="confirmation-left"]') as HTMLElement).getByRole(
        "button",
        { name: "Later" }
      )
    ).toBeInTheDocument()
    expect(within(dialog).getByRole("button", { name: "Yes" })).toHaveAttribute(
      "data-variant",
      "destructive"
    )
    await view.user.click(within(dialog).getByRole("button", { name: "Later" }))
    expect(screen.queryByRole("alertdialog")).toBeNull()
    expect(dispatchedActions(view).map((a) => a.name)).toEqual(["later"])
    await choose(view, 3, "Custom")
    await view.user.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "No" })
    )
    expect(dispatchedActions(view).map((a) => a.name)).toEqual(["later"])
    await choose(view, 3, "Custom")
    await view.user.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Yes" })
    )
    const actions = dispatchedActions(view)
    expect(actions.map((a) => a.name)).toEqual(["later", "menu"])
    expect(actions[1]?.context).toEqual({
      n: "Row 3",
      actionId: "custom",
      rowKey: 3,
      row: { id: 3, name: "Row 3" },
    })
  })
})

describe("Table bulk menu confirmation", () => {
  const bulkTable = () =>
    t3Table(
      {
        columns: t3Columns,
        selection: { "@path": "/selection" },
        bulkMenu: [
          { id: "mail", label: "Mail" },
          {
            id: "archive",
            label: "Archive",
            confirmation: { title: "Archive the rows?", text: "They move to the archive." },
          },
        ],
        bulkAction: { event: { name: "bulk" } },
      },
      { rows: t3Rows(5), selection: [3, 1] }
    )
  const choose = async (view: Awaited<ReturnType<typeof renderTable>>, item: string) => {
    await view.user.click(screen.getByRole("button", { name: "Hromadné akce" }))
    await view.user.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: item }))
  }

  it("dispatches an item without confirmation at once", async () => {
    const view = await renderTable(bulkTable())
    await choose(view, "Mail")
    expect(screen.queryByRole("alertdialog")).toBeNull()
    expect(dispatchedActions(view).map((a) => a.context)).toEqual([
      {
        actionId: "mail",
        rowKeys: [3, 1],
        rows: [
          { id: 1, name: "Row 1" },
          { id: 3, name: "Row 3" },
        ],
      },
    ])
  })

  it("dispatches the selection captured when the item was chosen on confirm", async () => {
    const view = await renderTable(bulkTable())
    await choose(view, "Archive")
    const dialog = screen.getByRole("alertdialog")
    expect(within(dialog).getByText("Archive the rows?")).toBeInTheDocument()
    expect(dispatchedActions(view)).toHaveLength(0)
    await view.user.click(within(dialog).getByRole("button", { name: "Potvrdit" }))
    const actions = dispatchedActions(view)
    expect(actions).toHaveLength(1)
    expect(actions[0]?.name).toBe("bulk")
    expect(actions[0]?.context).toEqual({
      actionId: "archive",
      rowKeys: [3, 1],
      rows: [
        { id: 1, name: "Row 1" },
        { id: 3, name: "Row 3" },
      ],
    })
  })
})

guardTestBodies()
