import type { Action } from "@tswebui/protocol/types"
import { resolveDataPath } from "@tswebui/renderer/core/resolve"
import type { WidgetProps } from "@tswebui/renderer/react"
import type { SidebarDef } from "@tswebui/schemas/components/Sidebar/schema"
import { type CSSProperties, type ReactNode, useEffect, useId, useRef, useState } from "react"
import { cn } from "../../lib/cn"
import { renderIcon } from "../../runtime/icons"
import { useT } from "../../runtime/strings"
import { Button } from "../../ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "../../ui/tooltip"
import { useAppShell } from "../AppShell/shellContext"
import {
  findActiveSection,
  itemScope,
  itemsPathOf,
  type NormItem,
  type NormNav,
  normalizeNav,
} from "./items"

/** Non-empty `accessibility.label` of ComponentCommon, if any. */
function accessibilityLabel(props: object): string | undefined {
  const accessibility = (props as { accessibility?: unknown }).accessibility
  if (typeof accessibility !== "object" || accessibility === null) return undefined
  const label = (accessibility as { label?: unknown }).label
  return typeof label === "string" && label !== "" ? label : undefined
}

/** Width of the sidebar outside an AppShell (the AppShell default). */
const STANDALONE_WIDTH = "16rem"

/** A ghost button inside the sidebar, in the sidebar's colours. */
const GHOST =
  "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:border-sidebar-ring focus-visible:ring-sidebar-ring/50 dark:hover:bg-sidebar-accent/50"

const nonEmpty = (value: unknown): string | undefined =>
  typeof value === "string" && value !== "" ? value : undefined

const warned = new Set<string>()

function warnOnce(key: string, message: string): void {
  if (warned.has(key)) return
  warned.add(key)
  console.warn(message)
}

/**
 * Two-way `activeItem`: a bound value wins; an unbound literal seeds local state (a changed
 * literal re-seeds it); a bound path without a value falls back to local state.
 */
function useActiveItem(
  bound: boolean,
  value: unknown
): { readonly active: string | undefined; setLocal(next: string): void } {
  const resolved = typeof value === "string" ? value : undefined
  const literal = bound ? undefined : resolved
  const [local, setLocal] = useState<string | undefined>(literal)
  const [seed, setSeed] = useState<string | undefined>(literal)
  if (seed !== literal) {
    setSeed(literal)
    if (literal !== undefined) setLocal(literal)
  }
  return { active: bound && resolved !== undefined ? resolved : local, setLocal }
}

/**
 * Accordion state of `collapsibleSections` (TS `openSection` + pathname effect). One section is
 * open; the section holding the active item opens on mount and whenever the active id or the
 * index of its section changes (bound items arriving later, items moving). A manual toggle changes
 * neither, so a later re-render never overrides it. Synced during render, like `useActiveItem`.
 */
function useAccordion(
  enabled: boolean,
  nav: NormNav,
  active: string | undefined
): { readonly openSection: number | null; toggle(section: number): void } {
  const activeSection = enabled ? findActiveSection(nav, active) : undefined
  const [openSection, setOpenSection] = useState<number | null>(activeSection ?? null)
  const syncKey = `${active ?? ""}|${activeSection ?? ""}`
  const [synced, setSynced] = useState(syncKey)
  if (synced !== syncKey) {
    setSynced(syncKey)
    if (activeSection !== undefined) setOpenSection(activeSection)
  }
  const toggle = (section: number): void =>
    setOpenSection((prev) => (prev === section ? null : section))
  return { openSection, toggle }
}

/**
 * Wraps `trigger` in a right-side tooltip whose content exists only when `enabled` (the settled
 * collapsed rail). The wrapper is always there, so the trigger is not remounted (and keeps focus)
 * when the rail state changes. `disableHoverableContent` closes it on pointer leave: with hoverable
 * content Radix closes only from the content, so items hovered while it is absent would stay open
 * and all show up once the rail settles.
 */
function railTooltip(enabled: boolean, label: string, trigger: ReactNode): ReactNode {
  return (
    <Tooltip disableHoverableContent>
      <TooltipTrigger asChild>{trigger}</TooltipTrigger>
      {enabled ? (
        <TooltipContent side="right" sideOffset={10}>
          {label}
        </TooltipContent>
      ) : null}
    </Tooltip>
  )
}

