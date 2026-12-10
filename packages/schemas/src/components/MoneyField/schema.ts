import { type Static, Type } from "typebox"
import {
  componentSchema,
  DataBinding,
  DEFAULT_DECIMAL_SCALE,
  DynamicString,
  fieldBaseProps,
  MAX_DECIMAL_SCALE,
} from "../../schema/common"

/** The data model value of a MoneyField; `null` when the amount is empty. */
export interface MoneyValue {
  /** The exact decimal string with exactly `scale` fraction digits (`"1234.50"`). */
  readonly amount: string
  /** An ISO 4217 code (`"CZK"`). */
  readonly currency: string
}

const CurrencyCode = (description: string) => Type.String({ pattern: "^[A-Z]{3}$", description })

const MoneyFieldProps = Type.Object(
  {
    component: Type.Literal("MoneyField"),
    label: DynamicString({ description: "The text label for the amount input." }),
    value: DataBinding({
      description:
        'Path to {amount, currency}: amount the exact decimal string with exactly scale fraction digits ("1234.50", . as the separator), currency an ISO 4217 code; null when the amount is empty. The amount is written while typing, the currency when it is picked.',
    }),
    scale: Type.Optional(
      Type.Integer({
        minimum: 0,
        maximum: MAX_DECIMAL_SCALE,
        default: DEFAULT_DECIMAL_SCALE,
        description:
          "Fraction digits of the amount: it is stored and shown with exactly this many digits, rounded half-up.",
      })
    ),
    currencies: Type.Optional(
      Type.Array(CurrencyCode("An ISO 4217 currency code."), {
        minItems: 1,
        uniqueItems: true,
        description:
          "ISO 4217 codes offered in the currency picker next to the amount; with one code the picker is not shown. Default [defaultCurrency].",
      })
    ),
    defaultCurrency: Type.Optional(
      CurrencyCode(
        "ISO 4217 code used while the value has no currency. Default the first of currencies, else CZK."
      )
    ),
    min: Type.Optional(
      Type.Number({
        description:
          "Lowest allowed amount, compared exactly. Adds an implicit check whose message shows after blur; an empty field passes.",
      })
    ),
    max: Type.Optional(
      Type.Number({
        description:
          "Highest allowed amount, compared exactly. Adds an implicit check whose message shows after blur; an empty field passes.",
      })
    ),
    selectAllOnFocus: Type.Optional(
      Type.Boolean({
        default: true,
        description: "Selects the whole amount text when the input gains focus.",
      })
    ),
    ...fieldBaseProps,
  },
  {
    description:
      "A labelled money input: an exact decimal amount (no floating point; math expressions + - * / ^ and parentheses evaluated on blur or Enter) and a currency picker. Writes {amount, currency} or null. Blurred, the amount is shown with the locale's currency symbol (cs 1 234,50 Kč, en CZK 1,234.50).",
  }
)

export const schema = componentSchema(MoneyFieldProps, { checkable: true })

export type MoneyFieldDef = Static<typeof MoneyFieldProps>
