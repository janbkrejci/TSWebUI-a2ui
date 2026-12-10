/**
 * Generic drag and drop: the pure model ported from the Omnibus client (catalog.md
 * C37 sources). No React, no DOM: everything here is plain data so Vitest covers it directly.
 *
 * The client decides nothing (catalog.md X5): a drop or a key press becomes an action
 * payload, the server answers the new state. Nothing is reordered locally.
 */

import type { Action } from "@tswebui/protocol/types"

export interface DndSpec {
  group: string
  moveAction?: Action
  emptyText?: string
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v)
}

/**
 * True for an A2UI Action (D1): an object with `event.name` as a non-empty string, or with a
 * `functionCall` object. Omnibus actions had a top-level `name`; A2UI actions do not.
 */
function isAction(v: unknown): v is Action {
  if (!isRecord(v)) return false
  if (isRecord(v.event)) return typeof v.event.name === "string" && v.event.name !== ""
  return isRecord(v.functionCall)
}

/** null unless `v` is an object with a non-empty string `group`. moveAction kept only if it is an A2UI Action. */
export function normalizeDnd(v: unknown): DndSpec | null {
  if (!isRecord(v)) return null
  if (typeof v.group !== "string" || v.group === "") return null
  const spec: DndSpec = { group: v.group }
  if (isAction(v.moveAction)) spec.moveAction = v.moveAction
  if (typeof v.emptyText === "string") spec.emptyText = v.emptyText
  return spec
}

/** Normalised `dropGroups`: the non-empty strings of an array, else []. */
export function normalizeGroups(v: unknown): string[] {
  if (!Array.isArray(v)) return []
  return v.filter((g): g is string => typeof g === "string" && g !== "")
}

/** What is being dragged. */
export interface DragState {
  item: string
  from: string
  fromIndex: number
  group: string
}

/** A drag (non-null) whose group equals `group`. */
export function groupMatches(drag: DragState | null, group: string): boolean {
  return drag !== null && drag.group === group
}

/** A drag whose group is one of `groups`. */
export function acceptsGroups(drag: DragState | null, groups: readonly string[]): boolean {
  return drag !== null && groups.includes(drag.group)
}

/** Vertical extent of one rendered item. A zero-height box (hidden child) is skipped. */
export interface ItemBox {
  top: number
  bottom: number
}

/**
 * The insertion slot for pointer `y`: the index of the first item with height > 0
 * whose vertical midpoint is below `y`; `boxes.length` when none (after the last);
 * 0 for no boxes. Indices count every listed child, hidden ones included (they are
 * `children` positions). The slot is in the target's current list, counted before
 * the dragged item is removed — dropping an item back where it was yields
 * `fromIndex` or `fromIndex + 1`; the server decides whether that is a move.
 */
export function insertionIndex(boxes: readonly ItemBox[], y: number): number {
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i] as ItemBox
    if (b.bottom - b.top <= 0) continue
    if (y < (b.top + b.bottom) / 2) return i
  }
  return boxes.length
}

/**
 * Reference rule for nesting: given the groups of the dnd columns under the
 * pointer, innermost first, the index of the column that owns the gesture (the
 * first whose group matches the drag), or -1.
 */
export function owningColumn(
  groupsInnermostFirst: readonly string[],
  drag: DragState | null
): number {
  if (!drag) return -1
  return groupsInnermostFirst.findIndex((g) => g === drag.group)
}

const claimed = new WeakSet<object>()

/**
 * The DOM-facing form of the same rule, called by each dnd column's bubbling
 * handler with the native event object: true only for the first (innermost)
 * column whose group matches; it marks the event claimed so every outer column —
 * matching or not — answers false. One gesture → one owner → one action.
 */
export function claimGesture(event: object, group: string, drag: DragState | null): boolean {
  if (claimed.has(event)) return false
  if (!groupMatches(drag, group)) return false
  claimed.add(event)
  return true
}

/** Drop into a column: `{item, from, fromIndex, to, index}`. */
export function dropContext(
  drag: DragState,
  to: string,
  index: number
): { item: string; from: string; fromIndex: number; to: string; index: number } {
  return { item: drag.item, from: drag.from, fromIndex: drag.fromIndex, to, index }
}

/** Drop on a tab title: `{item, from, fromIndex, tab}` (index into `tabs`). */
export function tabDropContext(
  drag: DragState,
  tab: number
): { item: string; from: string; fromIndex: number; tab: number } {
  return { item: drag.item, from: drag.from, fromIndex: drag.fromIndex, tab }
}

/** Alt+ArrowUp → dir -1, Alt+ArrowDown → dir 1; anything else (no Alt, Ctrl/Meta/Shift held, other key) → null. */
export function keyMoveContext(
  key: { key: string; altKey: boolean; ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean },
  src: { item: string; from: string; fromIndex: number }
): { item: string; from: string; fromIndex: number; dir: -1 | 1 } | null {
  if (!key.altKey || key.ctrlKey || key.metaKey || key.shiftKey) return null
  const dir = key.key === "ArrowUp" ? -1 : key.key === "ArrowDown" ? 1 : 0
  if (dir === 0) return null
  return { item: src.item, from: src.from, fromIndex: src.fromIndex, dir }
}

/** Shared drag state across all widgets of the page (a drag may leave one Column for another or a Tabs). */
export interface DragStore {
  current(): DragState | null
  begin(s: DragState): void
  /** Idempotent; notifies subscribers. */
  end(): void
  subscribe(fn: () => void): () => void
}

export function createDragStore(): DragStore {
  let state: DragState | null = null
  const subs = new Set<() => void>()
  const notify = () => {
    for (const fn of subs) fn()
  }
  return {
    current: () => state,
    begin(s) {
      state = s
      notify()
    },
    end() {
      state = null
      notify()
    },
    subscribe(fn) {
      subs.add(fn)
      return () => {
        subs.delete(fn)
      }
    },
  }
}

/** The page singleton the widgets use. */
export const dragStore: DragStore = createDragStore()
