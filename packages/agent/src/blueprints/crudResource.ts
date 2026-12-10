/**
 * Blueprint `crudResource` (D41): list, detail, create and delete of one record type over a
 * `DataSource`. The main surface holds a server-mode Table (C36): its query goes to
 * `source.list`, a row click opens the record and the create button an empty one. The record opens
 * in a modal Window (C46) on its own surface with a Form (C35): Save writes through `source.create`
 * or `source.update`, Delete (with a confirmation) through `source.remove`. `FieldErrors` from the
 * source are shown at the fields; any other error as a toast. After a write the Window closes and
 * the Table reloads its current page. The last query of each session is the only per-session state.
 * With `rowMenu` or `bulkMenu` the Table gets a per-row menu or a menu for the selected rows, each
 * with Delete; it opens a confirmation Window on the surface `<name>-confirm`. After any delete the
 * Table selection is cleared and the page reloaded. `rowActions` and `bulkActions` add custom items
 * before Delete: each with an optional `confirmation`, which the Table asks on the
 * client (TableMenuItem `confirmation`), so the handler runs only after confirm; its messages are
 * the reply.
 * `dialog: "modal"` puts the editor and the confirmation into a Modal over the whole
 * page (a hidden trigger, opened through `/dialog/open`) instead of a modal Window. A field's
 * `widget: "switch"` renders a boolean as Switch; `clickable` or `cellAction` make its column
 * clickable, and a click on a cell with a `cellAction` runs it (after a confirmation asked on the
 * server when it has one) instead of opening the record.
 */
import type { AgentMessage } from "@tswebui/protocol/agent"
import type { ActionPayload, ComponentDef, JsonObject, JsonValue } from "@tswebui/protocol/types"
import { queryToJson, readQuery } from "@tswebui/schemas/components/Table/server-query"
import type { IconNameT, ToneT } from "@tswebui/schemas/schema/common"
import type { TableQuery, TableQueryColumn } from "@tswebui/schemas/table-query/types"
import { msg } from "../msg"
import { TOASTER_ID, toast, toasterDef } from "../toasts"
import type { Language, Scenario, ScenarioContext } from "../types"
import { type DataSource, FieldErrors, type Row } from "./dataSource"
import { blueprintStrings } from "./strings"
import { LOCALE_TAGS, type Text, textOf } from "./text"

export type CrudFieldType = "text" | "longText" | "email" | "number" | "date" | "boolean"

export interface CrudField {
  /** Record property. */
  readonly key: string
  readonly label: Text
  /** Input and column type (default "text"). */
  readonly type?: CrudFieldType
  readonly required?: boolean
  /** Shown but not editable in the form. */
  readonly readOnly?: boolean
  /** Shown as a Table column (default true). */
  readonly list?: boolean
  /** Shown in the form (default true). */
  readonly form?: boolean
  /** Input of a "boolean" field (default "checkbox"): "switch" renders the catalog Switch. */
  readonly widget?: "checkbox" | "switch"
  /** The column's cells are clickable; a click fires the row action with the column (default false). */
  readonly clickable?: boolean
  /** Runs on a click on this field's cell instead of opening the record; makes the column clickable. */
  readonly cellAction?: CrudCellAction
}

export interface CrudResourceOptions {
  /** Agent name and main surface id; the record Window is `<name>-editor`. */
  readonly name: string
  /** Title of the list and of the Window. */
  readonly title: Text
  readonly source: DataSource
  readonly fields: readonly CrudField[]
  /** Key field of the records (default "id"). */
  readonly key?: string
  /** Rows per page (default 20). */
  readonly pageSize?: number
  /** Adds a per-row menu with Delete (default false). */
  readonly rowMenu?: boolean
  /** Adds a menu for the selected rows with Delete (default false). */
  readonly bulkMenu?: boolean
  /**
   * Custom items of the per-row menu, in this order before Delete; any item adds the menu. Ids
   * are unique within the list and never "delete" (DELETE_ITEM_ID), else `crudResource` throws.
   */
  readonly rowActions?: readonly CrudRowAction[]
  /**
   * Custom items of the menu for the selected rows, in this order before Delete; any item adds
   * the menu and the selection. Ids as for `rowActions`.
   */
  readonly bulkActions?: readonly CrudBulkAction[]
  /**
   * How the editor and the confirmation open (default "window"): "window" a modal Window in the
   * app's window layer, "modal" a Modal over the whole page (centred, full-screen backdrop), opened
   * through `/dialog/open` with a hidden trigger.
   */
  readonly dialog?: "window" | "modal"
}

