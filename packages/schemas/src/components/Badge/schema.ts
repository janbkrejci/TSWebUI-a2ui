import { type Static, Type } from "typebox"
import { componentSchema, DynamicString, IconName, StringEnum, Tone } from "../../schema/common"
import { BADGE_VARIANTS } from "./constants"

export * from "./constants"

/** Props of Badge (catalog.md C07). */
export const BadgeProps = Type.Object(
  {
    component: Type.Literal("Badge"),
    text: DynamicString({
      description:
        'Short label shown inside the badge (for example a status or a count). Bind it to a path ({"@path": "/x"}) or use formatString to show data-model values.',
    }),
    tone: Type.Optional(
      Tone({
        default: "neutral",
        description:
          "Semantic colour from the theme tokens: neutral (default), info, success, warning, danger.",
      })
    ),
    variant: Type.Optional(
      StringEnum(BADGE_VARIANTS, {
        default: "soft",
        description:
          "Fill style: solid (filled with the tone colour), soft (light tinted background, default), outline (tone-coloured border and text, no fill).",
      })
    ),
    dot: Type.Optional(
      Type.Boolean({
        default: false,
        description:
          "When true, a small dot in the tone colour is shown before the text (a status indicator). Default false.",
      })
    ),
    icon: Type.Optional(
      IconName({
        description: "Optional leading icon from the catalog icon set, shown before the text.",
      })
    ),
  },
  {
    description:
      "A small inline pill-shaped label for statuses, counts and categories, coloured by tone.",
  }
)

export type BadgeDef = Static<typeof BadgeProps>

export const schema = componentSchema(BadgeProps)
