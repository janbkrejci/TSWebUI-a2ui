/** Constants of AppShell that the client reads; no TypeBox here, so the client bundle stays free of it. */

/** Defaults of the literal AppShell props (catalog.md C43). */
export const APP_SHELL_DEFAULTS = {
  mobileBreakpoint: 768,
  sidebarWidth: "16rem",
  collapsedWidth: "4rem",
  sidePanelWidth: "24rem",
} as const

/** Narrowest side panel width in px; the rendered desktop width is clamped to it (G10). */
export const SIDE_PANEL_MIN_PX = 240
/** Widest side panel width in px; the rendered desktop width is clamped to it (G10). */
export const SIDE_PANEL_MAX_PX = 720
/** Arrow-key step of the side panel resize handle in px; Shift multiplies it by four. */
export const SIDE_PANEL_KEY_STEP_PX = 16
