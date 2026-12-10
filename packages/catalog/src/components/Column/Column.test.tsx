/// <reference types="node" />
import { readFileSync } from "node:fs"
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react"
import { expectNoRenderErrors } from "@tswebui/renderer/react/testing"
import {
  ALIGN_VALUES,
  GAP_VALUES,
  JUSTIFY_VALUES,
  schema,
} from "@tswebui/schemas/components/Column/schema"
import { compileComponentSchema } from "@tswebui/schemas/schema/testing"
import { afterEach, describe, expect, it, vi } from "vitest"
import { axe } from "vitest-axe"
import { examplePath } from "../../testing/examplePath"
import { renderComponent } from "../../testing/renderComponent"
import { dragStore } from "../Kanban/dndModel"
import { describeFlexContainer } from "../Row/flexSuite"
import ColumnDefinition from "./index"

describeFlexContainer({
  name: "Column",
  axis: "column",
  definition: ColumnDefinition,
  schema,
  enums: { justify: JUSTIFY_VALUES, align: ALIGN_VALUES, gap: GAP_VALUES },
  fullLabel: "Contacts",
  fullTexts: ["AliceBob", "Carol"],
  minimalTexts: ["Top", "Bottom"],
})

// Drag and drop (catalog.md C11 `dnd`, G4). architecture.md §10.2: (1) the full example has two
// Columns of one group and the schema test below; (2) bound `emptyText`; (3) no 2W prop; (4) exact
// moveAction payloads of a drop ({item, from, fromIndex, to, index}) and of Alt+Arrow
// ({item, from, fromIndex, dir}), one action per gesture with nested groups; (5) not Checkable;
// (6) the focusable grip and its keys; (7) vitest-axe; (8) cs and en grip label and announcement.

const DND_SURFACE = "column-dnd"
const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"

const full = JSON.parse(readFileSync(examplePath("Column", "full"), "utf8")) as unknown[]

function surface(list: readonly Record<string, unknown>[], data?: unknown): unknown[] {
  const messages: unknown[] = [
    { version: "1.0", createSurface: { surfaceId: DND_SURFACE, catalogId: CATALOG_ID } },
    { version: "1.0", updateComponents: { surfaceId: DND_SURFACE, components: list } },
  ]
  if (data !== undefined) {
    messages.push({
      version: "1.0",
      updateDataModel: { surfaceId: DND_SURFACE, path: "/", value: data },
    })
  }
  return messages
}

const text = (id: string, value: unknown = id) => ({ id, component: "Text", text: value })

const list = (
  id: string,
  children: unknown,
  group: string,
  extra: Record<string, unknown> = {}
) => ({
  id,
  component: "Column",
  children,
  "@accessibility": { label: id },
  dnd: { group, moveAction: { event: { name: `move${id}` } }, ...extra },
})

const actionMessage = (name: string, source: string, context: Record<string, unknown>) => ({
  version: "1.0",
  action: {
    name,
    surfaceId: DND_SURFACE,
    sourceComponentId: source,
    timestamp: expect.any(String),
    context,
  },
})

const dataTransfer = () => ({
  setData: vi.fn(),
  getData: vi.fn(() => ""),
  effectAllowed: "",
  dropEffect: "",
})

/** A drag event at pointer `clientY` (jsdom has no DragEvent, so a MouseEvent carries it). */
function dragAt(
  type: "dragenter" | "dragover" | "drop",
  target: Element,
  clientY: number,
  dt: ReturnType<typeof dataTransfer>
): boolean {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientY })
  Object.defineProperty(event, "dataTransfer", { value: dt })
  return fireEvent(target, event)
}

const columnEl = (id: string): HTMLElement => {
  const el = document.querySelector<HTMLElement>(`[data-dnd-column="${id}"]`)
  if (el === null) throw new Error(`no dnd Column ${id}`)
  return el
}
const itemEl = (id: string): HTMLElement => {
  const el = document.querySelector<HTMLElement>(
    `[data-slot="column-dnd-item"][data-dnd-item="${id}"]`
  )
  if (el === null) throw new Error(`no item ${id}`)
  return el
}
const grip = (id: string): HTMLElement => {
  const el = itemEl(id).querySelector<HTMLElement>(':scope > [data-slot="column-dnd-handle"]')
  if (el === null) throw new Error(`no grip ${id}`)
  return el
}
const itemIds = (column: string): string[] =>
  [...columnEl(column).querySelectorAll<HTMLElement>(':scope > [data-slot="column-dnd-item"]')].map(
    (el) => el.dataset.dndItem ?? ""
  )

