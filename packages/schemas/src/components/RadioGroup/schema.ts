import { type Static, Type } from "typebox"
import {
  componentSchema,
  DynamicString,
  DynamicValue,
  fieldBaseProps,
  Options,
  StringEnum,
} from "../../schema/common"

// All FB props apply except `placeholder`, which is for text-like and picker controls only
// (catalog.md C28). `enterBehavior` is accepted for the FB contract but has no effect: K1 covers
// text-like controls only.
const { placeholder: _placeholder, ...radioFieldProps } = fieldBaseProps

const RadioGroupProps = Type.Object(
  {
    component: Type.Literal("RadioGroup"),
    label: Type.Optional(
      DynamicString({
        description:
          "Group label shown above the options; it is also the radiogroup's accessible name.",
      })
    ),
    options: Options({
      description:
        "The choices: an array of {label, value, disabled?, description?} objects, a string array shorthand (label = value), or a binding to either. value may be a string, number or boolean and is written with its type.",
    }),
    value: Type.Optional(
      DynamicValue({
        default: null,
        description:
          "The selected option value (string, number, boolean or null). Bind it to a data path: selecting an option writes that option's original typed value there. A value that matches no option checks nothing.",
      })
    ),
    orientation: Type.Optional(
      StringEnum(["vertical", "horizontal"], {
        default: "vertical",
        description:
          "Layout of the options: stacked (vertical) or in a wrapping row (horizontal). The arrow keys follow the orientation. Literal only.",
      })
    ),
    ...radioFieldProps,
  },
  {
    description:
      "A group of radio buttons that picks exactly one option. Selecting an option (click, label click, Space, or the arrow keys, which move and select) writes its typed value to the bound path and fires changeAction. enterBehavior has no effect.",
  }
)

export const schema = componentSchema(RadioGroupProps, { checkable: true })

export type RadioGroupDef = Static<typeof RadioGroupProps>
