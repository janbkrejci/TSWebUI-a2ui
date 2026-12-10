import { type Static, Type } from "typebox"
import { componentSchema, DataBinding, DynamicString, StringEnum } from "../../schema/common"

/** Chart kinds (catalog.md C39). */
export const CHART_KINDS = ["line", "area", "bar", "donut"] as const

/** Value formats of the y axis (catalog.md F2–F4). */
export const Y_FORMATS = ["number", "currency", "percent"] as const

/** One data series (catalog.md C39 `series` entry). */
export const ChartSeriesDef = Type.Object(
  {
    name: Type.Optional(
      DynamicString({
        description: 'Name of the series. Default: the library text "Series n" (n from 1).',
      })
    ),
    data: Type.Array(Type.Number(), {
      description:
        "Values of the series, one per x position (per label). Non-finite values count as 0.",
    }),
    color: Type.Optional(
      Type.String({
        description:
          "Colour of the series: a theme token `chart-1` … `chart-6` or a CSS colour (`#…`, `oklch(…)`). Default: the tokens chart-1 … chart-6 in turn by series index.",
      })
    ),
  },
  { additionalProperties: false, description: "A data series." }
)

/** Props of Chart (catalog.md C39). */
export const ChartProps = Type.Object(
  {
    component: Type.Literal("Chart"),
    kind: Type.Optional(
      StringEnum(CHART_KINDS, {
        default: "line",
        description:
          "Chart kind: `line` (smooth lines), `area` (lines with a light fill), `bar` (grouped or stacked bars) or `donut` (ring of slices from `series[0]`, total in the centre). Default: line.",
      })
    ),
    series: Type.Union([Type.Array(ChartSeriesDef), DataBinding()], {
      description:
        'Data series, drawn in order. A list or a binding to a data path holding such a list. Donut uses only the first series; negative values count as 0. Without any value the chart shows the library text "No data".',
    }),
    labels: Type.Optional(
      Type.Union([Type.Array(Type.String()), DataBinding()], {
        default: [],
        description:
          "Labels of the x positions (or the slice labels for donut), in order. Labels are thinned to about one per 64 px; the first and last are always shown. Default: none.",
      })
    ),
    height: Type.Optional(
      Type.Number({
        default: 220,
        description: "Height of the chart in px. Values below 100 fall back to 220. Default: 220.",
      })
    ),
    showLegend: Type.Optional(
      Type.Boolean({
        description:
          "Show the legend below the chart. Default: true when there is more than one series or the kind is donut, else false.",
      })
    ),
    showGrid: Type.Optional(
      Type.Boolean({
        default: true,
        description: "Show horizontal grid lines at the y ticks. Default: true.",
      })
    ),
    yFormat: Type.Optional(
      StringEnum(Y_FORMATS, {
        default: "number",
        description:
          "Format of the values: `number`, `currency` (with `currency`) or `percent` (values are fractions, 0.25 = 25 %). The axis uses a compact form in the app locale. Default: number.",
      })
    ),
    currency: Type.Optional(
      Type.String({
        default: "CZK",
        description:
          "ISO 4217 currency code used when yFormat is `currency`; shown as the code, never a symbol. Default: CZK.",
      })
    ),
    stacked: Type.Optional(
      Type.Boolean({
        default: false,
        description:
          "Bar kind only: stack the series in one bar per x position instead of grouping them side by side. Negative values count as 0 when stacked. Default: false.",
      })
    ),
    donutLabel: Type.Optional(
      DynamicString({
        description: "Donut kind only: caption shown in the centre above the total.",
      })
    ),
  },
  {
    description:
      "Chart of category data in pure SVG: line, area or bar (grouped or stacked) with a y axis, grid and x labels, or a donut with the total in the centre. Optional legend; a tooltip opens on mouse hover and on keyboard focus (arrow keys browse the values); screen readers get a summary and a data table. The width follows the container.",
  }
)

export type ChartDef = Static<typeof ChartProps>

export const schema = componentSchema(ChartProps)
