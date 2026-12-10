import { type Static, Type } from "typebox"
import { ChildList, componentSchema, DynamicString, StringEnum } from "../../schema/common"
import { ALIGN_VALUES, DIRECTION_VALUES, GAP_VALUES } from "./constants"

export * from "./constants"

/** Props of List (catalog.md C12): the basic catalog List plus gap, divided and emptyText. */
export const ListProps = Type.Object(
  {
    component: Type.Literal("List"),
    children: ChildList({
      description:
        "Defines the children. Use an array of strings for a fixed set of children, or a template object to generate children from a data list. Children cannot be defined inline, they must be referred to by ID. A template renders its component once per array item; relative paths inside it resolve against that item. Each child becomes one list item.",
    }),
    direction: Type.Optional(
      StringEnum(DIRECTION_VALUES, {
        default: "vertical",
        description:
          "The direction in which the list items are laid out. 'vertical' stacks items and scrolls vertically when the parent bounds the height; 'horizontal' lays them out in a row that scrolls horizontally (hidden scrollbar), each item at most 80% wide.",
      })
    ),
    align: Type.Optional(
      StringEnum(ALIGN_VALUES, {
        default: "stretch",
        description:
          "Defines the alignment of children along the cross axis. This is similar to the CSS 'align-items' property.",
      })
    ),
    gap: Type.Optional(
      StringEnum(GAP_VALUES, {
        default: "sm",
        description:
          "Spacing between items: none 0, xs 4px, sm 8px (default), md 16px, lg 24px. Ignored when divided is true.",
      })
    ),
    divided: Type.Optional(
      Type.Boolean({
        default: false,
        description:
          "When true, a 1px border separates adjacent items (the gap is replaced by padding around the separator). Default false.",
      })
    ),
    emptyText: Type.Optional(
      DynamicString({
        description:
          "Text shown instead of the list when it has no items (e.g. an empty template array). Bind to a path or use a literal.",
      })
    ),
  },
  {
    description:
      "A scrollable list of items. Each child is rendered as a list item (role=listitem). Use a template ChildList to render one item per data-model array element; use emptyText for the empty state.",
  }
)

export type ListDef = Static<typeof ListProps>

export const schema = componentSchema(ListProps)
