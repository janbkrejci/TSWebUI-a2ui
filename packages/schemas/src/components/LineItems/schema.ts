import { type Static, Type } from "typebox"
import {
  ActionRef,
  componentSchema,
  DataBinding,
  DEFAULT_DECIMAL_SCALE,
  DynamicString,
  fieldBaseProps,
  MAX_DECIMAL_SCALE,
  Options,
  StringEnum,
} from "../../schema/common"
import { LINE_ITEM_COLUMN_TYPES, LINE_ITEM_FORMATS } from "./constants"

export * from "./constants"

export const LINE_ITEM_VALUE_KINDS = ["number", "decimal"] as const

export const LINE_ITEM_ALIGNS = ["start", "end"] as const

const CurrencyCode = (description: string) => Type.String({ pattern: "^[A-Z]{3}$", description })

const IsoDate = (description: string) =>
  Type.String({ pattern: "^\\d{4}-\\d{2}-\\d{2}$", description })

/** One column of a LineItems grid. */
export const LineItemsColumn = Type.Object(
  {
    key: Type.String({
      pattern: "^[A-Za-z_][A-Za-z0-9_]*$",
      description:
        "Property of each row object edited in this column; also the last segment of the cell's JSON Pointer (/form/lines/2/qty). Unique within the grid.",
    }),
    title: Type.String({
      description: "Header text of the column; also part of every cell's accessible name.",
    }),
    type: StringEnum(LINE_ITEM_COLUMN_TYPES, {
      description:
        'The cell editor and the value it writes to row[key]: text (a string, null when emptied), number (a JSON number, or with valueKind "decimal" the exact decimal string with exactly scale fraction digits, "12.50"), money ({amount, currency}, amount an exact decimal string; null when empty), select and combobox (the picked option value), date ("YYYY-MM-DD") or readonly (shown only; the server writes it, e.g. a line subtotal).',
    }),
    width: Type.Optional(
      Type.Union([Type.Number({ minimum: 0 }), Type.String({ pattern: "^\\d+(\\.\\d+)?px$" })], {
        description:
          'Column width in px: a number (120) or a string "<n>px" ("120px"). Default: the width the table gives it.',
      })
    ),
    required: Type.Optional(
      Type.Boolean({
        default: false,
        description:
          "An empty cell (null or an empty string) fails the cell's implicit check; the message shows at the cell after blur or a Form submit attempt, and the submit is refused.",
      })
    ),
    min: Type.Optional(
      Type.Union([Type.Number(), IsoDate("Earliest date of a date column (YYYY-MM-DD).")], {
        description:
          "Lower bound checked at the cell: the shortest text length (text), the lowest value compared exactly (number, money) or the earliest date as YYYY-MM-DD (date). An empty cell passes.",
      })
    ),
    max: Type.Optional(
      Type.Union([Type.Number(), IsoDate("Latest date of a date column (YYYY-MM-DD).")], {
        description:
          "Upper bound checked at the cell: the longest text length (text), the highest value compared exactly (number, money) or the latest date as YYYY-MM-DD (date). An empty cell passes.",
      })
    ),
    valueKind: Type.Optional(
      StringEnum(LINE_ITEM_VALUE_KINDS, {
        default: "number",
        description:
          'Number columns only: "number" writes a JSON number, "decimal" an exact decimal string with exactly scale fraction digits (no floating point, rounded half-up).',
      })
    ),
    scale: Type.Optional(
      Type.Integer({
        minimum: 0,
        maximum: MAX_DECIMAL_SCALE,
        default: DEFAULT_DECIMAL_SCALE,
        description:
          'Fraction digits of a decimal number column, a money column and a readonly column with format "decimal" or "money".',
      })
    ),
    currency: Type.Optional(
      CurrencyCode(
        'ISO 4217 code a money column (and a readonly column with format "money") uses while a cell has no currency of its own. Default CZK.'
      )
    ),
    options: Type.Optional(
      Options({
        description:
          "Choices of a select or combobox column: option objects, a string array or a binding to either. With searchAction, bind it to a path the server rewrites with the search results.",
      })
    ),
    searchAction: Type.Optional(
      ActionRef({
        description:
          "Combobox columns: fired 300 ms after typing in the search stops. The context gets {query, rowIndex, key} added; the options are then shown as bound, without local filtering.",
      })
    ),
    minQueryLength: Type.Optional(
      Type.Integer({
        minimum: 0,
        default: 1,
        description: "Combobox columns: the shortest search text that fires searchAction.",
      })
    ),
    format: Type.Optional(
      StringEnum(LINE_ITEM_FORMATS, {
        default: "text",
        description:
          'Readonly columns: how the value is shown — text, number, decimal (scale digits), money ({amount, currency} or an amount in currency) or date ("YYYY-MM-DD").',
      })
    ),
    align: Type.Optional(
      StringEnum(LINE_ITEM_ALIGNS, {
        description:
          "Horizontal alignment of the header and the cells. Default end for number, money and numeric readonly columns, else start.",
      })
    ),
  },
  { additionalProperties: false, description: "One column of a LineItems grid." }
)

