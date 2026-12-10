/** Constants shared by component schemas and the client; no TypeBox here, so the client bundle stays free of it. */

export const TONES = ["neutral", "info", "success", "warning", "danger"] as const

export type ToneT = (typeof TONES)[number]

/** Button variants: the basic enum (default, primary, borderless) widened per D20. */
export const BUTTON_VARIANTS = [
  "default",
  "primary",
  "borderless",
  "secondary",
  "outline",
  "ghost",
  "destructive",
  "success",
  "warning",
  "info",
  "link",
] as const
export type ButtonVariant = (typeof BUTTON_VARIANTS)[number]

export const CONFIRMATION_POSITIONS = ["left", "center", "right"] as const
export type ConfirmationPosition = (typeof CONFIRMATION_POSITIONS)[number]

/** Highest `scale` of an exact decimal value (NumberField decimal mode, MoneyField). */
export const MAX_DECIMAL_SCALE = 6

/** `scale` of an exact decimal value when none is given. */
export const DEFAULT_DECIMAL_SCALE = 2
