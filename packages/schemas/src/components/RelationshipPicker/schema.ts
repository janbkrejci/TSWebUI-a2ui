import { type Static, Type } from "typebox"
import {
  ActionRef,
  ComponentId,
  Confirmation,
  componentSchema,
  DataBinding,
  DynamicBoolean,
  DynamicString,
  DynamicValue,
  fieldBaseProps,
  IconName,
  StringEnum,
  Tone,
} from "../../schema/common"

export * from "./constants"

// A schema.ts may import no other component (discover.test.ts), so the Table column
// and menu item schemas are mirrored here. RelationshipPicker.test.tsx asserts they equal
// Table/schema.ts.
/** One column of a Table (catalog.md C36 `TableColumn`). */
export const PickerTableColumn = Type.Object(
  {
    key: Type.String({
      minLength: 1,
      description:
        "Row property shown in this column. A dotted key (`customer.name`) reads a nested value. Also the column id used by sorting, filters and query.",
    }),
    title: DynamicString({ description: "Header label of the column." }),
    type: Type.Optional(
      StringEnum(
        [
          "text",
          "number",
          "date",
          "datetime",
          "boolean",
          "badge",
          "code",
          "avatar",
          "progress",
        ] as const,
        {
          default: "text",
          description:
            'How the cell is formatted, sorted and filtered: text, number (locale grouping, decimalPlaces, tolerant string parsing), date, datetime (with seconds unless showSeconds is false), boolean (read-only switch), badge (the value as a Badge coloured by toneMap, or an array of strings as one Badge per element; sorted as text, an array as its elements joined with ", "), code (monospace text), avatar (an Avatar from a name or an image URL; never sortable) or progress (a fraction 0..1 as a bar with a percent; sorted and filtered as a number).',
        }
      )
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
        default: 200,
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
      StringEnum(["left", "center", "right"] as const, {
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
      StringEnum(["combobox"] as const, {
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

/** An item of rowMenu or bulkMenu. */
export const PickerTableMenuItem = Type.Object(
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

export const RELATIONSHIP_MODES = ["single", "multiple"] as const
export const RELATIONSHIP_VARIANTS = ["dialog", "dropdown"] as const

// All FB props apply (catalog.md C33). `placeholder` gets a RelationshipPicker description.
const { placeholder: _placeholder, ...pickerFieldProps } = fieldBaseProps

const flag = (description: string) => Type.Optional(Type.Boolean({ description }))

const RelationshipPickerProps = Type.Object(
  {
    component: Type.Literal("RelationshipPicker"),
    label: Type.Optional(
      DynamicString({
        description: "The label shown above the picker; it is also the control's accessible name.",
      })
    ),
    value: Type.Optional(
      DynamicValue({
        default: null,
        description:
          "The selected record id (single mode) or an array of ids (multiple mode): the valueField of the chosen records. Bind it to a data path. Empty is null in single mode and [] in multiple mode.",
      })
    ),
    options: Type.Union(
      [
        Type.Array(Type.Record(Type.String(), Type.Unknown()), {
          description: "Record objects.",
        }),
        DataBinding({ description: "Binding to an array of record objects." }),
      ],
      {
        description:
          "The records to choose from, shown as rows of the picker table: an array of objects or a binding to one. Each record needs the valueField key.",
      }
    ),
    mode: Type.Optional(
      StringEnum(RELATIONSHIP_MODES, {
        default: "single",
        description:
          "single: a row click writes that record's id and closes. multiple: rows get checkboxes initialised from the value, every change writes the array of ids and a Done button closes.",
      })
    ),
    variant: Type.Optional(
      StringEnum(RELATIONSHIP_VARIANTS, {
        default: "dialog",
        description:
          "dialog: the table opens in a modal dialog (dialogWidth). dropdown: the table opens in a popover under the trigger, 90vw wide up to 800px, with a table area up to 400px high.",
      })
    ),
    targetEntity: Type.Optional(
      DynamicString({
        default: "",
        description:
          "Name of the record type, e.g. 'customer'. Used in the default placeholder and the dialog title ('Select customer...').",
      })
    ),
    placeholder: Type.Optional(
      DynamicString({
        description:
          "Text shown in the trigger while nothing is selected. Defaults to the localized 'Select <targetEntity>...'.",
      })
    ),
    valueField: Type.Optional(
      Type.String({
        default: "id",
        description: "Record key whose value is stored as the selected id. Literal only.",
      })
    ),
    displayFields: Type.Optional(
      Type.Array(Type.String(), {
        default: ["name"],
        description:
          "Record keys joined by a space to display a record; missing fields are skipped. Also the default table columns. Literal only.",
      })
    ),
    chipDisplayFields: Type.Optional(
      Type.Array(Type.String(), {
        description:
          "Record keys shown in a selected chip, joined by a space. Defaults to displayFields. Literal only.",
      })
    ),
    columns: Type.Optional(
      Type.Array(PickerTableColumn, {
        description:
          "Table columns as in Table. Defaults to one sortable, filterable column per displayFields key with a capitalised title.",
      })
    ),
    maxChips: Type.Optional(
      Type.Integer({
        minimum: 0,
        default: 3,
        description: "Number of chips shown in the trigger; the rest is summarised as a +N badge.",
      })
    ),
    dialogWidth: Type.Optional(
      Type.String({
        default: "98vw",
        description: "CSS width of the dialog, e.g. '800px' or '98vw'.",
      })
    ),
    table: Type.Optional(
      Type.Object(
        {
          showSearch: flag("Shows the table search input (default true)."),
          showColumnSelector: flag("Shows the column visibility selector (default true)."),
          sortable: flag("Enables sorting by column headers (default true)."),
          filterable: flag("Shows the column filter row (default true)."),
          paginated: flag("Splits rows into pages (default true)."),
          resizable: flag("Lets the user resize columns (default true)."),
          reorderable: flag("Lets the user move columns (default true)."),
          pageSize: Type.Optional(
            Type.Integer({ minimum: 1, description: "Initial rows per page (default 10)." })
          ),
          pageSizeOptions: Type.Optional(
            Type.Array(Type.Integer({ minimum: 1 }), {
              description: "Page sizes offered in the pagination bar.",
            })
          ),
          unhideableColumns: Type.Optional(
            Type.Array(Type.String(), {
              description: "Column keys the user cannot hide.",
            })
          ),
        },
        {
          additionalProperties: false,
          description: "Flags passed to the picker table, with the Table defaults.",
        }
      )
    ),
    searchAction: Type.Optional(
      ActionRef({
        description:
          "Server search: the picker shows its own search box (the table search is hidden) and fires this action 300 ms after the user stops typing, with `query` added to the context. The agent should replace `options`. Chips of selected records keep their labels after options change.",
      })
    ),
    loading: Type.Optional(
      DynamicBoolean({
        default: false,
        description: "Shows the table loading overlay. Bind it to a path the server toggles.",
      })
    ),
    createAction: Type.Optional(
      ActionRef({
        description:
          "Shows a create button in the picker table; this action is fired on click with no added context.",
      })
    ),
    rowMenu: Type.Optional(
      Type.Array(PickerTableMenuItem, {
        description: "Items of the per-row menu in the picker table.",
      })
    ),
    rowMenuAction: Type.Optional(
      ActionRef({
        description:
          "Action fired when a rowMenu item is chosen. The context gets `actionId`, `rowKey` and `row` added.",
      })
    ),
    ...pickerFieldProps,
  },
  {
    description:
      "Picks related records (ids) from a table in a dialog or a dropdown popover. The trigger shows the selection as removable chips with a +N badge and a clear-all button. In single mode a row click writes the record's id and closes; in multiple mode checkboxes write an id array and Done closes.",
  }
)

export const schema = componentSchema(RelationshipPickerProps, { checkable: true })

export type RelationshipPickerDef = Static<typeof RelationshipPickerProps>
