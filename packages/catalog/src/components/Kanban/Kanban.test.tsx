/// <reference types="node" />
import { readFileSync } from "node:fs"
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react"
import type { LocalReply } from "@tswebui/renderer/core/transport/local"
import { expectNoRenderErrors } from "@tswebui/renderer/react/testing"
import { schema } from "@tswebui/schemas/components/Kanban/schema"
import { compileComponentSchema } from "@tswebui/schemas/schema/testing"
import { describe, expect, it, vi } from "vitest"
import { axe } from "vitest-axe"
import { examplePath } from "../../testing/examplePath"
import { renderComponent } from "../../testing/renderComponent"
import KanbanDefinition from "./index"
import { DRAG_OVER_CLASS } from "./Kanban"

// architecture.md §10.2 mapping: (1) examples and schema below; (2) bound read of `cards` and of a
// bound column label; (3) 2W writes do not apply (Kanban has no two-way prop, the server owns
// `cards`); (4) exact payloads of moveAction ({card, from, to, index} plus a card-scope path) by
// drop (index from the pointer position, drop indicator, optimistic placement), menu (columns and
// move up/down) and Alt+Arrow (columns and reorder), and of openAction ({card}); (5) checks do not apply (Kanban is not
// Checkable), the schema rejects `checks`; (6) keyboard and ARIA: the board group, column
// groups (not regions: repeated boards would repeat landmark names), the move menu (aria-haspopup / aria-expanded, first item focused, ArrowUp/Down wrap,
// Escape refocuses the button, outside mousedown), Alt+ArrowLeft/Right/Up/Down; (7) vitest-axe for the
// open menu; (8) cs and en texts of the move button, the count and the empty text.

type Message = {
  updateComponents?: { components: { component: string; [prop: string]: unknown }[] }
  [key: string]: unknown
}

// JSON files are outside the tsconfig file list, so the examples are read with fs.
const loadExample = (name: string): Message[] =>
  JSON.parse(readFileSync(examplePath("Kanban", name), "utf8")) as Message[]

const minimal = loadExample("minimal")
const full = loadExample("full")

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
const SURFACE = "kanban-test"

const dataModel = (path: string, value: unknown) => ({
  version: "1.0",
  updateDataModel: { surfaceId: SURFACE, path, value },
})

const COLUMNS = [
  { id: "todo", label: "To do", tone: "neutral" },
  { id: "doing", label: "Doing", tone: "info" },
  { id: "done", label: "Done", tone: "success" },
]

const CARDS = [
  { id: "a", column: "todo", title: "Alpha", subtitle: "First", badge: "P1", owner: "Jana" },
  { id: "b", column: "todo", title: "Beta" },
  { id: "c", column: "doing", title: "Gamma", badge: 7 },
  { id: "g", column: "ghost", title: "Ghost" },
]

const MOVE = { event: { name: "moveCard", context: { title: { "@path": "title" } } } }
const OPEN = { event: { name: "openCard", context: { owner: { "@path": "owner" } } } }

/** A Kanban root with `props`; `data` is written to "/" after the components. */
function board(props: Record<string, unknown>, data?: unknown): unknown[] {
  const messages: unknown[] = [
    { version: "1.0", createSurface: { surfaceId: SURFACE, catalogId: CATALOG_ID } },
    {
      version: "1.0",
      updateComponents: {
        surfaceId: SURFACE,
        components: [{ id: "root", component: "Kanban", ...props }],
      },
    },
  ]
  if (data !== undefined) messages.push(dataModel("/", data))
  return messages
}

/** A bound board: columns literal, cards at /board/cards, both actions. */
const bound = (extra: Record<string, unknown> = {}) =>
  board(
    {
      columns: COLUMNS,
      cards: { "@path": "/board/cards" },
      moveAction: MOVE,
      openAction: OPEN,
      ...extra,
    },
    { board: { cards: CARDS } }
  )

const actionMessage = (name: string, context: Record<string, unknown>, source = "root") => ({
  version: "1.0",
  action: {
    name,
    surfaceId: SURFACE,
    sourceComponentId: source,
    timestamp: expect.any(String),
    context,
  },
})

const region = (name: string): HTMLElement => screen.getByRole("group", { name })

const titlesIn = (name: string): string[] =>
  [...region(name).querySelectorAll("article")].map(
    (article) => article.querySelector("span")?.textContent ?? ""
  )

const card = (title: string): HTMLElement => {
  const article = screen.getByText(title).closest("article")
  if (article === null) throw new Error(`no card ${title}`)
  return article
}

const dataTransfer = () => ({
  setData: vi.fn(),
  getData: vi.fn(() => ""),
  effectAllowed: "",
  dropEffect: "",
})