/** The confirmation dialog of a custom menu action, asked on the client before the handler runs. */
export interface CrudConfirmation {
  readonly title: Text
  readonly text: Text
  /**
   * Label of the confirm button; then the dialog shows the blueprint Cancel and this button
   * (destructive for a "danger" tone, else primary). Without it the library Cancel / Confirm pair.
   */
  readonly confirmLabel?: Text
}

/** Helpers a custom menu action may put into its reply. */
export interface CrudActionTools {
  /** The current page of the Table reloaded (rows and rowCount messages). */
  reload(): Promise<AgentMessage[]>
  /** Clears the Table selection. */
  clearSelection(): AgentMessage[]
}

export interface CrudRowActionInput extends CrudActionTools {
  /** The row key as the record id. */
  readonly rowKey: string
  readonly row: Row
}

export interface CrudBulkActionInput extends CrudActionTools {
  /** The selected keys, deduplicated, never empty. */
  readonly rowKeys: readonly string[]
  /** The selected rows the client has (the current page). */
  readonly rows: readonly Row[]
}

export interface CrudMenuActionBase {
  /** Item id, sent back as `actionId`. */
  readonly id: string
  readonly label: Text
  readonly icon?: IconNameT
  readonly tone?: ToneT
  /** Asks first; without it the item runs at once. */
  readonly confirmation?: CrudConfirmation
}

/** A custom item of the per-row menu. A thrown error becomes the failure toast. */
export interface CrudRowAction extends CrudMenuActionBase {
  handler(input: CrudRowActionInput, ctx: ScenarioContext): AgentMessage[] | Promise<AgentMessage[]>
}

/** A custom item of the bulk menu. A thrown error becomes the failure toast. */
export interface CrudBulkAction extends CrudMenuActionBase {
  handler(
    input: CrudBulkActionInput,
    ctx: ScenarioContext
  ): AgentMessage[] | Promise<AgentMessage[]>
}

export interface CrudCellActionInput extends CrudActionTools {
  /** The row key as the record id. */
  readonly rowKey: string
  readonly row: Row
  /** The clicked field's key. */
  readonly column: string
}

/** Confirmation of a cell click, asked on the server in the confirmation dialog. */
export interface CrudCellConfirmation {
  readonly title: Text
  readonly text: Text
  readonly confirmLabel: Text
}

/** What a click on a clickable cell does. A thrown error becomes the failure toast. */
export interface CrudCellAction {
  /** "danger" makes the confirm button destructive, else primary. */
  readonly tone?: ToneT
  /** Asked first; a function decides per row (undefined: run at once). */
  readonly confirmation?: CrudCellConfirmation | ((row: Row) => CrudCellConfirmation | undefined)
  handler(
    input: CrudCellActionInput,
    ctx: ScenarioContext
  ): AgentMessage[] | Promise<AgentMessage[]>
}

export const CRUD_ACTIONS = {
  query: "query",
  open: "open",
  create: "create",
  save: "save",
  delete: "delete",
  close: "close",
  rowMenu: "rowMenu",
  bulk: "bulk",
  cell: "cell",
} as const

