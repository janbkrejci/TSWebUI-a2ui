import { type Static, Type } from "typebox"
import {
  ActionRef,
  componentSchema,
  DynamicString,
  DynamicValue,
  fieldBaseProps,
  Options,
} from "../../schema/common"

// All FB props apply (catalog.md C26). `placeholder` and `enterAction` get MultiSelect-specific
// descriptions. `enterBehavior` is accepted for the FB contract but has no effect: K1 covers
// text-like controls only, and Enter opens the list.
const {
  placeholder: _placeholder,
  enterAction: _enterAction,
  ...multiSelectFieldProps
} = fieldBaseProps

const MultiSelectProps = Type.Object(
  {
    component: Type.Literal("MultiSelect"),
    label: Type.Optional(
      DynamicString({
        description:
          "The label shown above the multi-select; it is also the control's accessible name.",
      })
    ),
    options: Options({
      description:
        "The choices: an array of {label, value, disabled?, description?} objects, a string array shorthand (label = value), or a binding to either. value may be a string, number or boolean and is written with its type.",
    }),
    value: Type.Optional(
      DynamicValue({
        default: [],
        description:
          "The array of selected option values (strings, numbers, booleans). Bind it to a data path: every toggle writes the whole new array there, each value with its original type. A value that matches no option is shown as a chip with its raw text.",
      })
    ),
    placeholder: Type.Optional(
      DynamicString({
        description:
          "Text shown in the trigger while nothing is selected. Defaults to the localized 'Select...'. The search box always shows the localized 'Search...'.",
      })
    ),
    notFoundMessage: Type.Optional(
      DynamicString({
        description:
          "Text shown in the list when the search matches no option. Defaults to the localized 'Not found.'.",
      })
    ),
    allowCustom: Type.Optional(
      Type.Boolean({
        default: false,
        description:
          "When the search text matches no option, the list offers a '+ text' item that adds the trimmed text as a string value. Literal only.",
      })
    ),
    ...multiSelectFieldProps,
    enterAction: Type.Optional(
      ActionRef({
        description:
          "Action fired on Enter on the closed trigger instead of opening the list. The context gets the current `value` array added.",
      })
    ),
  },
  {
    description:
      "A dropdown that picks several options, shown as removable chips. Each toggle writes the typed value array to the bound path and fires changeAction. Enter or Space opens the list, typing filters it, the first Escape clears the search and the second closes it, and the chip remove buttons drop a value. enterBehavior has no effect.",
  }
)

export const schema = componentSchema(MultiSelectProps, { checkable: true })

export type MultiSelectDef = Static<typeof MultiSelectProps>
