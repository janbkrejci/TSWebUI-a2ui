/**
 * Generic drag and drop model, ported from the Omnibus client's drag and drop tests (the model blocks; the
 * Omnibus Column and Tabs markup blocks exercise widgets outside this component). Omnibus
 * `{name}` actions are rewritten to A2UI actions (D1).
 */

import { describe, expect, it } from "vitest"
import {
  acceptsGroups,
  claimGesture,
  createDragStore,
  type DragState,
  dropContext,
  groupMatches,
  insertionIndex,
  keyMoveContext,
  normalizeDnd,
  normalizeGroups,
  owningColumn,
  tabDropContext,
} from "./dndModel"

const field: DragState = { item: "f1", from: "fields", fromIndex: 2, group: "demo-field" }
const section: DragState = { item: "s1", from: "sections", fromIndex: 0, group: "demo-section" }

describe("insertionIndex", () => {
  const boxes = [
    { top: 0, bottom: 20 },
    { top: 30, bottom: 50 },
    { top: 60, bottom: 80 },
  ]
  it("before the first child", () => {
    expect(insertionIndex(boxes, -5)).toBe(0)
    expect(insertionIndex(boxes, 9)).toBe(0)
  })
  it("between children", () => {
    expect(insertionIndex(boxes, 15)).toBe(1)
    expect(insertionIndex(boxes, 39)).toBe(1)
    expect(insertionIndex(boxes, 45)).toBe(2)
  })
  it("after the last child", () => {
    expect(insertionIndex(boxes, 75)).toBe(3)
    expect(insertionIndex(boxes, 500)).toBe(3)
  })
  it("into an empty column", () => {
    expect(insertionIndex([], 10)).toBe(0)
  })
  it("skips a zero-height (hidden) child but keeps its position", () => {
    const withHidden = [
      { top: 0, bottom: 20 },
      { top: 20, bottom: 20 },
      { top: 30, bottom: 50 },
    ]
    expect(insertionIndex(withHidden, 25)).toBe(2)
    expect(insertionIndex(withHidden, 60)).toBe(3)
  })
})

describe("normalize", () => {
  it("normalizeDnd needs a non-empty group", () => {
    expect(normalizeDnd(undefined)).toBeNull()
    expect(normalizeDnd({})).toBeNull()
    expect(normalizeDnd({ group: "" })).toBeNull()
    expect(normalizeDnd([])).toBeNull()
    expect(normalizeDnd({ group: "g" })).toEqual({ group: "g" })
    expect(
      normalizeDnd({ group: "g", moveAction: { event: { name: "m" } }, emptyText: "e" })
    ).toEqual({
      group: "g",
      moveAction: { event: { name: "m" } },
      emptyText: "e",
    })
    expect(normalizeDnd({ group: "g", moveAction: {} })).toEqual({ group: "g" })
    expect(normalizeDnd({ group: "g", moveAction: { event: { name: "" } } })).toEqual({
      group: "g",
    })
    // The Omnibus shape is not an A2UI action.
    expect(normalizeDnd({ group: "g", moveAction: { name: "m" } })).toEqual({ group: "g" })
  })
  it("normalizeDnd keeps a functionCall action", () => {
    const moveAction = { functionCall: { "@call": "openUrl", args: { url: "https://a2ui.org" } } }
    expect(normalizeDnd({ group: "g", moveAction })).toEqual({ group: "g", moveAction })
  })
  it("normalizeGroups keeps non-empty strings", () => {
    expect(normalizeGroups(undefined)).toEqual([])
    expect(normalizeGroups("a")).toEqual([])
    expect(normalizeGroups(["a", "", 3, "b"])).toEqual(["a", "b"])
  })
})