/** Gives item `id` the vertical box `top`..`bottom` (jsdom lays nothing out). */
function boxOf(id: string, top: number, bottom: number): void {
  const rect = { top, bottom, left: 0, right: 200, x: 0, y: top, width: 200, height: bottom - top }
  vi.spyOn(itemEl(id), "getBoundingClientRect").mockReturnValue({ ...rect, toJSON: () => rect })
}

/** dragstart on the grip of `item`, then dragenter, dragover and drop on `target` at `y`. */
function dragDrop(item: string, target: Element, y: number): void {
  const dt = dataTransfer()
  fireEvent.dragStart(grip(item), { dataTransfer: dt })
  dragAt("dragenter", target, y, dt)
  dragAt("dragover", target, y, dt)
  dragAt("drop", target, y, dt)
}

const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0))
  })

const twoLists = (b: unknown = ["b1", "b2"], extra: Record<string, unknown> = {}) =>
  surface([
    { id: "root", component: "Column", children: ["A", "B"] },
    list("A", ["a1", "a2"], "g"),
    list("B", b, "g", extra),
    text("a1"),
    text("a2"),
    text("b1"),
    text("b2"),
  ])

afterEach(() => {
  dragStore.end()
  vi.restoreAllMocks()
})

describe("Column dnd schema and example", () => {
  it("validates the dnd prop", () => {
    const validate = compileComponentSchema(schema)
    const ok = { id: "c", component: "Column", children: ["a"] }
    const move = { event: { name: "move" } }
    expect(validate({ ...ok, dnd: { group: "g" } })).toBe(true)
    expect(validate({ ...ok, dnd: { group: "g", moveAction: move, emptyText: "None" } })).toBe(true)
    expect(validate({ ...ok, dnd: { group: "g", emptyText: { "@path": "/e" } } })).toBe(true)
    expect(validate({ ...ok, dnd: {} })).toBe(false)
    expect(validate({ ...ok, dnd: { group: "" } })).toBe(false)
    expect(validate({ ...ok, dnd: { group: "g", bogus: 1 } })).toBe(false)
  })

  it("the full example has two Columns of one group with a grip per child, axe-clean", async () => {
    const view = await renderComponent(full)
    expect(itemIds("team")).toEqual(["alice", "bob"])
    expect(itemIds("guests")).toEqual(["carol"])
    expect(columnEl("team")).toHaveAttribute("data-dnd-group", "contacts")
    expect(columnEl("guests")).toHaveAttribute("data-dnd-group", "contacts")
    expect(screen.getAllByRole("button", { name: "Přesunout" })).toHaveLength(3)
    expect(itemEl("alice").style.flexGrow).toBe("1")
    expectNoRenderErrors(view)
    expect(await axe(view.container)).toHaveNoViolations()
  })
})

