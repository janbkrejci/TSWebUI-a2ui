import { type Static, Type } from "typebox"
import { ComponentId, componentSchema, DynamicBoolean, DynamicString } from "../../schema/common"
import { DEFAULT_ASIDE_BREAKPOINT, DEFAULT_ASIDE_WIDTH } from "./constants"

export * from "./constants"

/** Props of AsideLayout (catalog.md C54). */
export const AsideLayoutProps = Type.Object(
  {
    component: Type.Literal("AsideLayout"),
    child: ComponentId({
      description:
        "ID of the main area. It takes the free width. To show several components, wrap them in a Column.",
    }),
    aside: ComponentId({
      description:
        "ID of the side panel (for example a Column with an Accordion of activity and history). A hidden aside (visible false) leaves the main area alone at full width.",
    }),
    asideWidth: Type.Optional(
      Type.Integer({
        minimum: 120,
        default: DEFAULT_ASIDE_WIDTH,
        description: `Width of the panel beside the main area, in px. Default ${DEFAULT_ASIDE_WIDTH}.`,
      })
    ),
    breakpoint: Type.Optional(
      Type.Integer({
        minimum: 0,
        default: DEFAULT_ASIDE_BREAKPOINT,
        description: `Window width in px from which the panel stands beside the main area (followed live on resize); below it the panel is under the main area at full width. Default ${DEFAULT_ASIDE_BREAKPOINT}.`,
      })
    ),
    collapsed: Type.Optional(
      DynamicBoolean({
        default: false,
        description:
          "Whether the panel beside the main area is collapsed to a thin rail with an expand button. Bind it to a path for two-way: the collapse and expand buttons write it. Under the main area the panel never collapses. Default false.",
      })
    ),
    title: Type.Optional(
      DynamicString({
        description:
          "Heading of the side panel. Beside the main area it stands in one row with the collapse button, so the arrow lines up with it; collapsed, only the expand button shows. Under the main area it is the panel's first line. Default: no heading.",
      })
    ),
    collapsible: Type.Optional(
      Type.Boolean({
        default: true,
        description:
          "Show the collapse button at the panel's top (beside the main area only). Default true.",
      })
    ),
  },
  {
    description:
      "A main area with a side panel: on a wide window the panel stands right of the main area (sticky, its own scroll) and can collapse to a rail; on a narrow one it moves under the main area. Neither area clips, so a sticky Form footer in the main area keeps sticking.",
  }
)

export type AsideLayoutDef = Static<typeof AsideLayoutProps>

export const schema = componentSchema(AsideLayoutProps)
