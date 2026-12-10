import { type Static, Type } from "typebox"
import {
  ActionRef,
  ChildList,
  componentSchema,
  DataBinding,
  DynamicString,
} from "../../schema/common"
import { TOOLBAR_SEARCH_DEBOUNCE_MS } from "./constants"

export * from "./constants"

/** Props of Toolbar (catalog.md C51). */
export const ToolbarProps = Type.Object(
  {
    component: Type.Literal("Toolbar"),
    children: ChildList({
      description:
        "Leading items on the left (for example a saved-filter Select and its menu button). They keep their width; the row never wraps.",
    }),
    end: Type.Optional(
      ChildList({
        description:
          "Items after the search field (for example the 'Filter' Popover). They keep their width.",
      })
    ),
    search: Type.Optional(
      DataBinding({
        description:
          "Two-way binding to the search text (string). When set, a search input (magnifier icon, type search, a clear button) stands between children and end and takes the free width. Absent: no own search input (inside a Table's toolbar slot the Table's search shows there instead).",
      })
    ),
    searchPlaceholder: Type.Optional(
      DynamicString({
        description:
          "Placeholder and accessible name of the search input. Defaults to the library text 'Search…'.",
      })
    ),
    searchAction: Type.Optional(
      ActionRef({
        description: `Fired ${TOOLBAR_SEARCH_DEBOUNCE_MS} ms after the last keystroke in the search input, at once on Enter and on clear. The context gets \`search\` (the trimmed text) added.`,
      })
    ),
  },
  {
    description:
      "One row of controls above a list: leading items, a search field that takes the free width, trailing items. It never wraps. Inside a Table's toolbar slot it also shows the table's search and controls, and the selection bar while rows are selected.",
  }
)

export type ToolbarDef = Static<typeof ToolbarProps>

export const schema = componentSchema(ToolbarProps)
