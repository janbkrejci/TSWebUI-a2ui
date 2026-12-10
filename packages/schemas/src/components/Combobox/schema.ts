import { type Static, Type } from "typebox"
import {
  ActionRef,
  componentSchema,
  DynamicBoolean,
  DynamicString,
  DynamicValue,
  fieldBaseProps,
  Options,
} from "../../schema/common"

// All FB props apply (catalog.md C27). `placeholder` and `enterAction` get Combobox-specific
// descriptions. `enterBehavior` is accepted for the FB contract but has no effect: K1 covers
// text-like controls only, and Enter opens the list.
const {
  placeholder: _placeholder,
  enterAction: _enterAction,
  ...comboboxFieldProps
} = fieldBaseProps

const ComboboxProps = Type.Object(
  {
    component: Type.Literal("Combobox"),
    label: Type.Optional(
      DynamicString({
        description:
          "The label shown above the combobox; it is also the control's accessible name.",
      })
    ),
    options: Options({
      description:
        "The choices: an array of {label, value, disabled?, description?} objects, a string array shorthand (label = value), or a binding to either. value may be a string, number or boolean and is written with its type. Bind it to a data path when searchAction is used, so the server can replace the choices.",
    }),
    value: Type.Optional(
      DynamicValue({
        default: null,
        description:
          "The selected option value (a string, number or boolean). Bind it to a data path: a selection writes the option's value there with its original type, a custom value is written as a string, and clearing writes null. A value that matches no option is shown as its raw text.",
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
          "Text shown in the list when no option is shown. Defaults to the localized 'Not found.'.",
      })
    ),
    allowCustom: Type.Optional(
      Type.Boolean({
        default: false,
        description:
          "When no option label equals the search text (case-insensitive), the list offers a 'Use: \"text\"' item that writes the trimmed text as a string value. Literal only.",
      })
    ),
    clearable: Type.Optional(
      Type.Boolean({
        default: false,
        description:
          "Shows a clear button in the trigger while a value is selected; it writes null and fires changeAction. Literal only.",
      })
    ),
    searchAction: Type.Optional(
      ActionRef({
        description:
          "Server search: fired 300 ms after the user stops typing in the search box, with `query` (the search text) added to the context. Local filtering is off; the options are shown as bound, so the server should write the matching options to the bound options path. Typed text is kept when options change.",
      })
    ),
    loading: Type.Optional(
      DynamicBoolean({
        default: false,
        description:
          "Shows a loading indicator in the list while the server searches. Bind it to a data path the server toggles around a searchAction.",
      })
    ),
    minQueryLength: Type.Optional(
      Type.Number({
        default: 1,
        minimum: 0,
        description:
          "searchAction fires only when the search text has at least this many characters. Literal only.",
      })
    ),
    openAction: Type.Optional(
      ActionRef({
        description:
          "Ext. While a value is selected, a small 'Open' icon button at the end of the field fires this action (for example open the referenced record); the context gets `value` (the selected value) added. When the Combobox is readOnly (its own or its Form's), the selected label is a link that fires it instead of the read-only field. Nothing extra without a value.",
      })
    ),
    ...comboboxFieldProps,
    enterAction: Type.Optional(
      ActionRef({
        description:
          "Action fired on Enter on the closed trigger instead of opening the list. The context gets the current `value` added.",
      })
    ),
  },
  {
    description:
      "A searchable dropdown that picks one option. A selection writes the typed value to the bound path and fires changeAction. Enter or Space opens the list, typing filters it (or asks the server through searchAction), the first Escape clears the search and the second closes it, and the optional clear button writes null. enterBehavior has no effect.",
  }
)

export const schema = componentSchema(ComboboxProps, { checkable: true })

export type ComboboxDef = Static<typeof ComboboxProps>
