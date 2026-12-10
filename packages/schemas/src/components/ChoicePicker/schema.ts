import { type Static, Type } from "typebox"
import {
  ActionRef,
  componentSchema,
  DynamicString,
  DynamicStringList,
  fieldBaseProps,
  StringEnum,
} from "../../schema/common"

/** The basic catalog's variants, in its order (S15). */
export const CHOICE_VARIANTS = ["multipleSelection", "mutuallyExclusive"] as const
/** The basic catalog's display styles (S15). */
export const CHOICE_DISPLAY_STYLES = ["checkbox", "chips"] as const

// The basic props are exactly the spec's (D9, S15); the FB props are optional extensions (D20).
// `placeholder` and `enterAction` get ChoicePicker-specific descriptions. `enterBehavior` is
// accepted for the FB contract but has no effect: K1 covers text-like controls only.
const { placeholder: _placeholder, enterAction: _enterAction, ...choiceFieldProps } = fieldBaseProps

const ChoiceOption = Type.Object(
  {
    label: DynamicString({ description: "The text to display for this option." }),
    value: Type.String({
      description:
        "The stable value associated with this option; it is written into the value array when the option is selected.",
    }),
  },
  {
    additionalProperties: false,
    description: "A selectable option: a label and a string value.",
  }
)

const ChoicePickerProps = Type.Object(
  {
    component: Type.Literal("ChoicePicker"),
    label: Type.Optional(
      DynamicString({
        description:
          "The label for the group of options; it is also the control's accessible name.",
      })
    ),
    variant: Type.Optional(
      StringEnum(CHOICE_VARIANTS, {
        default: "mutuallyExclusive",
        description:
          "mutuallyExclusive picks one option (written as a one-item array), multipleSelection picks any number.",
      })
    ),
    options: Type.Array(ChoiceOption, {
      description: "The list of available options to choose from. Values are strings.",
    }),
    value: DynamicStringList({
      description:
        "The list of currently selected values. Bind it to a string array in the data model: every change writes the whole array, mutuallyExclusive writes [value].",
    }),
    displayStyle: Type.Optional(
      StringEnum(CHOICE_DISPLAY_STYLES, {
        default: "checkbox",
        description:
          "checkbox renders a dropdown (single: a list that closes on pick; multiple: a chips trigger with a checkmarked list that stays open). chips renders a wrapping row of toggle chips.",
      })
    ),
    filterable: Type.Optional(
      Type.Boolean({
        default: false,
        description:
          "Shows a search input (in the dropdown, or above the chips) that filters options by a case-insensitive substring of their label.",
      })
    ),
    placeholder: Type.Optional(
      DynamicString({
        description:
          "Text shown in the dropdown trigger while nothing is selected. Defaults to the localized 'Select...'. No effect with displayStyle chips.",
      })
    ),
    ...choiceFieldProps,
    enterAction: Type.Optional(
      ActionRef({
        description:
          "Action fired on Enter on the closed dropdown trigger or on a chip, instead of opening the list. The context gets the current `value` array added.",
      })
    ),
  },
  {
    description:
      "Pick one or more options from a list, as a dropdown (displayStyle checkbox) or as a row of toggle chips (displayStyle chips). The value is always a string array, also for mutuallyExclusive. Each change writes the whole array to the bound path and fires changeAction. filterable adds a search box. enterBehavior has no effect.",
  }
)

export const schema = componentSchema(ChoicePickerProps, { checkable: true })

export type ChoicePickerDef = Static<typeof ChoicePickerProps>
