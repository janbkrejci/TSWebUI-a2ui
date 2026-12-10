import { type Static, Type } from "typebox"
import {
  ActionRef,
  ChildList,
  componentSchema,
  DynamicString,
  StringEnum,
} from "../../schema/common"
import { ALIGN_VALUES, GAP_VALUES, JUSTIFY_VALUES } from "./constants"

export * from "./constants"

/** Props of Column (catalog.md C11): as Row (C10) on the vertical axis, plus the optional `dnd`. */
export const ColumnProps = Type.Object(
  {
    component: Type.Literal("Column"),
    children: ChildList({
      description:
        "Defines the children. Use an array of strings for a fixed set of children, or a template object to generate children from a data list. Children cannot be defined inline, they must be referred to by ID. A template renders its component once per array item; relative paths inside it resolve against that item.",
    }),
    justify: Type.Optional(
      StringEnum(JUSTIFY_VALUES, {
        default: "start",
        description:
          "Defines the arrangement of children along the main axis (vertically). Use 'spaceBetween' to push items to the edges (e.g. header at top, footer at bottom), or 'start'/'end'/'center' to pack them together. 'stretch' gives every child an equal share of the height (flex: 1 1 0).",
      })
    ),
    align: Type.Optional(
      StringEnum(ALIGN_VALUES, {
        default: "stretch",
        description:
          "Defines the alignment of children along the cross axis (horizontally). This is similar to the CSS 'align-items' property.",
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
          "When true, children that do not fit wrap into the next column (needs a bounded height). Default false.",
      })
    ),
    dnd: Type.Optional(
      Type.Object(
        {
          group: Type.String({
            minLength: 1,
            description:
              "Drag-and-drop group. Children move only between Columns with the same group; in nested Columns the innermost Column of the dragged item's group owns the gesture.",
          }),
          moveAction: Type.Optional(
            ActionRef({
              description:
                "Fired on this Column when a child is dropped into it, context {item, from, fromIndex, to, index}: item = id of the moved child, from/to = ids of the source/target Column, fromIndex = position in the source `children`, index = 0-based slot in the target's current `children` (counted before the item is removed, so dropping back in place gives fromIndex or fromIndex+1). Also fired on the source Column by Alt+ArrowUp/ArrowDown on a grip, context {item, from, fromIndex, dir} with dir -1 or 1. Nothing moves on the client: the server must update `children`.",
            })
          ),
          emptyText: Type.Optional(
            DynamicString({
              description:
                "Text shown while the Column has no children; an empty Column still accepts drops.",
            })
          ),
        },
        {
          additionalProperties: false,
          description:
            "Makes the id-listed children a drag-and-drop list: each gets a focusable grip to drag it by or to move it with Alt+ArrowUp/ArrowDown. Template children are not draggable. A Tabs whose `dropGroups` contains the group also accepts the drag on its tab titles (`dropAction`).",
        }
      )
    ),
  },
  {
    description:
      "A layout component that arranges its children vertically. To create a grid layout, nest Rows within this Column. Give a child `weight` to make it grow proportionally to the other weighted children. Set `dnd` to let the user move children between Columns of the same group (the server applies the move).",
  }
)

export type ColumnDef = Static<typeof ColumnProps>

export const schema = componentSchema(ColumnProps)