/** Drags the card `title` onto the column `to` (dragStart, dragEnter, dragOver, drop). */
function drag(title: string, to: string): void {
  const dt = dataTransfer()
  fireEvent.dragStart(card(title), { dataTransfer: dt })
  fireEvent.dragEnter(region(to), { dataTransfer: dt })
  fireEvent.dragOver(region(to), { dataTransfer: dt })
  fireEvent.drop(region(to), { dataTransfer: dt })
}

/** A drag event at pointer `clientY` (jsdom has no DragEvent, so a MouseEvent carries it). */
function dragAt(
  type: "dragenter" | "dragover" | "drop",
  target: HTMLElement,
  clientY: number,
  dt: ReturnType<typeof dataTransfer>
): boolean {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientY })
  Object.defineProperty(event, "dataTransfer", { value: dt })
  return fireEvent(target, event)
}

/** Gives the card `title` the vertical box `top`..`bottom` (jsdom lays nothing out). */
function boxOf(title: string, top: number, bottom: number): void {
  const rect = { top, bottom, left: 0, right: 200, x: 0, y: top, width: 200, height: bottom - top }
  vi.spyOn(card(title), "getBoundingClientRect").mockReturnValue({
    ...rect,
    toJSON: () => rect,
  })
}

const indicators = (): HTMLElement[] => [
  ...document.querySelectorAll<HTMLElement>('[data-slot="kanban-drop-indicator"]'),
]

/** A dragleave towards `relatedTarget` (jsdom has no DragEvent, so a MouseEvent carries it). */
function leave(target: HTMLElement, relatedTarget: EventTarget): void {
  fireEvent(target, new MouseEvent("dragleave", { bubbles: true, relatedTarget }))
}

interface Held {
  readonly handler: (message: unknown) => LocalReply
  readonly release: (reply?: readonly unknown[]) => Promise<void>
  readonly fail: () => Promise<void>
}

/** A server whose answer to the next action is held until released. */
function heldServer(): Held {
  let resolve: (reply: readonly unknown[]) => void = () => {}
  let reject: (error: unknown) => void = () => {}
  return {
    handler: (message) => {
      if (typeof message !== "object" || message === null || !("action" in message)) return []
      return new Promise<readonly unknown[]>((res, rej) => {
        resolve = res
        reject = rej
      })
    },
    release: async (reply = []) => {
      await act(async () => {
        resolve(reply)
        await new Promise((r) => setTimeout(r, 0))
      })
    },
    fail: async () => {
      await act(async () => {
        reject(new Error("network down"))
        await new Promise((r) => setTimeout(r, 0))
      })
    },
  }
}

describe("Kanban examples and schema", () => {
  it("registers the component", () => {
    expect(KanbanDefinition.name).toBe("Kanban")
  })

  it("renders the minimal example as a board without move buttons", async () => {
    const view = await renderComponent(minimal)
    expect(screen.getByRole("group", { name: "Kanbanová tabule" })).toBeInTheDocument()
    expect(titlesIn("To do")).toEqual(["Write the spec", "Review the design"])
    expect(screen.queryByRole("button")).toBeNull()
    expectNoRenderErrors(view)
  })

  it("renders the full example with badges, counts and the empty text", async () => {
    const view = await renderComponent(full)
    expect(titlesIn("To do")).toEqual(["Write the spec", "Review the design"])
    expect(titlesIn("In progress")).toEqual(["Port the model"])
    expect(within(region("Done")).getByText("Nothing here yet")).toBeInTheDocument()
    expect(screen.getByText("P1")).toBeInTheDocument()
    expect(screen.getByText("3")).toBeInTheDocument()
    expectNoRenderErrors(view)
  })

  it("validates the props against catalog.md C37", () => {
    const validate = compileComponentSchema(schema)
    const ok = { id: "k", component: "Kanban", columns: COLUMNS, cards: CARDS }
    expect(validate(ok), JSON.stringify(validate.errors)).toBe(true)
    expect(validate({ ...ok, columns: { "@path": "/cols" }, cards: { "@path": "/cards" } })).toBe(
      true
    )
    expect(validate({ ...ok, columns: [{ id: 1, label: { "@path": "/l" } }] })).toBe(true)
    expect(validate({ id: "k", component: "Kanban", cards: CARDS })).toBe(false)
    expect(validate({ id: "k", component: "Kanban", columns: COLUMNS })).toBe(false)
    expect(validate({ ...ok, "@checks": [] })).toBe(false)
    expect(validate({ ...ok, bogus: 1 })).toBe(false)
    expect(validate({ ...ok, columns: [{ id: "x", label: "X", tone: "accent" }] })).toBe(false)
    // Further column keys are kept (a server's cursor, reachable from moreAction).
    expect(validate({ ...ok, columns: [{ id: "x", label: "X", after: "c" }] })).toBe(true)
    expect(
      validate({ ...ok, columns: [{ id: "x", label: "X", total: "1000+", more: true }] })
    ).toBe(true)
    expect(validate({ ...ok, columns: [{ id: "x", label: "X", total: -1 }] })).toBe(false)
    expect(validate({ ...ok, columns: [{ id: "x", label: "X", more: "yes" }] })).toBe(false)
    expect(validate({ ...ok, cards: { "0-0": CARDS, "0-1": [] } })).toBe(true)
    expect(validate({ ...ok, cards: { "0-0": [{ id: "x", column: "todo" }] } })).toBe(false)
    expect(validate({ ...ok, moreAction: MOVE, moreText: "More" })).toBe(true)
    expect(validate({ ...ok, cards: [{ id: "x", column: "todo" }] })).toBe(false)
    expect(validate({ ...ok, emptyText: "Empty", moveAction: MOVE, openAction: OPEN })).toBe(true)
  })
})

