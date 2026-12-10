/** Constants of Alert that the client reads; no TypeBox here, so the client bundle stays free of it. */

export const ALERT_VARIANTS = [
  "default",
  "information",
  "success",
  "warning",
  "destructive",
] as const
export type AlertVariant = (typeof ALERT_VARIANTS)[number]
