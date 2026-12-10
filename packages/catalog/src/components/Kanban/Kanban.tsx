import type { Action } from "@tswebui/protocol/types"
import { resolveDataPath } from "@tswebui/renderer/core/resolve"
import type { WidgetProps } from "@tswebui/renderer/react"
import {
  type BoardColumn,
  createMoveTracker,
  dropIndex,
  groupBoard,
  type KanbanCard,
  type KanbanColumn,
  keyOf,
  type MoveTracker,
  normalizeCards,
  normalizeColumns,
  openContext,
} from "@tswebui/schemas/components/Kanban/kanbanModel"
import type { KanbanDef } from "@tswebui/schemas/components/Kanban/schema"
import {
  cardScope,
  cardsPathOf,
  columnScope,
  columnsPathOf,
} from "@tswebui/schemas/components/Kanban/scope"
import type { ToneT } from "@tswebui/schemas/schema/common"
import {
  type DragEvent as ReactDragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
} from "react"
import { cn } from "../../lib/cn"
import { renderIcon } from "../../runtime/icons"
import { useT } from "../../runtime/strings"
import { Popover, PopoverAnchor, PopoverContent } from "../../ui/popover"
import { type ItemBox, insertionIndex } from "./dndModel"

/** Header dot colour per tone (tokens only, catalog.md X9). */
const DOT: Readonly<Record<ToneT, string>> = {
  neutral: "bg-muted-foreground",
  info: "bg-info",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-destructive",
}

const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring"

/** Whole-column tint while a card is dragged over it (no outline). */
export const DRAG_OVER_CLASS = "bg-primary/10"

const MENU_ITEM = cn(
  "hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent rounded-sm px-2 py-1.5 text-left text-sm",
  FOCUS_RING
)

/** The column under the pointer during a drag and the insertion slot (pre-removal). */
interface Over {
  key: string
  slot: number
}