describe("group match", () => {
  it("matches the same group, refuses another and no drag", () => {
    expect(groupMatches(field, "demo-field")).toBe(true)
    expect(groupMatches(field, "demo-section")).toBe(false)
    expect(groupMatches(null, "demo-field")).toBe(false)
    expect(acceptsGroups(field, ["demo-section", "demo-field"])).toBe(true)
    expect(acceptsGroups(field, ["demo-section"])).toBe(false)
    expect(acceptsGroups(null, ["demo-field"])).toBe(false)
    expect(acceptsGroups(field, [])).toBe(false)
  })
})

describe("nesting", () => {
  // A field column (inner) inside a section column (outer), innermost first.
  const chain = ["demo-field", "demo-section"]
  const claims = (drag: DragState | null, groups = chain) => {
    const ev = {}
    return groups.map((g) => claimGesture(ev, g, drag))
  }

  it("a field drag is owned by the inner column, once", () => {
    expect(owningColumn(chain, field)).toBe(0)
    expect(claims(field)).toEqual([true, false])
  })
  it("a section drag passes the inner column to the outer one", () => {
    expect(owningColumn(chain, section)).toBe(1)
    expect(claims(section)).toEqual([false, true])
  })
  it("a group that matches neither is refused", () => {
    const other = { ...field, group: "other" }
    expect(owningColumn(chain, other)).toBe(-1)
    expect(claims(other)).toEqual([false, false])
    expect(owningColumn(chain, null)).toBe(-1)
    expect(claims(null)).toEqual([false, false])
  })
  it("same-group nesting: only the innermost claims", () => {
    expect(claims(field, ["demo-field", "demo-field"])).toEqual([true, false])
  })
  it("a fresh event claims again", () => {
    const ev = {}
    expect(claimGesture(ev, "demo-field", field)).toBe(true)
    expect(claimGesture(ev, "demo-field", field)).toBe(false)
    expect(claimGesture({}, "demo-field", field)).toBe(true)
  })
})

describe("payloads", () => {
  it("dropContext", () => {
    expect(dropContext(field, "other", 1)).toEqual({
      item: "f1",
      from: "fields",
      fromIndex: 2,
      to: "other",
      index: 1,
    })
    expect(Object.keys(dropContext(field, "o", 0)).sort()).toEqual([
      "from",
      "fromIndex",
      "index",
      "item",
      "to",
    ])
  })
  it("tabDropContext", () => {
    expect(tabDropContext(section, 1)).toEqual({
      item: "s1",
      from: "sections",
      fromIndex: 0,
      tab: 1,
    })
  })
  it("keyMoveContext", () => {
    const src = { item: "f1", from: "fields", fromIndex: 2 }
    expect(keyMoveContext({ key: "ArrowUp", altKey: true }, src)).toEqual({ ...src, dir: -1 })
    expect(keyMoveContext({ key: "ArrowDown", altKey: true }, src)).toEqual({ ...src, dir: 1 })
    expect(keyMoveContext({ key: "ArrowDown", altKey: false }, src)).toBeNull()
    expect(keyMoveContext({ key: "ArrowDown", altKey: true, ctrlKey: true }, src)).toBeNull()
    expect(keyMoveContext({ key: "ArrowDown", altKey: true, metaKey: true }, src)).toBeNull()
    expect(keyMoveContext({ key: "ArrowDown", altKey: true, shiftKey: true }, src)).toBeNull()
    expect(keyMoveContext({ key: "ArrowLeft", altKey: true }, src)).toBeNull()
  })
})

describe("drag store", () => {
  it("begin, current, end and subscribers", () => {
    const store = createDragStore()
    let calls = 0
    const off = store.subscribe(() => calls++)
    expect(store.current()).toBeNull()
    store.begin(field)
    expect(store.current()).toEqual(field)
    store.end()
    expect(store.current()).toBeNull()
    const seen = calls
    expect(seen).toBeGreaterThan(0)
    store.end() // idempotent
    expect(store.current()).toBeNull()
    off()
    store.begin(field)
    store.end()
    expect(calls).toBe(seen + 1)
  })
})
