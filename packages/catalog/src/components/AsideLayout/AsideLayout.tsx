/**
 * AsideLayout (catalog.md C54): a main area with a side panel.
 *
 * From the `breakpoint` window width on (`matchMedia('(min-width: Npx)')`, followed live) the
 * panel stands right of the main area (`data-placement="side"`): `asideWidth` wide, sticky at the
 * top of the scrolling ancestor with its own vertical scroll, and with `collapsible` a collapse
 * button at its top; collapsed it is a thin rail with an expand button. Below the breakpoint it is
 * under the main area at full width (`data-placement="below"`) and never collapses. `collapsed` is
 * two-way when bound. A hidden aside (`visible` false) leaves the main area alone.
 * With `title` the panel's heading stands in one row with the collapse button, the
 * two vertically centred, so the arrow lines up with the heading; collapsed only the button shows.
 *
 * Neither the wrapper nor the main area sets `overflow`: a sticky Form footer in the main area
 * keeps sticking to the scrolling ancestor (the AppShell content). Only the panel scrolls.
 */
import type { WidgetProps } from "@tswebui/renderer/react"
import {
  DEFAULT_ASIDE_BREAKPOINT,
  DEFAULT_ASIDE_WIDTH,
} from "@tswebui/schemas/components/AsideLayout/constants"
import type { AsideLayoutDef } from "@tswebui/schemas/components/AsideLayout/schema"
import { type ReactNode, useCallback, useState, useSyncExternalStore } from "react"
import { cn } from "../../lib/cn"
import { useChildVisibility } from "../../runtime/childVisibility"
import { renderIcon } from "../../runtime/icons"
import { useT } from "../../runtime/strings/index"
import { buttonClasses } from "../Button/variants"

const toId = (value: unknown): string => (typeof value === "string" ? value : "")

function toPx(value: unknown, fallback: number, min: number): number {
  return typeof value === "number" && Number.isFinite(value) && value >= min ? value : fallback
}

function labelOf(value: unknown): string | undefined {
  if (value === null || typeof value !== "object") return undefined
  const text = (value as { label?: unknown }).label
  return typeof text === "string" && text !== "" ? text : undefined
}

const hasMatchMedia = (): boolean =>
  typeof window !== "undefined" && typeof window.matchMedia === "function"

/** True while the window is at least `px` wide; true where matchMedia is missing (SSR, old engines). */
function useMinWidth(px: number): boolean {
  const query = `(min-width: ${px}px)`
  const subscribe = useCallback(
    (onChange: () => void): (() => void) => {
      if (!hasMatchMedia()) return () => {}
      const list = window.matchMedia(query)
      list.addEventListener("change", onChange)
      return () => list.removeEventListener("change", onChange)
    },
    [query]
  )
  const snapshot = useCallback(
    (): boolean => (hasMatchMedia() ? window.matchMedia(query).matches : true),
    [query]
  )
  return useSyncExternalStore(subscribe, snapshot, () => true)
}

const RAIL_BUTTON = "size-8 text-muted-foreground"

/** AsideLayout (C54): the main area and its side panel, beside or below it. */
export function AsideLayout({ props, api }: WidgetProps<AsideLayoutDef>): ReactNode {
  const t = useT()
  const child = toId(props.child)
  const aside = toId(props.aside)
  const width = toPx(props.asideWidth, DEFAULT_ASIDE_WIDTH, 1)
  const side = useMinWidth(toPx(props.breakpoint, DEFAULT_ASIDE_BREAKPOINT, 0))
  const { isVisible } = useChildVisibility(aside === "" ? [] : [aside], api)
  const showAside = aside !== "" && isVisible(aside)
  const collapsible = props.collapsible !== false

  const bound = api.isBound("collapsed")
  const [local, setLocal] = useState<boolean | null>(null)
  const wanted = bound ? props.collapsed === true : (local ?? props.collapsed === true)
  const collapsed = side && showAside && collapsible && wanted

  const setCollapsed = (next: boolean): void => {
    setLocal(next)
    api.write("collapsed", next)
  }

  const label = labelOf((props as { accessibility?: unknown }).accessibility)
  const title = typeof props.title === "string" && props.title !== "" ? props.title : undefined
  const heading =
    title === undefined ? null : (
      <span data-slot="aside-layout-title" className="min-w-0 truncate text-sm font-label">
        {title}
      </span>
    )

  let panel: ReactNode = null
  if (showAside && !side) {
    panel = (
      <div data-slot="aside-layout-aside" className="w-full min-w-0">
        {heading === null ? null : <div className="pb-2">{heading}</div>}
        {api.renderChild(aside)}
      </div>
    )
  } else if (showAside) {
    panel = (
      <div
        data-slot="aside-layout-aside"
        {...(collapsed ? { "data-collapsed": "" } : {})}
        className="sticky top-0 flex max-h-screen shrink-0 flex-col overflow-y-auto"
        style={collapsed ? undefined : { width: `${width}px` }}
      >
        {(collapsible || (heading !== null && !collapsed)) && (
          <div
            data-slot="aside-layout-head"
            className={cn(
              "flex shrink-0 items-center gap-2",
              heading !== null && !collapsed ? "justify-between pb-2" : "justify-end"
            )}
          >
            {collapsed ? null : heading}
            {collapsible && (
              <button
                type="button"
                data-slot={collapsed ? "aside-layout-expand" : "aside-layout-collapse"}
                aria-label={t(collapsed ? "asideLayout.expand" : "asideLayout.collapse")}
                aria-expanded={!collapsed}
                className={buttonClasses("ghost", "icon", RAIL_BUTTON)}
                onClick={() => setCollapsed(!collapsed)}
              >
                {renderIcon(collapsed ? "chevronLeft" : "chevronRight", { size: 16 })}
              </button>
            )}
          </div>
        )}
        {/* Collapsed, the panel stays mounted (a comment draft in it survives), only hidden. */}
        <div className="min-w-0" hidden={collapsed}>
          {api.renderChild(aside)}
        </div>
      </div>
    )
  }

  return (
    <div
      data-slot="aside-layout"
      data-placement={side ? "side" : "below"}
      {...(collapsed ? { "data-collapsed": "" } : {})}
      {...(label === undefined ? {} : { role: "group", "aria-label": label })}
      className={cn("flex min-w-0 gap-6", side ? "flex-row items-start" : "flex-col")}
    >
      <div data-slot="aside-layout-main" className={cn("min-w-0", side ? "flex-1" : "w-full")}>
        {child === "" ? null : api.renderChild(child)}
      </div>
      {panel}
    </div>
  )
}
