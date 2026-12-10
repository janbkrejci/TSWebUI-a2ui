/**
 * Card scope of Kanban actions (architecture.md C2): with `cards` bound to a path, relative paths
 * in `moveAction` and `openAction` resolve against the moved or opened card. No React here.
 */
import { isDataBinding } from "@tswebui/protocol/types"
import { keyOf } from "./kanbanModel"

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/** The `path` of the `cards` DataBinding, when `cards` is bound. */
export function cardsPathOf(def: unknown): string | undefined {
  if (!isRecord(def)) return undefined
  const cards = def.cards
  return isDataBinding(cards) ? cards["@path"] : undefined
}

/** The `path` of the `columns` DataBinding, when `columns` is bound. */
export function columnsPathOf(def: unknown): string | undefined {
  if (!isRecord(def)) return undefined
  const columns = def.columns
  return isDataBinding(columns) ? columns["@path"] : undefined
}

/** A JSON Pointer token (RFC 6901): `~` → `~0`, `/` → `~1`. */
const escapeToken = (token: string): string => token.replace(/~/g, "~0").replace(/\//g, "~1")

/** `base/<segments…>`, with `/` as the root path. */
function join(base: string, ...segments: (string | number)[]): string {
  const tail = segments.map((s) => (typeof s === "number" ? String(s) : escapeToken(s))).join("/")
  return base === "/" ? `/${tail}` : `${base.replace(/\/$/, "")}/${tail}`
}

/** Index of the first raw entry whose id matches `id` (raw, as the normaliser drops entries). */
function indexOfId(entries: readonly unknown[], id: string | number): number {
  const key = keyOf(id)
  return entries.findIndex(
    (entry) =>
      isRecord(entry) &&
      (typeof entry.id === "string" || typeof entry.id === "number") &&
      keyOf(entry.id) === key
  )
}

/**
 * The scope of a card: `<cards path>/<index>` of the first raw entry whose id matches `cardId`
 * or, for `cards` given as an object of pages, `<cards path>/<page key>/<index>`. The raw index
 * is used because the normaliser drops entries. Undefined when `cards` is not bound or no entry
 * matches.
 */
export function cardScope(
  cardsPath: string | undefined,
  rawCards: unknown,
  cardId: string | number
): string | undefined {
  if (cardsPath === undefined) return undefined
  if (Array.isArray(rawCards)) {
    const index = indexOfId(rawCards, cardId)
    return index === -1 ? undefined : join(cardsPath, index)
  }
  if (!isRecord(rawCards)) return undefined
  for (const [page, entries] of Object.entries(rawCards)) {
    if (!Array.isArray(entries)) continue
    const index = indexOfId(entries, cardId)
    if (index !== -1) return join(cardsPath, page, index)
  }
  return undefined
}

/** `<columns path>/<index>` of the first raw column whose id matches `columnId`; undefined when
 *  `columns` is not bound or no entry matches. */
export function columnScope(
  columnsPath: string | undefined,
  rawColumns: unknown,
  columnId: string | number
): string | undefined {
  if (columnsPath === undefined || !Array.isArray(rawColumns)) return undefined
  const index = indexOfId(rawColumns, columnId)
  return index === -1 ? undefined : join(columnsPath, index)
}
