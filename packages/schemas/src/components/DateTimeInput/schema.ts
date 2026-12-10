import { type Static, Type } from "typebox"
import { componentSchema, DynamicString, fieldBaseProps } from "../../schema/common"

/**
 * A min/max bound: a DynamicString whose literal form is an ISO date, time or date-time. The
 * basic catalog writes this as `allOf: [$ref, if/then]`; the `$ref` with `if`/`then` siblings
 * validates the same in 2020-12 and lets the binding map classify the prop as dynamic.
 */
const IsoBound = (description: string) =>
  DynamicString({
    if: { type: "string" },
    then: { oneOf: [{ format: "date" }, { format: "time" }, { format: "date-time" }] },
    description,
  })

const DateTimeInputProps = Type.Object(
  {
    component: Type.Literal("DateTimeInput"),
    value: DynamicString({
      description:
        'The selected date and/or time value in ISO 8601 format. If not yet set, initialize with an empty string. Bind it to a data path. Formats: date "YYYY-MM-DD", date-time with the local offset "YYYY-MM-DDTHH:mm:ss+01:00", time "HH:mm" or "HH:mm:ss"; empty is "".',
    }),
    enableDate: Type.Optional(
      Type.Boolean({
        default: false,
        description:
          "If true, allows the user to select a date. Spec default false; when omitted the renderer falls back to the opposite of enableTime (reference renderer behaviour), so a component with neither flag is a date picker.",
      })
    ),
    enableTime: Type.Optional(
      Type.Boolean({
        default: false,
        description: "If true, allows the user to select a time.",
      })
    ),
    min: Type.Optional(
      IsoBound(
        "The minimum allowed date/time in ISO 8601 format. A date-only bound means the start of that local day. In time-only mode a bound time HH:mm[:ss] (from a data path) limits the time of day; other bound forms are ignored there. Bind it to a path to change it at runtime."
      )
    ),
    max: Type.Optional(
      IsoBound(
        "The maximum allowed date/time in ISO 8601 format. A date-only bound means the end of that local day. In time-only mode a bound time HH:mm[:ss] (from a data path) limits the time of day; other bound forms are ignored there. Bind it to a path to change it at runtime."
      )
    ),
    label: Type.Optional(DynamicString({ description: "The text label for the input field." })),
    disableFuture: Type.Optional(
      Type.Boolean({
        default: false,
        description:
          "Forbids dates after today. Combines with max; the earlier of the two bounds wins.",
      })
    ),
    showTodayButton: Type.Optional(
      Type.Boolean({
        default: true,
        description:
          "Shows a Today button (Now when time is enabled) in the calendar footer; it is disabled when today/now is outside min/max.",
      })
    ),
    showClearButton: Type.Optional(
      Type.Boolean({
        default: true,
        description: 'Shows a Clear button in the calendar footer; it writes "".',
      })
    ),
    todayButtonText: Type.Optional(
      DynamicString({
        description:
          "Text of the Today button; defaults to the library text (Today, or Now when time is enabled).",
      })
    ),
    clearButtonText: Type.Optional(
      DynamicString({ description: "Text of the Clear button; defaults to the library text." })
    ),
    displayFormat: Type.Optional(
      Type.String({
        description:
          "Display pattern of the date in the input, with date-fns / Unicode TR35 tokens, for example dd.MM.yyyy. Defaults to the locale format (cs d.M.yyyy, en dd/MM/yyyy). The stored value is always ISO.",
      })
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
      'A labelled date, date-time or time input. Date mode (default): the user types a date (for example 16.10.2026, 16/10/2026, 161026 or 16.10) or picks it in the calendar; the value is "YYYY-MM-DD". Date-time mode (enableDate and enableTime): text such as 16.10.2026 14:30, a calendar with a 24h time field and Now/Close buttons; the value is ISO 8601 with the local offset, "YYYY-MM-DDTHH:mm:ss+02:00". Time-only mode (enableTime without enableDate): a time field; the value is "HH:mm" or "HH:mm:ss". An empty value is "". Supports min/max bounds, disableFuture and Today/Clear buttons.',
  }
)

export const schema = componentSchema(DateTimeInputProps, { checkable: true })

export type DateTimeInputDef = Static<typeof DateTimeInputProps>
