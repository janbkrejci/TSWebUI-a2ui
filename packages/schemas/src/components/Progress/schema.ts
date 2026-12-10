import { type Static, Type } from "typebox"
import {
  componentSchema,
  DynamicBoolean,
  DynamicNumber,
  DynamicString,
  Tone,
} from "../../schema/common"

/** Props of Progress (catalog.md C48, D24). */
export const ProgressProps = Type.Object(
  {
    component: Type.Literal("Progress"),
    value: Type.Optional(
      DynamicNumber({
        default: 0,
        description:
          'Completion as a fraction 0..1 (0.42 = 42 %). Values outside are clamped; non-numbers and non-finite numbers count as 0. Bind it to a path ({"@path": "/x"}) to update live. Default 0.',
      })
    ),
    indeterminate: Type.Optional(
      DynamicBoolean({
        default: false,
        description:
          "When true the bar shows an animated busy state with no known completion; value and showValue are ignored. Default false.",
      })
    ),
    label: Type.Optional(
      DynamicString({
        description: "Text shown above the bar; also the accessible name of the progress bar.",
      })
    ),
    tone: Type.Optional(
      Tone({
        default: "info",
        description:
          "Bar colour from the theme tokens: neutral, info (default), success, warning, danger.",
      })
    ),
    showValue: Type.Optional(
      Type.Boolean({
        default: false,
        description:
          'When true the completion is shown as a locale percentage (cs "42 %", en "42%") next to the label. Hidden while indeterminate. Default false.',
      })
    ),
  },
  {
    description:
      "A horizontal progress bar for a fraction 0..1 or an indeterminate busy state, with an optional label and percentage.",
  }
)

export type ProgressDef = Static<typeof ProgressProps>

export const schema = componentSchema(ProgressProps)
