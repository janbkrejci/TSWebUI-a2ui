import { type Static, Type } from "typebox"
import { Child, ComponentId, componentSchema, DynamicString, StringEnum } from "../../schema/common"

export const CARD_PADDINGS = ["default", "none"] as const
export type CardPadding = (typeof CARD_PADDINGS)[number]
export const CARD_VARIANTS = ["bordered", "surface"] as const
export type CardVariant = (typeof CARD_VARIANTS)[number]

/** Props of Card (catalog.md C13). */
export const CardProps = Type.Object(
  {
    component: Type.Literal("Card"),
    child: Child({
      description:
        "Id of the single component shown in the card body. To show several components, wrap them in a Column.",
    }),
    title: Type.Optional(
      DynamicString({
        description:
          'Optional card heading. Bind it to a path ({"@path": "/x"}) or use formatString to show data-model values.',
      })
    ),
    description: Type.Optional(
      DynamicString({
        description:
          "Optional muted line under the title. The header is shown only when title or description is non-empty.",
      })
    ),
    footer: Type.Optional(
      ComponentId({
        description:
          "Id of a component shown in the card footer below the body, for example a Row of Buttons.",
      })
    ),
    padding: Type.Optional(
      StringEnum(CARD_PADDINGS, {
        default: "default",
        description:
          "Body padding: 'default' adds inner padding; 'none' makes the body flush with the card border (use it for a Table or an Image). Default 'default'.",
      })
    ),
    variant: Type.Optional(
      StringEnum(CARD_VARIANTS, {
        default: "bordered",
        description:
          "'bordered' (default) is a card with a border and shadow, for a separate thing such as a card on a board; 'surface' is a plain work surface on the page background without border or shadow, for a table, form, panel or dashboard tile.",
      })
    ),
  },
  {
    description:
      "A container around a single child, with an optional header (title, description) and an optional footer. By default a bordered card, which stays distinct when nested; variant 'surface' is a plain work surface on the page background, without border or shadow.",
  }
)

export type CardDef = Static<typeof CardProps>

export const schema = componentSchema(CardProps)
