import { type Static, Type } from "typebox"
import {
  ActionRef,
  BUTTON_VARIANTS,
  ComponentId,
  componentSchema,
  DataBinding,
  DynamicNumber,
  DynamicString,
  IconName,
  StringEnum,
} from "../../schema/common"
import { DEFAULT_POPOVER_WIDTH, POPOVER_ALIGNS } from "./constants"

export * from "./constants"

/** Props of Popover (catalog.md C53). */
export const PopoverProps = Type.Object(
  {
    component: Type.Literal("Popover"),
    label: DynamicString({ description: "Text of the trigger button." }),
    icon: Type.Optional(IconName({ description: "Icon shown before the trigger text." })),
    count: Type.Optional(
      DynamicNumber({
        description:
          "A small count badge on the trigger when greater than 0 (for example the number of active filter conditions); the trigger's accessible name becomes 'label (count)'.",
      })
    ),
    variant: Type.Optional(
      StringEnum(BUTTON_VARIANTS, {
        default: "outline",
        description: "Visual style of the trigger, as Button's variant. Default 'outline'.",
      })
    ),
    content: ComponentId({
      description:
        "ID of the component shown in the panel. To show several components, wrap them in a Column.",
    }),
    open: Type.Optional(
      DataBinding({
        description:
          "Two-way binding to whether the panel is open (boolean). The trigger writes true; Escape, a click outside and the agent's false close it. Choosing an option in a dropdown inside the panel does not close it.",
      })
    ),
    closeAction: Type.Optional(
      ActionRef({
        description:
          "Fired after the user closes the panel (Escape, a click outside, the trigger), after open=false is written. Adds nothing to the context. Not fired when the agent closes it.",
      })
    ),
    align: Type.Optional(
      StringEnum(POPOVER_ALIGNS, {
        default: "start",
        description: "Alignment of the panel to the trigger: start (default), center or end.",
      })
    ),
    width: Type.Optional(
      Type.Integer({
        minimum: 120,
        default: DEFAULT_POPOVER_WIDTH,
        description: `Width of the panel in px, capped to the viewport. Default ${DEFAULT_POPOVER_WIDTH}.`,
      })
    ),
  },
  {
    description:
      "A button that opens an anchored panel under it with agent-rendered content (for example a filter condition form). Focus moves into the panel on open and back to the button on close.",
  }
)

export type PopoverDef = Static<typeof PopoverProps>

export const schema = componentSchema(PopoverProps)
