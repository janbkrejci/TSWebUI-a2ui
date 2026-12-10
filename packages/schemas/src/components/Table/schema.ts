import { type Static, Type } from "typebox"
import {
  ActionRef,
  ComponentId,
  Confirmation,
  componentSchema,
  DataBinding,
  DynamicBoolean,
  DynamicNumber,
  DynamicString,
  IconName,
  StringEnum,
  Tone,
} from "../../schema/common"
import { COLUMN_ALIGNS, COLUMN_TYPES, DEFAULT_COLUMN_WIDTH } from "./constants"

export * from "./constants"

export const TABLE_MODES = ["client", "server"] as const
export const SORT_DIRS = ["asc", "desc"] as const
export const FILTER_WIDGETS = ["combobox"] as const

export type TableMode = (typeof TABLE_MODES)[number]

/** One column of a Table (catalog.md C36 `TableColumn`). */
export const TableColumn = Type.Object(
  {
    key: Type.String({
      minLength: 1,
      description:
        "Row property shown in this column. A dotted key (`customer.name`) reads a nested value. Also the column id used by sorting, filters and query.",
    }),
    title: DynamicString({ description: "Header label of the column." }),
    type: Type.Optional(
      StringEnum(COLUMN_TYPES, {
        default: "text",
        description:
          'How the cell is formatted, sorted and filtered: text, number (locale grouping, decimalPlaces, tolerant string parsing), date, datetime (with seconds unless showSeconds is false), boolean (read-only switch), badge (the value as a Badge coloured by toneMap, or an array of strings as one Badge per element; sorted as text, an array as its elements joined with ", "), code (monospace text), avatar (an Avatar from a name or an image URL; never sortable) or progress (a fraction 0..1 as a bar with a percent; sorted and filtered as a number).',
      })
    ),
    sortable: Type.Optional(
      Type.Boolean({ default: true, description: "When false the column cannot be sorted." })
    ),
    filterable: Type.Optional(
      Type.Boolean({
        default: true,
        description: "When false the column has no filter and is skipped by the global search.",
      })
    ),
    visible: Type.Optional(
      Type.Boolean({
        default: true,
        description: "Initial visibility. The user can show the column from the column selector.",
      })
    ),
    unshowable: Type.Optional(
      Type.Boolean({
        default: false,
        description:
          "When true the column is never shown (dimmed in the column selector); its data still feeds search and filters.",
      })
    ),
    canBeCopied: Type.Optional(
      Type.Boolean({
        default: false,
        description: "Shows a copy-to-clipboard button when hovering the cell.",
      })
    ),
    copyOnly: Type.Optional(
      Type.Boolean({
        default: false,
        description: "Shows only a copy button; the value itself is hidden.",
      })
    ),
    clickable: Type.Optional(
      Type.Boolean({
        default: false,
        description:
          "Cells look like links and a click fires rowAction with `column` (needs table clickableColumns).",
      })
    ),
    width: Type.Optional(
      Type.Union([Type.Number({ minimum: 0 }), Type.String({ pattern: "^\\d+(\\.\\d+)?px$" })], {
        default: DEFAULT_COLUMN_WIDTH,
        description:
          'Column width in px: a number (150) or a string "<n>px" ("150px"). Default 200.',
      })
    ),
    grow: Type.Optional(
      Type.Boolean({
        default: false,
        description:
          "The column takes the width the other columns leave free; its width is then its minimum. Only the first growing column is honoured, and a pinned column keeps its width. A resize by the user fixes the width again.",
      })
    ),
    align: Type.Optional(
      StringEnum(COLUMN_ALIGNS, {
        default: "left",
        description: "Horizontal alignment of the header and the cells.",
      })
    ),
    decimalPlaces: Type.Optional(
      Type.Integer({
        minimum: 0,
        maximum: 20,
        default: 2,
        description: "Number of fraction digits shown for a number column. Default 2.",
      })
    ),
    currency: Type.Optional(
      Type.String({
        pattern: "^[A-Z]{3}$",
        description:
          "ISO 4217 code (e.g. CZK, EUR). A number column is then shown as currency with the code, never a symbol.",
      })
    ),
    toneMap: Type.Optional(
      Type.Record(Type.String(), Tone(), {
        description:
          "badge type: cell value (as text; each element of an array value) → Badge tone (neutral, info, success, warning, danger). Values not in the map use defaultTone.",
      })
    ),
    defaultTone: Type.Optional(
      Tone({
        default: "neutral",
        description: "badge type: tone of values not in toneMap. Default neutral.",
      })
    ),
    showSeconds: Type.Optional(
      Type.Boolean({
        default: true,
        description:
          "datetime type: false shows the time without seconds (cs `16. 10. 2026 14:30`), in the cell and its hover title. Default true.",
      })
    ),
    filterWidget: Type.Optional(
      StringEnum(FILTER_WIDGETS, {
        description:
          "Filter control: combobox is an exact-match pick list of the column's distinct values.",
      })
    ),
    filterOptions: Type.Optional(
      Type.Array(Type.String(), {
        description:
          "Values offered by the combobox filter. Required for combobox in server mode (no local values).",
      })
    ),
    cell: Type.Optional(
      ComponentId({
        description:
          "Component rendered in every cell instead of the built-in formatting; relative paths in it resolve against the row.",
      })
    ),
  },
  {
    additionalProperties: false,
    description: "A table column: row key, header title, type and display options.",
  }
)