describe("Kanban grouping and counts", () => {
  it("groups the cards in array order and counts them; unknown columns are dropped", async () => {
    const view = await renderComponent(board({ columns: COLUMNS, cards: CARDS }))
    expect(titlesIn("To do")).toEqual(["Alpha", "Beta"])
    expect(titlesIn("Doing")).toEqual(["Gamma"])
    expect(titlesIn("Done")).toEqual([])
    expect(screen.queryByText("Ghost")).toBeNull()
    const counts = [...view.container.querySelectorAll('[data-slot="kanban-count"]')]
    expect(counts.map((c) => c.textContent)).toEqual(["2", "1", "0"])
    const labels = [...view.container.querySelectorAll('[data-slot="kanban-count-label"]')]
    expect(counts.every((c) => c.getAttribute("aria-hidden") === "true")).toBe(true)
    expect(labels.map((c) => c.textContent)).toEqual(["2 karty", "1 karta", "0 karet"])
    expect(within(region("Done")).getByText("Žádné karty")).toBeInTheDocument()
    expect(within(region("To do")).queryByText("Žádné karty")).toBeNull()
    expect(screen.getByText("First")).toBeInTheDocument()
    expect(screen.getByText("P1")).toBeInTheDocument()
    expect(screen.getByText("7")).toBeInTheDocument()
    expect(region("Doing").querySelector('[data-slot="kanban-dot"]')).toHaveClass("bg-info")
    expectNoRenderErrors(view)
  })

  it("emptyText overrides the library text", async () => {
    await renderComponent(board({ columns: COLUMNS, cards: [], emptyText: "Drop here" }))
    expect(screen.getAllByText("Drop here")).toHaveLength(3)
    expect(screen.queryByText("Žádné karty")).toBeNull()
  })

  it("tolerates malformed columns and cards", async () => {
    const view = await renderComponent(
      board({ columns: { "@path": "/nope" }, cards: { "@path": "/nothing" } })
    )
    expect(screen.getByRole("group")).toBeEmptyDOMElement()
    expectNoRenderErrors(view)
  })
})

describe("Kanban bound read", () => {
  it("re-renders on an updateDataModel of the cards", async () => {
    const view = await renderComponent(bound())
    expect(titlesIn("To do")).toEqual(["Alpha", "Beta"])
    await view.push([dataModel("/board/cards/1/column", "done")])
    expect(titlesIn("To do")).toEqual(["Alpha"])
    expect(titlesIn("Done")).toEqual(["Beta"])
  })

  it("resolves a bound column label and bound columns", async () => {
    const view = await renderComponent(
      board(
        { columns: { "@path": "/cols" }, cards: CARDS },
        { cols: [{ id: "todo", label: "Backlog" }], label: "Later" }
      )
    )
    expect(titlesIn("Backlog")).toEqual(["Alpha", "Beta"])
    view.unmount()

    const labelled = await renderComponent(
      board(
        { columns: [{ id: "todo", label: { "@path": "/label" } }], cards: CARDS },
        { label: "Queue" }
      )
    )
    expect(titlesIn("Queue")).toEqual(["Alpha", "Beta"])
    await labelled.push([dataModel("/label", "Inbox")])
    expect(region("Inbox")).toBeInTheDocument()
    expectNoRenderErrors(labelled)
  })
})