const LineItemsProps = Type.Object(
  {
    component: Type.Literal("LineItems"),
    label: DynamicString({ description: "Caption of the grid, shown as its label." }),
    value: DataBinding({
      description:
        "Path to the array of row objects (/form/lines); each row holds one property per column key. Every add, remove, move and cell edit writes the whole new array here. A value that is not an array shows as no rows.",
    }),
    columns: Type.Array(LineItemsColumn, {
      minItems: 1,
      description: "The columns, in order. Keys must be unique.",
    }),
    newRow: Type.Optional(
      Type.Record(Type.String(), Type.Unknown(), {
        description:
          "Values a newly added row starts with ({qty: 1}); copied for every new row. Default {}.",
      })
    ),
    minRows: Type.Optional(
      Type.Integer({
        minimum: 0,
        default: 0,
        description:
          "Fewest rows: removing is disabled at this count, and fewer rows fail an implicit check that refuses a Form submit.",
      })
    ),
    maxRows: Type.Optional(
      Type.Integer({
        minimum: 1,
        description:
          "Most rows: adding (the button and Enter on the last row) is disabled at this count, and more rows fail an implicit check that refuses a Form submit.",
      })
    ),
    reorderable: Type.Optional(
      Type.Boolean({
        default: true,
        description:
          "Shows a grip per row: drag it, or press Alt+Arrow Up / Down, to move the row.",
      })
    ),
    addLabel: Type.Optional(
      DynamicString({ description: 'Text of the add button. Default "Add row" in the locale.' })
    ),
    changeAction: Type.Optional(
      ActionRef({
        description:
          'Fired after every committed change so the server can recompute readonly columns and totals. The context gets op added with: "cell" plus rowIndex, key and value after a cell edit (on blur or Enter for typed cells, on pick for select and combobox); "add" plus rowIndex of the new row; "remove" plus the rowIndex the row had; "move" plus from and rowIndex, the new index. Indices are 0-based.',
      })
    ),
    required: Type.Optional(
      Type.Boolean({
        default: false,
        description:
          "At least one row is required: shows an asterisk, and an empty grid fails an implicit check that refuses a Form submit. Literal only.",
      })
    ),
    disabled: fieldBaseProps.disabled,
    readOnly: fieldBaseProps.readOnly,
    hint: fieldBaseProps.hint,
    error: Type.Optional(
      DynamicString({
        description:
          "Server error of the grid as a whole. Errors of single cells come from the Form errors map keyed by the cell's JSON Pointer (/form/lines/2/qty) and show at that cell.",
      })
    ),
    hideLabel: fieldBaseProps.hideLabel,
    excludeFromSubmit: fieldBaseProps.excludeFromSubmit,
  },
  {
    description:
      "Editable line items of a document (invoice lines) inside a Form: a grid over an array of row objects with text, number (exact decimal too), money, select, combobox, date and computed readonly columns. Rows can be added, removed and moved; every change writes the whole array. Cell checks (required, min, max) and server errors at a cell's JSON Pointer show at the cell.",
  }
)

export const schema = componentSchema(LineItemsProps, { checkable: true })

export type LineItemsDef = Static<typeof LineItemsProps>
export type LineItemsColumnDef = Static<typeof LineItemsColumn>