export type TableColumnDef = Static<typeof TableColumn>

/** An item of rowMenu or bulkMenu. */
export const TableMenuItem = Type.Object(
  {
    id: Type.String({
      minLength: 1,
      description: "Item id, sent as `actionId` in the action context.",
    }),
    label: DynamicString({ description: "Menu item text." }),
    icon: Type.Optional(IconName({ description: "Icon shown before the label." })),
    tone: Type.Optional(Tone({ description: "Colour tone of the item (danger for destructive)." })),
    confirmation: Type.Optional(
      Confirmation({
        description:
          "Asks for confirmation before rowMenuAction / bulkAction is dispatched. The row (rowKey, row) or the selection (rowKeys, rows) is captured when the item is chosen and sent unchanged on confirm. A confirm button dispatches it; a button without confirm and with its own action dispatches only that action. Escape and Cancel close the dialog without dispatching. Without confirmation the item dispatches at once.",
      })
    ),
  },
  {
    additionalProperties: false,
    description: "A menu item: id, label, optional icon, tone and confirmation dialog.",
  }
)

export type TableMenuItemDef = Static<typeof TableMenuItem>

/** An item of rowActions: an icon button on each row (G7). */
export const TableRowAction = Type.Object(
  {
    icon: IconName({ description: "Icon of the button." }),
    label: DynamicString({ description: "Accessible name and tooltip of the button." }),
    tone: Type.Optional(Tone({ description: "Colour tone of the icon (danger for destructive)." })),
    action: ActionRef({
      description:
        "Fired on click. The context gets `key` (the row key, see rowKey) and `row` added.",
    }),
  },
  { additionalProperties: false, description: "An icon action button on each row." }
)

export type TableRowActionDef = Static<typeof TableRowAction>

const flag = (defaultValue: boolean, description: string) =>
  Type.Optional(Type.Boolean({ default: defaultValue, description }))

