/** Constants of Text that the client reads; no TypeBox here, so the client bundle stays free of it. */

/** Variants of the basic Text; a heading is a Markdown heading in `text`. */
export const TEXT_VARIANTS = ["caption", "body"] as const
export const TEXT_TONES = ["default", "muted", "info", "success", "warning", "danger"] as const

export type TextVariant = (typeof TEXT_VARIANTS)[number]
export type TextTone = (typeof TEXT_TONES)[number]
