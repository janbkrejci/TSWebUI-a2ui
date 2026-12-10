import { type Static, Type } from "typebox"
import { componentSchema, DynamicBoolean, DynamicString, fieldBaseProps } from "../../schema/common"

// FB `placeholder` and `enterBehavior` do not apply to Switch (catalog.md C23).
const {
  placeholder: _placeholder,
  enterBehavior: _enterBehavior,
  required: _required,
  ...switchFieldProps
} = fieldBaseProps

const SwitchProps = Type.Object(
  {
    component: Type.Literal("Switch"),
    label: DynamicString({
      description: "The text to display next to the switch. Clicking it toggles the switch.",
    }),
    value: DynamicBoolean({
      description:
        "The current state of the switch (true for on, false for off). Bind it to a data path: every toggle writes the new boolean there.",
    }),
    required: Type.Optional(
      Type.Boolean({
        default: false,
        description:
          "The switch must be on: shows an asterisk, sets aria-required and adds an implicit check that the value is true. Literal only.",
      })
    ),
    ...switchFieldProps,
  },
  {
    description:
      "A toggle switch with a clickable label on its right. Every toggle writes the bound boolean and fires changeAction. Space toggles it.",
  }
)

export const schema = componentSchema(SwitchProps, { checkable: true })

export type SwitchDef = Static<typeof SwitchProps>
