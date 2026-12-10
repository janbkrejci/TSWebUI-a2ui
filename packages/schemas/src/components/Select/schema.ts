import { type Static, Type } from "typebox"
import {
  ActionRef,
  componentSchema,
  DynamicString,
  DynamicValue,
  fieldBaseProps,
  Options,
} from "../../schema/common"

// All FB props apply (catalog.md C25). `placeholder` and `enterAction` get Select-specific
// descriptions. `enterBehavior` is accepted for the FB contract but has no effect: K1 covers
// text-like controls only, and Enter opens the list.
const { placeholder: _placeholder, enterAction: _enterAction, ...selectFieldProps } = fieldBaseProps

const SelectProps = Type.Object(
  {
    component: Type.Literal("Select"),
    label: Type.Optional(
      DynamicString({
        description: "The label shown above the select; it is also the select's accessible name.",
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
          "The selected option value (string, number, boolean or null). Bind it to a data path: choosing an option writes that option's original typed value there. A value that matches no option is shown muted.",
      })
    ),
    placeholder: Type.Optional(
      DynamicString({
        description: "Text shown while nothing is selected. Defaults to the localized 'Select...'.",
      })
    ),
    clearable: Type.Optional(
      Type.Boolean({
        default: false,
        description:
          "Adds a clear item at the top of the list while a value is selected; choosing it writes null. Literal only.",
      })
    ),
    ...selectFieldProps,
    enterAction: Type.Optional(
      ActionRef({
        description:
          "Action fired on Enter on the closed select instead of opening the list. The context gets the current `value` added.",
      })
    ),
  },
  {
    description:
      "A dropdown that picks one option from a list. Choosing an option writes its typed value (string, number or boolean) to the bound path and fires changeAction. Space, Enter and the arrow keys open the list, typing jumps to a label, Escape closes it. enterBehavior has no effect.",
  }
)

export const schema = componentSchema(SelectProps, { checkable: true })

export type SelectDef = Static<typeof SelectProps>