/** Props of Table (catalog.md C36). */
export const TableProps = Type.Object(
  {
    component: Type.Literal("Table"),
    columns: Type.Union([Type.Array(TableColumn), DataBinding()], {
      description: "Column definitions in display order, or a binding to such an array.",
    }),
    rows: DataBinding({
      description:
        "Binding to an array of row objects. Client mode: the full data set (sorted, filtered and paged locally). Server mode: the current page only.",
    }),
    rowKey: Type.Optional(
      Type.String({
        default: "id",
        description:
          "Row property that identifies a row (dotted keys allowed). Rows without a unique value fall back to their index.",
      })
    ),
    mode: Type.Optional(
      StringEnum(TABLE_MODES, {
        default: "client",
        description:
          "client: rows hold all data and the table sorts, filters and pages itself. server: rows hold one page; changes are written to query and sent with queryAction.",
      })
    ),
    title: Type.Optional(DynamicString({ description: "Heading shown above the table." })),
    showSearch: flag(true, "Shows the global search input in the toolbar."),
    searchPlaceholder: Type.Optional(
      DynamicString({
        description:
          "Placeholder and accessible name of the global search input. Defaults to the library text 'Search...'.",
      })
    ),
    showColumnSelector: flag(
      true,
      "Shows the column visibility selector (a 'Columns' button) in the toolbar."
    ),
    selectable: flag(true, "Shows a checkbox column for row selection."),
    selection: Type.Optional(
      DataBinding({
        description:
          "Two-way binding to the array of selected row keys (rowKey values, or the row index for rows without a usable key). Keys of rows not in rows are kept.",
      })
    ),
    sortable: flag(true, "Enables sorting by clicking column headers."),
    filterable: flag(
      true,
      "Shows the column filter row (see filterRowToggle and showFilterRow); false: no column filters at all."
    ),
    filterRowToggle: flag(
      false,
      "Shows a toggle button 'Column filters' (aria-pressed) in the toolbar that shows and hides the column filter row. Hiding the row clears the column filters, so no hidden filter stays active. Needs filterable. Without showFilterRow the row starts hidden."
    ),
    showFilterRow: Type.Optional(
      DataBinding({
        description:
          "Two-way binding to whether the column filter row shows (boolean); the toggle writes it. Absent: the row shows whenever filterable (with filterRowToggle: hidden until toggled). Bound to a missing value: hidden.",
      })
    ),
    filterRowAction: Type.Optional(
      ActionRef({
        description:
          "Fired when the user toggles the column filter row, after showFilterRow is written. The context gets `visible` (boolean) added.",
      })
    ),
    toolbar: Type.Optional(
      ComponentId({
        description:
          "ID of a component drawn in place of the table's own toolbar row (title, search, column selector, create button), typically a Column holding a Toolbar and a FilterChips. A Toolbar inside it receives the table's search (when showSearch and the Toolbar has no own search), appends the table's controls (column selector, filter row toggle, create button) after its end items, and is replaced by the selection bar while rows are selected for the bulk menu.",
      })
    ),
    paginated: flag(true, "Splits rows into pages with a pagination bar."),
    resizable: flag(true, "Lets the user resize columns by dragging the header edge."),
    reorderable: flag(true, "Lets the user move columns left and right from the header."),
    columnLayout: Type.Optional(
      DataBinding({
        description:
          "Two-way binding to the visible column keys in display order (string[]). A list sets visibility and order: listed keys show in that order, the others are hidden (unknown keys ignored, unhideable columns always shown); the column selector and header moves write the new list. Absent or null: the columns' own visible flags and declared order.",
      })
    ),
    clickableColumns: flag(false, "Enables clickable cells of columns marked clickable."),
    clickFilterColumns: Type.Optional(
      Type.Array(Type.String(), {
        description:
          "Column keys whose cell click sets that column's filter to the cell value instead of firing rowAction.",
      })
    ),
    pinnedColumnCount: Type.Optional(
      Type.Integer({
        minimum: 0,
        default: 0,
        description: "Number of leading data columns frozen while scrolling horizontally.",
      })
    ),
    stickyHeader: flag(false, "Keeps the header visible while scrolling; needs maxHeight."),
    maxHeight: Type.Optional(
      Type.Union([Type.Number({ minimum: 0 }), Type.String()], {
        description: "Maximum height of the table body area (px number or CSS length).",
      })
    ),
    unhideableColumns: Type.Optional(
      Type.Array(Type.String(), {
        default: [],
        description: "Column keys the user cannot hide in the column selector.",
      })
    ),
    pageSize: Type.Optional(
      Type.Integer({ minimum: 1, default: 10, description: "Initial number of rows per page." })
    ),
    pageSizeOptions: Type.Optional(
      Type.Array(Type.Integer({ minimum: 1 }), {
        default: [5, 10, 20, 50, 100],
        description:
          "Page sizes offered in the pagination bar. A single value is a fixed page size: no rows-per-page selector, it overrides pageSize (and is written to query.pageSize in server mode).",
      })
    ),
    predefinedFilters: Type.Optional(
      Type.Record(Type.String(), Type.String(), {
        description:
          "Initial column filters as {columnKey: filterExpression}, in the column filter language.",
      })
    ),
    defaultSorting: Type.Optional(
      Type.Array(
        Type.Object(
          {
            key: Type.String({ description: "Column key." }),
            dir: StringEnum(SORT_DIRS, { description: "Sort direction." }),
          },
          { additionalProperties: false }
        ),
        { description: "Initial sorting as [{key, dir}], first entry sorts first." }
      )
    ),
    emptyText: Type.Optional(
      DynamicString({
        description:
          "Text shown when there are no rows. Defaults to the library text 'No records found.'.",
      })
    ),
    rowAction: Type.Optional(
      ActionRef({
        description:
          "Action fired on row click or clickable cell click. The context gets `rowKey`, `row` and, for a cell click, `column` added. Rows are clickable only when set.",
      })
    ),
    rowMenu: Type.Optional(
      Type.Array(TableMenuItem, { description: "Items of the per-row ⋮ menu." })
    ),
    rowMenuAction: Type.Optional(
      ActionRef({
        description:
          "Action fired when a rowMenu item is chosen, after its confirmation dialog when it has one. The context gets `actionId`, `rowKey` and `row` added.",
      })
    ),
    rowActions: Type.Optional(
      Type.Array(TableRowAction, {
        description:
          "Icon buttons in a trailing column pinned to the right, one per item, on every row. A click does not fire rowAction. An empty array adds no column.",
      })
    ),
    bulkMenu: Type.Optional(
      Type.Array(TableMenuItem, {
        description:
          "Items of the menu for the selected rows. While rows are selected the toolbar shows the selection bar instead of its content: the count, this menu and 'Clear selection'.",
      })
    ),
    bulkAction: Type.Optional(
      ActionRef({
        description:
          "Action fired when a bulkMenu item is chosen, after its confirmation dialog when it has one. The context gets `actionId`, `rowKeys` and `rows` added.",
      })
    ),
    createAction: Type.Optional(
      ActionRef({
        description: "Shows a create button in the toolbar; this action is fired on click.",
      })
    ),
    createLabel: Type.Optional(
      DynamicString({
        description: "Text of the create button. Defaults to the library text 'New record'.",
      })
    ),
    query: Type.Optional(
      DataBinding({
        description:
          "Server mode (required there): two-way binding to {page (1-based), pageSize, sort: [{key, dir}], filters: {key: string}, search: string, selectionView?: selected|unselected, selectedKeys?: [key]}. A filter, search or selection view change resets page to 1; an empty query is filled with the defaults on mount. selectionView and selectedKeys are sent only while the selection view toggle is not on all rows: the agent keeps only the rows whose rowKey is (selected) or is not (unselected) in selectedKeys, after filters and search, before sort and paging, and rowCount counts them.",
      })
    ),
    rowCount: Type.Optional(
      DynamicNumber({
        description: "Server mode (required there): total number of rows across all pages.",
      })
    ),
    rowCountCapped: Type.Optional(
      DynamicBoolean({
        default: false,
        description:
          "Server mode: rowCount is a lower bound (more rows match, the server counted only up to it). The pager shows the count and the page count with '+', keeps Next enabled past the counted pages, disables Last and never clamps the page to rowCount.",
      })
    ),
    loading: Type.Optional(
      DynamicBoolean({
        default: false,
        description: "When true an overlay spinner covers the table and it is marked aria-busy.",
      })
    ),
    queryAction: Type.Optional(
      ActionRef({
        description:
          "Server mode (required there): action fired when the query changes. The context gets the whole `query` object added.",
      })
    ),
  },
  {
    description:
      "A data table with typed, locale-formatted columns. Client mode sorts, filters, searches and pages the bound rows locally; server mode sends query changes as actions.",
  }
)

export type TableDef = Static<typeof TableProps>

export const schema = componentSchema(TableProps)
