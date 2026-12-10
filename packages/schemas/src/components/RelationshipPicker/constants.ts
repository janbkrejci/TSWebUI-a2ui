/** Constants of RelationshipPicker that the client reads; no TypeBox here, so the client bundle stays free of it. */

/** Table flags passed through to the internal Table (catalog.md C33 `table`). */
export const TABLE_FLAG_KEYS = [
  "showSearch",
  "showColumnSelector",
  "sortable",
  "filterable",
  "paginated",
  "resizable",
  "reorderable",
  "pageSize",
  "pageSizeOptions",
  "unhideableColumns",
] as const
