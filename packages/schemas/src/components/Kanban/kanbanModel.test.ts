/**
 * Kanban model (catalog.md C37), ported from the Omnibus client's Kanban tests: header counts,
 * `move` and `open` contexts, and an unconfirmed move reverts (X5: the client decides nothing).
 * The Omnibus markup and CSS checks are covered in the DOM by Kanban.test.tsx. Plus the card
 * scope helpers (architecture C2).
 */

import type { JsonValue } from "@tswebui/protocol/types"
import { describe, expect, it } from "vitest"
import {
  createMoveTracker,
  dropIndex,
  groupBoard,
  type KanbanCard,
  type KanbanColumn,
  moveContext,
  normalizeCards,
  normalizeColumns,
  openContext,
} from "./kanbanModel"
import { cardScope, cardsPathOf, columnScope, columnsPathOf } from "./scope"

const columns: KanbanColumn[] = [
  { id: "todo", label: "To do", tone: "neutral" },
  { id: "doing", label: "In progress", tone: "info" },
  { id: "done", label: "Done", tone: "success" },
]

const cardA: KanbanCard = {
  id: "a",
  column: "todo",
  title: "Card A",
  subtitle: "Sub A",
  badge: "P1",
}
const cardB: KanbanCard = { id: "b", column: "todo", title: "Card B" }
const cardC: KanbanCard = { id: "c", column: "doing", title: "Card C", badge: 7 }
const ghost: KanbanCard = { id: "g", column: "ghost", title: "Ghost card" }
const cards = [cardA, cardB, cardC, ghost]

interface Deferred {
  promise: Promise<void>
  resolve: () => void
  reject: (e: unknown) => void
}

function deferred(): Deferred {
  let resolve: () => void = () => {}
  let reject: (e: unknown) => void = () => {}
  const promise = new Promise<void>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve()
}

const columnOf = (board: ReturnType<typeof groupBoard>, cardId: string) =>
  board.find((bc) => bc.cards.some((c) => c.id === cardId))?.key

describe("Kanban grouping", () => {
  it("groups every card under its column, in array order, without unknown columns", () => {
    const board = groupBoard(columns, cards)
    expect(board.map((bc) => bc.key)).toEqual(["todo", "doing", "done"])
    expect(board.map((bc) => bc.cards.map((c) => c.id))).toEqual([["a", "b"], ["c"], []])
    expect(board.flatMap((bc) => bc.cards).some((c) => c.id === "g")).toBe(false)
  })

  it("counts the cards of each column", () => {
    expect(groupBoard(columns, cards).map((bc) => bc.count)).toEqual([2, 1, 0])
  })

  it("an empty column receives a move in flight", () => {
    const tracker = createMoveTracker(() => {})
    const d = deferred()
    expect(tracker.move(() => d.promise, cardA, "done", 0, 0)).toBe(true)
    const board = groupBoard(columns, cards, tracker.overrides())
    expect(board.find((bc) => bc.key === "done")?.count).toBe(1)
    d.resolve()
  })
})

describe("Kanban move", () => {
  it("fires synchronously with { card, from, to, index }", () => {
    const calls: Record<string, JsonValue>[] = []
    const tracker = createMoveTracker(() => {})
    expect(tracker.move((ctx) => void calls.push(ctx), cardA, "doing", 1, 0)).toBe(true)
    expect(calls).toEqual([{ card: "a", from: "todo", to: "doing", index: 1 }])
  })

  it("does nothing when the target is the current column and position", () => {
    const calls: unknown[] = []
    let changes = 0
    const tracker = createMoveTracker(() => changes++)
    expect(tracker.move((ctx) => void calls.push(ctx), cardA, "todo", 0, 0)).toBe(false)
    expect(calls).toEqual([])
    expect(changes).toBe(0)
    expect(tracker.overrides().size).toBe(0)
  })

  it("reorders within the current column at another position", () => {
    const calls: Record<string, JsonValue>[] = []
    const tracker = createMoveTracker(() => {})
    expect(tracker.move((ctx) => void calls.push(ctx), cardA, "todo", 1, 0)).toBe(true)
    expect(calls).toEqual([{ card: "a", from: "todo", to: "todo", index: 1 }])
    const board = groupBoard(columns, cards, tracker.overrides())
    expect(board[0]?.cards.map((c) => c.id)).toEqual(["b", "a"])
  })

  it("passes numeric ids through unchanged", () => {
    const card: KanbanCard = { id: 7, column: 1, title: "Seven" }
    expect(moveContext(card, 2, 0)).toEqual({ card: 7, from: 1, to: 2, index: 0 })
  })

  it("treats a numeric and a string id of the same column as the same column", () => {
    const tracker = createMoveTracker(() => {})
    const card: KanbanCard = { id: 7, column: 1, title: "Seven" }
    expect(tracker.move(() => {}, card, "1", 0, 0)).toBe(false)
  })
})

