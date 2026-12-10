import { type Static, Type } from "typebox"
import {
  ActionRef,
  ComponentId,
  componentSchema,
  DynamicString,
  IconName,
  StringEnum,
} from "../../schema/common"
import { ALERT_VARIANTS } from "./constants"

export * from "./constants"

/** Props of Alert (catalog.md C08). */
export const AlertProps = Type.Object(
  {
    component: Type.Literal("Alert"),
    title: Type.Optional(
      DynamicString({
        description:
          'Optional bold heading line of the alert. Bind it to a path ({"@path": "/x"}) or use formatString to show data-model values.',
      })
    ),
    text: Type.Optional(
      DynamicString({
        default: "",
        description:
          "Plain-text message shown under the title. Can be bound to a path or use formatString. Default empty.",
      })
    ),
    child: Type.Optional(
      ComponentId({
        description:
          "Id of another component rendered as rich body content after `text` (for example a Text with markdown or a Row of Buttons).",
      })
    ),
    variant: Type.Optional(
      StringEnum(ALERT_VARIANTS, {
        default: "default",
        description:
          "Meaning and colour (from the theme tokens): default (neutral card), information (informational), success (positive outcome), warning (needs attention), destructive (error or danger; announced assertively with role=alert).",
      })
    ),
    icon: Type.Optional(
      IconName({
        description:
          "Overrides the variant's default icon. Defaults: default, information and destructive use `info`; warning uses `warning`; success uses `checkCircle`.",
      })
    ),
    closable: Type.Optional(
      Type.Boolean({
        default: false,
        description:
          "When true, a close button is shown. Closing hides the alert; if `visible` is bound to a path, false is written there; then `dismissAction` fires. Default false.",
      })
    ),
    dismissAction: Type.Optional(
      ActionRef({
        description:
          "Action fired after the user closes the alert (requires closable). Adds no extra context keys.",
      })
    ),
  },
  {
    description:
      "A callout box with an icon, optional title, message and rich body, coloured by variant; optionally closable by the user.",
  }
)

export type AlertDef = Static<typeof AlertProps>

export const schema = componentSchema(AlertProps)
