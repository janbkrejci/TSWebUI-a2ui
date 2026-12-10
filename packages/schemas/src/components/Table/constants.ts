/** Constants of Table that the client reads; no TypeBox here, so the client bundle stays free of it. */

export const COLUMN_TYPES = [
  "text",
  "number",
  "date",
  "datetime",
  "boolean",
  "badge",
  "code",
  "avatar",
  "progress",
] as const
export const COLUMN_ALIGNS = ["left", "center", "right"] as const

export type ColumnType = (typeof COLUMN_TYPES)[number]
export type ColumnAlign = (typeof COLUMN_ALIGNS)[number]

/** The column types table-query sorts, filters and searches by (structurally `table-query` ColumnType). */
export type QueryColumnType = "text" | "number" | "date" | "datetime" | "boolean"

/**
 * The table-query type a column type sorts, filters and searches as (catalog.md C36): badge, code
 * and avatar as text, progress as number (the fraction). A server in server mode maps the column
 * types through it before `applyTableQuery`.
 */
export const QUERY_COLUMN_TYPES: Record<ColumnType, QueryColumnType> = {
  text: "text",
  number: "number",
  date: "date",
  datetime: "datetime",
  boolean: "boolean",
  badge: "text",
  code: "text",
  avatar: "text",
  progress: "number",
}

/** Default column width in px (catalog.md C36 `TableColumn.width`). */
export const DEFAULT_COLUMN_WIDTH = 200
