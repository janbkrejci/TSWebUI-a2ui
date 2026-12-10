import { type Static, Type } from "typebox"
import { componentSchema, DynamicNumber, DynamicString, fieldBaseProps } from "../../schema/common"

// All FB props apply (catalog.md C21). `placeholder` and `enterBehavior` are accepted for the FB
// contract but have no visible effect: a slider never looks empty and Enter does nothing by default.
const SliderProps = Type.Object(
  {
    component: Type.Literal("Slider"),
    label: Type.Optional(
      DynamicString({
        description: "The label shown above the slider; it is also the slider's accessible name.",
      })
    ),
    value: DynamicNumber({
      description:
        "The current value of the slider. Bind it to a data path: dragging or pressing arrow keys writes the number there continuously. A null or missing value shows the thumb at min and writes nothing.",
    }),
    max: Type.Number({ description: "The maximum value of the slider. Must be greater than min." }),
    min: Type.Optional(
      Type.Number({ default: 0, description: "The minimum value of the slider." })
    ),
    step: Type.Optional(
      Type.Number({
        default: 1,
        exclusiveMinimum: 0,
        description:
          "The step between selectable values, e.g. 1, 5 or 0.5. Arrow keys move one step, PageUp/PageDown ten steps.",
      })
    ),
    steps: Type.Optional(
      Type.Integer({
        minimum: 1,
        description:
          "The number of discrete divisions in the slider range. If specified, the slider will snap to discrete values: the step is (max - min) / steps, and it wins over step.",
      })
    ),
    showValue: Type.Optional(
      Type.Boolean({
        default: false,
        description:
          "Shows the current value, formatted for the user's locale with the unit, next to the label.",
      })
    ),
    unit: Type.Optional(
      DynamicString({
        description:
          "Unit suffix shown after the value in the tooltip and the value text, e.g. %, kg or °C.",
      })
    ),
    ...fieldBaseProps,
  },
  {
    description:
      "A horizontal slider for a single number between min and max. Dragging or the arrow/PageUp/PageDown/Home/End keys write the bound value continuously; changeAction fires once when the drag ends or after a key step. Shows a tooltip with the formatted value on hover and while dragging. placeholder and enterBehavior have no effect.",
  }
)

export const schema = componentSchema(SliderProps, { checkable: true })

export type SliderDef = Static<typeof SliderProps>
