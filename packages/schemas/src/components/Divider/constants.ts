/** Constants of Divider that the client reads; no TypeBox here, so the client bundle stays free of it. */

export const DIVIDER_AXES = ["horizontal", "vertical"] as const
export type DividerAxis = (typeof DIVIDER_AXES)[number]

export const DIVIDER_LABEL_ALIGNS = ["start", "center", "end"] as const
export type DividerLabelAlign = (typeof DIVIDER_LABEL_ALIGNS)[number]