/** Vertical boxes of the cards rendered in a column's card list. */
function cardBoxes(list: HTMLElement | undefined): ItemBox[] {
  if (!list) return []
  return [...list.querySelectorAll<HTMLElement>(":scope > article")].map((el) => {
    const r = el.getBoundingClientRect()
    return { top: r.top, bottom: r.bottom }
  })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

const isAction = (value: unknown): value is Action =>
  isRecord(value) && (isRecord(value.event) || isRecord(value.functionCall))

/**
 * Kanban (C37): columns and cards from literal or bound arrays. Moving a card (HTML5 drag and
 * drop within this board, the per-card move menu, or Alt+Arrow keys) dispatches `moveAction`
 * with `{card, from, to, index}`; `index` is the card's 0-based target position among the shown
 * cards of `to`, counted without the moved card. A drop takes the position under the pointer
 * (a line marks it); the menu's columns and Alt+ArrowLeft/ArrowRight append at the end;
 * "Move up/down" and Alt+ArrowUp/ArrowDown reorder within the column (`from` equals `to`).
 * A click on a card dispatches `openAction` with `{card}`.
 * With `cards` bound, both run in the card scope (architecture C2). Ported from Omnibus
 * `catalog/kanban.tsx`.
 *
 * The client decides nothing (X5): a moved card shows in its target column and position only
 * while the dispatch is in flight. Once the answer is applied the board is exactly what `cards` says, so
 * an unconfirmed move snaps back.
 */
export function Kanban({ def, props, api }: WidgetProps<KanbanDef>): ReactNode {
  const t = useT()
  const [, bump] = useReducer((n: number) => n + 1, 0)
  const trackerRef = useRef<MoveTracker | null>(null)
  if (!trackerRef.current) trackerRef.current = createMoveTracker(bump)
  const tracker = trackerRef.current

  const [dragKey, setDragKey] = useState<string | null>(null)
  const [over, setOver] = useState<Over | null>(null)
  const [menuFor, setMenuFor] = useState<string | null>(null)
  const moveBtnRefs = useRef(new Map<string, HTMLButtonElement>())
  const listRefs = useRef(new Map<string, HTMLDivElement>())
  const rootRef = useRef<HTMLDivElement | null>(null)
  // A keyboard move re-renders the card elsewhere (a new parent remounts it); keep its focus.
  const refocus = useRef<{ key: string; slot: string } | null>(null)

  // Columns whose "Load more" dispatch is in flight (button disabled, no double fetch).
  const [loading, setLoading] = useState<ReadonlySet<string>>(() => new Set())

  const rawCards: unknown = props.cards
  const rawColumns: unknown = props.columns
  const columns = normalizeColumns(rawColumns)
  const cards = normalizeCards(rawCards)
  const board = groupBoard(columns, cards, tracker.overrides())
  const moveAction = isAction(props.moveAction) ? props.moveAction : undefined
  const openAction = isAction(props.openAction) ? props.openAction : undefined
  const canMove = moveAction !== undefined
  const canOpen = openAction !== undefined
  const moreAction = isAction(props.moreAction) ? props.moreAction : undefined
  const moreText = typeof props.moreText === "string" ? props.moreText : t("kanban.more")
  const columnsPath = columnsPathOf(def)
  const emptyText = typeof props.emptyText === "string" ? props.emptyText : t("kanban.empty")
  const cardsPath = cardsPathOf(def)
  /** Server column and position of every card, for `fromIndex` and the no-op check. */
  const home = new Map<string, { column: string; index: number }>()
  for (const bc of groupBoard(columns, cards)) {
    bc.cards.forEach((c, index) => home.set(keyOf(c.id), { column: bc.key, index }))
  }

  useLayoutEffect(() => {
    const target = refocus.current
    if (target === null) return
    const active = document.activeElement
    if (active === null || active === document.body) {
      const article = [
        ...(rootRef.current?.querySelectorAll<HTMLElement>("article[data-card]") ?? []),
      ].find((el) => el.dataset.card === target.key)
      article?.querySelector<HTMLElement>(`[data-slot="${target.slot}"]`)?.focus()
    }
    if (!tracker.isPending(target.key)) refocus.current = null
  })

  const scopeOf = (card: KanbanCard): { scope?: string } => {
    const relative = cardScope(cardsPath, rawCards, card.id)
    return relative === undefined ? {} : { scope: resolveDataPath(relative, api.scope) }
  }

  /** "Load more" of a column: dispatches moreAction with `{column}` in the column's scope. */
  const loadMore = (column: KanbanColumn) => {
    if (moreAction === undefined) return
    const key = keyOf(column.id)
    if (loading.has(key)) return
    const relative = columnScope(columnsPath, rawColumns, column.id)
    const scope = relative === undefined ? {} : { scope: resolveDataPath(relative, api.scope) }
    setLoading((prev) => new Set(prev).add(key))
    const done = () =>
      setLoading((prev) => {
        const next = new Set(prev)
        next.delete(key)
        return next
      })
    let result: Promise<void> | void
    try {
      result = api.dispatch(moreAction, { ...scope, context: { column: column.id } })
    } catch {
      result = undefined
    }
    Promise.resolve(result).then(done, done)
  }

  const requestMove = (card: KanbanCard, to: KanbanColumn["id"], index: number): boolean => {
    setMenuFor(null)
    if (moveAction === undefined) return false
    const fromIndex = home.get(keyOf(card.id))?.index ?? -1
    return tracker.move(
      (ctx) => api.dispatch(moveAction, { ...scopeOf(card), context: ctx }),
      card,
      to,
      index,
      fromIndex
    )
  }

  /** Moves to another column, appended after its shown cards. */
  const moveToColumn = (card: KanbanCard, target: BoardColumn) =>
    requestMove(card, target.column.id, target.cards.filter((c) => c.id !== card.id).length)

  /** Moves one position up (-1) or down (1) within the column `bc`; false at the edge. */
  const moveWithin = (card: KanbanCard, bc: BoardColumn, dir: -1 | 1): boolean => {
    const at = bc.cards.indexOf(card)
    const index = at + dir
    if (at < 0 || index < 0 || index >= bc.cards.length) return false
    return requestMove(card, bc.column.id, index)
  }

  const endDrag = () => {
    setDragKey(null)
    setOver(null)
  }

  const onCardKeyDown = (e: ReactKeyboardEvent, card: KanbanCard, colIndex: number) => {
    if (!canMove || !e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
    const bc = board[colIndex]
    if (!bc) return
    let moved: boolean
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      const next = board[colIndex + (e.key === "ArrowLeft" ? -1 : 1)]
      moved = next ? moveToColumn(card, next) : false
    } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      moved = moveWithin(card, bc, e.key === "ArrowUp" ? -1 : 1)
    } else return
    e.preventDefault()
    const slot = (e.target as HTMLElement).dataset.slot
    if (moved && slot) refocus.current = { key: keyOf(card.id), slot }
  }

  const onMenuKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const items = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]
    const i = items.indexOf(document.activeElement as HTMLButtonElement)
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault()
      e.stopPropagation()
      if (items.length === 0) return
      const d = e.key === "ArrowDown" ? 1 : -1
      items[(i + d + items.length) % items.length]?.focus()
    }
  }

  /** The `fromIndex` of the dragged card in column `bc` (-1 when it is not shown there). */
  const dragFrom = (bc: BoardColumn): number => bc.cards.findIndex((c) => keyOf(c.id) === dragKey)

  const dragOver = (e: ReactDragEvent, bc: BoardColumn) => {
    if (dragKey === null) return // only drags that started on this board
    e.preventDefault()
    e.dataTransfer.dropEffect = "move"
    const slot = insertionIndex(cardBoxes(listRefs.current.get(bc.key)), e.clientY)
    if (over?.key !== bc.key || over.slot !== slot) setOver({ key: bc.key, slot })
  }

  const drop = (e: ReactDragEvent, bc: BoardColumn) => {
    e.preventDefault()
    const card = cards.find((c) => keyOf(c.id) === dragKey)
    if (card) {
      const slot = insertionIndex(cardBoxes(listRefs.current.get(bc.key)), e.clientY)
      requestMove(card, bc.column.id, dropIndex(slot, dragFrom(bc)))
    }
    endDrag()
  }

  return (
    <div
      ref={rootRef}
      role="group"
      aria-label={t("kanban.board")}
      data-slot="kanban"
      className="flex w-full gap-4 overflow-x-auto"
    >
      {board.map((bc, colIndex) => {
        const isOver = over?.key === bc.key
        // The line marks where the card lands; hidden when the drop would not move it.
        const fromIndex = isOver ? dragFrom(bc) : -1
        const lineAt =
          isOver &&
          bc.count > 0 &&
          !(fromIndex >= 0 && (over.slot === fromIndex || over.slot === fromIndex + 1))
            ? over.slot
            : -1
        return (
          <div
            role="group"
            key={bc.key}
            data-column={bc.key}
            data-drag-over={isOver ? "true" : undefined}
            aria-label={bc.column.label}
            className={cn(
              // A work surface on the page background (DD1); its cards keep their border.
              "bg-surface text-surface-foreground flex min-h-64 min-w-64 flex-1 flex-col rounded-lg transition-colors",
              isOver && DRAG_OVER_CLASS
            )}
            onDragOver={(e) => dragOver(e, bc)}
            onDragEnter={(e) => dragOver(e, bc)}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                setOver((o) => (o?.key === bc.key ? null : o))
              }
            }}
            onDrop={(e) => drop(e, bc)}
          >
            <div
              data-slot="kanban-column-header"
              className="flex items-center gap-2 px-3 py-2 text-sm font-heading"
            >
              <span
                aria-hidden="true"
                data-slot="kanban-dot"
                className={cn("size-2 shrink-0 rounded-full", DOT[bc.column.tone ?? "neutral"])}
              />
              <span className="min-w-0 flex-1 truncate">{bc.column.label}</span>
              {/* The bare number is for sight; screen readers get the pluralised text (B44). */}
              <span
                data-slot="kanban-count"
                aria-hidden="true"
                className="bg-muted text-muted-foreground rounded-full px-2 text-xs font-label"
              >
                {bc.column.total === undefined ? bc.count : String(bc.column.total)}
              </span>
              <span data-slot="kanban-count-label" className="sr-only">
                {typeof bc.column.total === "string"
                  ? bc.column.total
                  : t("kanban.count", { n: bc.column.total ?? bc.count })}
              </span>
            </div>
            <div
              ref={(el) => {
                if (el) listRefs.current.set(bc.key, el)
                else listRefs.current.delete(bc.key)
              }}
              className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-2 pt-1.5 pb-2"
            >
              {bc.count === 0 && (
                <div
                  data-slot="kanban-empty"
                  className="text-muted-foreground rounded-md border border-dashed px-3 py-4 text-center text-sm"
                >
                  {emptyText}
                </div>
              )}
              {bc.cards.map((card, cardIndex) => {
                const cardKey = keyOf(card.id)
                const lineEdge =
                  lineAt === cardIndex
                    ? "-top-[5px]"
                    : lineAt === bc.count && cardIndex === bc.count - 1
                      ? "-bottom-[5px]"
                      : null
                const pending = tracker.isPending(cardKey)
                const body = (
                  <>
                    <span className="block font-label">{card.title}</span>
                    {card.subtitle ? (
                      <span className="text-muted-foreground block text-xs">{card.subtitle}</span>
                    ) : null}
                    {card.badge != null && card.badge !== "" ? (
                      <span
                        data-slot="kanban-badge"
                        className="bg-secondary text-secondary-foreground mt-1 inline-block rounded-full px-2 text-xs"
                      >
                        {card.badge}
                      </span>
                    ) : null}
                  </>
                )
                return (
                  <article
                    key={cardKey}
                    data-card={cardKey}
                    data-pending={pending ? "true" : undefined}
                    aria-busy={pending ? true : undefined}
                    draggable={canMove}
                    className={cn(
                      "bg-card text-card-foreground relative flex items-start gap-1 rounded-md border text-sm shadow-xs",
                      canMove && "cursor-grab",
                      dragKey === cardKey && "opacity-50",
                      pending && "opacity-60"
                    )}
                    onDragStart={(e) => {
                      if (!canMove) return
                      e.dataTransfer.setData("text/plain", card.title)
                      e.dataTransfer.effectAllowed = "move"
                      setDragKey(cardKey)
                      setMenuFor(null)
                    }}
                    onDragEnd={endDrag}
                    onKeyDown={(e) => onCardKeyDown(e, card, colIndex)}
                  >
                    {lineEdge ? (
                      <span
                        aria-hidden="true"
                        data-slot="kanban-drop-indicator"
                        className={cn(
                          "bg-primary pointer-events-none absolute inset-x-1 h-0.5 rounded-full",
                          lineEdge
                        )}
                      />
                    ) : null}
                    {canOpen ? (
                      <button
                        type="button"
                        data-slot="kanban-open"
                        className={cn(
                          "hover:bg-accent/50 min-w-0 flex-1 rounded-md px-3 py-2 text-left",
                          FOCUS_RING
                        )}
                        onClick={() =>
                          void api.dispatch(openAction, {
                            ...scopeOf(card),
                            context: openContext(card),
                          })
                        }
                      >
                        {body}
                      </button>
                    ) : (
                      <div data-slot="kanban-body" className="min-w-0 flex-1 px-3 py-2">
                        {body}
                      </div>
                    )}
                    {canMove ? (
                      <button
                        type="button"
                        data-slot="kanban-move"
                        aria-label={t("kanban.move", { t: card.title })}
                        aria-haspopup="menu"
                        aria-expanded={menuFor === cardKey}
                        ref={(el) => {
                          if (el) moveBtnRefs.current.set(cardKey, el)
                          else moveBtnRefs.current.delete(cardKey)
                        }}
                        className={cn(
                          "text-muted-foreground hover:bg-accent hover:text-accent-foreground m-1 flex size-control-compact shrink-0 items-center justify-center rounded-md",
                          FOCUS_RING
                        )}
                        onClick={() => setMenuFor((k) => (k === cardKey ? null : cardKey))}
                      >
                        {renderIcon("moreVert", { size: 16 })}
                      </button>
                    ) : null}
                    {canMove && menuFor === cardKey ? (
                      <Popover
                        open
                        onOpenChange={(open) => {
                          if (!open) setMenuFor(null)
                        }}
                      >
                        <PopoverAnchor
                          virtualRef={{ current: moveBtnRefs.current.get(cardKey) ?? null }}
                        />
                        <PopoverContent
                          role="menu"
                          aria-label={t("kanban.moveTo", { t: card.title })}
                          align="end"
                          data-slot="kanban-menu"
                          className="flex w-auto min-w-40 flex-col p-1 text-sm"
                          onKeyDown={onMenuKeyDown}
                          onEscapeKeyDown={() => moveBtnRefs.current.get(cardKey)?.focus()}
                          onInteractOutside={(e) => {
                            // The button's own click closes the menu.
                            const target = e.target as Node | null
                            if (moveBtnRefs.current.get(cardKey)?.contains(target))
                              e.preventDefault()
                          }}
                        >
                          {cardIndex > 0 ? (
                            <button
                              type="button"
                              role="menuitem"
                              data-move="up"
                              className={MENU_ITEM}
                              onClick={() => moveWithin(card, bc, -1)}
                            >
                              {t("kanban.moveUp")}
                            </button>
                          ) : null}
                          {cardIndex < bc.count - 1 ? (
                            <button
                              type="button"
                              role="menuitem"
                              data-move="down"
                              className={MENU_ITEM}
                              onClick={() => moveWithin(card, bc, 1)}
                            >
                              {t("kanban.moveDown")}
                            </button>
                          ) : null}
                          {bc.count > 1 && board.length > 1 ? (
                            <div role="separator" className="bg-border -mx-1 my-1 h-px" />
                          ) : null}
                          {board
                            .filter((other) => other.key !== bc.key)
                            .map((other) => (
                              <button
                                key={other.key}
                                type="button"
                                role="menuitem"
                                className={MENU_ITEM}
                                onClick={() => moveToColumn(card, other)}
                              >
                                {other.column.label}
                              </button>
                            ))}
                        </PopoverContent>
                      </Popover>
                    ) : null}
                  </article>
                )
              })}
              {bc.column.more === true && moreAction !== undefined ? (
                <button
                  type="button"
                  data-slot="kanban-more"
                  disabled={loading.has(bc.key)}
                  aria-busy={loading.has(bc.key) ? true : undefined}
                  className={cn(
                    "text-muted-foreground hover:bg-accent hover:text-accent-foreground rounded-md border border-dashed px-3 py-1.5 text-sm disabled:opacity-60",
                    FOCUS_RING
                  )}
                  onClick={() => loadMore(bc.column)}
                >
                  {moreText}
                </button>
              ) : null}
            </div>
          </div>
        )
      })}
    </div>
  )
}
