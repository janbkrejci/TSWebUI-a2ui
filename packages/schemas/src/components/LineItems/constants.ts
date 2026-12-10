/** Constants of LineItems that the client reads; no TypeBox here, so the client bundle stays free of it. */

/** Cell editors of a LineItems column (catalog.md C50). */
export const LINE_ITEM_COLUMN_TYPES = [
  "text",
  "number",
  "money",
  "select",
  "combobox",
  "date",
  "readonly",
] as const

/** How a `readonly` column shows its value. */
export const LINE_ITEM_FORMATS = ["text", "number", "decimal", "money", "date"] as const

export type LineItemColumnType = (typeof LINE_ITEM_COLUMN_TYPES)[number]
export type LineItemFormat = (typeof LINE_ITEM_FORMATS)[number]
