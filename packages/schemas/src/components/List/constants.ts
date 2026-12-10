/** Constants of List that the client reads; no TypeBox here, so the client bundle stays free of it. */

// Same value sets as Row where shared; a schema.ts may not import another component's folder.
export const DIRECTION_VALUES = ["vertical", "horizontal"] as const
export const ALIGN_VALUES = ["start", "center", "end", "stretch"] as const
export const GAP_VALUES = ["none", "xs", "sm", "md", "lg"] as const

export type ListDirection = (typeof DIRECTION_VALUES)[number]
export type ListAlign = (typeof ALIGN_VALUES)[number]
export type ListGap = (typeof GAP_VALUES)[number]
