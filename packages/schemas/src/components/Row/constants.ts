/** Constants of Row that the client reads; no TypeBox here, so the client bundle stays free of it. */

export const JUSTIFY_VALUES = [
  "start",
  "center",
  "end",
  "spaceBetween",
  "spaceAround",
  "spaceEvenly",
  "stretch",
] as const
export const ALIGN_VALUES = ["start", "center", "end", "stretch"] as const
export const GAP_VALUES = ["none", "xs", "sm", "md", "lg"] as const

export type Justify = (typeof JUSTIFY_VALUES)[number]
export type Align = (typeof ALIGN_VALUES)[number]
export type Gap = (typeof GAP_VALUES)[number]