describe("Kanban drop index", () => {
  it("keeps the slot for a card from another column", () => {
    expect(dropIndex(0, -1)).toBe(0)
    expect(dropIndex(2, -1)).toBe(2)
  })

  it("subtracts the card's own position when the slot is below it", () => {
    // Column [x, a, y, z], dragging `a` (fromIndex 1).
    expect(dropIndex(0, 1)).toBe(0) // above x
    expect(dropIndex(1, 1)).toBe(1) // just above itself: no move
    expect(dropIndex(2, 1)).toBe(1) // just below itself: no move
    expect(dropIndex(3, 1)).toBe(2) // between y and z
    expect(dropIndex(4, 1)).toBe(3) // after z
  })
})

describe("Kanban optimistic placement", () => {
  const more: KanbanCard[] = [
    cardA,
    cardB,
    cardC,
    { id: "d", column: "doing", title: "Card D" },
    { id: "e", column: "doing", title: "Card E" },
  ]

  it("inserts a card in flight at its index in the target column", () => {
    const tracker = createMoveTracker(() => {})
    tracker.move(() => new Promise(() => {}), cardA, "doing", 1, 0)
    const board = groupBoard(columns, more, tracker.overrides())
    expect(board.map((bc) => bc.cards.map((c) => c.id))).toEqual([["b"], ["c", "a", "d", "e"], []])
    expect(board.map((bc) => bc.count)).toEqual([1, 4, 0])
  })

  it("clamps an index past the end and places several cards in index order", () => {
    const overrides = new Map([
      ["a", { column: "doing", index: 9 }],
      ["b", { column: "doing", index: 0 }],
    ])
    const board = groupBoard(columns, more, overrides)
    expect(board[1]?.cards.map((c) => c.id)).toEqual(["b", "c", "d", "e", "a"])
    expect(board[0]?.cards).toEqual([])
  })
})

describe("Kanban X5: the server decides", () => {
  it("shows the move while in flight, then reverts when the answer does not confirm it", async () => {
    let changes = 0
    const tracker = createMoveTracker(() => changes++)
    const d = deferred()
    tracker.move(() => d.promise, cardA, "doing", 0, 0)

    expect(columnOf(groupBoard(columns, cards, tracker.overrides()), "a")).toBe("doing")
    expect(tracker.isPending("a")).toBe(true)

    d.resolve() // the answer leaves `cards` untouched
    await flush()

    expect(tracker.overrides().size).toBe(0)
    expect(tracker.isPending("a")).toBe(false)
    expect(columnOf(groupBoard(columns, cards, tracker.overrides()), "a")).toBe("todo")
    expect(changes).toBeGreaterThanOrEqual(2)
  })

  it("keeps the card where the server put it when the answer confirms it", async () => {
    const tracker = createMoveTracker(() => {})
    const d = deferred()
    tracker.move(() => d.promise, cardA, "doing", 0, 0)
    const cardsAfter = cards.map((c) => (c.id === "a" ? { ...c, column: "doing" } : c))
    d.resolve()
    await flush()
    expect(tracker.overrides().size).toBe(0)
    expect(columnOf(groupBoard(columns, cardsAfter, tracker.overrides()), "a")).toBe("doing")
  })

  it("reverts on a rejected dispatch, without an unhandled rejection", async () => {
    const tracker = createMoveTracker(() => {})
    const d = deferred()
    tracker.move(() => d.promise, cardA, "doing", 0, 0)
    d.reject(new Error("network down"))
    await flush()
    expect(tracker.overrides().size).toBe(0)
    expect(columnOf(groupBoard(columns, cards, tracker.overrides()), "a")).toBe("todo")
  })

  it("reverts when fire throws synchronously", async () => {
    const tracker = createMoveTracker(() => {})
    tracker.move(
      () => {
        throw new Error("boom")
      },
      cardA,
      "doing",
      0,
      0
    )
    await flush()
    expect(tracker.overrides().size).toBe(0)
  })

  it("lets a newer move of the same card supersede an older one", async () => {
    const tracker = createMoveTracker(() => {})
    const d1 = deferred()
    const d2 = deferred()
    tracker.move(() => d1.promise, cardA, "doing", 0, 0)
    tracker.move(() => d2.promise, cardA, "done", 0, 0)
    d1.resolve()
    await flush()
    expect(columnOf(groupBoard(columns, cards, tracker.overrides()), "a")).toBe("done")
    expect(tracker.isPending("a")).toBe(true)
    d2.resolve()
    await flush()
    expect(tracker.overrides().size).toBe(0)
  })
})

describe("Kanban open", () => {
  it("builds { card }", () => {
    expect(openContext(cardA)).toEqual({ card: "a" })
    expect(openContext(cardC)).toEqual({ card: "c" })
  })
})

