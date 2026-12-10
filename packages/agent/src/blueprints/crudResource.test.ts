import type { AgentMessage } from "@tswebui/protocol/agent"
import { getAtPath } from "@tswebui/protocol/pointer"
import type { ActionPayload, ComponentDef, JsonValue } from "@tswebui/protocol/types"
import type { A2uiValidator } from "@tswebui/protocol/validate"
import { describe, expect, it } from "vitest"
import { loadCatalogArtifacts } from "../http/catalog"
import {
  type ValidateOutgoingOptions,
  validateOutgoing as validateBatch,
} from "../validateOutgoing"
import {
  CRUD_ACTIONS,
  type CrudBulkAction,
  type CrudBulkActionInput,
  type CrudCellAction,
  type CrudCellActionInput,
  type CrudField,
  type CrudResourceOptions,
  type CrudRowAction,
  type CrudRowActionInput,
  crudResource,
} from "./crudResource"
import { type DataSource, FieldErrors, memorySource } from "./dataSource"
import { testContext } from "./testContext"

const SLOW = { timeout: 30_000 }

const fields: CrudField[] = [
  { key: "id", label: "ID", readOnly: true, form: false },
  { key: "name", label: { cs: "Jméno", en: "Name" }, required: true },
  { key: "email", label: "E-mail", type: "email" },
  { key: "note", label: "Poznámka", type: "longText", list: false },
  { key: "age", label: "Věk", type: "number" },
  { key: "born", label: "Narozen", type: "date" },
  { key: "active", label: "Aktivní", type: "boolean", required: true },
]

const seed = () =>
  memorySource({
    rows: [
      { id: "1", name: "Adam", email: "a@x.cz", age: 30, born: "1996-01-01", active: true },
      { id: "2", name: "Bára", email: "b@x.cz", age: 25, born: "2001-05-05", active: false },
      { id: "3", name: "Cyril", email: "c@x.cz", age: 41, born: "1985-12-24", active: true },
    ],
    newId: () => "new",
    validate: (values) => {
      if (values.name === "") throw new FieldErrors({ name: "Povinné" })
    },
  })

const action = (name: string, context: Record<string, JsonValue> = {}, surfaceId = "people") =>
  ({
    name,
    surfaceId,
    sourceComponentId: "root",
    timestamp: "2026-10-31T00:00:00Z",
    context,
  }) satisfies ActionPayload

/** The value written at `path`: by an updateDataModel, or inside the data model of a new surface. */
const dataAt = (messages: readonly AgentMessage[], path: string): JsonValue | undefined => {
  for (const message of messages) {
    if ("updateDataModel" in message && message.updateDataModel.path === path) {
      return message.updateDataModel.value
    }
    if ("createSurface" in message) {
      const value = getAtPath(message.createSurface.dataModel, path)
      if (value !== undefined) return value
    }
  }
  return undefined
}
/** A new surface arrives as one createSurface with its components and data model (VD8). */
const expectOneSurface = (messages: readonly AgentMessage[], surfaceId: string): void => {
  expect(messages).toEqual([
    {
      version: "1.0",
      createSurface: expect.objectContaining({
        surfaceId,
        components: expect.arrayContaining([expect.objectContaining({ id: "root" })]),
        dataModel: expect.any(Object),
      }),
    },
  ])
}
const components = (messages: readonly AgentMessage[]): ComponentDef[] =>
  messages.flatMap((message) =>
    "createSurface" in message
      ? (message.createSurface.components ?? [])
      : "updateComponents" in message
        ? message.updateComponents.components
        : []
  )
const byId = (messages: readonly AgentMessage[], id: string) =>
  components(messages).find((component) => component.id === id)
const surfaceOps = (messages: readonly AgentMessage[]): string[] =>
  messages.flatMap((message) =>
    "createSurface" in message
      ? [`+${message.createSurface.surfaceId}`]
      : "deleteSurface" in message
        ? [`-${message.deleteSurface.surfaceId}`]
        : []
  )
const toastText = (messages: readonly AgentMessage[]): unknown =>
  (dataAt(messages, "/toasts") as { text: string; tone: string }[] | undefined)?.[0]

const people = (source: DataSource = seed()) =>
  crudResource({ name: "people", title: { cs: "Lidé", en: "People" }, source, fields, pageSize: 2 })

const peopleWithMenus = (
  source: DataSource = seed(),
  menus: Pick<CrudResourceOptions, "rowMenu" | "bulkMenu"> = { rowMenu: true, bulkMenu: true }
) =>
  crudResource({
    name: "people",
    title: { cs: "Lidé", en: "People" },
    source,
    fields,
    pageSize: 2,
    ...menus,
  })

const deleteItem = (label: string) => ({ id: "delete", label, icon: "delete", tone: "danger" })

/** A resource with custom menu actions; the handler inputs are recorded. */
const peopleWithActions = (
  extra: Partial<CrudResourceOptions> = {},
  source: DataSource = seed()
) => {
  const rowCalls: CrudRowActionInput[] = []
  const bulkCalls: CrudBulkActionInput[] = []
  const archive: CrudRowAction = {
    id: "archive",
    label: { cs: "Archivovat", en: "Archive" },
    icon: "folder",
    tone: "warning",
    confirmation: {
      title: { cs: "Archivovat záznam?", en: "Archive the record?" },
      text: { cs: "Záznam se přesune do archivu.", en: "The record moves to the archive." },
      confirmLabel: { cs: "Archivovat", en: "Archive" },
    },
    handler: async (input, ctx) => {
      rowCalls.push(input)
      return [
        ...(await input.reload()),
        ...input.clearSelection(),
        {
          version: "1.0",
          deleteSurface: { surfaceId: `archived-${input.rowKey}-${ctx.locale}` },
        },
      ]
    },
  }
  const copy: CrudRowAction = {
    id: "copy",
    label: { cs: "Kopírovat", en: "Copy" },
    handler: (input) => {
      rowCalls.push(input)
      return [{ version: "1.0", deleteSurface: { surfaceId: `copied-${input.rowKey}` } }]
    },
  }
  const exportAction: CrudBulkAction = {
    id: "export",
    label: { cs: "Exportovat", en: "Export" },
    handler: (input) => {
      bulkCalls.push(input)
      return [...input.clearSelection()]
    },
  }
  const crud = crudResource({
    name: "people",
    title: { cs: "Lidé", en: "People" },
    source,
    fields,
    pageSize: 2,
    rowActions: [archive, copy],
    bulkActions: [exportAction],
    ...extra,
  })
  return { crud, rowCalls, bulkCalls }
}

