import { type Static, Type } from "typebox"
import {
  componentSchema,
  DataBinding,
  DynamicString,
  DynamicValue,
  fieldBaseProps,
  StringEnum,
  Tone,
} from "../../schema/common"

// All FB props apply except `placeholder`, which is for text-like and picker controls only.
// `enterBehavior` is accepted for the FB contract but has no effect: K1 covers text-like controls
// only.
const { placeholder: _placeholder, ...buttonGroupFieldProps } = fieldBaseProps

export const BUTTON_GROUP_VARIANTS = ["segmented", "process"] as const
export type ButtonGroupVariant = (typeof BUTTON_GROUP_VARIANTS)[number]

/** One button of a ButtonGroup: the C25 option without `description`, plus `tone` (catalog.md C29). */
const ButtonGroupOption = Type.Object(
  {
    label: DynamicString({ description: "Text shown on the button." }),
    value: Type.Union([Type.String(), Type.Number(), Type.Boolean()], {
      description: "Value written (with its JSON type) when the button is chosen.",
    }),
    disabled: Type.Optional(
      Type.Boolean({ default: false, description: "When true the button cannot be chosen." })
    ),
    tone: Type.Optional(
      Tone({
        description:
          "Colour of the button (neutral, info, success, warning, danger). The active button is filled in this tone; an inactive one is a soft tint of it. Without a tone the active button uses the primary colour and inactive ones are outlined (segmented) or muted (process).",
      })
    ),
  },
  {
    additionalProperties: false,
    description: "One button: label, typed value, optional disabled flag and tone.",
  }
)

const ButtonGroupProps = Type.Object(
  {
    component: Type.Literal("ButtonGroup"),
    label: Type.Optional(
      DynamicString({
        description:
          "Group label shown above the buttons; it is also the radiogroup's accessible name.",
      })
    ),
    options: Type.Union([Type.Array(ButtonGroupOption), Type.Array(Type.String()), DataBinding()], {
      description:
        "The buttons: an array of {label, value, disabled?, tone?} objects, a string array shorthand (label = value), or a binding to either. value may be a string, number or boolean and is written with its type. A string is always taken literally as both label and value; it is never parsed for flags.",
    }),
    value: Type.Optional(
      DynamicValue({
        default: null,
        description:
          "The chosen option value (string, number, boolean or null). Bind it to a data path: clicking a button writes that option's original typed value there. Clicking the already active button does nothing. A value that matches no option activates no button.",
      })
    ),
    variant: Type.Optional(
      StringEnum(BUTTON_GROUP_VARIANTS, {
        default: "segmented",
        description:
          "Look of the group: segmented joins the buttons into one bar; process draws them as overlapping chevron steps (for a workflow status). Literal only.",
      })
    ),
    ...buttonGroupFieldProps,
  },
  {
    description:
      "A single-choice input drawn as a row of buttons, either joined (segmented) or as chevron steps (process). The active button is filled. Clicking an enabled, non-active button writes its typed value to the bound path and fires changeAction; clicking the active one does nothing. Keyboard: Tab enters on the active button, the arrow keys move and select. enterBehavior has no effect.",
  }
)

export const schema = componentSchema(ButtonGroupProps, { checkable: true })

export type ButtonGroupDef = Static<typeof ButtonGroupProps>