describe("Kanban drop", () => {
  it("dispatches moveAction in the card scope and shows the card until the answer", async () => {
    const server = heldServer()
    const view = await renderComponent(bound(), { handler: server.handler })
    drag("Alpha", "Doing")
    await waitFor(() => expect(view.dispatched).toHaveLength(1))
    // jsdom lays nothing out, so the drop lands after the last card.
    expect(view.dispatched).toEqual([
      actionMessage("moveCard", { title: "Alpha", card: "a", from: "todo", to: "doing", index: 1 }),
    ])
    expect(titlesIn("Doing")).toEqual(["Gamma", "Alpha"])
    expect(card("Alpha")).toHaveAttribute("data-pending", "true")
    expect(card("Alpha")).toHaveAttribute("aria-busy", "true")

    // The answer does not move the card: it snaps back.
    await server.release([])
    await waitFor(() => expect(titlesIn("To do")).toEqual(["Alpha", "Beta"]))
    expect(card("Alpha")).not.toHaveAttribute("data-pending")
    expect(titlesIn("Doing")).toEqual(["Gamma"])

    // The answer moves the card: it stays.
    drag("Alpha", "Done")
    await waitFor(() => expect(view.dispatched).toHaveLength(2))
    expect(view.dispatched[1]).toEqual(
      actionMessage("moveCard", { title: "Alpha", card: "a", from: "todo", to: "done", index: 0 })
    )
    expect(titlesIn("Done")).toEqual(["Alpha"])
    await server.release([dataModel("/board/cards/0/column", "done")])
    await waitFor(() => expect(card("Alpha")).not.toHaveAttribute("data-pending"))
    expect(titlesIn("Done")).toEqual(["Alpha"])
    expect(titlesIn("To do")).toEqual(["Beta"])
  })

  it("reverts when the server fails", async () => {
    const server = heldServer()
    const view = await renderComponent(bound(), { handler: server.handler })
    drag("Beta", "Done")
    await waitFor(() => expect(view.dispatched).toHaveLength(1))
    expect(titlesIn("Done")).toEqual(["Beta"])
    await server.fail()
    await waitFor(() => expect(titlesIn("To do")).toEqual(["Alpha", "Beta"]))
    expect(card("Beta")).not.toHaveAttribute("data-pending")
  })

  it("reverts when the handler throws", async () => {
    const view = await renderComponent(bound(), {
      handler: (message) => {
        if (typeof message === "object" && message !== null && "action" in message) {
          throw new Error("boom")
        }
        return []
      },
    })
    drag("Beta", "Done")
    await waitFor(() => expect(view.dispatched).toHaveLength(1))
    await waitFor(() => expect(titlesIn("To do")).toEqual(["Alpha", "Beta"]))
    expect(titlesIn("Done")).toEqual([])
  })

  it("dropping a card on its own position fires nothing", async () => {
    const view = await renderComponent(bound())
    drag("Beta", "To do")
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0))
    })
    expect(view.dispatched).toEqual([])
  })

  it("accepts only drags started on this board", async () => {
    const view = await renderComponent(bound())
    const dt = dataTransfer()
    const over = fireEvent.dragOver(region("Done"), { dataTransfer: dt })
    expect(over).toBe(true) // not prevented: the drop is refused
    fireEvent.drop(region("Done"), { dataTransfer: dt })
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0))
    })
    expect(view.dispatched).toEqual([])

    fireEvent.dragStart(card("Alpha"), { dataTransfer: dt })
    expect(dt.setData).toHaveBeenCalledWith("text/plain", "Alpha")
    expect(dt.effectAllowed).toBe("move")
    expect(card("Alpha")).toHaveClass("opacity-50")
    expect(fireEvent.dragOver(region("Done"), { dataTransfer: dt })).toBe(false)
    expect(dt.dropEffect).toBe("move")
    // The whole column is tinted; no outline ring.
    expect(region("Done")).toHaveClass(DRAG_OVER_CLASS)
    expect(region("Done")).toHaveAttribute("data-drag-over", "true")
    expect(region("Done")).not.toHaveClass("ring-2")
    expect(region("To do")).not.toHaveClass(DRAG_OVER_CLASS)
    // Moving into a child of the column keeps the highlight.
    leave(region("Done"), within(region("Done")).getByText("Žádné karty"))
    expect(region("Done")).toHaveClass(DRAG_OVER_CLASS)
    leave(region("Done"), document.body)
    expect(region("Done")).not.toHaveClass(DRAG_OVER_CLASS)
    expect(region("Done")).not.toHaveAttribute("data-drag-over")
    fireEvent.dragEnd(card("Alpha"), { dataTransfer: dt })
    expect(card("Alpha")).not.toHaveClass("opacity-50")
    expect(fireEvent.dragOver(region("Done"), { dataTransfer: dt })).toBe(true)
  })
})

