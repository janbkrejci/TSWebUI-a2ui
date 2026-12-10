import { type Static, Type } from "typebox"
import {
  ActionRef,
  ComponentId,
  componentSchema,
  DataBinding,
  DynamicString,
  IconName,
} from "../../schema/common"

/** Defaults of the literal Sidebar props (catalog.md C45). */
export const SIDEBAR_DEFAULTS = { collapsibleSections: false } as const

/** One navigation item of Sidebar (catalog.md C45 `NavItem`). */
export const NavItem = Type.Object(
  {
    id: Type.String({
      minLength: 1,
      description:
        "Unique id of the item. activeItem holds it, and navigateAction receives it as `item`.",
    }),
    label: DynamicString({ description: "Text of the item." }),
    icon: Type.Optional(
      IconName({
        description: "Icon shown before the label (also in the collapsed rail).",
      })
    ),
    badge: Type.Optional(
      DynamicString({
        description:
          "Short text (for example a count) shown in a pill after the label; an empty string hides it.",
      })
    ),
    disabled: Type.Optional(
      Type.Boolean({ default: false, description: "When true the item cannot be clicked." })
    ),
    action: Type.Optional(
      ActionRef({
        description:
          'Own action of the item. It wins over navigateAction, for example {"functionCall": {"@call": "openUrl", "args": {"url": "https://example.com"}}}.',
      })
    ),
  },
  { additionalProperties: false, description: "A navigation item of the sidebar." }
)

/** A titled group of items (catalog.md C45 `NavSection`). */
export const NavSection = Type.Object(
  {
    title: DynamicString({ description: "Heading of the section." }),
    items: Type.Array(NavItem, { description: "Items of the section, in display order." }),
  },
  { additionalProperties: false, description: "A titled section of navigation items." }
)

/** Props of Sidebar (catalog.md C45). */
export const SidebarProps = Type.Object(
  {
    component: Type.Literal("Sidebar"),
    items: Type.Union([Type.Array(NavSection), Type.Array(NavItem), DataBinding()], {
      description:
        'Navigation: either a flat list of items or a list of titled sections with items. Bind it to a data path (for example {"@path": "/nav/sections"}) so relative paths in the actions resolve against the clicked item.',
    }),
    activeItem: Type.Optional(
      DynamicString({
        description:
          'Two-way: id of the active item, marked with aria-current="page". Bind it to a path; a click on an item writes its id there.',
      })
    ),
    navigateAction: Type.Optional(
      ActionRef({
        description:
          'Fired on an item click unless the item has its own action. The context gets `item` (the item id) added. With `items` bound to a path, relative paths in the context resolve against the clicked item (for example {"@path": "label"}).',
      })
    ),
    collapsibleSections: Type.Optional(
      Type.Boolean({
        default: SIDEBAR_DEFAULTS.collapsibleSections,
        description:
          "Accordion mode: only one section is open at a time; a click on a section heading folds or unfolds it, and the section containing activeItem opens on mount and whenever activeItem changes. Default false.",
      })
    ),
    logo: Type.Optional(
      Type.Object(
        {
          text: Type.Optional(DynamicString({ description: "Application name next to the logo." })),
          imageUrl: Type.Optional(
            DynamicString({
              description: "URL of the logo image (http, https or data:image). Wins over icon.",
            })
          ),
          icon: Type.Optional(
            IconName({ description: "Icon shown as the logo graphic when no imageUrl is set." })
          ),
        },
        {
          additionalProperties: false,
          description:
            "Logo in the sidebar header. It is shown only when the AppShell has no TopBar.",
        }
      )
    ),
    footer: Type.Optional(
      ComponentId({
        description:
          "ID of a component pinned to the bottom of the sidebar (for example a user Card or a logout Button).",
      })
    ),
  },
  {
    description:
      "Navigation sidebar of an AppShell: flat items or titled sections, the active item and navigation actions; on mobile an overlay with a backdrop. Use it as the sidebar of an AppShell.",
  }
)

export type SidebarDef = Static<typeof SidebarProps>

export const schema = componentSchema(SidebarProps, { allowedParents: ["AppShell"] })