/** People with `active` as a Switch whose cell click runs `cellAction`. */
const peopleWithCell = (
  cell: Partial<CrudCellAction> = {},
  extra: Partial<CrudResourceOptions> = {},
  source: DataSource = seed()
) => {
  const calls: CrudCellActionInput[] = []
  const cellAction: CrudCellAction = {
    handler: async (input) => {
      calls.push(input)
      return [...(await input.reload())]
    },
    ...cell,
  }
  const crud = crudResource({
    name: "people",
    title: { cs: "Lidé", en: "People" },
    source,
    fields: fields.map((field) =>
      field.key === "active" ? { ...field, widget: "switch" as const, cellAction } : field
    ),
    pageSize: 2,
    ...extra,
  })
  return { crud, calls }
}

const deactivate = {
  title: { cs: "Deaktivovat?", en: "Deactivate?" },
  text: { cs: "Osoba přestane být aktivní.", en: "The person stops being active." },
  confirmLabel: { cs: "Deaktivovat", en: "Deactivate" },
}

describe("crudResource", () => {
  it("starts with the server Table and its first page", async () => {
    const start = await people().start(testContext("cs"))
    expectOneSurface(start, "people")
    const table = byId(start, "table")
    expect(table).toMatchObject({ mode: "server", rowKey: "id", pageSize: 2, title: "Lidé" })
    expect((table?.columns as { key: string }[]).map((column) => column.key)).toEqual([
      "id",
      "name",
      "email",
      "age",
      "born",
      "active",
    ])
    expect(dataAt(start, "/table/rows")).toHaveLength(2)
    expect(dataAt(start, "/table/rowCount")).toBe(3)
  })

  it("answers a query with the page and caps the page size", async () => {
    const crud = people()
    const ctx = testContext("en")
    await crud.start(ctx)
    const reply = await crud.onAction(
      action(CRUD_ACTIONS.query, {
        query: {
          page: 1,
          pageSize: 1000,
          sort: [{ key: "age", dir: "desc" }],
          filters: {},
          search: "",
        },
      }),
      ctx
    )
    expect((dataAt(reply, "/table/rows") as { name: string }[]).map((row) => row.name)).toEqual([
      "Cyril",
      "Adam",
      "Bára",
    ])
  })

  it("opens a record, saves it and reloads the remembered page", async () => {
    const crud = people()
    const ctx = testContext("cs")
    await crud.start(ctx)
    await crud.onAction(
      action(CRUD_ACTIONS.query, {
        query: {
          page: 2,
          pageSize: 2,
          sort: [{ key: "name", dir: "asc" }],
          filters: {},
          search: "",
        },
      }),
      ctx
    )
    const opened = await crud.onAction(action(CRUD_ACTIONS.open, { rowKey: "3" }), ctx)
    expectOneSurface(opened, "people-editor")
    expect(dataAt(opened, "/")).toMatchObject({ record: { name: "Cyril" }, errors: {} })
    expect(byId(opened, "root")).toMatchObject({ component: "Window", title: "Lidé: úprava" })
    expect(byId(opened, "field_age")?.component).toBe("NumberField")
    expect(byId(opened, "field_born")).toMatchObject({
      component: "DateTimeInput",
      enableDate: true,
    })
    expect(byId(opened, "field_active")).toMatchObject({ component: "CheckBox" })
    expect(byId(opened, "field_active")).not.toHaveProperty("required")
    expect(byId(opened, "field_note")).toMatchObject({ variant: "longText" })
    expect(byId(opened, "field_email")).toMatchObject({ inputType: "email" })
    expect(byId(opened, "field_id")).toBeUndefined()
    expect(byId(opened, "save")?.action).toEqual({ event: { name: "save", context: { id: "3" } } })

    const saved = await crud.onAction(
      action(CRUD_ACTIONS.save, { id: "3", data: { name: "Cyril Nový" } }, "people-editor"),
      ctx
    )
    expect(surfaceOps(saved)).toEqual(["-people-editor"])
    expect(dataAt(saved, "/table/rows")).toEqual([
      expect.objectContaining({ id: "3", name: "Cyril Nový", age: 41 }),
    ])
    expect(toastText(saved)).toMatchObject({ text: "Záznam byl uložen.", tone: "success" })
  })

  it("creates a record and shows field errors from the source", async () => {
    const crud = people()
    const ctx = testContext("en")
    await crud.start(ctx)
    const opened = await crud.onAction(action(CRUD_ACTIONS.create), ctx)
    expectOneSurface(opened, "people-editor")
    expect(dataAt(opened, "/")).toEqual({
      record: { name: "", email: "", note: "", born: "", active: false },
      errors: {},
    })
    expect(byId(opened, "delete")).toBeUndefined()
    expect(byId(opened, "root")?.title).toBe("People: new record")
    const rejected = await crud.onAction(
      action(CRUD_ACTIONS.save, { data: { name: "" } }, "people-editor"),
      ctx
    )
    expect(rejected).toEqual([
      expect.objectContaining({
        updateDataModel: {
          surfaceId: "people-editor",
          path: "/errors",
          value: { "/record/name": "Povinné" },
        },
      }),
    ])
    const created = await crud.onAction(
      action(CRUD_ACTIONS.save, { data: { name: "Dana" } }, "people-editor"),
      ctx
    )
    expect(dataAt(created, "/table/rowCount")).toBe(4)
    expect(toastText(created)).toMatchObject({ text: "The record was created." })
  })

  it("deletes a record and closes the editor", async () => {
    const source = seed()
    const crud = people(source)
    const ctx = testContext("cs")
    await crud.start(ctx)
    const opened = await crud.onAction(action(CRUD_ACTIONS.open, { rowKey: 1 }), ctx)
    expect(byId(opened, "delete")).toMatchObject({
      variant: "destructive",
      confirmation: { title: "Smazat záznam?" },
    })
    const deleted = await crud.onAction(
      action(CRUD_ACTIONS.delete, { id: "1" }, "people-editor"),
      ctx
    )
    expect(surfaceOps(deleted)).toEqual(["-people-editor"])
    expect(dataAt(deleted, "/table/rowCount")).toBe(2)
    expect(await source.get("1")).toBeUndefined()
    expect(await crud.onAction(action(CRUD_ACTIONS.close, {}, "people-editor"), ctx)).toEqual([
      { version: "1.0", deleteSurface: { surfaceId: "people-editor" } },
    ])
    expect(await crud.onAction(action(CRUD_ACTIONS.close), ctx)).toEqual([])
    expect(await crud.onAction(action("unknown"), ctx)).toEqual([])
  })

  it("reports a missing record and source failures as toasts", async () => {
    const failing: DataSource = {
      list: () => ({ rows: [], total: 0 }),
      get: () => undefined,
      create: () => {
        throw new Error("offline")
      },
      update: () => {
        throw new Error("offline")
      },
      remove: () => {
        throw "gone"
      },
    }
    const crud = people(failing)
    const ctx = testContext("en")
    await crud.start(ctx)
    expect(
      toastText(await crud.onAction(action(CRUD_ACTIONS.open, { rowKey: "9" }), ctx))
    ).toMatchObject({
      text: "The record does not exist.",
      tone: "warning",
    })
    expect(toastText(await crud.onAction(action(CRUD_ACTIONS.open, {}), ctx))).toMatchObject({
      tone: "warning",
    })
    expect(
      toastText(await crud.onAction(action(CRUD_ACTIONS.save, { data: {} }, "people-editor"), ctx))
    ).toMatchObject({ text: "The action failed: offline", tone: "danger" })
    expect(
      toastText(await crud.onAction(action(CRUD_ACTIONS.delete, { id: "1" }, "people-editor"), ctx))
    ).toMatchObject({ text: "The action failed: gone" })
    const broken = people({ ...failing, list: () => Promise.reject(new Error("down")) })
    expect(toastText(await broken.onAction(action(CRUD_ACTIONS.query, {}), ctx))).toMatchObject({
      text: "The action failed: down",
    })
  })

  it("adds no menus and no selection by default", async () => {
    const start = await people().start(testContext("cs"))
    const table = byId(start, "table")
    expect(table).not.toHaveProperty("rowMenu")
    expect(table).not.toHaveProperty("rowMenuAction")
    expect(table).not.toHaveProperty("bulkMenu")
    expect(table).not.toHaveProperty("bulkAction")
    expect(table).not.toHaveProperty("selection")
    expect(dataAt(start, "/")).toEqual({
      table: expect.not.objectContaining({ selection: expect.anything() }),
      toasts: [],
    })
  })

  it("adds the row menu and the bulk menu with a localised Delete", async () => {
    const cs = await peopleWithMenus().start(testContext("cs"))
    expect(byId(cs, "table")).toMatchObject({
      rowMenu: [deleteItem("Smazat")],
      rowMenuAction: { event: { name: "rowMenu", context: {} } },
      bulkMenu: [deleteItem("Smazat vybrané")],
      bulkAction: { event: { name: "bulk", context: {} } },
      selectable: true,
      selection: { "@path": "/table/selection" },
    })
    expect((dataAt(cs, "/") as { table: { selection: unknown } }).table.selection).toEqual([])

    const en = await peopleWithMenus().start(testContext("en"))
    expect(byId(en, "table")).toMatchObject({
      rowMenu: [deleteItem("Delete")],
      bulkMenu: [deleteItem("Delete selected")],
    })

    const rowOnly = byId(
      await peopleWithMenus(seed(), { rowMenu: true }).start(testContext("cs")),
      "table"
    )
    expect(rowOnly).toMatchObject({ selection: { "@path": "/table/selection" } })
    expect(rowOnly).toHaveProperty("rowMenu")
    expect(rowOnly).not.toHaveProperty("bulkMenu")
    expect(rowOnly).not.toHaveProperty("bulkAction")

    const bulkOnly = byId(
      await peopleWithMenus(seed(), { bulkMenu: true }).start(testContext("cs")),
      "table"
    )
    expect(bulkOnly).toMatchObject({ selection: { "@path": "/table/selection" } })
    expect(bulkOnly).toHaveProperty("bulkMenu")
    expect(bulkOnly).not.toHaveProperty("rowMenu")
    expect(bulkOnly).not.toHaveProperty("rowMenuAction")
  })

  it("deletes a row from the row menu after a confirmation", async () => {
    const source = seed()
    const crud = peopleWithMenus(source)
    const ctx = testContext("cs")
    await crud.start(ctx)
    await crud.onAction(
      action(CRUD_ACTIONS.query, {
        query: { page: 2, pageSize: 2, sort: [], filters: {}, search: "" },
      }),
      ctx
    )
    const confirm = await crud.onAction(
      action(CRUD_ACTIONS.rowMenu, { actionId: "delete", rowKey: "2", row: { id: "2" } }),
      ctx
    )
    expect(confirm).toHaveLength(1)
    expect(surfaceOps(confirm)).toEqual(["+people-confirm"])
    expect(byId(confirm, "root")).toMatchObject({
      component: "Window",
      modal: true,
      title: "Smazat záznam?",
    })
    expect(byId(confirm, "confirmText")).toMatchObject({ text: "Smazání nelze vrátit." })
    expect(byId(confirm, "delete")).toMatchObject({
      variant: "destructive",
      action: { event: { name: "delete", context: { id: "2" } } },
    })
    expect(byId(confirm, "delete")).not.toHaveProperty("confirmation")
    const numeric = await crud.onAction(
      action(CRUD_ACTIONS.rowMenu, { actionId: "delete", rowKey: 2, row: {} }),
      ctx
    )
    expect(byId(numeric, "delete")?.action).toEqual({
      event: { name: "delete", context: { id: "2" } },
    })

    const deleted = await crud.onAction(
      action(CRUD_ACTIONS.delete, { id: "2" }, "people-confirm"),
      ctx
    )
    expect(surfaceOps(deleted)).toEqual(["-people-confirm"])
    expect(dataAt(deleted, "/table/selection")).toEqual([])
    expect(dataAt(deleted, "/table/rowCount")).toBe(2)
    expect(toastText(deleted)).toMatchObject({ text: "Záznam byl smazán.", tone: "success" })
    expect(await source.get("2")).toBeUndefined()
    expect(await crud.onAction(action(CRUD_ACTIONS.close, {}, "people-confirm"), ctx)).toEqual([
      { version: "1.0", deleteSurface: { surfaceId: "people-confirm" } },
    ])
  })

  it("deletes the selected rows from the bulk menu after a confirmation", async () => {
    const source = seed()
    const crud = peopleWithMenus(source)
    const ctx = testContext("cs")
    await crud.start(ctx)
    const confirm = await crud.onAction(
      action(CRUD_ACTIONS.bulk, { actionId: "delete", rowKeys: ["1", "3", "1", ""], rows: [] }),
      ctx
    )
    expect(surfaceOps(confirm)).toEqual(["+people-confirm"])
    expect(byId(confirm, "root")).toMatchObject({ title: "Smazat vybrané záznamy (2)?" })
    expect(byId(confirm, "delete")?.action).toEqual({
      event: { name: "delete", context: { ids: ["1", "3"] } },
    })

    const deleted = await crud.onAction(
      action(CRUD_ACTIONS.delete, { ids: ["1", "3"] }, "people-confirm"),
      ctx
    )
    expect(surfaceOps(deleted)).toEqual(["-people-confirm"])
    expect(dataAt(deleted, "/table/selection")).toEqual([])
    expect(dataAt(deleted, "/table/rowCount")).toBe(1)
    expect(toastText(deleted)).toMatchObject({ text: "Smazané záznamy: 2.", tone: "success" })
    expect(await source.get("1")).toBeUndefined()
    expect(await source.get("3")).toBeUndefined()

    const en = peopleWithMenus()
    const enCtx = testContext("en")
    await en.start(enCtx)
    expect(
      toastText(
        await en.onAction(action(CRUD_ACTIONS.delete, { ids: ["1", "2"] }, "people-confirm"), enCtx)
      )
    ).toMatchObject({ text: "Records deleted: 2." })
  })

  it("ignores unknown menu items and empty selections", async () => {
    const crud = peopleWithMenus()
    const ctx = testContext("en")
    await crud.start(ctx)
    expect(
      await crud.onAction(action(CRUD_ACTIONS.rowMenu, { actionId: "other", rowKey: "1" }), ctx)
    ).toEqual([])
    expect(
      await crud.onAction(action(CRUD_ACTIONS.bulk, { actionId: "other", rowKeys: ["1"] }), ctx)
    ).toEqual([])
    expect(
      await crud.onAction(action(CRUD_ACTIONS.bulk, { actionId: "delete", rowKeys: [] }), ctx)
    ).toEqual([])
    expect(await crud.onAction(action(CRUD_ACTIONS.bulk, { actionId: "delete" }), ctx)).toEqual([])
    expect(
      toastText(await crud.onAction(action(CRUD_ACTIONS.rowMenu, { actionId: "delete" }), ctx))
    ).toMatchObject({ text: "The record does not exist.", tone: "warning" })
  })

  it("clears the selection after a delete from the editor when a menu is on", async () => {
    const crud = peopleWithMenus()
    const ctx = testContext("cs")
    await crud.start(ctx)
    await crud.onAction(action(CRUD_ACTIONS.open, { rowKey: "1" }), ctx)
    const deleted = await crud.onAction(
      action(CRUD_ACTIONS.delete, { id: "1" }, "people-editor"),
      ctx
    )
    expect(surfaceOps(deleted)).toEqual(["-people-editor"])
    expect(dataAt(deleted, "/table/selection")).toEqual([])
  })

  it("closes the confirmation and reloads when a bulk delete fails", async () => {
    const inner = seed()
    const source: DataSource = {
      ...inner,
      remove: (id) => {
        if (id === "2") throw new Error("locked")
        return inner.remove(id)
      },
    }
    const crud = peopleWithMenus(source)
    const ctx = testContext("en")
    await crud.start(ctx)
    const failed = await crud.onAction(
      action(CRUD_ACTIONS.delete, { ids: ["1", "2"] }, "people-confirm"),
      ctx
    )
    expect(surfaceOps(failed)).toEqual(["-people-confirm"])
    expect(dataAt(failed, "/table/selection")).toEqual([])
    expect(dataAt(failed, "/table/rowCount")).toBe(2)
    expect(toastText(failed)).toMatchObject({
      text: "The action failed: locked",
      tone: "danger",
    })
    expect(await inner.get("1")).toBeUndefined()
    expect(await inner.get("2")).toBeDefined()
  })

  it("adds custom row and bulk actions with localised labels and confirmations", async () => {
    for (const [lang, labels] of [
      [
        "cs",
        {
          archive: "Archivovat",
          title: "Archivovat záznam?",
          text: "Záznam se přesune do archivu.",
          cancel: "Zrušit",
          copy: "Kopírovat",
          export: "Exportovat",
          del: "Smazat",
          delSelected: "Smazat vybrané",
        },
      ],
      [
        "en",
        {
          archive: "Archive",
          title: "Archive the record?",
          text: "The record moves to the archive.",
          cancel: "Cancel",
          copy: "Copy",
          export: "Export",
          del: "Delete",
          delSelected: "Delete selected",
        },
      ],
    ] as const) {
      const { crud } = peopleWithActions({ rowMenu: true, bulkMenu: true })
      const table = byId(await crud.start(testContext(lang)), "table")
      expect(table).toMatchObject({
        rowMenuAction: { event: { name: "rowMenu", context: {} } },
        bulkAction: { event: { name: "bulk", context: {} } },
        selectable: true,
        selection: { "@path": "/table/selection" },
      })
      expect(table?.rowMenu).toEqual([
        {
          id: "archive",
          label: labels.archive,
          icon: "folder",
          tone: "warning",
          confirmation: {
            title: labels.title,
            text: labels.text,
            buttons: [
              { label: labels.cancel },
              { label: labels.archive, variant: "primary", confirm: true },
            ],
          },
        },
        { id: "copy", label: labels.copy },
        deleteItem(labels.del),
      ])
      expect(table?.bulkMenu).toEqual([
        { id: "export", label: labels.export },
        deleteItem(labels.delSelected),
      ])
    }

    // Custom actions alone add the menus, the selection and no Delete.
    const { crud } = peopleWithActions()
    const table = byId(await crud.start(testContext("en")), "table")
    expect((table?.rowMenu as { id: string }[]).map((item) => item.id)).toEqual(["archive", "copy"])
    expect((table?.bulkMenu as { id: string }[]).map((item) => item.id)).toEqual(["export"])
    expect(table).toMatchObject({ selectable: true, selection: { "@path": "/table/selection" } })
  })

  it("runs a custom row action with a confirmation and passes its reply through", async () => {
    const { crud, rowCalls } = peopleWithActions({ rowMenu: true })
    const ctx = testContext("en")
    await crud.start(ctx)
    const reply = await crud.onAction(
      action(CRUD_ACTIONS.rowMenu, {
        actionId: "archive",
        rowKey: 2,
        row: { id: "2", name: "Bára" },
      }),
      ctx
    )
    expect(rowCalls).toHaveLength(1)
    expect(rowCalls[0]).toMatchObject({ rowKey: "2", row: { id: "2", name: "Bára" } })
    expect(dataAt(reply, "/table/rowCount")).toBe(3)
    expect(dataAt(reply, "/table/rows")).toHaveLength(2)
    expect(dataAt(reply, "/table/selection")).toEqual([])
    expect(surfaceOps(reply)).toEqual(["-archived-2-en"])
  })

  it("runs a custom row action without a confirmation", async () => {
    const { crud, rowCalls } = peopleWithActions()
    const ctx = testContext("cs")
    const table = byId(await crud.start(ctx), "table")
    const copyItem = (table?.rowMenu as Record<string, unknown>[]).find((i) => i.id === "copy")
    expect(copyItem).not.toHaveProperty("confirmation")
    const reply = await crud.onAction(
      action(CRUD_ACTIONS.rowMenu, { actionId: "copy", rowKey: "1", row: "junk" }),
      ctx
    )
    expect(surfaceOps(reply)).toEqual(["-copied-1"])
    expect(rowCalls[0]).toMatchObject({ rowKey: "1", row: {} })
    // Without the built-in Delete, "delete" is an unknown item; an empty key is not found.
    expect(
      await crud.onAction(action(CRUD_ACTIONS.rowMenu, { actionId: "delete", rowKey: "1" }), ctx)
    ).toEqual([])
    expect(
      toastText(await crud.onAction(action(CRUD_ACTIONS.rowMenu, { actionId: "copy" }), ctx))
    ).toMatchObject({ text: "Záznam neexistuje.", tone: "warning" })
    expect(rowCalls).toHaveLength(1)
  })

  it("runs a custom bulk action with the deduplicated keys and the rows", async () => {
    const { crud, bulkCalls } = peopleWithActions({ bulkMenu: true })
    const ctx = testContext("cs")
    await crud.start(ctx)
    const reply = await crud.onAction(
      action(CRUD_ACTIONS.bulk, {
        actionId: "export",
        rowKeys: ["1", "3", "1", ""],
        rows: [{ id: "1" }, "junk", { id: "3" }],
      }),
      ctx
    )
    expect(bulkCalls).toHaveLength(1)
    expect(bulkCalls[0]?.rowKeys).toEqual(["1", "3"])
    expect(bulkCalls[0]?.rows).toEqual([{ id: "1" }, { id: "3" }])
    expect(reply).toEqual([
      {
        version: "1.0",
        updateDataModel: { surfaceId: "people", path: "/table/selection", value: [] },
      },
    ])
    expect(
      await crud.onAction(action(CRUD_ACTIONS.bulk, { actionId: "export", rowKeys: [] }), ctx)
    ).toEqual([])
    expect(bulkCalls).toHaveLength(1)
    // The built-in bulk Delete still opens its confirmation Window.
    const confirm = await crud.onAction(
      action(CRUD_ACTIONS.bulk, { actionId: "delete", rowKeys: ["1"] }),
      ctx
    )
    expect(surfaceOps(confirm)).toEqual(["+people-confirm"])
  })

  it("turns a failing custom action into the failure toast", async () => {
    const { crud } = peopleWithActions({
      rowActions: [
        {
          id: "boom",
          label: "Boom",
          handler: () => {
            throw new Error("nope")
          },
        },
      ],
    })
    const ctx = testContext("en")
    await crud.start(ctx)
    expect(
      toastText(
        await crud.onAction(action(CRUD_ACTIONS.rowMenu, { actionId: "boom", rowKey: "1" }), ctx)
      )
    ).toMatchObject({ text: "The action failed: nope", tone: "danger" })
  })

  it("refuses empty, duplicate and reserved custom action ids", () => {
    const handler = () => []
    const make = (extra: Partial<CrudResourceOptions>) => () =>
      crudResource({ name: "p", title: "P", source: seed(), fields, ...extra })
    expect(make({ rowActions: [{ id: "", label: "X", handler }] })).toThrow(/empty id/)
    expect(
      make({
        bulkActions: [
          { id: "a", label: "A", handler },
          { id: "a", label: "B", handler },
        ],
      })
    ).toThrow(/"a" twice/)
    expect(make({ rowActions: [{ id: "delete", label: "X", handler }] })).toThrow(/reserved/)
    expect(make({ rowActions: [{ id: "ok", label: "X", handler }] })).not.toThrow()
  })

  it("keeps the modal Window and the CheckBox by default", async () => {
    const crud = peopleWithMenus()
    const ctx = testContext("cs")
    const start = await crud.start(ctx)
    const table = byId(start, "table")
    expect(table).not.toHaveProperty("clickableColumns")
    for (const column of table?.columns as Record<string, unknown>[]) {
      expect(column).not.toHaveProperty("clickable")
    }
    const created = await crud.onAction(action(CRUD_ACTIONS.create), ctx)
    expect(byId(created, "root")).toMatchObject({ component: "Window", modal: true, width: 560 })
    expect(byId(created, "dialogTrigger")).toBeUndefined()
    expect(byId(created, "field_active")?.component).toBe("CheckBox")
    expect(dataAt(created, "/")).toEqual({ record: expect.anything(), errors: {} })
    const confirm = await crud.onAction(
      action(CRUD_ACTIONS.rowMenu, { actionId: "delete", rowKey: "1" }),
      ctx
    )
    expect(byId(confirm, "root")).toMatchObject({ component: "Window", modal: true, width: 420 })
    expect(byId(confirm, "dialogTrigger")).toBeUndefined()
    expect(dataAt(confirm, "/")).toBeUndefined()
  })

  for (const [lang, createTitle, editTitle] of [
    ["cs", "Lidé: nový záznam", "Lidé: úprava"],
    ["en", "People: new record", "People: edit"],
  ] as const) {
    it(`opens the editor in a Modal with a hidden trigger (${lang})`, async () => {
      const crud = crudResource({
        name: "people",
        title: { cs: "Lidé", en: "People" },
        source: seed(),
        fields,
        dialog: "modal",
      })
      const ctx = testContext(lang)
      await crud.start(ctx)
      const modalRoot = {
        component: "Modal",
        trigger: "dialogTrigger",
        content: "form",
        open: { "@path": "/dialog/open" },
        size: "md",
        closeAction: { event: { name: "close", context: {} } },
      }
      const created = await crud.onAction(action(CRUD_ACTIONS.create), ctx)
      expect(surfaceOps(created)).toEqual(["+people-editor"])
      expect(byId(created, "root")).toMatchObject({ ...modalRoot, title: createTitle })
      expect(byId(created, "root")).not.toHaveProperty("modal")
      expect(byId(created, "dialogTrigger")).toEqual({
        id: "dialogTrigger",
        component: "Text",
        text: "",
        visible: false,
      })
      expect(dataAt(created, "/")).toMatchObject({ dialog: { open: true }, errors: {} })
      const opened = await crud.onAction(action(CRUD_ACTIONS.open, { rowKey: "1" }), ctx)
      expect(byId(opened, "root")).toMatchObject({ ...modalRoot, title: editTitle })
      expect(dataAt(opened, "/")).toMatchObject({
        record: { id: "1", name: "Adam" },
        dialog: { open: true },
      })
      expect(
        surfaceOps(await crud.onAction(action(CRUD_ACTIONS.close, {}, "people-editor"), ctx))
      ).toEqual(["-people-editor"])
    })
  }

  for (const [lang, title] of [
    ["cs", "Smazat záznam?"],
    ["en", "Delete the record?"],
  ] as const) {
    it(`asks the Delete confirmation in a Modal (${lang})`, async () => {
      const source = seed()
      const crud = crudResource({
        name: "people",
        title: { cs: "Lidé", en: "People" },
        source,
        fields,
        rowMenu: true,
        dialog: "modal",
      })
      const ctx = testContext(lang)
      await crud.start(ctx)
      const confirm = await crud.onAction(
        action(CRUD_ACTIONS.rowMenu, { actionId: "delete", rowKey: "1" }),
        ctx
      )
      expect(surfaceOps(confirm)).toEqual(["+people-confirm"])
      expect(byId(confirm, "root")).toMatchObject({
        component: "Modal",
        trigger: "dialogTrigger",
        content: "confirmBody",
        open: { "@path": "/dialog/open" },
        size: "sm",
        title,
      })
      expect(byId(confirm, "dialogTrigger")).toMatchObject({ visible: false })
      expect(dataAt(confirm, "/")).toEqual({ dialog: { open: true } })
      expect(byId(confirm, "delete")).toMatchObject({
        variant: "destructive",
        action: { event: { name: "delete", context: { id: "1" } } },
      })
      const deleted = await crud.onAction(
        action(CRUD_ACTIONS.delete, { id: "1" }, "people-confirm"),
        ctx
      )
      expect(surfaceOps(deleted)).toEqual(["-people-confirm"])
      expect(await source.get("1")).toBeUndefined()
    })
  }

  for (const [lang, label] of [
    ["cs", "Aktivní"],
    ["en", "Active"],
  ] as const) {
    it(`renders a boolean field with widget "switch" as Switch (${lang})`, async () => {
      const crud = crudResource({
        name: "people",
        title: "Lidé",
        source: seed(),
        fields: [
          { key: "name", label: "Jméno" },
          {
            key: "active",
            label: { cs: "Aktivní", en: "Active" },
            type: "boolean",
            widget: "switch",
            required: true,
          },
          { key: "vip", label: "VIP", type: "boolean", widget: "checkbox" },
        ],
      })
      const opened = await crud.onAction(action(CRUD_ACTIONS.create), testContext(lang))
      expect(byId(opened, "field_active")).toEqual({
        id: "field_active",
        component: "Switch",
        label,
        value: { "@path": "/record/active" },
      })
      expect(byId(opened, "field_vip")?.component).toBe("CheckBox")
      expect(dataAt(opened, "/")).toMatchObject({ record: { active: false } })
    })
  }

  it("refuses a widget on a non-boolean field and a clickable field that is not listed", () => {
    const make = (field: CrudField) => () =>
      crudResource({ name: "x", title: "X", source: seed(), fields: [field] })
    expect(make({ key: "name", label: "N", widget: "switch" })).toThrow(
      /field "name" has widget "switch" but is not "boolean"/
    )
    expect(make({ key: "name", label: "N", clickable: true, list: false })).toThrow(
      /field "name" is clickable but not listed/
    )
    expect(make({ key: "a", label: "A", list: false, cellAction: { handler: () => [] } })).toThrow(
      /clickable but not listed/
    )
    expect(make({ key: "a", label: "A", type: "boolean", widget: "switch" })).not.toThrow()
  })

  it("marks clickable columns and opens the record on a click without a cellAction", async () => {
    const crud = crudResource({
      name: "people",
      title: "Lidé",
      source: seed(),
      fields: fields.map((field) => (field.key === "name" ? { ...field, clickable: true } : field)),
    })
    const ctx = testContext("cs")
    const table = byId(await crud.start(ctx), "table")
    expect(table?.clickableColumns).toBe(true)
    const columns = table?.columns as Record<string, unknown>[]
    expect(columns.find((column) => column.key === "name")).toMatchObject({ clickable: true })
    for (const column of columns.filter((column) => column.key !== "name")) {
      expect(column).not.toHaveProperty("clickable")
    }
    const opened = await crud.onAction(
      action(CRUD_ACTIONS.open, { rowKey: "1", row: { id: "1" }, column: "name" }),
      ctx
    )
    expect(surfaceOps(opened)).toEqual(["+people-editor"])
  })

  it("runs a cellAction without a confirmation at once", async () => {
    const { crud, calls } = peopleWithCell()
    const ctx = testContext("cs")
    const start = await crud.start(ctx)
    expect(byId(start, "table")?.clickableColumns).toBe(true)
    expect(
      (byId(start, "table")?.columns as Record<string, unknown>[]).find(
        (column) => column.key === "active"
      )
    ).toMatchObject({ clickable: true })
    const reply = await crud.onAction(
      action(CRUD_ACTIONS.open, {
        rowKey: "2",
        row: { id: "2", active: false },
        column: "active",
      }),
      ctx
    )
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({
      rowKey: "2",
      column: "active",
      row: { id: "2", active: false },
    })
    expect(surfaceOps(reply)).toEqual([])
    expect(dataAt(reply, "/table/rowCount")).toBe(3)
    const rowClick = await crud.onAction(action(CRUD_ACTIONS.open, { rowKey: "2" }), ctx)
    expect(surfaceOps(rowClick)).toEqual(["+people-editor"])
    const otherColumn = await crud.onAction(
      action(CRUD_ACTIONS.open, { rowKey: "2", column: "name" }),
      ctx
    )
    expect(surfaceOps(otherColumn)).toEqual(["+people-editor"])
    expect(calls).toHaveLength(1)
    expect(
      toastText(await crud.onAction(action(CRUD_ACTIONS.open, { column: "active" }), ctx))
    ).toMatchObject({ tone: "warning" })
    expect(calls).toHaveLength(1)
  })

  for (const [lang, title, text, label] of [
    ["cs", "Deaktivovat?", "Osoba přestane být aktivní.", "Deaktivovat"],
    ["en", "Deactivate?", "The person stops being active.", "Deactivate"],
  ] as const) {
    it(`asks a per-row cell confirmation on the server (${lang})`, async () => {
      const { crud, calls } = peopleWithCell({
        tone: "danger",
        confirmation: (row) => (row.active === true ? deactivate : undefined),
      })
      const ctx = testContext(lang)
      await crud.start(ctx)
      const context = { column: "active", rowKey: "1", row: { active: true } }
      const confirm = await crud.onAction(action(CRUD_ACTIONS.open, context), ctx)
      expect(calls).toHaveLength(0)
      expect(surfaceOps(confirm)).toEqual(["+people-confirm"])
      expect(byId(confirm, "root")).toMatchObject({ component: "Window", modal: true, title })
      expect(byId(confirm, "confirmText")).toMatchObject({ text })
      expect(byId(confirm, "confirmButtons")?.children).toEqual(["cancel", "accept"])
      expect(byId(confirm, "accept")).toMatchObject({
        component: "Button",
        child: "acceptText",
        variant: "destructive",
        action: {
          event: {
            name: "cell",
            context: { column: "active", rowKey: "1", row: { "@path": "/cell/row" } },
          },
        },
      })
      expect(byId(confirm, "acceptText")).toMatchObject({ text: label })
      expect(byId(confirm, "delete")).toBeUndefined()
      expect(dataAt(confirm, "/")).toEqual({ cell: { row: { active: true } } })

      const done = await crud.onAction(action(CRUD_ACTIONS.cell, context, "people-confirm"), ctx)
      expect(surfaceOps(done)).toEqual(["-people-confirm"])
      expect(done[0]).toEqual({ version: "1.0", deleteSurface: { surfaceId: "people-confirm" } })
      expect(calls).toHaveLength(1)
      expect(calls[0]).toMatchObject({ rowKey: "1", column: "active", row: { active: true } })
      expect(dataAt(done, "/table/rowCount")).toBe(3)

      const inactive = await crud.onAction(
        action(CRUD_ACTIONS.open, { column: "active", rowKey: "2", row: { active: false } }),
        ctx
      )
      expect(surfaceOps(inactive)).toEqual([])
      expect(calls).toHaveLength(2)
    })
  }

  it("ignores a stray cell action and reports a failing cell handler", async () => {
    const { crud, calls } = peopleWithCell({ confirmation: deactivate })
    const ctx = testContext("en")
    await crud.start(ctx)
    const context = { column: "active", rowKey: "1", row: { active: true } }
    const confirm = await crud.onAction(action(CRUD_ACTIONS.open, context), ctx)
    expect(byId(confirm, "accept")).toMatchObject({ variant: "primary" })
    expect(await crud.onAction(action(CRUD_ACTIONS.cell, context), ctx)).toEqual([])
    expect(
      await crud.onAction(
        action(CRUD_ACTIONS.cell, { ...context, column: "name" }, "people-confirm"),
        ctx
      )
    ).toEqual([])
    expect(calls).toHaveLength(0)
    const empty = await crud.onAction(
      action(CRUD_ACTIONS.cell, { column: "active" }, "people-confirm"),
      ctx
    )
    expect(surfaceOps(empty)).toEqual(["-people-confirm"])
    expect(toastText(empty)).toMatchObject({ tone: "warning" })

    const failing = peopleWithCell({
      confirmation: deactivate,
      handler: () => {
        throw new Error("boom")
      },
    }).crud
    await failing.start(ctx)
    const failed = await failing.onAction(action(CRUD_ACTIONS.cell, context, "people-confirm"), ctx)
    expect(surfaceOps(failed)).toEqual(["-people-confirm"])
    expect(toastText(failed)).toMatchObject({ text: "The action failed: boom", tone: "danger" })
    const direct = peopleWithCell({
      handler: () => {
        throw new Error("boom")
      },
    }).crud
    expect(toastText(await direct.onAction(action(CRUD_ACTIONS.open, context), ctx))).toMatchObject(
      { text: "The action failed: boom", tone: "danger" }
    )
  })

  it('asks the cell confirmation in a Modal with dialog "modal"', async () => {
    const { crud } = peopleWithCell({ confirmation: deactivate }, { dialog: "modal" })
    const ctx = testContext("cs")
    await crud.start(ctx)
    const confirm = await crud.onAction(
      action(CRUD_ACTIONS.open, { column: "active", rowKey: "1", row: { active: true } }),
      ctx
    )
    expect(byId(confirm, "root")).toMatchObject({
      component: "Modal",
      content: "confirmBody",
      size: "sm",
      title: "Deaktivovat?",
    })
    expect(dataAt(confirm, "/")).toEqual({
      cell: { row: { active: true } },
      dialog: { open: true },
    })
  })

  it("emits valid 1.0 messages", SLOW, async () => {
    const { validator } = await loadCatalogArtifacts()
    // Every batch is A2UI 1.0 and passes the 1.0 validation.
    const validateOutgoing = (
      batch: readonly AgentMessage[],
      catalog: A2uiValidator,
      options: ValidateOutgoingOptions
    ) => {
      expect(batch.map((message) => message.version)).toEqual(batch.map(() => "1.0"))
      validateBatch(batch, catalog, options)
    }
    const crud = people()
    const ctx = testContext("cs")
    validateOutgoing(await crud.start(ctx), validator, { force: true })
    validateOutgoing(
      await crud.onAction(action(CRUD_ACTIONS.open, { rowKey: "1" }), ctx),
      validator,
      {
        force: true,
      }
    )
    validateOutgoing(await crud.onAction(action(CRUD_ACTIONS.create), ctx), validator, {
      force: true,
    })
    const menus = peopleWithMenus()
    validateOutgoing(await menus.start(ctx), validator, { force: true })
    validateOutgoing(
      await menus.onAction(action(CRUD_ACTIONS.rowMenu, { actionId: "delete", rowKey: "1" }), ctx),
      validator,
      { force: true }
    )
    validateOutgoing(
      await menus.onAction(
        action(CRUD_ACTIONS.bulk, { actionId: "delete", rowKeys: ["1", "2"] }),
        ctx
      ),
      validator,
      { force: true }
    )
    validateOutgoing(
      await menus.onAction(action(CRUD_ACTIONS.delete, { ids: ["1", "2"] }, "people-confirm"), ctx),
      validator,
      { force: true }
    )
    const custom = peopleWithActions({
      rowMenu: true,
      bulkActions: [
        {
          id: "purge",
          label: { cs: "Vyčistit", en: "Purge" },
          icon: "delete",
          tone: "danger",
          confirmation: { title: "Purge?", text: "Gone.", confirmLabel: "Purge" },
          handler: () => [],
        },
        {
          id: "plain",
          label: "Plain",
          confirmation: { title: "Sure?", text: "Default buttons." },
          handler: () => [],
        },
      ],
    }).crud
    const customStart = await custom.start(ctx)
    expect(byId(customStart, "table")?.bulkMenu).toMatchObject([
      { confirmation: { buttons: [{}, { variant: "destructive", confirm: true }] } },
      { confirmation: expect.not.objectContaining({ buttons: expect.anything() }) },
    ])
    validateOutgoing(customStart, validator, { force: true })
    validateOutgoing(
      await custom.onAction(
        action(CRUD_ACTIONS.rowMenu, { actionId: "archive", rowKey: "1", row: { id: "1" } }),
        ctx
      ),
      validator,
      { force: true }
    )
    const native = peopleWithCell(
      { confirmation: deactivate, tone: "danger" },
      { dialog: "modal", rowMenu: true }
    ).crud
    validateOutgoing(await native.start(ctx), validator, { force: true })
    for (const payload of [
      action(CRUD_ACTIONS.create),
      action(CRUD_ACTIONS.open, { rowKey: "1" }),
      action(CRUD_ACTIONS.rowMenu, { actionId: "delete", rowKey: "1" }),
      action(CRUD_ACTIONS.open, { column: "active", rowKey: "1", row: { active: true } }),
    ]) {
      validateOutgoing(await native.onAction(payload, ctx), validator, { force: true })
    }
  })
})