describe("Kanban drop position", () => {
  it("drops between cards of another column at the pointer, with a line at that slot", async () => {
    const server = heldServer()
    const view = await renderComponent(bound(), { handler: server.handler })
    boxOf("Alpha", 0, 40)
    boxOf("Beta", 50, 90)
    const dt = dataTransfer()
    fireEvent.dragStart(card("Gamma"), { dataTransfer: dt })
    dragAt("dragenter", region("To do"), 10, dt)
    // Above Alpha's midpoint: the line sits on top of Alpha.
    expect(indicators()).toHaveLength(1)
    expect(card("Alpha")).toContainElement(indicators()[0] as HTMLElement)
    expect(indicators()[0]).toHaveClass("-top-[5px]")
    // Below Beta: the line sits under Beta.
    dragAt("dragover", region("To do"), 100, dt)
    expect(card("Beta")).toContainElement(indicators()[0] as HTMLElement)
    expect(indicators()[0]).toHaveClass("-bottom-[5px]")
    // Between them: the line sits on top of Beta; the drop takes index 1.
    dragAt("dragover", region("To do"), 45, dt)
    expect(card("Beta")).toContainElement(indicators()[0] as HTMLElement)
    expect(indicators()[0]).toHaveClass("-top-[5px]")
    dragAt("drop", region("To do"), 45, dt)
    expect(indicators()).toEqual([])
    await waitFor(() => expect(view.dispatched).toHaveLength(1))
    expect(view.dispatched).toEqual([
      actionMessage("moveCard", { title: "Gamma", card: "c", from: "doing", to: "todo", index: 1 }),
    ])
    // Optimistic placement at the index until the answer arrives.
    expect(titlesIn("To do")).toEqual(["Alpha", "Gamma", "Beta"])
    expect(card("Gamma")).toHaveAttribute("data-pending", "true")
    await server.release([])
    await waitFor(() => expect(titlesIn("To do")).toEqual(["Alpha", "Beta"]))
  })

  it("reorders within the column; no line and no action at the card's own place", async () => {
    const server = heldServer()
    const view = await renderComponent(bound(), { handler: server.handler })
    boxOf("Alpha", 0, 40)
    boxOf("Beta", 50, 90)
    const dt = dataTransfer()
    fireEvent.dragStart(card("Alpha"), { dataTransfer: dt })
    // Above or just below Alpha itself: a drop would not move it.
    dragAt("dragover", region("To do"), 10, dt)
    expect(region("To do")).toHaveClass(DRAG_OVER_CLASS)
    expect(indicators()).toEqual([])
    dragAt("dragover", region("To do"), 45, dt)
    expect(indicators()).toEqual([])
    dragAt("drop", region("To do"), 45, dt)
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0))
    })
    expect(view.dispatched).toEqual([])

    fireEvent.dragStart(card("Alpha"), { dataTransfer: dt })
    dragAt("dragover", region("To do"), 100, dt)
    expect(card("Beta")).toContainElement(indicators()[0] as HTMLElement)
    dragAt("drop", region("To do"), 100, dt)
    await waitFor(() => expect(view.dispatched).toHaveLength(1))
    expect(view.dispatched).toEqual([
      actionMessage("moveCard", { title: "Alpha", card: "a", from: "todo", to: "todo", index: 1 }),
    ])
    expect(titlesIn("To do")).toEqual(["Beta", "Alpha"])
    await server.release([dataModel("/board/cards", [CARDS[1], CARDS[0], CARDS[2]])])
    await waitFor(() => expect(card("Alpha")).not.toHaveAttribute("data-pending"))
    expect(titlesIn("To do")).toEqual(["Beta", "Alpha"])
  })
})

