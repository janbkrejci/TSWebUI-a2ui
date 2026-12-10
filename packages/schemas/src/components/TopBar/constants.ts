/** Constants of TopBar that the client reads; no TypeBox here, so the client bundle stays free of it. */

/** Defaults of the literal TopBar props (catalog.md C44). */
export const TOP_BAR_DEFAULTS = {
  height: 56,
  bordered: true,
  showSidebarTrigger: true,
  showThemeToggle: false,
  showLocaleToggle: false,
  showConnectionStatus: true,
  centerCollapse: false,
} as const
