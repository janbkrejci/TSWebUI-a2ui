import { type Static, Type } from "typebox"
import { ChildList, componentSchema, StringEnum } from "../../schema/common"
import { ALIGN_VALUES, GAP_VALUES, JUSTIFY_VALUES } from "./constants"

export * from "./constants"

/** Props of Row (catalog.md C10): basic `children`, `justify`, `align` (D9) plus `gap`, `wrap` (D20, D31). */
export const RowProps = Type.Object(
  {
    component: Type.Literal("Row"),
    children: ChildList({
      description:
        "Defines the children. Use an array of strings for a fixed set of children, or a template object to generate children from a data list. Children cannot be defined inline, they must be referred to by ID. A template renders its component once per array item; relative paths inside it resolve against that item.",
    }),
    justify: Type.Optional(
      StringEnum(JUSTIFY_VALUES, {
        default: "start",
        description:
          "Defines the arrangement of children along the main axis (horizontally). Use 'spaceBetween' to push items to the edges, or 'start'/'end'/'center' to pack them together. 'stretch' gives every child an equal share of the width (flex: 1 1 0).",
      })
    ),
    align: Type.Optional(
      StringEnum(ALIGN_VALUES, {
        default: "stretch",
        description:
          "Defines the alignment of children along the cross axis (vertically). This is similar to the CSS 'align-items' property, but uses camelCase values (e.g., 'start').",
      })
    ),
    gap: Type.Optional(
      StringEnum(GAP_VALUES, {
        default: "md",
        description:
          "Spacing between children: none 0, xs 4px, sm 8px, md 16px (default), lg 24px.",
      })
    ),
    wrap: Type.Optional(
      Type.Boolean({
        default: false,
        description:
          "When true, children that do not fit wrap onto the next line. Default false (one line).",
      })
    ),
  },
  {
    description:
      "A layout component that arranges its children horizontally. To create a grid layout, nest Columns within this Row. Give a child `weight` to make it grow proportionally to the other weighted children.",
  }
)

export type RowDef = Static<typeof RowProps>

export const schema = componentSchema(RowProps)