describe("Kanban move menu", () => {
  it("portals the menu into the overlay layer, so no column clips it", async () => {
    const view = await renderComponent(bound())
    await view.user.click(screen.getByRole("button", { name: "Přesunout Alpha" }))
    const menu = screen.getByRole("menu", { name: "Přesunout Alpha do" })
    expect(menu.closest("[data-overlay-portal]")).not.toBeNull()
    expect(menu.closest('[data-slot="kanban"]')).toBeNull()
  })

  it("opens with the first item focused, wraps, and Escape refocuses the button", async () => {
    const view = await renderComponent(bound())
    const button = screen.getByRole("button", { name: "Přesunout Alpha" })
    expect(button).toHaveAttribute("aria-haspopup", "menu")
    expect(button).toHaveAttribute("aria-expanded", "false")
    await view.user.click(button)
    const menu = screen.getByRole("menu", { name: "Přesunout Alpha do" })
    expect(button).toHaveAttribute("aria-expanded", "true")
    const items = within(menu).getAllByRole("menuitem")
    // The first card can only go down; the separator splits reorder from the columns.
    expect(items.map((i) => i.textContent)).toEqual(["Posunout dolů", "Doing", "Done"])
    expect(within(menu).getAllByRole("separator")).toHaveLength(1)
    expect(items[0]).toHaveFocus()
    await view.user.keyboard("{ArrowDown}")
    expect(items[1]).toHaveFocus()
    await view.user.keyboard("{ArrowDown}{ArrowDown}")
    expect(items[0]).toHaveFocus()
    await view.user.keyboard("{ArrowUp}")
    expect(items[2]).toHaveFocus()
    await view.user.keyboard("{Escape}")
    expect(screen.queryByRole("menu")).toBeNull()
    expect(button).toHaveFocus()
    expect(button).toHaveAttribute("aria-expanded", "false")
    expect(view.dispatched).toEqual([])
  })

  it("Enter on an item dispatches the move and closes the menu", async () => {
    const view = await renderComponent(bound())
    await view.user.click(screen.getByRole("button", { name: "Přesunout Gamma" }))
    await view.user.keyboard("{ArrowDown}{Enter}")
    await waitFor(() => expect(view.dispatched).toHaveLength(1))
    // A column of one card offers no reorder; a column move appends at the end.
    expect(view.dispatched).toEqual([
      actionMessage("moveCard", { title: "Gamma", card: "c", from: "doing", to: "done", index: 0 }),
    ])
    expect(screen.queryByRole("menu")).toBeNull()
  })

  it("move up and move down reorder within the column", async () => {
    const view = await renderComponent(bound())
    await view.user.click(screen.getByRole("button", { name: "Přesunout Gamma" }))
    expect(screen.queryAllByRole("separator")).toEqual([])
    await view.user.keyboard("{Escape}")

    await view.user.click(screen.getByRole("button", { name: "Přesunout Beta" }))
    const items = within(screen.getByRole("menu")).getAllByRole("menuitem")
    expect(items.map((i) => i.textContent)).toEqual(["Posunout nahoru", "Doing", "Done"])
    await view.user.click(items[0] as HTMLElement)
    await waitFor(() => expect(view.dispatched).toHaveLength(1))
    expect(view.dispatched).toEqual([
      actionMessage("moveCard", { title: "Beta", card: "b", from: "todo", to: "todo", index: 0 }),
    ])
    expect(screen.queryByRole("menu")).toBeNull()
    await waitFor(() => expect(titlesIn("To do")).toEqual(["Alpha", "Beta"]))

    await view.user.click(screen.getByRole("button", { name: "Přesunout Alpha" }))
    await view.user.click(screen.getByRole("menuitem", { name: "Posunout dolů" }))
    await waitFor(() => expect(view.dispatched).toHaveLength(2))
    expect(view.dispatched[1]).toEqual(
      actionMessage("moveCard", { title: "Alpha", card: "a", from: "todo", to: "todo", index: 1 })
    )
  })

  it("an outside press or a second click closes the menu", async () => {
    const view = await renderComponent(bound())
    const button = screen.getByRole("button", { name: "Přesunout Beta" })
    await view.user.click(button)
    expect(screen.getByRole("menu")).toBeInTheDocument()
    await view.user.click(document.body)
    expect(screen.queryByRole("menu")).toBeNull()
    await view.user.click(button)
    expect(screen.getByRole("menu")).toBeInTheDocument()
    await view.user.click(button)
    expect(screen.queryByRole("menu")).toBeNull()
    expect(view.dispatched).toEqual([])
  })
})

describe("Kanban Alt+Arrow", () => {
  it("moves to the adjacent column; nothing at the board edge or without Alt", async () => {
    const view = await renderComponent(bound())
    const open = within(card("Beta")).getAllByRole("button")[0] as HTMLElement
    open.focus()
    await view.user.keyboard("{ArrowRight}")
    await view.user.keyboard("{Alt>}{ArrowLeft}{/Alt}")
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0))
    })
    expect(view.dispatched).toEqual([])
    await view.user.keyboard("{Alt>}{ArrowRight}{/Alt}")
    await waitFor(() => expect(view.dispatched).toHaveLength(1))
    expect(view.dispatched).toEqual([
      actionMessage("moveCard", { title: "Beta", card: "b", from: "todo", to: "doing", index: 1 }),
    ])

    within(card("Gamma")).getByRole("button", { name: "Přesunout Gamma" }).focus()
    await view.user.keyboard("{Alt>}{ArrowLeft}{/Alt}")
    await waitFor(() => expect(view.dispatched).toHaveLength(2))
    // Beta's move has settled (the answer did not confirm it), so To do has two cards again.
    expect(view.dispatched[1]).toEqual(
      actionMessage("moveCard", { title: "Gamma", card: "c", from: "doing", to: "todo", index: 2 })
    )
  })

  it("Alt+ArrowUp/ArrowDown reorder within the column and keep the focus", async () => {
    const server = heldServer()
    const view = await renderComponent(bound(), { handler: server.handler })
    const open = card("Alpha").querySelector<HTMLElement>('[data-slot="kanban-open"]')
    open?.focus()
    await view.user.keyboard("{Alt>}{ArrowUp}{/Alt}")
    await view.user.keyboard("{Alt>}{Shift>}{ArrowDown}{/Shift}{/Alt}")
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0))
    })
    expect(view.dispatched).toEqual([])
    await view.user.keyboard("{Alt>}{ArrowDown}{/Alt}")
    await waitFor(() => expect(view.dispatched).toHaveLength(1))
    expect(view.dispatched).toEqual([
      actionMessage("moveCard", { title: "Alpha", card: "a", from: "todo", to: "todo", index: 1 }),
    ])
    expect(titlesIn("To do")).toEqual(["Beta", "Alpha"])
    expect(card("Alpha").querySelector('[data-slot="kanban-open"]')).toHaveFocus()
    await server.release([dataModel("/board/cards", [CARDS[1], CARDS[0], CARDS[2]])])
    await waitFor(() => expect(card("Alpha")).not.toHaveAttribute("data-pending"))
    expect(card("Alpha").querySelector('[data-slot="kanban-open"]')).toHaveFocus()

    // Alpha is now last: Alt+ArrowDown does nothing, Alt+ArrowUp moves it back to 0.
    await view.user.keyboard("{Alt>}{ArrowDown}{/Alt}")
    await view.user.keyboard("{Alt>}{ArrowUp}{/Alt}")
    await waitFor(() => expect(view.dispatched).toHaveLength(2))
    expect(view.dispatched[1]).toEqual(
      actionMessage("moveCard", { title: "Alpha", card: "a", from: "todo", to: "todo", index: 0 })
    )
  })
})

