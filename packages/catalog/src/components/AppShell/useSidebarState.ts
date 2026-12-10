/**
 * Sidebar state of AppShell (C43), ported from TS `SidebarProvider`: mobile detection, two-way
 * `sidebarOpen` / `sidebarCollapsed`, the D15 client preference and the collapse transition.
 */
import type { ResolvedProps, WidgetApi } from "@tswebui/renderer/react"
import { APP_SHELL_DEFAULTS } from "@tswebui/schemas/components/AppShell/constants"
import type { AppShellDef } from "@tswebui/schemas/components/AppShell/schema"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { APP_SHELL_TRANSITION_MS } from "./shellContext"
import { readSidebarPreference, writeSidebarPreference } from "./sidebarPreference"

export interface SidebarState {
  readonly isOpen: boolean
  readonly isCollapsed: boolean
  readonly isMobile: boolean
  readonly isTransitioning: boolean
  open(): void
  close(): void
  toggle(): void
  setOpen(open: boolean): void
  toggleCollapsed(): void
  setCollapsed(collapsed: boolean): void
}

const toBreakpoint = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : APP_SHELL_DEFAULTS.mobileBreakpoint

const measureMobile = (breakpoint: number): boolean =>
  typeof window !== "undefined" && window.innerWidth < breakpoint

const toBoolean = (value: unknown): boolean | undefined =>
  typeof value === "boolean" ? value : undefined

/**
 * One two-way boolean: a bound value wins; an unbound literal seeds local state (a changed
 * literal re-seeds it); otherwise local state starts from `initial`.
 */
function useTwoWay(
  api: WidgetApi,
  prop: "sidebarOpen" | "sidebarCollapsed",
  value: unknown,
  initial: () => boolean
): { readonly value: boolean; readonly bound: boolean; setLocal(next: boolean): void } {
  const bound = api.isBound(prop)
  const resolved = toBoolean(value)
  const literal = bound ? undefined : resolved
  const [local, setLocal] = useState<boolean>(() => literal ?? initial())
  const [seed, setSeed] = useState<boolean | undefined>(literal)
  if (seed !== literal) {
    setSeed(literal)
    if (literal !== undefined) setLocal(literal)
  }
  // A bound path without a value yet falls back to local state.
  return { value: bound && resolved !== undefined ? resolved : local, bound, setLocal }
}

export function useSidebarState(props: ResolvedProps<AppShellDef>, api: WidgetApi): SidebarState {
  const breakpoint = toBreakpoint(props.mobileBreakpoint)
  const [isMobile, setIsMobile] = useState<boolean>(() => measureMobile(breakpoint))
  const [preference] = useState(() => readSidebarPreference())
  const [initialMobile] = useState(isMobile)

  useEffect(() => {
    const check = (): void => setIsMobile(measureMobile(breakpoint))
    check()
    window.addEventListener("resize", check)
    return () => window.removeEventListener("resize", check)
  }, [breakpoint])

  const open = useTwoWay(api, "sidebarOpen", props.sidebarOpen, () =>
    initialMobile ? false : (preference.open ?? true)
  )
  const collapsed = useTwoWay(
    api,
    "sidebarCollapsed",
    props.sidebarCollapsed,
    () => preference.collapsed ?? false
  )
  const isOpen = open.value
  const isCollapsed = !isMobile && collapsed.value

  // Latest values for the stable actions and the effects.
  const latest = useRef({ api, isMobile, open, collapsed })
  latest.current = { api, isMobile, open, collapsed }

  const setOpen = useCallback((next: boolean): void => {
    const { api: current, isMobile: mobile, open: o, collapsed: c } = latest.current
    o.setLocal(next)
    if (o.bound) current.write("sidebarOpen", next)
    // Only desktop changes are persisted, so a mobile close never overwrites the preference.
    if (!mobile) writeSidebarPreference({ open: next, collapsed: c.value })
  }, [])

  const setCollapsed = useCallback((next: boolean): void => {
    const { api: current, isMobile: mobile, open: o, collapsed: c } = latest.current
    if (mobile) return
    c.setLocal(next)
    if (c.bound) current.write("sidebarCollapsed", next)
    writeSidebarPreference({ open: o.value, collapsed: next })
  }, [])

  const openSidebar = useCallback(() => setOpen(true), [setOpen])
  const closeSidebar = useCallback(() => setOpen(false), [setOpen])
  const toggle = useCallback(() => setOpen(!latest.current.open.value), [setOpen])
  const toggleCollapsed = useCallback(
    () => setCollapsed(!latest.current.collapsed.value),
    [setCollapsed]
  )

  // Breakpoint crossings: entering mobile closes the sidebar, leaving it restores the last
  // desktop open state. They do not write the preference; only user actions do.
  const lastDesktopOpen = useRef<boolean>(initialMobile ? (preference.open ?? true) : isOpen)
  const previousMobile = useRef<boolean | null>(null)
  useEffect(() => {
    const previous = previousMobile.current
    previousMobile.current = isMobile
    if (previous === isMobile) return
    const { api: current, open: o } = latest.current
    if (previous === null) {
      // Mounting below the breakpoint counts as entering mobile (TS starts closed on mobile):
      // a bound `true` is set to false once.
      if (isMobile && o.bound && o.value) current.write("sidebarOpen", false)
      return
    }
    if (isMobile) {
      o.setLocal(false)
      if (o.bound && o.value) current.write("sidebarOpen", false)
    } else {
      const restored = lastDesktopOpen.current
      o.setLocal(restored)
      if (o.bound) current.write("sidebarOpen", restored)
    }
  }, [isMobile])
  // Declared after the crossing effect, so a crossing back to desktop restores the stored value
  // before the (still closed) render overwrites it.
  useEffect(() => {
    if (!isMobile) lastDesktopOpen.current = isOpen
  }, [isMobile, isOpen])

  // isTransitioning: true for APP_SHELL_TRANSITION_MS after the effective collapsed state
  // changes while the mobile mode stays the same; not on the first render.
  const [isTransitioning, setIsTransitioning] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const previousCollapse = useRef({ isCollapsed, isMobile })
  useEffect(() => {
    const previous = previousCollapse.current
    previousCollapse.current = { isCollapsed, isMobile }
    if (previous.isCollapsed === isCollapsed || previous.isMobile !== isMobile) return
    setIsTransitioning(true)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      timer.current = undefined
      setIsTransitioning(false)
    }, APP_SHELL_TRANSITION_MS)
  }, [isCollapsed, isMobile])
  useEffect(() => () => clearTimeout(timer.current), [])

  return useMemo(
    () => ({
      isOpen,
      isCollapsed,
      isMobile,
      isTransitioning,
      open: openSidebar,
      close: closeSidebar,
      toggle,
      setOpen,
      toggleCollapsed,
      setCollapsed,
    }),
    [
      isOpen,
      isCollapsed,
      isMobile,
      isTransitioning,
      openSidebar,
      closeSidebar,
      toggle,
      setOpen,
      toggleCollapsed,
      setCollapsed,
    ]
  )
}