describe("Kanban normalizers", () => {
  it("turns non-arrays into []", () => {
    expect(normalizeColumns(undefined)).toEqual([])
    expect(normalizeColumns({})).toEqual([])
    expect(normalizeColumns("nope")).toEqual([])
    expect(normalizeCards("x")).toEqual([])
    expect(normalizeCards(42)).toEqual([])
  })

  it("drops entries without an id or column, and falls back on labels and titles", () => {
    expect(
      normalizeColumns([{ label: "x" }, null, { id: "a" }, { id: "a", label: "dup" }])
    ).toEqual([{ id: "a", label: "a" }])
    expect(
      normalizeCards([{ title: "no id", column: "a" }, { id: 1 }, { id: 2, column: "a" }])
    ).toEqual([{ id: 2, column: "a", title: "2" }])
  })

  it("keeps extra card keys and removes an invalid subtitle and badge", () => {
    expect(
      normalizeCards([
        { id: "x", column: "a", title: "X", subtitle: 3, badge: { n: 1 }, assignee: "Jana" },
      ])
    ).toEqual([{ id: "x", column: "a", title: "X", assignee: "Jana" }])
  })

  it("ignores an unknown tone", () => {
    expect(normalizeColumns([{ id: "x", label: "X", tone: "pink" }])).toEqual([
      { id: "x", label: "X" },
    ])
  })

  it("drops the Omnibus tone `accent`, which is not a catalog tone (X9)", () => {
    expect(normalizeColumns([{ id: "x", label: "X", tone: "accent" }])).toEqual([
      { id: "x", label: "X" },
    ])
    expect(normalizeColumns([{ id: "x", label: "X", tone: "danger" }])).toEqual([
      { id: "x", label: "X", tone: "danger" },
    ])
  })
})

describe("Kanban card scope (C2)", () => {
  it("reads the path of bound cards only", () => {
    expect(cardsPathOf({ cards: { "@path": "/board/cards" } })).toBe("/board/cards")
    expect(cardsPathOf({ cards: [] })).toBeUndefined()
    expect(cardsPathOf(undefined)).toBeUndefined()
  })

  it("uses the raw index of the first entry with the id", () => {
    const raw = [null, { id: 1, column: "a" }, { id: "x", column: "a" }, { id: "x" }]
    expect(cardScope("/board/cards", raw, "x")).toBe("/board/cards/2")
    expect(cardScope("/board/cards/", raw, 1)).toBe("/board/cards/1")
    expect(cardScope("/", raw, "1")).toBe("/1")
    expect(cardScope("rel", raw, "x")).toBe("rel/2")
  })

  it("is undefined when unbound or unmatched", () => {
    expect(cardScope(undefined, [{ id: "x" }], "x")).toBeUndefined()
    expect(cardScope("/c", [{ id: "x" }], "y")).toBeUndefined()
    expect(cardScope("/c", "nope", "x")).toBeUndefined()
  })
})

describe("Kanban pages and server totals", () => {
  it("flattens an object of card pages in key order, skipping non-arrays", () => {
    const cards = normalizeCards({
      "0-0": [{ id: 1, column: "a", title: "One" }],
      "1-0": [{ id: 2, column: "b", title: "Two" }],
      junk: "x",
      "0-1": [{ id: 3, column: "a", title: "Three" }],
    })
    expect(cards.map((c) => c.id)).toEqual([1, 2, 3])
  })

  it("keeps a valid total and more, drops invalid ones", () => {
    expect(
      normalizeColumns([
        { id: "a", label: "A", total: 1200, more: true, after: "x" },
        { id: "b", label: "B", total: "1000+" },
        { id: "c", label: "C", total: -1, more: "yes" },
        { id: "d", label: "D", total: 1.5 },
      ])
    ).toEqual([
      { id: "a", label: "A", total: 1200, more: true },
      { id: "b", label: "B", total: "1000+" },
      { id: "c", label: "C" },
      { id: "d", label: "D" },
    ])
  })

  it("scopes a card of a page and a column by index", () => {
    const pages = { "0-0": [{ id: 1 }], "a/b~": [{ id: 7 }, { id: 9 }] }
    expect(cardScope("/board/cards", pages, 9)).toBe("/board/cards/a~1b~0/1")
    expect(cardScope("/board/cards", pages, 1)).toBe("/board/cards/0-0/0")
    expect(cardScope("/board/cards", pages, 5)).toBeUndefined()
    expect(cardScope("/", [{ id: 2 }], 2)).toBe("/0")
    expect(columnScope("/board/columns", [{ id: "x" }, { id: "y" }], "y")).toBe("/board/columns/1")
    expect(columnScope(undefined, [{ id: "y" }], "y")).toBeUndefined()
    expect(columnsPathOf({ columns: { "@path": "/c" } })).toBe("/c")
    expect(columnsPathOf({ columns: [] })).toBeUndefined()
  })
})