describe("Kanban open", () => {
  it("a click on the card body dispatches openAction with {card} in the card scope", async () => {
    const view = await renderComponent(bound())
    await view.user.click(screen.getByRole("button", { name: /^Alpha/ }))
    await waitFor(() => expect(view.dispatched).toHaveLength(1))
    expect(view.dispatched).toEqual([actionMessage("openCard", { owner: "Jana", card: "a" })])
  })

  it("without openAction the body is not a button", async () => {
    await renderComponent(board({ columns: COLUMNS, cards: CARDS, moveAction: MOVE }))
    expect(within(card("Alpha")).getAllByRole("button")).toHaveLength(1)
    expect(card("Alpha").querySelector('[data-slot="kanban-open"]')).toBeNull()
    expect(card("Alpha").querySelector('[data-slot="kanban-body"]')).not.toBeNull()
  })
})

describe("Kanban without moveAction", () => {
  it("has no move UI, no drag, and no keyboard move", async () => {
    const view = await renderComponent(
      board({ columns: COLUMNS, cards: { "@path": "/cards" }, openAction: OPEN }, { cards: CARDS })
    )
    expect(screen.queryByRole("button", { name: /Přesunout/ })).toBeNull()
    expect(card("Alpha")).toHaveAttribute("draggable", "false")
    within(card("Alpha")).getByRole("button").focus()
    await view.user.keyboard("{Alt>}{ArrowRight}{/Alt}")
    drag("Alpha", "Done")
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0))
    })
    expect(view.dispatched).toEqual([])
    expect(titlesIn("Done")).toEqual([])
  })
})

describe("Kanban accessibility", () => {
  it("renders columns as named groups, not landmarks", async () => {
    await renderComponent(full)
    expect(screen.queryAllByRole("region")).toEqual([])
    expect(screen.queryAllByRole("banner")).toEqual([])
    expect(region("Done")).toHaveAttribute("data-column")
  })

  it("has no axe violations with the open menu", async () => {
    const view = await renderComponent(full)
    await view.user.click(screen.getByRole("button", { name: "Přesunout Write the spec" }))
    expect(screen.getByRole("menu")).toBeInTheDocument()
    expect(await axe(view.container)).toHaveNoViolations()
  })
})

