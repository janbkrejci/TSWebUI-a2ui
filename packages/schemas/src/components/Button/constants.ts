/** Constants of Button that the client reads; no TypeBox here, so the client bundle stays free of it. */

export const BUTTON_SIZES = ["sm", "md", "lg", "icon"] as const
export type ButtonSize = (typeof BUTTON_SIZES)[number]

export const FORM_ROLES = ["submit", "cancel", "reset", "none"] as const
export type ButtonFormRole = (typeof FORM_ROLES)[number]