export const ROWS_PATH = "/table/rows"
export const QUERY_PATH = "/table/query"
export const ROW_COUNT_PATH = "/table/rowCount"
export const RECORD_PATH = "/record"
export const ERRORS_PATH = "/errors"
export const SELECTION_PATH = "/table/selection"
/** Id of the Delete item of the row and bulk menus, sent back as `actionId`. */
export const DELETE_ITEM_ID = "delete"
/** Data path of the clicked row on the confirmation surface of a cell action. */
export const CELL_ROW_PATH = "/cell/row"
/** Data path of the Modal's `open` when `dialog` is "modal". */
export const DIALOG_OPEN_PATH = "/dialog/open"
/** Id of the hidden trigger the Modal requires when `dialog` is "modal". */
export const DIALOG_TRIGGER_ID = "dialogTrigger"
/** Largest page a client may request. */
export const MAX_PAGE_SIZE = 100

const COLUMN_TYPES: Readonly<Record<CrudFieldType, TableQueryColumn["type"]>> = {
  text: "text",
  longText: "text",
  email: "text",
  number: "number",
  date: "date",
  boolean: "boolean",
}

const event = (name: string, context: JsonObject = {}): JsonObject => ({
  event: { name, context },
})

const isObject = (value: JsonValue | undefined): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

/** A row key as the record id; anything but a string or a number is "". */
const keyText = (value: JsonValue | undefined): string =>
  typeof value === "string" ? value : typeof value === "number" ? String(value) : ""

/** Throws on an empty, duplicate or reserved id of a custom menu action list. */
function checkActionIds(actions: readonly CrudMenuActionBase[], where: string): void {
  const seen = new Set<string>()
  for (const action of actions) {
    if (action.id === "") throw new Error(`crudResource: ${where} has an item with an empty id`)
    if (action.id === DELETE_ITEM_ID) {
      throw new Error(`crudResource: ${where} id "${DELETE_ITEM_ID}" is reserved for Delete`)
    }
    if (seen.has(action.id)) {
      throw new Error(`crudResource: ${where} has the id "${action.id}" twice`)
    }
    seen.add(action.id)
  }
}

/** Throws on a `widget` of a non-boolean field and on a clickable field that is not listed. */
function checkFields(fields: readonly CrudField[]): void {
  for (const field of fields) {
    if (field.widget !== undefined && (field.type ?? "text") !== "boolean") {
      throw new Error(
        `crudResource: field "${field.key}" has widget "${field.widget}" but is not "boolean"`
      )
    }
    if (isClickable(field) && field.list === false) {
      throw new Error(`crudResource: field "${field.key}" is clickable but not listed`)
    }
  }
}

const isClickable = (field: CrudField): boolean =>
  field.clickable === true || field.cellAction !== undefined

/** The confirmation dialog: its title, text and confirm button. */
interface ConfirmSpec {
  readonly title: string
  readonly text: string
  readonly button: {
    readonly id: string
    readonly label: string
    readonly variant: "primary" | "destructive"
    readonly action: JsonObject
  }
  /** Data of the confirmation surface beside the dialog state (the clicked row of a cell). */
  readonly data?: JsonObject
}

