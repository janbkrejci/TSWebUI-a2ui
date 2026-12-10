/** Constants of Popover that the client reads; no TypeBox here, so the client bundle stays free of it. */

export const POPOVER_ALIGNS = ["start", "center", "end"] as const
export type PopoverAlign = (typeof POPOVER_ALIGNS)[number]

/** Default panel width in px (capped to the viewport). */
export const DEFAULT_POPOVER_WIDTH = 520
