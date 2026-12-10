/**
 * Side panel state of AppShell (C43, G10): two-way `sidePanelOpen` and `sidePanelWidth`, and the
 * pure width helpers shared by the resize handle.
 */
import type { ResolvedProps, WidgetApi } from "@tswebui/renderer/react"
import {
  APP_SHELL_DEFAULTS,
  SIDE_PANEL_MAX_PX,
  SIDE_PANEL_MIN_PX,
} from "@tswebui/schemas/components/AppShell/constants"
import type { AppShellDef } from "@tswebui/schemas/components/AppShell/schema"
import { useCallback, useMemo, useRef, useState } from "react"

export interface SidePanelState {
  readonly isOpen: boolean
  /** CSS length of the panel width (unclamped). */
  readonly width: string
  setOpen(next: boolean): void
  close(): void
  /** Sets the width to `px` (clamped); `write` also writes a bound `sidePanelWidth`. */
  setWidthPx(px: number, write: boolean): void
}

/** `px` rounded and clamped to the side panel limits. */
export const clampPx = (px: number): number =>
  Math.min(SIDE_PANEL_MAX_PX, Math.max(SIDE_PANEL_MIN_PX, Math.round(px)))

/** A resolved `sidePanelWidth` as a CSS length: a non-empty string, a finite number as px. */
export function toWidth(value: unknown): string | undefined {
  if (typeof value === "string" && value.trim() !== "") return value.trim()
  if (typeof value === "number" && Number.isFinite(value)) return `${value}px`
  return undefined
}

const PX = /^(\d+(?:\.\d+)?)px$/
const REM = /^(\d+(?:\.\d+)?)rem$/

const rootFontSize = (): number => {
  if (typeof document === "undefined") return 16
  const size = Number.parseFloat(getComputedStyle(document.documentElement).fontSize)
  return Number.isFinite(size) && size > 0 ? size : 16
}

/**
 * A CSS length in px, clamped to the limits: px and rem are computed, anything else is
 * measured on `el` (the minimum when it cannot be measured).
 */
export function toPx(length: string, el: Element | null): number {
  const px = PX.exec(length)
  if (px !== null) return clampPx(Number(px[1]))
  const rem = REM.exec(length)
  if (rem !== null) return clampPx(Number(rem[1]) * rootFontSize())
  const measured = el?.getBoundingClientRect().width ?? 0
  return clampPx(measured > 0 ? measured : SIDE_PANEL_MIN_PX)
}

/**
 * One two-way prop: a bound value wins; an unbound literal seeds local state (a changed literal
 * re-seeds it); a bound path without a value yet falls back to local state.
 */
function useTwoWay<T>(
  api: WidgetApi,
  prop: "sidePanelOpen" | "sidePanelWidth",
  resolved: T | undefined,
  initial: T
): { readonly value: T; readonly bound: boolean; setLocal(next: T): void } {
  const bound = api.isBound(prop)
  const literal = bound ? undefined : resolved
  const [local, setLocal] = useState<T>(() => literal ?? initial)
  const [seed, setSeed] = useState<T | undefined>(literal)
  if (seed !== literal) {
    setSeed(literal)
    if (literal !== undefined) setLocal(literal)
  }
  return { value: bound && resolved !== undefined ? resolved : local, bound, setLocal }
}

export function useSidePanelState(
  props: ResolvedProps<AppShellDef>,
  api: WidgetApi
): SidePanelState {
  const openValue: unknown = props.sidePanelOpen
  const open = useTwoWay<boolean>(
    api,
    "sidePanelOpen",
    typeof openValue === "boolean" ? openValue : undefined,
    true
  )
  const width = useTwoWay<string>(
    api,
    "sidePanelWidth",
    toWidth(props.sidePanelWidth as unknown),
    APP_SHELL_DEFAULTS.sidePanelWidth
  )

  const latest = useRef({ api, open, width })
  latest.current = { api, open, width }

  const setOpen = useCallback((next: boolean): void => {
    const { api: current, open: o } = latest.current
    o.setLocal(next)
    if (o.bound) current.write("sidePanelOpen", next)
  }, [])
  const close = useCallback(() => setOpen(false), [setOpen])
  const setWidthPx = useCallback((px: number, write: boolean): void => {
    const { api: current, width: w } = latest.current
    const next = `${clampPx(px)}px`
    w.setLocal(next)
    if (write && w.bound) current.write("sidePanelWidth", next)
  }, [])

  return useMemo(
    () => ({ isOpen: open.value, width: width.value, setOpen, close, setWidthPx }),
    [open.value, width.value, setOpen, close, setWidthPx]
  )
}
