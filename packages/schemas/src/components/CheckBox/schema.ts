import { type Static, Type } from "typebox"
import { componentSchema, DynamicBoolean, DynamicString, fieldBaseProps } from "../../schema/common"

// FB `placeholder` and `enterBehavior` do not apply to CheckBox (catalog.md C22).
const {
  placeholder: _placeholder,
  enterBehavior: _enterBehavior,
  required: _required,
  ...checkBoxFieldProps
} = fieldBaseProps

const CheckBoxProps = Type.Object(
  {
    component: Type.Literal("CheckBox"),
    label: DynamicString({
      description: "The text to display next to the checkbox. Clicking it toggles the checkbox.",
    }),
    value: DynamicBoolean({
      description:
        "The current state of the checkbox (true for checked, false for unchecked). Bind it to a data path: every toggle writes the new boolean there.",
    }),
    required: Type.Optional(
      Type.Boolean({
        default: false,
        description:
          "The checkbox must be checked: shows an asterisk, sets aria-required and adds an implicit check that the value is true. Literal only.",
      })
    ),
    ...checkBoxFieldProps,
  },
  {
    description:
      "A checkbox with a clickable label on its right. Every toggle writes the bound boolean and fires changeAction. Space toggles it.",
  }
)

export const schema = componentSchema(CheckBoxProps, { checkable: true })

export type CheckBoxDef = Static<typeof CheckBoxProps>
