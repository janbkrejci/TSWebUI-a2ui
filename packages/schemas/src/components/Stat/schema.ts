import { type Static, Type } from "typebox"
import {
  componentSchema,
  DataBinding,
  DynamicNumber,
  DynamicString,
  DynamicValue,
  StringEnum,
} from "../../schema/common"
import { STAT_FORMATS } from "./constants"

export * from "./constants"

/** Props of Stat (catalog.md C40). */
export const StatProps = Type.Object(
  {
    component: Type.Literal("Stat"),
    label: DynamicString({ description: "Caption above the value." }),
    value: DynamicValue({
      description:
        "The figure to show. A number is formatted for the app locale (see format); a string is shown as is. Empty, null or a non-finite number shows an em dash (—).",
    }),
    format: Type.Optional(
      StringEnum(STAT_FORMATS, {
        description:
          "How a numeric value is shown: `number` (locale grouping, e.g. cs 1 234,5 / en 1,234.5), `currency` (ISO code, see currency), `percent` (value is a fraction: 0.12 → 12 %), or `text` (shown as is). Default: number for numbers, text otherwise.",
      })
    ),
    currency: Type.Optional(
      Type.String({
        default: "CZK",
        description:
          "ISO 4217 code used when format is currency; always shown as the code, never a symbol. Invalid codes fall back to CZK. Default CZK.",
      })
    ),
    delta: Type.Optional(
      DynamicNumber({
        description:
          "Relative change as a fraction (0.12 = +12 %, -0.05 = −5 %). Shows a chip with an up arrow (success colour), a down arrow (danger colour) or a dash for 0 (muted), and the absolute percentage. Omit to hide the chip.",
      })
    ),
    hint: Type.Optional(
      DynamicString({
        description: "Small muted text under the value, e.g. 'vs. last month'.",
      })
    ),
    spark: Type.Optional(
      Type.Union([Type.Array(Type.Number()), DataBinding()], {
        description:
          "Trend values drawn as a small decorative line with an area fill under the value. A list of numbers or a binding to one. Non-numbers are skipped; fewer than 2 numbers hides it.",
      })
    ),
  },
  {
    description:
      "A KPI tile: label, a big locale-formatted value, an optional change chip, a hint and a small trend sparkline.",
  }
)

export type StatDef = Static<typeof StatProps>

export const schema = componentSchema(StatProps)