describe("Kanban locale", () => {
  it("uses the cs texts", async () => {
    await renderComponent(bound(), { locale: "cs" })
    expect(screen.getByRole("group", { name: "Kanbanová tabule" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Přesunout Alpha" })).toBeInTheDocument()
    expect(within(region("To do")).getByText("2 karty")).toBeInTheDocument()
    expect(within(region("Done")).getByText("Žádné karty")).toBeInTheDocument()
  })

  it("uses the en texts of the reorder items", async () => {
    const view = await renderComponent(bound(), { locale: "en" })
    await view.user.click(screen.getByRole("button", { name: "Move Beta" }))
    expect(screen.getByRole("menuitem", { name: "Move up" })).toBeInTheDocument()
    await view.user.keyboard("{Escape}")
    await view.user.click(screen.getByRole("button", { name: "Move Alpha" }))
    expect(screen.getByRole("menuitem", { name: "Move down" })).toBeInTheDocument()
  })

  it("uses the en texts", async () => {
    const view = await renderComponent(bound(), { locale: "en" })
    expect(screen.getByRole("group", { name: "Kanban board" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Move Alpha" })).toBeInTheDocument()
    expect(within(region("To do")).getByText("2 cards")).toBeInTheDocument()
    expect(within(region("Doing")).getByText("1 card")).toBeInTheDocument()
    expect(within(region("Done")).getByText("No cards")).toBeInTheDocument()
    await view.user.click(screen.getByRole("button", { name: "Move Alpha" }))
    expect(screen.getByRole("menu", { name: "Move Alpha to" })).toBeInTheDocument()
  })
})

describe("Kanban server totals and Load more", () => {
  const MORE = { event: { name: "moreCards", context: { after: { "@path": "after" } } } }
  const PAGED_COLUMNS = [
    { id: "todo", label: "To do", total: "1000+", more: true, after: "cursor-1" },
    { id: "doing", label: "Doing", total: 1, more: false, after: null },
  ]
  const PAGES = {
    "0-0": [
      { id: "a", column: "todo", title: "Alpha", owner: "Jana" },
      { id: "b", column: "todo", title: "Beta" },
    ],
    "1-0": [{ id: "c", column: "doing", title: "Gamma" }],
    "0-1": [{ id: "d", column: "todo", title: "Delta", owner: "Petr" }],
  }
  const paged = (extra: Record<string, unknown> = {}, withMore = true) =>
    board(
      {
        columns: { "@path": "/board/columns" },
        cards: { "@path": "/board/cards" },
        moveAction: MOVE,
        openAction: OPEN,
        ...(withMore ? { moreAction: MORE } : {}),
        ...extra,
      },
      { board: { columns: PAGED_COLUMNS, cards: PAGES } }
    )

  it("shows the server total in the pill and the pages in key order", async () => {
    await renderComponent(paged())
    expect(titlesIn("To do")).toEqual(["Alpha", "Beta", "Delta"])
    const pill = region("To do").querySelector('[data-slot="kanban-count"]')
    expect(pill?.textContent).toBe("1000+")
    expect(region("To do").querySelector('[data-slot="kanban-count-label"]')?.textContent).toBe(
      "1000+"
    )
    expect(region("Doing").querySelector('[data-slot="kanban-count"]')?.textContent).toBe("1")
  })

  it("draws Load more only for a column with more, and dispatches {column} in its scope", async () => {
    const server = heldServer()
    const view = await renderComponent(paged(), { handler: server.handler, locale: "en" })
    expect(region("Doing").querySelector('[data-slot="kanban-more"]')).toBeNull()
    const button = within(region("To do")).getByRole("button", { name: "Load more" })
    await view.user.click(button)
    await waitFor(() => expect(view.dispatched).toHaveLength(1))
    expect(view.dispatched).toEqual([
      actionMessage("moreCards", { after: "cursor-1", column: "todo" }),
    ])
    // In flight: disabled, a second click fires nothing.
    expect(button).toBeDisabled()
    await server.release([
      dataModel("/board/cards/0-2", [{ id: "e", column: "todo", title: "Eps" }]),
    ])
    await waitFor(() => expect(button).not.toBeDisabled())
    expect(titlesIn("To do")).toEqual(["Alpha", "Beta", "Delta", "Eps"])
  })

  it("a card of a later page moves in its own scope", async () => {
    const view = await renderComponent(paged())
    drag("Delta", "Doing")
    await waitFor(() => expect(view.dispatched).toHaveLength(1))
    expect(view.dispatched).toEqual([
      actionMessage("moveCard", { title: "Delta", card: "d", from: "todo", to: "doing", index: 1 }),
    ])
    // The empty answer snaps the card back to its page in "To do". Wait for that re-render, then
    // look the button up again, so the click hits the mounted button and not the pending card's.
    await waitFor(() => {
      expect(card("Delta")).not.toHaveAttribute("data-pending")
      expect(titlesIn("To do")).toEqual(["Alpha", "Beta", "Delta"])
    })
    await view.user.click(screen.getByRole("button", { name: /^Delta/ }))
    await waitFor(() => expect(view.dispatched).toHaveLength(2))
    expect(view.dispatched[1]).toEqual(actionMessage("openCard", { owner: "Petr", card: "d" }))
  })

  it("draws no Load more without moreAction", async () => {
    await renderComponent(paged({}, false))
    expect(document.querySelector('[data-slot="kanban-more"]')).toBeNull()
  })

  it("uses the moreText label and the cs default", async () => {
    const view = await renderComponent(paged({ moreText: "Ukázat víc" }))
    expect(within(region("To do")).getByRole("button", { name: "Ukázat víc" })).toBeInTheDocument()
    view.unmount()
    await renderComponent(paged(), { locale: "cs" })
    expect(
      within(region("To do")).getByRole("button", { name: "Načíst další" })
    ).toBeInTheDocument()
  })
})