/** Builds the agent of one record type. */
export function crudResource(options: CrudResourceOptions): Scenario {
  const surfaceId = options.name
  const editorId = `${options.name}-editor`
  const confirmId = `${options.name}-confirm`
  const rowActions = options.rowActions ?? []
  const bulkActions = options.bulkActions ?? []
  checkActionIds(rowActions, "rowActions")
  checkActionIds(bulkActions, "bulkActions")
  checkFields(options.fields)
  const modal = options.dialog === "modal"
  const cellFields = new Map<string, CrudField & { readonly cellAction: CrudCellAction }>()
  for (const field of options.fields) {
    const { cellAction } = field
    if (cellAction !== undefined) cellFields.set(field.key, { ...field, cellAction })
  }
  const rowDelete = options.rowMenu === true
  const bulkDelete = options.bulkMenu === true
  const rowMenu = rowDelete || rowActions.length > 0
  const bulkMenu = bulkDelete || bulkActions.length > 0
  const withSelection = rowMenu || bulkMenu
  const key = options.key ?? "id"
  const pageSize = options.pageSize ?? 20
  const listFields = options.fields.filter((field) => field.list !== false)
  const anyClickable = listFields.some(isClickable)
  const formFields = options.fields.filter((field) => field.form !== false)
  const columns: TableQueryColumn[] = listFields.map((field) => ({
    key: field.key,
    type: COLUMN_TYPES[field.type ?? "text"],
  }))
  const queries = new Map<string, TableQuery>()

  const defaultQuery = (): TableQuery => ({
    page: 1,
    pageSize,
    sort: [],
    filters: {},
    search: "",
  })
  const normalize = (raw: JsonValue | undefined): TableQuery => {
    const query = readQuery(raw, pageSize).query ?? defaultQuery()
    return query.pageSize > MAX_PAGE_SIZE ? { ...query, pageSize: MAX_PAGE_SIZE } : query
  }
  const remember = (ctx: ScenarioContext, query: TableQuery): void => {
    if (ctx.signal.aborted) return
    const { sessionId } = ctx
    if (!queries.has(sessionId)) {
      ctx.signal.addEventListener("abort", () => queries.delete(sessionId), { once: true })
    }
    queries.set(sessionId, query)
  }

  const listRows = (query: TableQuery, lang: Language) =>
    options.source.list({ query, columns, locale: LOCALE_TAGS[lang] })

  async function rowsData(query: TableQuery, lang: Language): Promise<AgentMessage[]> {
    const { rows, total } = await listRows(query, lang)
    return [msg.data(surfaceId, ROWS_PATH, [...rows]), msg.data(surfaceId, ROW_COUNT_PATH, total)]
  }

  /** A custom action as a TableMenuItem in `lang`. */
  function menuItem(action: CrudMenuActionBase, lang: Language): JsonObject {
    const t = blueprintStrings(lang)
    const { confirmation } = action
    return {
      id: action.id,
      label: textOf(action.label, lang),
      ...(action.icon === undefined ? {} : { icon: action.icon }),
      ...(action.tone === undefined ? {} : { tone: action.tone }),
      ...(confirmation === undefined
        ? {}
        : {
            confirmation: {
              title: textOf(confirmation.title, lang),
              text: textOf(confirmation.text, lang),
              ...(confirmation.confirmLabel === undefined
                ? {}
                : {
                    buttons: [
                      { label: t.cancel },
                      {
                        label: textOf(confirmation.confirmLabel, lang),
                        variant: action.tone === "danger" ? "destructive" : "primary",
                        confirm: true,
                      },
                    ],
                  }),
            },
          }),
    }
  }

  function listComponents(lang: Language): ComponentDef[] {
    const t = blueprintStrings(lang)
    const title = textOf(options.title, lang)
    return [
      { id: "root", component: "Column", gap: "md", children: ["table", TOASTER_ID] },
      {
        id: "table",
        component: "Table",
        mode: "server",
        title,
        "@accessibility": { label: title },
        rows: { "@path": ROWS_PATH },
        rowKey: key,
        query: { "@path": QUERY_PATH },
        rowCount: { "@path": ROW_COUNT_PATH },
        queryAction: event(CRUD_ACTIONS.query),
        rowAction: event(CRUD_ACTIONS.open),
        createAction: event(CRUD_ACTIONS.create),
        ...(withSelection ? { selection: { "@path": SELECTION_PATH } } : {}),
        ...(rowMenu
          ? {
              rowMenu: [
                ...rowActions.map((action) => menuItem(action, lang)),
                ...(rowDelete
                  ? [{ id: DELETE_ITEM_ID, label: t.delete, icon: "delete", tone: "danger" }]
                  : []),
              ],
              rowMenuAction: event(CRUD_ACTIONS.rowMenu),
            }
          : {}),
        ...(bulkMenu
          ? {
              selectable: true,
              bulkMenu: [
                ...bulkActions.map((action) => menuItem(action, lang)),
                ...(bulkDelete
                  ? [
                      {
                        id: DELETE_ITEM_ID,
                        label: t.deleteSelected,
                        icon: "delete",
                        tone: "danger",
                      },
                    ]
                  : []),
              ],
              bulkAction: event(CRUD_ACTIONS.bulk),
            }
          : {}),
        showSearch: true,
        sortable: true,
        filterable: true,
        paginated: true,
        pageSize,
        ...(anyClickable ? { clickableColumns: true } : {}),
        columns: listFields.map((field) => ({
          key: field.key,
          title: textOf(field.label, lang),
          type: COLUMN_TYPES[field.type ?? "text"] ?? "text",
          ...(isClickable(field) ? { clickable: true } : {}),
        })),
      },
      toasterDef(TOASTER_ID, t.toastsLabelOf(title)),
    ]
  }

  function input(field: CrudField, lang: Language): ComponentDef {
    const base: ComponentDef = {
      id: `field_${field.key}`,
      component: "TextField",
      label: textOf(field.label, lang),
      value: { "@path": `${RECORD_PATH}/${field.key}` },
      ...(field.required === true ? { required: true } : {}),
      ...(field.readOnly === true ? { readOnly: true } : {}),
    }
    switch (field.type ?? "text") {
      case "longText":
        return { ...base, variant: "longText" }
      case "email":
        return { ...base, inputType: "email" }
      case "number":
        return { ...base, component: "NumberField" }
      case "date":
        return { ...base, component: "DateTimeInput", enableDate: true }
      case "boolean": {
        const { required: _required, ...rest } = base
        return { ...rest, component: field.widget === "switch" ? "Switch" : "CheckBox" }
      }
      default:
        return base
    }
  }

  /** The dialog root around `child`: a modal Window, or a Modal with its hidden trigger. */
  function dialogRoot(
    title: string,
    child: string,
    width: number,
    size: "sm" | "md"
  ): ComponentDef[] {
    if (!modal) {
      return [
        {
          id: "root",
          component: "Window",
          modal: true,
          title,
          child,
          width,
          closeAction: event(CRUD_ACTIONS.close),
        },
      ]
    }
    return [
      {
        id: "root",
        component: "Modal",
        trigger: DIALOG_TRIGGER_ID,
        content: child,
        open: { "@path": DIALOG_OPEN_PATH },
        title,
        size,
        closeAction: event(CRUD_ACTIONS.close),
      },
      { id: DIALOG_TRIGGER_ID, component: "Text", text: "", visible: false },
    ]
  }

  function editorComponents(lang: Language, id: string | undefined): ComponentDef[] {
    const t = blueprintStrings(lang)
    const title = textOf(options.title, lang)
    const mode: JsonObject = id === undefined ? {} : { id }
    const footer: JsonObject[] = [
      ...(id === undefined ? [] : [{ child: "delete", position: "start" }]),
      { child: "cancel", position: "end" },
      { child: "save", position: "end" },
    ]
    return [
      ...dialogRoot(
        id === undefined ? t.createTitle(title) : t.editTitle(title),
        "form",
        560,
        "md"
      ),
      {
        id: "form",
        component: "Form",
        dataPath: RECORD_PATH,
        errors: { "@path": ERRORS_PATH },
        rows: formFields.map((field) => ({ items: [{ child: `field_${field.key}` }] })),
        footer,
      },
      ...formFields.map((field) => input(field, lang)),
      {
        id: "save",
        component: "Button",
        child: "saveText",
        variant: "primary",
        formRole: "submit",
        action: event(CRUD_ACTIONS.save, mode),
      },
      { id: "saveText", component: "Text", text: t.save },
      {
        id: "cancel",
        component: "Button",
        child: "cancelText",
        formRole: "cancel",
        action: event(CRUD_ACTIONS.close),
      },
      { id: "cancelText", component: "Text", text: t.cancel },
      ...(id === undefined
        ? []
        : [
            {
              id: "delete",
              component: "Button",
              child: "deleteText",
              variant: "destructive",
              action: event(CRUD_ACTIONS.delete, mode),
              confirmation: { title: t.confirmDeleteTitle, text: t.confirmDeleteText },
            },
            { id: "deleteText", component: "Text", text: t.delete },
          ]),
    ]
  }

  function confirmComponents(lang: Language, spec: ConfirmSpec): ComponentDef[] {
    const t = blueprintStrings(lang)
    const { button } = spec
    return [
      ...dialogRoot(spec.title, "confirmBody", 420, "sm"),
      {
        id: "confirmBody",
        component: "Column",
        gap: "md",
        children: ["confirmText", "confirmButtons"],
      },
      { id: "confirmText", component: "Text", text: spec.text },
      {
        id: "confirmButtons",
        component: "Row",
        justify: "end",
        gap: "sm",
        children: ["cancel", button.id],
      },
      {
        id: "cancel",
        component: "Button",
        child: "cancelText",
        action: event(CRUD_ACTIONS.close),
      },
      { id: "cancelText", component: "Text", text: t.cancel },
      {
        id: button.id,
        component: "Button",
        child: `${button.id}Text`,
        variant: button.variant,
        action: button.action,
      },
      { id: `${button.id}Text`, component: "Text", text: button.label },
    ]
  }

  const openConfirm = (lang: Language, spec: ConfirmSpec): AgentMessage[] => {
    const data: JsonObject = { ...spec.data, ...(modal ? { dialog: { open: true } } : {}) }
    return [
      msg.surface(confirmId, {
        components: confirmComponents(lang, spec),
        ...(Object.keys(data).length > 0 ? { dataModel: data } : {}),
      }),
    ]
  }

  /** The Delete confirmation of the row and bulk menus. */
  const deleteConfirm = (lang: Language, title: string, context: JsonObject): AgentMessage[] => {
    const t = blueprintStrings(lang)
    return openConfirm(lang, {
      title,
      text: t.confirmDeleteText,
      button: {
        id: "delete",
        label: t.delete,
        variant: "destructive",
        action: event(CRUD_ACTIONS.delete, context),
      },
    })
  }

  const emptyRecord = (): Row => {
    const record: Row = {}
    for (const field of formFields) {
      const type = field.type ?? "text"
      if (type === "boolean") record[field.key] = false
      else if (type !== "number") record[field.key] = ""
    }
    return record
  }

  const openEditor = (lang: Language, record: Row, id: string | undefined): AgentMessage[] => [
    msg.surface(editorId, {
      components: editorComponents(lang, id),
      dataModel: { record, errors: {}, ...(modal ? { dialog: { open: true } } : {}) },
    }),
  ]

  const reload = (ctx: ScenarioContext): Promise<AgentMessage[]> =>
    rowsData(queries.get(ctx.sessionId) ?? defaultQuery(), ctx.locale)

  const failure = (lang: Language, error: unknown): AgentMessage[] => [
    toast(surfaceId, blueprintStrings(lang).failed(errorText(error)), "danger"),
  ]

  async function open(context: JsonObject, ctx: ScenarioContext): Promise<AgentMessage[]> {
    const cellField = cellFields.get(keyText(context.column))
    if (cellField !== undefined) return await cellClick(cellField, context, ctx)
    const id = keyText(context.rowKey)
    const record = id === "" ? undefined : await options.source.get(id)
    if (record === undefined) {
      return [toast(surfaceId, blueprintStrings(ctx.locale).notFound, "warning")]
    }
    return openEditor(ctx.locale, record, id)
  }

  async function save(context: JsonObject, ctx: ScenarioContext): Promise<AgentMessage[]> {
    const t = blueprintStrings(ctx.locale)
    const values: Row = isObject(context.data) ? context.data : {}
    const id = typeof context.id === "string" ? context.id : undefined
    try {
      if (id === undefined) await options.source.create(values)
      else await options.source.update(id, values)
    } catch (error) {
      if (!(error instanceof FieldErrors)) return failure(ctx.locale, error)
      const errors: JsonObject = {}
      for (const [field, message] of Object.entries(error.errors)) {
        errors[`${RECORD_PATH}/${field}`] = message
      }
      return [msg.data(editorId, ERRORS_PATH, errors)]
    }
    return [
      msg.del(editorId),
      ...(await reload(ctx)),
      toast(surfaceId, id === undefined ? t.created : t.saved),
    ]
  }

  const tools = (ctx: ScenarioContext): CrudActionTools => ({
    reload: () => reload(ctx),
    clearSelection: () => [msg.data(surfaceId, SELECTION_PATH, [])],
  })

  /** A click on a cell of a field with a `cellAction`: its confirmation first, else the handler. */
  async function cellClick(
    field: CrudField & { readonly cellAction: CrudCellAction },
    context: JsonObject,
    ctx: ScenarioContext
  ): Promise<AgentMessage[]> {
    const id = keyText(context.rowKey)
    if (id === "") return [toast(surfaceId, blueprintStrings(ctx.locale).notFound, "warning")]
    const row: Row = isObject(context.row) ? context.row : {}
    const { cellAction } = field
    const confirmation =
      typeof cellAction.confirmation === "function"
        ? cellAction.confirmation(row)
        : cellAction.confirmation
    if (confirmation === undefined) {
      return await cellAction.handler({ rowKey: id, row, column: field.key, ...tools(ctx) }, ctx)
    }
    const lang = ctx.locale
    return openConfirm(lang, {
      title: textOf(confirmation.title, lang),
      text: textOf(confirmation.text, lang),
      button: {
        id: "accept",
        label: textOf(confirmation.confirmLabel, lang),
        variant: cellAction.tone === "danger" ? "destructive" : "primary",
        // An action context holds no objects, so the row is bound from the surface's data.
        action: event(CRUD_ACTIONS.cell, {
          column: field.key,
          rowKey: id,
          row: { "@path": CELL_ROW_PATH },
        }),
      },
      data: { cell: { row } },
    })
  }

  /** The confirmed cell action, sent from the confirmation dialog. */
  async function cellConfirmed(
    action: ActionPayload,
    ctx: ScenarioContext
  ): Promise<AgentMessage[]> {
    if (action.surfaceId !== confirmId) return []
    const { context } = action
    const field = cellFields.get(keyText(context.column))
    if (field === undefined) return []
    const closing = msg.del(confirmId)
    const id = keyText(context.rowKey)
    if (id === "") {
      return [closing, toast(surfaceId, blueprintStrings(ctx.locale).notFound, "warning")]
    }
    const row: Row = isObject(context.row) ? context.row : {}
    try {
      const reply = await field.cellAction.handler(
        { rowKey: id, row, column: field.key, ...tools(ctx) },
        ctx
      )
      return [closing, ...reply]
    } catch (error) {
      return [closing, ...failure(ctx.locale, error)]
    }
  }

  async function rowMenuAction(context: JsonObject, ctx: ScenarioContext): Promise<AgentMessage[]> {
    const isDelete = rowDelete && context.actionId === DELETE_ITEM_ID
    const custom = rowActions.find((action) => action.id === context.actionId)
    if (!isDelete && custom === undefined) return []
    const t = blueprintStrings(ctx.locale)
    const id = keyText(context.rowKey)
    if (id === "") return [toast(surfaceId, t.notFound, "warning")]
    if (custom === undefined) return deleteConfirm(ctx.locale, t.confirmDeleteTitle, { id })
    const row: Row = isObject(context.row) ? context.row : {}
    return await custom.handler({ rowKey: id, row, ...tools(ctx) }, ctx)
  }

  const keysOf = (value: JsonValue | undefined): string[] =>
    Array.isArray(value) ? [...new Set(value.map(keyText).filter((id) => id !== ""))] : []

  async function bulkAction(context: JsonObject, ctx: ScenarioContext): Promise<AgentMessage[]> {
    const isDelete = bulkDelete && context.actionId === DELETE_ITEM_ID
    const custom = bulkActions.find((action) => action.id === context.actionId)
    if (!isDelete && custom === undefined) return []
    const ids = keysOf(context.rowKeys)
    if (ids.length === 0) return []
    if (custom !== undefined) {
      const rows = Array.isArray(context.rows) ? context.rows.filter(isObject) : []
      return await custom.handler({ rowKeys: ids, rows, ...tools(ctx) }, ctx)
    }
    return deleteConfirm(
      ctx.locale,
      blueprintStrings(ctx.locale).confirmDeleteManyTitle(ids.length),
      {
        ids,
      }
    )
  }

  async function remove(action: ActionPayload, ctx: ScenarioContext): Promise<AgentMessage[]> {
    const { context } = action
    const ids = Array.isArray(context.ids)
      ? keysOf(context.ids)
      : [typeof context.id === "string" ? context.id : ""]
    const closing =
      action.surfaceId === editorId || action.surfaceId === confirmId
        ? [msg.del(action.surfaceId)]
        : []
    const cleared = withSelection ? [msg.data(surfaceId, SELECTION_PATH, [])] : []
    try {
      for (const id of ids) await options.source.remove(id)
    } catch (error) {
      if (action.surfaceId === editorId) return failure(ctx.locale, error)
      return [...closing, ...cleared, ...(await reload(ctx)), ...failure(ctx.locale, error)]
    }
    const t = blueprintStrings(ctx.locale)
    return [
      ...closing,
      ...cleared,
      ...(await reload(ctx)),
      toast(surfaceId, ids.length > 1 ? t.deletedMany(ids.length) : t.deleted),
    ]
  }

  async function onAction(action: ActionPayload, ctx: ScenarioContext): Promise<AgentMessage[]> {
    try {
      switch (action.name) {
        case CRUD_ACTIONS.query: {
          const query = normalize(action.context.query)
          remember(ctx, query)
          return await rowsData(query, ctx.locale)
        }
        case CRUD_ACTIONS.open:
          return await open(action.context, ctx)
        case CRUD_ACTIONS.create:
          return openEditor(ctx.locale, emptyRecord(), undefined)
        case CRUD_ACTIONS.save:
          return await save(action.context, ctx)
        case CRUD_ACTIONS.delete:
          return await remove(action, ctx)
        case CRUD_ACTIONS.rowMenu:
          return await rowMenuAction(action.context, ctx)
        case CRUD_ACTIONS.bulk:
          return await bulkAction(action.context, ctx)
        case CRUD_ACTIONS.cell:
          return await cellConfirmed(action, ctx)
        case CRUD_ACTIONS.close:
          return action.surfaceId === editorId || action.surfaceId === confirmId
            ? [msg.del(action.surfaceId)]
            : []
        default:
          return []
      }
    } catch (error) {
      return failure(ctx.locale, error)
    }
  }

  return {
    name: options.name,
    async start(ctx) {
      const query = defaultQuery()
      remember(ctx, query)
      const { rows, total } = await listRows(query, ctx.locale)
      return [
        msg.surface(surfaceId, {
          components: listComponents(ctx.locale),
          dataModel: {
            table: {
              query: queryToJson(query),
              rows: [...rows],
              rowCount: total,
              ...(withSelection ? { selection: [] } : {}),
            },
            toasts: [],
          },
        }),
      ]
    },
    onAction,
  }
}
