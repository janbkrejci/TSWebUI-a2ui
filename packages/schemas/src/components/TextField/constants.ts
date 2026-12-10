/** Constants of TextField that the client reads; no TypeBox here, so the client bundle stays free of it. */

/** TextField variants: exactly the basic enum, in its order (D9). */
export const TEXT_FIELD_VARIANTS = ["longText", "number", "shortText", "obscured"] as const
export type TextFieldVariant = (typeof TEXT_FIELD_VARIANTS)[number]

/** HTML input types allowed for variant shortText (catalog.md C19 `inputType`). */
export const TEXT_FIELD_INPUT_TYPES = ["text", "email", "tel", "url", "search"] as const
export type TextFieldInputType = (typeof TEXT_FIELD_INPUT_TYPES)[number]

/** Default visible rows of variant longText (TS `DEFAULT_TEXTAREA_ROWS`). */
export const DEFAULT_TEXT_FIELD_ROWS = 3
