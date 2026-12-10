import {
  ShellContentSlot,
  ShellHeadingSlot,
  useShellEmbedded,
  type WidgetProps,
} from "@tswebui/renderer/react"
import { APP_SHELL_DEFAULTS } from "@tswebui/schemas/components/AppShell/constants"
import type { AppShellDef } from "@tswebui/schemas/components/AppShell/schema"
import { type CSSProperties, type ReactNode, useCallback, useMemo, useState } from "react"
import { SidePanel } from "./SidePanel"
import { AppShellContext, type AppShellContextValue, DEFAULT_TOP_BAR_HEIGHT } from "./shellContext"
import { useSidebarState } from "./useSidebarState"
import { useSidePanelState } from "./useSidePanelState"

const isId = (value: unknown): value is string => typeof value === "string" && value !== ""

const toLength = (value: unknown, fallback: string): string =>
  typeof value === "string" && value.trim() !== "" ? value : fallback

/**
 * AppShell (C43): a sticky top bar, a sidebar, the content inset whose left margin follows the
 * sidebar width, and the window layer. Ported from TS `TsLayout`, `SidebarProvider` and
 * `SidebarInset`. The content region is `position: relative` and does not scroll; the scroller
 * inside it stays non-positioned, so the window layer outlet of `ShellContentSlot` is anchored
 * to the region and does not scroll with the content (architecture §7.2, AD8).
 *
 * The content component sits in a page wrapper that grows to the height of the content region
 * and never shrinks below its own content, and the content component stretches to that height.
 * A weighted child of a content Column therefore shares the region's height (a board fills the
 * page), while unweighted children keep their natural size and a tall page scrolls as before.
 *
 * An optional side panel (G10) sits right of the inset, outside the main landmark: on desktop
 * the content narrows next to it, below the mobile breakpoint it overlays the content.
 */
export function AppShell({ props, api }: WidgetProps<AppShellDef>): ReactNode {
  const sidebar = useSidebarState(props, api)
  const sidePanel = useSidePanelState(props, api)
  const hasSidePanel = isId(props.sidePanel)
  // Inside an embedded ShellHost (the gallery) the page owns the main landmark.
  const Inset = useShellEmbedded() ? "div" : "main"
  const hasTopBar = isId(props.topBar)
  const hasSidebar = isId(props.sidebar)
  const width = toLength(props.sidebarWidth, APP_SHELL_DEFAULTS.sidebarWidth)
  const collapsedWidth = toLength(props.collapsedWidth, APP_SHELL_DEFAULTS.collapsedWidth)

  const [reportedHeight, setReportedHeight] = useState<number>(DEFAULT_TOP_BAR_HEIGHT)
  const setTopBarHeight = useCallback((px: number): void => {
    if (Number.isFinite(px) && px >= 0) setReportedHeight(px)
  }, [])
  const topBarHeight = hasTopBar ? reportedHeight : 0

  const value = useMemo<AppShellContextValue>(
    () => ({
      ...sidebar,
      hasTopBar,
      hasSidebar,
      topBarHeight,
      width,
      collapsedWidth,
      setTopBarHeight,
    }),
    [sidebar, hasTopBar, hasSidebar, topBarHeight, width, collapsedWidth, setTopBarHeight]
  )

  const { isOpen, isCollapsed, isMobile, isTransitioning } = sidebar
  const marginLeft = hasSidebar && !isMobile && isOpen ? (isCollapsed ? collapsedWidth : width) : 0
  const style = {
    "--app-shell-sidebar-width": width,
    "--app-shell-collapsed-width": collapsedWidth,
    "--app-shell-top-bar-height": `${topBarHeight}px`,
  } as CSSProperties

  return (
    <AppShellContext value={value}>
      <div
        data-slot="app-shell"
        data-state={isOpen ? "open" : "closed"}
        data-collapsed={String(isCollapsed)}
        data-mobile={String(isMobile)}
        data-transitioning={String(isTransitioning)}
        data-side-panel={hasSidePanel ? (sidePanel.isOpen ? "open" : "closed") : "none"}
        className="bg-canvas text-canvas-foreground flex min-h-0 w-full flex-col"
        style={style}
      >
        {hasTopBar ? (
          <div data-slot="app-shell-top-bar" className="sticky top-0 z-50 shrink-0">
            {api.renderChild(props.topBar as string)}
          </div>
        ) : null}
        {hasSidebar ? (
          <div data-slot="app-shell-sidebar" className="contents">
            {api.renderChild(props.sidebar as string)}
          </div>
        ) : null}
        <div data-slot="app-shell-body" className="flex min-h-0 w-full">
          <Inset
            data-slot="app-shell-inset"
            className="flex min-w-0 flex-1 flex-col transition-[margin-left] duration-300 ease-in-out motion-reduce:transition-none"
            style={{ marginLeft }}
          >
            <ShellHeadingSlot />
            <div
              data-slot="app-shell-content"
              className="relative flex min-h-0 flex-col overflow-hidden"
              style={{ height: `calc(100vh - ${topBarHeight}px)` }}
            >
              <div
                data-slot="app-shell-scroll"
                className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto p-4"
              >
                {isId(props.content) ? (
                  <div
                    data-slot="app-shell-page"
                    className="flex shrink-0 grow basis-auto flex-col empty:hidden *:grow"
                  >
                    {api.renderChild(props.content)}
                  </div>
                ) : null}
                <ShellContentSlot />
                <div data-slot="app-shell-windows" className="contents">
                  {api.renderChildren(props.windows)}
                </div>
              </div>
            </div>
          </Inset>
          {hasSidePanel ? (
            <SidePanel state={sidePanel} isMobile={isMobile} topBarHeight={topBarHeight}>
              {api.renderChild(props.sidePanel as string)}
            </SidePanel>
          ) : null}
        </div>
      </div>
    </AppShellContext>
  )
}
