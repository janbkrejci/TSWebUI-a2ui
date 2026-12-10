import { type Static, Type } from "typebox"
import { componentSchema, DynamicString, StringEnum } from "../../schema/common"
import { DIVIDER_AXES, DIVIDER_LABEL_ALIGNS } from "./constants"

export * from "./constants"

/** Props of Divider (catalog.md C17). */
export const DividerProps = Type.Object(
  {
    component: Type.Literal("Divider"),
    axis: Type.Optional(
      StringEnum(DIVIDER_AXES, {
        default: "horizontal",
        description:
          "The orientation of the divider: horizontal (default, a full-width line) or vertical (a line as tall as its parent; put it in a Row with align: stretch).",
      })
    ),
    label: Type.Optional(
      DynamicString({
        description:
          'Optional short caption shown with a horizontal divider (for example a section name). Ignored when axis is vertical. Bind it to a path ({"@path": "/x"}) or use formatString to show data-model values.',
      })
    ),
    labelAlign: Type.Optional(
      StringEnum(DIVIDER_LABEL_ALIGNS, {
        default: "center",
        description:
          "Where the label sits: center (default, small uppercase text in the middle of the line), start or end (a small heading above the line, aligned to the start or the end).",
      })
    ),
  },
  {
    description:
      "A thin horizontal or vertical line that separates content, with an optional label on horizontal dividers.",
  }
)

export type DividerDef = Static<typeof DividerProps>

export const schema = componentSchema(DividerProps)