describe("Column dnd drop", () => {
  it("dropping into another Column of the group fires the target's moveAction once", async () => {
    const view = await renderComponent(twoLists())
    boxOf("b1", 0, 20)
    boxOf("b2", 20, 40)
    dragDrop("a1", columnEl("B"), 25)
    await waitFor(() => expect(view.dispatched).toHaveLength(1))
    await settle()
    expect(view.dispatched).toEqual([
      actionMessage("moveB", "B", { item: "a1", from: "A", fromIndex: 0, to: "B", index: 1 }),
    ])
    // Nothing moved locally: the server's answer redraws.
    expect(itemIds("A")).toEqual(["a1", "a2"])
    expect(itemIds("B")).toEqual(["b1", "b2"])
    expectNoRenderErrors(view)
  })

  it("an empty Column shows emptyText and accepts the drop at index 0", async () => {
    const view = await renderComponent(twoLists([], { emptyText: "Empty" }))
    const empty = within(columnEl("B")).getByText("Empty")
    expect(empty).toHaveAttribute("data-slot", "column-dnd-empty")
    expect(within(columnEl("A")).queryByText("Empty")).toBeNull()
    dragDrop("a2", empty, 5)
    await waitFor(() => expect(view.dispatched).toHaveLength(1))
    expect(view.dispatched).toEqual([
      actionMessage("moveB", "B", { item: "a2", from: "A", fromIndex: 1, to: "B", index: 0 }),
    ])
  })

  it("a bound emptyText is resolved", async () => {
    await renderComponent(
      surface([list("root", [], "g", { emptyText: { "@path": "/empty" } })], { empty: "Nobody" })
    )
    expect(screen.getByText("Nobody")).toBeInTheDocument()
  })

  it("a Column of another group rejects the drag", async () => {
    const view = await renderComponent(
      surface([
        { id: "root", component: "Column", children: ["A", "H"] },
        list("A", ["a1"], "g"),
        list("H", ["h1"], "h"),
        text("a1"),
        text("h1"),
      ])
    )
    const dt = dataTransfer()
    fireEvent.dragStart(grip("a1"), { dataTransfer: dt })
    expect(dragAt("dragover", columnEl("H"), 5, dt)).toBe(true)
    dragAt("drop", columnEl("H"), 5, dt)
    await settle()
    expect(view.dispatched).toEqual([])
  })

  it("shows the insertion line while dragging over and clears it after the drop", async () => {
    await renderComponent(twoLists())
    boxOf("b1", 0, 20)
    boxOf("b2", 20, 40)
    const dt = dataTransfer()
    fireEvent.dragStart(grip("a1"), { dataTransfer: dt })
    expect(itemEl("a1")).toHaveClass("opacity-50")
    expect(dragAt("dragover", columnEl("B"), 5, dt)).toBe(false)
    const line = (): HTMLElement[] => [
      ...document.querySelectorAll<HTMLElement>('[data-slot="column-dnd-indicator"]'),
    ]
    expect(line()).toHaveLength(1)
    expect(itemEl("b1").contains(line()[0] ?? null)).toBe(true)
    expect(line()[0]).toHaveAttribute("data-edge", "top")
    dragAt("dragover", columnEl("B"), 50, dt)
    expect(itemEl("b2").contains(line()[0] ?? null)).toBe(true)
    expect(line()[0]).toHaveAttribute("data-edge", "bottom")
    dragAt("drop", columnEl("B"), 50, dt)
    await settle()
    expect(line()).toHaveLength(0)
    expect(itemEl("a1")).not.toHaveClass("opacity-50")
  })

  it("announces the drop and labels the grip in cs and en", async () => {
    const cs = await renderComponent(twoLists())
    // jsdom lays nothing out, so the drop lands after the last item.
    dragDrop("a1", columnEl("B"), 0)
    await waitFor(() => expect(cs.dispatched).toHaveLength(1))
    expect(within(columnEl("B")).getByRole("status")).toHaveTextContent("Přesun na pozici 3")
    expect(grip("a1")).toHaveAccessibleName("Přesunout")
    expect(grip("a1")).toHaveAttribute("title", "Přetáhněte, nebo Alt+šipka nahoru / dolů")
    cs.unmount()

    const en = await renderComponent(twoLists(), { locale: "en" })
    boxOf("b1", 0, 20)
    boxOf("b2", 20, 40)
    dragDrop("a1", columnEl("B"), 25)
    await waitFor(() => expect(en.dispatched).toHaveLength(1))
    expect(within(columnEl("B")).getByRole("status")).toHaveTextContent("Moving to position 2")
    expect(grip("a1")).toHaveAccessibleName("Move")
    expect(grip("a1")).toHaveAttribute("title", "Drag, or Alt+Arrow Up / Down")
  })

  it("without moveAction the gestures dispatch nothing", async () => {
    const view = await renderComponent(
      surface([
        { id: "root", component: "Column", children: ["a", "b"], dnd: { group: "g" } },
        text("a"),
        text("b"),
      ])
    )
    dragDrop("a", columnEl("root"), 100)
    grip("b").focus()
    await view.user.keyboard("{Alt>}{ArrowUp}{/Alt}")
    await settle()
    expect(view.dispatched).toEqual([])
    expectNoRenderErrors(view)
  })
})

