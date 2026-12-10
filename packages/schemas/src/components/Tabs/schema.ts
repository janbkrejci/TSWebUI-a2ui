import { type Static, Type } from "typebox"
import {
  ActionRef,
  Child,
  componentSchema,
  DynamicBoolean,
  DynamicNumber,
  DynamicString,
  IconName,
} from "../../schema/common"

/**
 * One tab of Tabs: the basic `title` and `child` plus the ext keys `icon`, `badge`, `visible`.
 */
export const TabItem = Type.Object(
  {
    title: DynamicString({
      description:
        'The tab title shown in the tab bar. Bind it to a path ({"@path": "/x"}) or use formatString to show data-model values.',
    }),
    child: Child({
      description:
        "The ID of the child component shown when this tab is active. To show several components, wrap them in a Column.",
    }),
    icon: Type.Optional(IconName({ description: "Ext. Optional icon shown before the title." })),
    badge: Type.Optional(
      DynamicString({
        description:
          "Ext. Optional short text (for example a count) shown in a pill after the title; an empty string hides the pill.",
      })
    ),
    visible: Type.Optional(
      DynamicBoolean({
        default: true,
        description:
          "Ext. When false the tab is not rendered. Indexes (`value`) still count hidden tabs. Default true.",
      })
    ),
  },
  { additionalProperties: false }
)

/** Props of Tabs (catalog.md C14). */
export const TabsProps = Type.Object(
  {
    component: Type.Literal("Tabs"),
    tabs: Type.Array(TabItem, {
      minItems: 1,
      description:
        "The tabs in display order, each with a title and the id of its child pane. At least one tab.",
    }),
    value: Type.Optional(
      DynamicNumber({
        default: 0,
        description:
          "Ext. Two-way: zero-based index of the active tab in the full tabs array (hidden tabs included). Bind it to a path to read or set the active tab; a user selection writes the new index there. Out-of-range values show the first tab; a hidden active tab shows the first visible tab. Default 0.",
      })
    ),
    changeAction: Type.Optional(
      ActionRef({
        description:
          "Ext. Action fired after the user selects another tab. The action context gets `value` (the new index) added.",
      })
    ),
    keepMounted: Type.Optional(
      Type.Boolean({
        default: false,
        description:
          "Ext. When true all visible tab panes stay mounted and inactive ones are hidden with CSS (keeps their local state). Default false: only the active pane is rendered.",
      })
    ),
    dropGroups: Type.Optional(
      Type.Array(Type.String({ minLength: 1 }), {
        description:
          "Ext. Drag-and-drop groups (Column `dnd.group`) whose items a tab title accepts as a drop. Needs `dropAction`; without both the tabs are no drop target.",
      })
    ),
    dropAction: Type.Optional(
      ActionRef({
        description:
          "Ext. Action fired when an item of one of `dropGroups` is dropped on a tab title. The action context gets `item`, `from`, `fromIndex` (as Column `dnd.moveAction`) and `tab` (index in the full tabs array, hidden tabs included). The drop does not select the tab.",
      })
    ),
  },
  {
    description:
      "A tab bar that shows one child pane at a time. The user switches panes by clicking a tab or with the arrow, Home and End keys; many tabs scroll horizontally.",
  }
)

export type TabsDef = Static<typeof TabsProps>

export const schema = componentSchema(TabsProps)
