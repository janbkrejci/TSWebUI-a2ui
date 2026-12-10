/**
 * Shell context shared by AppShell (C43) with TopBar (C44) and Sidebar (C45).
 *
 * Contract: AppShell provides `AppShellContext`; TopBar and Sidebar import it from
 * `../AppShell/shellContext` and read it with `useAppShell()`, which is null outside an AppShell.
 * The actions are stable across renders. TopBar reports its own height with `setTopBarHeight`.
 */
import { createContext, useContext } from "react"

/** Duration of the collapse transition in ms (TS SidebarProvider). */
export const APP_SHELL_TRANSITION_MS = 290

/** Top bar height in px assumed until a TopBar reports its own (TS default). */
export const DEFAULT_TOP_BAR_HEIGHT = 56

export interface AppShellContextValue {
  /** Effective open state of the sidebar. */
  readonly isOpen: boolean
  /** Effective collapsed state; always false on mobile. */
  readonly isCollapsed: boolean
  /** True below the mobile breakpoint. */
  readonly isMobile: boolean
  /** True for APP_SHELL_TRANSITION_MS after a collapse change. */
  readonly isTransitioning: boolean
  readonly hasTopBar: boolean
  readonly hasSidebar: boolean
  /** Height of the top bar in px; 0 without a top bar. */
  readonly topBarHeight: number
  /** Expanded sidebar width (CSS length). */
  readonly width: string
  /** Collapsed sidebar width (CSS length). */
  readonly collapsedWidth: string
  open(): void
  close(): void
  toggle(): void
  setOpen(open: boolean): void
  /** No-op on mobile. */
  toggleCollapsed(): void
  /** No-op on mobile. */
  setCollapsed(collapsed: boolean): void
  /** Ignores non-finite and negative values. */
  setTopBarHeight(px: number): void
}

export const AppShellContext = createContext<AppShellContextValue | null>(null)

/** The enclosing shell, or null outside an AppShell. */
export function useAppShell(): AppShellContextValue | null {
  return useContext(AppShellContext)
}
