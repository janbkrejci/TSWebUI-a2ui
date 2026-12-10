/** Constants of Column that the client reads; no TypeBox here, so the client bundle stays free of it. */

// Same value sets as Row; a schema.ts may not import another component's folder.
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
