/**
 * Kanban (catalog.md C37): pure board logic (no React, no CSS), so the contract is testable
 * without a DOM. Ported from the Omnibus client.
 *
 * The client decides nothing (catalog.md X5): a move is shown in its target column, at its
 * target position, only while the round trip is in flight. Once the server's answer has been applied, the board is exactly
 * what `cards` says, so an unconfirmed move snaps back.
 */

import type { JsonValue } from "@tswebui/protocol/types"
import { TONES, type ToneT } from "../../schema/constants"

/** One column after normalisation. */
export interface KanbanColumn {
  id: string | number
  label: string
  tone?: ToneT
  /** Records of the column on the server, shown instead of the shown-card count. */
  total?: number | string
  /** The column has further cards: draw "Load more". */
  more?: boolean
}

/** One card after normalisation; further keys of the raw entry are kept. */
export interface KanbanCard {
  id: string | number
  column: string | number
  title: string
  subtitle?: string
  badge?: string | number
  [key: string]: JsonValue | undefined
}

export const keyOf = (id: JsonValue | undefined): string => String(id)

type Rec = Record<string, unknown>

function isRecord(v: unknown): v is Rec {
  return typeof v === "object" && v !== null && !Array.isArray(v)
}

function isId(v: unknown): v is string | number {
  return typeof v === "string" || typeof v === "number"
}

// The catalog tones (X9). Omnibus also accepted `accent`; it is not a catalog tone, so here it
// counts as unknown and is dropped like any other unknown tone.
const TONE_SET: ReadonlySet<string> = new Set<string>(TONES)

/** Drops entries that are not objects or lack an `id` (string|number). A missing
 *  `label` falls back to String(id). Non-array input → []. Duplicate ids: first wins. */
export function normalizeColumns(raw: unknown): KanbanColumn[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: KanbanColumn[] = []
  for (const entry of raw) {
    if (!isRecord(entry) || !isId(entry.id)) continue
    const key = keyOf(entry.id)
    if (seen.has(key)) continue
    seen.add(key)
    const col: KanbanColumn = {
      id: entry.id,
      label: typeof entry.label === "string" ? entry.label : String(entry.id),
    }
    if (typeof entry.tone === "string" && TONE_SET.has(entry.tone)) col.tone = entry.tone as ToneT
    const total = entry.total
    if (
      (typeof total === "number" && Number.isInteger(total) && total >= 0) ||
      typeof total === "string"
    ) {
      col.total = total
    }
    if (entry.more === true) col.more = true
    out.push(col)
  }
  return out
}

/** The raw card entries: an array as is, an object of arrays (pages) concatenated in key order
 *  (non-array values skipped), anything else []. */
export function rawCardList(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw
  if (!isRecord(raw)) return []
  return Object.values(raw).flatMap((page) => (Array.isArray(page) ? page : []))
}

/** Drops entries without a string|number `id` or `column`. `title` falls back to
 *  String(id). `raw` is an array or an object of arrays (pages, see `rawCardList`); anything
 *  else → []. */
export function normalizeCards(raw: unknown): KanbanCard[] {
  const out: KanbanCard[] = []
  for (const entry of rawCardList(raw)) {
    if (!isRecord(entry) || !isId(entry.id) || !isId(entry.column)) continue
    const card: KanbanCard = {
      ...(entry as Record<string, JsonValue>),
      id: entry.id,
      column: entry.column,
      title: typeof entry.title === "string" ? entry.title : String(entry.id),
    }
    if (typeof entry.subtitle !== "string") delete card.subtitle
    if (!isId(entry.badge)) delete card.badge
    out.push(card)
  }
  return out
}

export interface BoardColumn {
  column: KanbanColumn
  /** keyOf(column.id) */
  key: string
  /** in `cards` array order */
  cards: KanbanCard[]
  /** cards.length */
  count: number
}

/** Where a card with a move in flight is shown: column key and 0-based position among the
 *  shown cards of that column, counted without the moved card. */
export interface Placement {
  column: string
  index: number
}

/** Groups cards under columns. `overrides` maps card key → placement for moves in
 *  flight and wins over card.column; such a card is inserted at its index (clamped to
 *  the column length) after the other cards are grouped. Cards whose column matches no
 *  column are neither shown nor counted. */
export function groupBoard(
  columns: KanbanColumn[],
  cards: KanbanCard[],
  overrides?: ReadonlyMap<string, Placement>
): BoardColumn[] {
  const byKey = new Map<string, BoardColumn>()
  const board = columns.map((column) => {
    const bc: BoardColumn = { column, key: keyOf(column.id), cards: [], count: 0 }
    byKey.set(bc.key, bc)
    return bc
  })
  const placed: { bc: BoardColumn; card: KanbanCard; index: number }[] = []
  for (const card of cards) {
    const override = overrides?.get(keyOf(card.id))
    const bc = byKey.get(override?.column ?? keyOf(card.column))
    if (!bc) continue
    if (override) placed.push({ bc, card, index: override.index })
    else bc.cards.push(card)
    bc.count++
  }
  placed.sort((a, b) => a.index - b.index)
  for (const { bc, card, index } of placed) {
    bc.cards.splice(Math.max(0, Math.min(index, bc.cards.length)), 0, card)
  }
  return board
}

/**
 * The moveAction `index` for a drop at insertion `slot` (counted in the column's shown cards
 * with the dragged card still in place, see dndModel `insertionIndex`). `fromIndex` is the
 * dragged card's position in that column, or -1 when it comes from another column. The result
 * is the card's position after it is removed from its source position.
 */
export function dropIndex(slot: number, fromIndex: number): number {
  return fromIndex >= 0 && slot > fromIndex ? slot - 1 : slot
}

export function moveContext(
  card: KanbanCard,
  to: KanbanColumn["id"],
  index: number
): { card: string | number; from: string | number; to: string | number; index: number } {
  return { card: card.id, from: card.column, to, index }
}

export function openContext(card: KanbanCard): { card: string | number } {
  return { card: card.id }
}

export type FireMove = (context: Record<string, JsonValue>) => Promise<void> | void

export interface MoveTracker {
  /** card key → placement the card is shown at while its move is in flight */
  overrides(): ReadonlyMap<string, Placement>
  /** true while this card has a move in flight (drives the pending style) */
  isPending(cardKey: string): boolean
  /** Fires the move synchronously and shows the card in `to` at `index` until the fire
   *  promise settles (resolve OR reject). `fromIndex` is the card's position in its
   *  current server column. Returns false and fires nothing when `to` is that column and
   *  `index` equals `fromIndex`. */
  move(
    fire: FireMove,
    card: KanbanCard,
    to: KanbanColumn["id"],
    index: number,
    fromIndex: number
  ): boolean
}

export function createMoveTracker(onChange: () => void): MoveTracker {
  const overrides = new Map<string, Placement>()
  const tokens = new Map<string, number>()
  let seq = 0

  return {
    overrides: () => overrides,
    isPending: (cardKey) => tokens.has(cardKey),
    move(fire, card, to, index, fromIndex) {
      if (keyOf(card.column) === keyOf(to) && index === fromIndex) return false
      const k = keyOf(card.id)
      const token = ++seq
      tokens.set(k, token)
      overrides.set(k, { column: keyOf(to), index })
      onChange()

      const settle = (): void => {
        if (tokens.get(k) !== token) return // superseded by a newer move
        tokens.delete(k)
        overrides.delete(k)
        onChange()
      }

      let result: Promise<void> | void
      try {
        result = fire(moveContext(card, to, index))
      } catch {
        result = undefined
      }
      Promise.resolve(result).then(settle, settle)
      return true
    },
  }
}