/**
 * Sidebar (C45): flat or sectioned navigation items, the two-way active item, the item's
 * own action or `navigateAction` in the item scope (architecture C2), the logo header without a
 * TopBar, the footer, the mobile overlay with a backdrop and the floating trigger. Ported from TS
 * `ts-sidebar` (`Sidebar`, `SidebarHeader`, `SidebarContent`, `SidebarSection`, `SidebarItem`,
 * `SidebarTrigger`, `SidebarFooter`, `SidebarCollapseTrigger`, `findActiveSectionTitle`) without
 * the next/link and pathname coupling. Outside an AppShell it renders as a static, always open
 * panel. On desktop a trigger at the right edge collapses the shell to an icon rail: labels,
 * badges, the logo and section titles are hidden (except during the collapse transition) and each
 * item shows its label in a tooltip. With `collapsibleSections` the titled sections form an
 * accordion (one open section, WAI accordion pattern with `aria-expanded` / `aria-controls`);
 * folded items stay mounted but `inert`.
 */
export function Sidebar({ def, props, api }: WidgetProps<SidebarDef>): ReactNode {
  const t = useT()
  const shell = useAppShell()
  const headingId = useId()
  const where = `${api.surfaceId}/${api.componentId}`

  const nav = normalizeNav(props.items, where, warnOnce)
  const itemsPath = itemsPathOf(def)
  const bound = api.isBound("activeItem")
  const { active, setLocal } = useActiveItem(bound, props.activeItem)
  const navigateAction = props.navigateAction as Action | undefined

  const select = (item: NormItem): void => {
    if (item.disabled) return
    setLocal(item.id)
    // Written before the dispatch, so a context bound to the same path sees the new id.
    if (bound) api.write("activeItem", item.id)
    if (shell?.isMobile === true) shell.close()
    const relative = itemScope(itemsPath, item.suffix)
    const scope = relative === undefined ? {} : { scope: resolveDataPath(relative, api.scope) }
    if (item.action !== undefined) {
      void api.dispatch(item.action, scope)
    } else if (navigateAction !== undefined) {
      void api.dispatch(navigateAction, { ...scope, context: { item: item.id } })
    }
  }

  const isMobile = shell?.isMobile === true
  const open = shell === null ? true : shell.isOpen
  const showHeader = shell === null || !shell.hasTopBar

  // Escape closes the open mobile overlay (K2 step 4: nothing inner handled it) and returns focus
  // to the control that opened it. Inner popovers and menus (Radix) prevent the default first.
  const closeRef = useRef<(() => void) | undefined>(undefined)
  closeRef.current = shell?.close
  const asideRef = useRef<HTMLElement>(null)
  const overlayOpen = shell !== null && isMobile && open
  useEffect(() => {
    if (!overlayOpen) return
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Escape" || event.defaultPrevented) return
      event.preventDefault()
      closeRef.current?.()
      if (opener?.isConnected === true && asideRef.current?.contains(opener) !== true) {
        opener.focus()
      }
    }
    document.addEventListener("keydown", onKeyDown)
    return () => document.removeEventListener("keydown", onKeyDown)
  }, [overlayOpen])
  // The context guarantees isCollapsed is false on mobile.
  const collapsed = shell?.isCollapsed === true
  const transitioning = shell?.isTransitioning === true
  /** Labels, badges, logo and section titles (TS showLabel / showTitle / showContent). */
  const showLabels = !collapsed || transitioning
  /** Tooltips only in the settled rail (TS). */
  const rail = collapsed && !transitioning
  const accordion = props.collapsibleSections === true && nav.sectioned
  const { openSection, toggle: toggleSection } = useAccordion(accordion, nav, active)

  const logo = props.logo as { text?: unknown; imageUrl?: unknown; icon?: unknown } | undefined
  const logoText = nonEmpty(logo?.text)
  const imageUrl = nonEmpty(logo?.imageUrl)
  const graphic =
    imageUrl !== undefined ? (
      <img src={imageUrl} alt="" className="size-8 shrink-0 object-contain" />
    ) : nonEmpty(logo?.icon) !== undefined ? (
      renderIcon(logo?.icon, { size: 24, className: "shrink-0" })
    ) : null
  const logoNode =
    graphic !== null || logoText !== undefined ? (
      <div
        data-slot="sidebar-logo"
        className="flex min-w-0 items-center gap-2 text-lg font-heading tracking-tight"
      >
        {graphic}
        {logoText !== undefined ? <span className="truncate">{logoText}</span> : null}
      </div>
    ) : null

  const desktopTrigger =
    shell !== null && !isMobile ? (
      <Button
        type="button"
        variant="ghost"
        size="icon"
        data-slot="sidebar-trigger"
        className={GHOST}
        aria-label={t(open ? "sidebar.closeMenu" : "sidebar.openMenu")}
        aria-expanded={open}
        onClick={shell.toggle}
      >
        {renderIcon("menu", { size: 20 })}
      </Button>
    ) : null
  const mobileClose =
    shell !== null && isMobile ? (
      <Button
        type="button"
        variant="ghost"
        size="icon"
        data-slot="sidebar-close"
        className={GHOST}
        aria-label={t("sidebar.closeMenu")}
        onClick={shell.close}
      >
        {renderIcon("close", { size: 20 })}
      </Button>
    ) : null

  const visibleLogo = showLabels ? logoNode : null
  const showLeft = showHeader && (desktopTrigger !== null || visibleLogo !== null)
  const header =
    showLeft || mobileClose !== null ? (
      <div
        data-slot="sidebar-header"
        className={cn(
          "flex h-14 shrink-0 items-center gap-2",
          showLabels ? "justify-between border-sidebar-border border-b px-4" : "justify-center px-3"
        )}
      >
        {showLeft ? (
          <div className="flex min-w-0 items-center gap-2">
            {desktopTrigger}
            {visibleLogo}
          </div>
        ) : (
          <span />
        )}
        {mobileClose}
      </div>
    ) : null

  const backdrop =
    shell !== null && isMobile && open ? (
      <div
        data-slot="sidebar-backdrop"
        aria-hidden="true"
        className="bg-background/80 fixed inset-x-0 bottom-0 z-48 backdrop-blur-sm transition-opacity duration-300 motion-reduce:transition-none"
        style={{ top: shell.topBarHeight }}
        onClick={shell.close}
      />
    ) : null

  const floatingTrigger =
    shell !== null && !shell.hasTopBar && !open ? (
      <div
        data-slot="sidebar-floating-trigger"
        className="fixed z-60"
        style={{ top: 12, left: 16 }}
      >
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={t("sidebar.openMenu")}
          aria-expanded={false}
          onClick={shell.open}
        >
          {renderIcon("menu", { size: 20 })}
        </Button>
      </div>
    ) : null

  let className: string
  let style: CSSProperties
  if (shell === null) {
    className =
      "bg-sidebar text-sidebar-foreground border-sidebar-border relative h-full shrink-0 border-r"
    style = { width: STANDALONE_WIDTH }
  } else {
    className = cn(
      "bg-sidebar text-sidebar-foreground border-sidebar-border fixed left-0 border-r transition-all duration-300 ease-in-out motion-reduce:transition-none",
      isMobile ? cn("z-49", open ? "translate-x-0" : "-translate-x-full") : "z-40"
    )
    const width = isMobile
      ? shell.width
      : open
        ? shell.isCollapsed
          ? shell.collapsedWidth
          : shell.width
        : 0
    style = {
      top: shell.topBarHeight,
      height: `calc(100vh - ${shell.topBarHeight}px)`,
      width,
    }
  }

  const footer = nonEmpty(props.footer)

  const collapseTrigger =
    shell !== null && !isMobile && open ? (
      <div
        data-slot="sidebar-collapse-trigger"
        className="absolute top-1/2 -right-3 z-50 -translate-y-1/2"
      >
        <button
          type="button"
          aria-label={t(collapsed ? "sidebar.expandMenu" : "sidebar.collapseMenu")}
          onClick={shell.toggleCollapsed}
          className="bg-sidebar text-sidebar-muted-foreground border-sidebar-border hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-sidebar-ring/50 flex size-6 items-center justify-center rounded-full border shadow-sm outline-none transition-colors focus-visible:ring-[3px]"
        >
          {renderIcon(collapsed ? "chevronRight" : "chevronLeft", { size: 14 })}
        </button>
      </div>
    ) : null

  const renderItem = (item: NormItem): ReactNode => {
    const isActive = active === item.id
    const button = (
      <button
        type="button"
        data-slot="sidebar-item"
        data-active={String(isActive)}
        aria-current={isActive ? "page" : undefined}
        // The hidden label drops out of the accessible name, so the rail names the button.
        aria-label={showLabels ? undefined : item.label}
        disabled={item.disabled}
        onClick={() => select(item)}
        className={cn(
          "focus-visible:ring-sidebar-ring/50 flex h-control w-full items-center overflow-hidden rounded-md text-sm outline-none transition-colors focus-visible:ring-[3px] disabled:pointer-events-none disabled:opacity-50",
          isActive
            ? "bg-sidebar-primary text-sidebar-primary-foreground font-label"
            : "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
        )}
      >
        <span
          aria-hidden="true"
          className="flex h-control w-10 shrink-0 items-center justify-center"
        >
          {item.icon !== undefined ? renderIcon(item.icon, { size: 16 }) : null}
        </span>
        <span
          className={cn(
            "flex-1 truncate text-left transition-all duration-300 motion-reduce:transition-none",
            showLabels ? "visible ml-2 max-w-50 opacity-100" : "invisible ml-0 max-w-0 opacity-0"
          )}
        >
          {item.label}
        </span>
        {showLabels && item.badge !== undefined ? (
          <span
            data-slot="sidebar-badge"
            className="bg-muted text-muted-foreground mr-2 rounded-full px-2 text-xs"
          >
            {item.badge}
          </span>
        ) : null}
      </button>
    )
    return <li key={item.id}>{railTooltip(rail, item.label, button)}</li>
  }

  const renderSectionHeader = (
    title: string,
    titleId: string,
    contentId: string,
    sectionAccordion: boolean,
    expanded: boolean,
    s: number
  ): ReactNode => {
    if (!sectionAccordion) {
      return (
        <div className="mb-2 flex h-control-sm items-center">
          <div
            id={titleId}
            className={cn(
              "text-sidebar-muted-foreground truncate px-2 text-sm font-heading tracking-tight",
              !showLabels && "sr-only"
            )}
          >
            {title}
          </div>
        </div>
      )
    }
    if (showLabels) {
      return (
        <div className="mb-2">
          <button
            type="button"
            id={titleId}
            data-slot="sidebar-section-toggle"
            aria-expanded={expanded}
            aria-controls={contentId}
            onClick={() => toggleSection(s)}
            className="text-sidebar-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-sidebar-ring/50 flex h-control-sm w-full items-center justify-between gap-2 overflow-hidden rounded-md px-2 text-sm font-heading tracking-tight outline-none transition-colors focus-visible:ring-[3px]"
          >
            <span className="truncate">{title}</span>
            {renderIcon("chevronDown", {
              size: 16,
              className: cn(
                "shrink-0 transition-transform duration-300 motion-reduce:transition-none",
                expanded ? "rotate-0" : "-rotate-90"
              ),
            })}
          </button>
        </div>
      )
    }
    const chevron = (
      <button
        type="button"
        id={titleId}
        data-slot="sidebar-section-toggle"
        aria-label={title}
        aria-expanded={expanded}
        aria-controls={contentId}
        onClick={() => toggleSection(s)}
        className="text-sidebar-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-sidebar-ring/50 flex h-control-sm w-full items-center justify-center rounded-md outline-none transition-colors focus-visible:ring-[3px]"
      >
        {renderIcon("chevronDown", {
          size: 14,
          className: cn(
            "transition-transform duration-300 motion-reduce:transition-none",
            expanded ? "rotate-0" : "-rotate-90"
          ),
        })}
      </button>
    )
    return <div className="mb-2">{railTooltip(rail, title, chevron)}</div>
  }

  return (
    <>
      {floatingTrigger}
      {backdrop}
      <aside
        ref={asideRef}
        data-slot="sidebar"
        data-state={open ? "open" : "closed"}
        data-mobile={String(isMobile)}
        data-collapsed={String(collapsed)}
        inert={!open}
        className={className}
        style={style}
      >
        <div className="flex h-full flex-col overflow-hidden">
          {header}
          <nav
            aria-label={accessibilityLabel(props) ?? t("sidebar.navigation")}
            data-slot="sidebar-content"
            className="flex-1 overflow-x-hidden overflow-y-auto py-2 [scrollbar-width:none]"
          >
            {nav.sections.map((section, s) => {
              const titleId = `${headingId}-${s}`
              const contentId = `${headingId}-${s}-content`
              const sectionAccordion = accordion && section.title !== undefined
              const expanded = !sectionAccordion || openSection === s
              return (
                <div data-slot="sidebar-section" className="px-3 py-2" key={titleId}>
                  {section.title !== undefined
                    ? renderSectionHeader(
                        section.title,
                        titleId,
                        contentId,
                        sectionAccordion,
                        expanded,
                        s
                      )
                    : null}
                  <div
                    id={contentId}
                    data-slot="sidebar-section-content"
                    data-state={expanded ? "open" : "closed"}
                    inert={!expanded}
                    className={cn(
                      "grid motion-safe:transition-all motion-safe:duration-300",
                      expanded
                        ? "grid-rows-[1fr] opacity-100"
                        : // invisible: the collapsed items keep a box under the 0fr row, so
                          // without it they stay hit-testable and count as visible. The
                          // visibility switch waits for the end of the closing transition.
                          "pointer-events-none invisible grid-rows-[0fr] opacity-0"
                    )}
                  >
                    <div className="overflow-hidden">
                      <ul
                        className="space-y-1"
                        aria-labelledby={section.title !== undefined ? titleId : undefined}
                      >
                        {section.items.map(renderItem)}
                      </ul>
                    </div>
                  </div>
                </div>
              )
            })}
          </nav>
          {footer !== undefined ? (
            <div data-slot="sidebar-footer" className="border-sidebar-border shrink-0 border-t p-3">
              {api.renderChild(footer)}
            </div>
          ) : null}
        </div>
        {collapseTrigger}
      </aside>
    </>
  )
}