describe("Column dnd keyboard", () => {
  it("Alt+ArrowDown / Alt+ArrowUp on a grip fire the source's moveAction with dir", async () => {
    const view = await renderComponent(twoLists())
    grip("a2").focus()
    await view.user.keyboard("{ArrowDown}")
    await view.user.keyboard("{Alt>}{Shift>}{ArrowDown}{/Shift}{/Alt}")
    await settle()
    expect(view.dispatched).toEqual([])
    await view.user.keyboard("{Alt>}{ArrowDown}{/Alt}")
    await waitFor(() => expect(view.dispatched).toHaveLength(1))
    expect(within(columnEl("A")).getByRole("status")).toHaveTextContent("Přesun dolů")
    await view.user.keyboard("{Alt>}{ArrowUp}{/Alt}")
    await waitFor(() => expect(view.dispatched).toHaveLength(2))
    expect(view.dispatched).toEqual([
      actionMessage("moveA", "A", { item: "a2", from: "A", fromIndex: 1, dir: 1 }),
      actionMessage("moveA", "A", { item: "a2", from: "A", fromIndex: 1, dir: -1 }),
    ])
    expect(within(columnEl("A")).getByRole("status")).toHaveTextContent("Přesun nahoru")
    expect(grip("a2")).toHaveFocus()
  })
})

describe("Column dnd nested groups", () => {
  const nested = () =>
    surface([
      { id: "root", component: "Column", children: ["O", "J"] },
      list("O", ["I", "x"], "outer"),
      list("I", ["i1", "i2"], "inner"),
      list("J", ["j1"], "inner"),
      text("i1"),
      text("i2"),
      text("x"),
      text("j1"),
    ])

  it("a drag of the inner group dropped inside the inner Column fires only its action", async () => {
    const view = await renderComponent(nested())
    dragDrop("j1", screen.getByText("i2"), 100)
    await waitFor(() => expect(view.dispatched).toHaveLength(1))
    await settle()
    expect(view.dispatched).toEqual([
      actionMessage("moveI", "I", { item: "j1", from: "J", fromIndex: 0, to: "I", index: 2 }),
    ])
  })

  it("a drag of the outer group dropped inside the inner Column fires only the outer action", async () => {
    const view = await renderComponent(nested())
    dragDrop("x", screen.getByText("i1"), 100)
    await waitFor(() => expect(view.dispatched).toHaveLength(1))
    await settle()
    expect(view.dispatched).toEqual([
      actionMessage("moveO", "O", { item: "x", from: "O", fromIndex: 1, to: "O", index: 2 }),
    ])
  })

  it("Alt+ArrowDown on an inner grip fires only the inner action", async () => {
    const view = await renderComponent(nested())
    grip("i1").focus()
    await view.user.keyboard("{Alt>}{ArrowDown}{/Alt}")
    await waitFor(() => expect(view.dispatched).toHaveLength(1))
    await settle()
    expect(view.dispatched).toEqual([
      actionMessage("moveI", "I", { item: "i1", from: "I", fromIndex: 0, dir: 1 }),
    ])
  })
})

describe("Column dnd template children", () => {
  it("template children get no grip; an id-listed sibling gets one per child", async () => {
    const view = await renderComponent(
      surface(
        [
          { id: "root", component: "Column", children: ["T", "A"] },
          list("T", { componentId: "row", path: "/rows" }, "g"),
          list("A", ["a1", "a2"], "g"),
          { id: "row", component: "Text", text: { "@path": "name" } },
          text("a1"),
          text("a2"),
        ],
        { rows: [{ name: "R1" }, { name: "R2" }, { name: "R3" }] }
      )
    )
    const templ = columnEl("T")
    expect(within(templ).getByText("R3")).toBeInTheDocument()
    expect(templ.querySelectorAll('[data-slot="column-dnd-item"]')).toHaveLength(3)
    expect(templ.querySelector('[data-slot="column-dnd-handle"]')).toBeNull()
    expect(columnEl("A").querySelectorAll('[data-slot="column-dnd-handle"]')).toHaveLength(2)
    // The template Column still accepts drops (after the last item: jsdom lays nothing out).
    dragDrop("a1", templ, 100)
    await waitFor(() => expect(view.dispatched).toHaveLength(1))
    expect(view.dispatched).toEqual([
      actionMessage("moveT", "T", { item: "a1", from: "A", fromIndex: 0, to: "T", index: 3 }),
    ])
    expectNoRenderErrors(view)
  })
})

describe("Column dnd weight", () => {
  it("keeps the content height of a weighted item in a Column of automatic height", async () => {
    await renderComponent(
      surface([
        list("root", ["a", "b"], "g"),
        { id: "a", component: "Text", text: "A", weight: 2 },
        text("b"),
      ])
    )
    // A basis of 0 would collapse the item; a percentage is the content height there.
    expect(itemEl("a").style.flexBasis).toBe("0%")
    expect(itemEl("a").style.flexGrow).toBe("2")
    expect(itemEl("b").style.flexBasis).toBe("")
  })
})
