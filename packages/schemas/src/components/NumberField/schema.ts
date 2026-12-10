import { type Static, Type } from "typebox"
import {
  componentSchema,
  DynamicNumber,
  DynamicString,
  fieldBaseProps,
  MAX_DECIMAL_SCALE,
  StringEnum,
} from "../../schema/common"
import { MAX_DECIMALS } from "./constants"

export * from "./constants"

const NumberFieldProps = Type.Object(
  {
    component: Type.Literal("NumberField"),
    label: DynamicString({ description: "The text label for the input field." }),
    value: Type.Optional(
      DynamicNumber({
        description:
          'The number in the field, or null when the field is empty (the default). Bind it to a data path: a value or math expression that parses is written while typing, empty text writes null, blur and Enter evaluate the text. With valueKind decimal the bound value is an exact decimal string with exactly scale fraction digits ("1234.50"), or null; a number literal is converted to that string.',
      })
    ),
    min: Type.Optional(
      Type.Number({
        description:
          "Lowest allowed value. Adds an implicit numeric check whose message shows after blur; an empty field passes.",
      })
    ),
    max: Type.Optional(
      Type.Number({
        description:
          "Highest allowed value. Adds an implicit numeric check whose message shows after blur; an empty field passes.",
      })
    ),
    decimals: Type.Optional(
      Type.Integer({
        minimum: 0,
        maximum: MAX_DECIMALS,
        description:
          "Exact number of fraction digits shown while the field is not focused; the stored value is not rounded. Without it the display uses 0 to 2 fraction digits.",
      })
    ),
    valueKind: Type.Optional(
      StringEnum(["number", "decimal"] as const, {
        default: "number",
        description:
          'number writes a JS number. decimal writes an exact decimal string with exactly scale fraction digits ("1234.50", . as the separator), parsed, rounded half-up and computed (math expressions too) without floating point.',
      })
    ),
    scale: Type.Optional(
      Type.Integer({
        minimum: 0,
        maximum: MAX_DECIMAL_SCALE,
        description:
          "Fraction digits of a decimal value (valueKind decimal; default 2): the value is stored and shown with exactly this many digits, rounded half-up. Ignored for valueKind number; with valueKind decimal decimals is ignored.",
      })
    ),
    currency: Type.Optional(
      Type.String({
        pattern: "^[A-Z]{3}$",
        description:
          "ISO 4217 currency code (for example CZK or EUR). While the field is not focused the value is shown as currency with the ISO code.",
      })
    ),
    grouping: Type.Optional(
      Type.Boolean({
        default: true,
        description:
          "Groups thousands while the field is not focused. false shows 1234, for example for an id.",
      })
    ),
    unit: Type.Optional(
      DynamicString({ description: "Suffix text shown inside the field, for example kg." })
    ),
    selectAllOnFocus: Type.Optional(
      Type.Boolean({
        default: true,
        description: "Selects the whole text when the field gains focus.",
      })
    ),
    ...fieldBaseProps,
  },
  {
    description:
      "A labelled number input with locale formatting. Accepts simple math expressions (+ - * / ^ and parentheses) that are evaluated on blur or Enter. Writes a number (or, with valueKind decimal, an exact decimal string), or null when empty. There is no stepping and no spinner buttons.",
  }
)

export const schema = componentSchema(NumberFieldProps, { checkable: true })

export type NumberFieldDef = Static<typeof NumberFieldProps>
