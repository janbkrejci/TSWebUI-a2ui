import { type Static, Type } from "typebox"
import {
  ChildList,
  ComponentId,
  componentSchema,
  DynamicBoolean,
  DynamicString,
} from "../../schema/common"
import { APP_SHELL_DEFAULTS, SIDE_PANEL_MAX_PX, SIDE_PANEL_MIN_PX } from "./constants"

export * from "./constants"

/** Props of AppShell (catalog.md C43). */
export const AppShellProps = Type.Object(
  {
    component: Type.Literal("AppShell"),
    content: ComponentId({
      description:
        "ID of the main area, rendered in the scrollable content region. To show several components, wrap them in a Column. Other surfaces stack below it.",
    }),
    topBar: Type.Optional(
      ComponentId({
        description: "ID of a TopBar component, rendered sticky at the top of the shell.",
      })
    ),
    sidebar: Type.Optional(
      ComponentId({
        description:
          "ID of a Sidebar component. It reads and changes the shell's open and collapsed state.",
      })
    ),
    windows: Type.Optional(
      ChildList({
        description:
          "Window components shown in a layer over the content area. A Window portals into this layer wherever it is declared, so this list is a convenient place to declare them.",
      })
    ),
    sidebarOpen: Type.Optional(
      DynamicBoolean({
        description:
          'Two-way. Bind it to a path ({"@path": "/x"}) to read or set whether the sidebar is open; user toggles write it. A bound value wins over the stored client preference. When absent, the stored preference is used, else open on desktop and closed on mobile. Below mobileBreakpoint the sidebar starts closed and closes when the window becomes narrow.',
      })
    ),
    sidebarCollapsed: Type.Optional(
      DynamicBoolean({
        default: false,
        description:
          "Two-way. Collapses the sidebar to an icon rail; desktop only (the sidebar is always expanded on mobile). A bound value wins over the stored client preference, else the preference applies, else false.",
      })
    ),
    mobileBreakpoint: Type.Optional(
      Type.Number({
        default: APP_SHELL_DEFAULTS.mobileBreakpoint,
        minimum: 0,
        description:
          "Viewport width in px below which the shell is in mobile mode (sidebar as an overlay, closed by default, never collapsed). Default 768.",
      })
    ),
    sidebarWidth: Type.Optional(
      Type.String({
        default: APP_SHELL_DEFAULTS.sidebarWidth,
        description: "CSS length of the expanded sidebar width. Default 16rem.",
      })
    ),
    collapsedWidth: Type.Optional(
      Type.String({
        default: APP_SHELL_DEFAULTS.collapsedWidth,
        description: "CSS length of the collapsed sidebar (icon rail) width. Default 4rem.",
      })
    ),
    sidePanel: Type.Optional(
      ComponentId({
        description:
          "ID of the side panel content, shown on the right next to content (for example an agent chat). On desktop the content area narrows to make room; below mobileBreakpoint the panel is an overlay over the content with a backdrop. The panel is an aside landmark with a close button. Without it, sidePanelOpen and sidePanelWidth are ignored.",
      })
    ),
    sidePanelOpen: Type.Optional(
      DynamicBoolean({
        description:
          'Two-way. Bind it to a path ({"@path": "/x"}) to read or set whether the side panel is shown; a user close (the close button, Escape or a backdrop click on mobile) writes false. When absent the panel is shown. Crossing mobileBreakpoint does not change it and it is not persisted on the client.',
      })
    ),
    sidePanelWidth: Type.Optional(
      DynamicString({
        default: APP_SHELL_DEFAULTS.sidePanelWidth,
        description: `Two-way. CSS length of the side panel width, for example "24rem" or "400px". Default 24rem. On desktop it is clamped to ${SIDE_PANEL_MIN_PX}-${SIDE_PANEL_MAX_PX} px. The user resizes the panel by dragging its left edge or with the arrow keys, Home and End on the resize handle; when bound, the result is written as "<n>px" (on release for a drag). On mobile the panel is at most the viewport width and cannot be resized.`,
      })
    ),
  },
  {
    description:
      "Application shell: an optional sticky top bar, an optional sidebar, the main content area with its left margin following the sidebar width, an optional side panel on the right (for example an agent chat), and a layer for windows. Use it as the root of the shell surface; other surfaces are shown inside its content area.",
  }
)

export type AppShellDef = Static<typeof AppShellProps>

export const schema = componentSchema(AppShellProps, { allowedParents: ["Surface"] })
