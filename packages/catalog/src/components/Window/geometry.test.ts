import { describe, expect, it } from "vitest"
import {
  BORDER_HEIGHT,
  CASCADE_OFFSET,
  cascadeOrigin,
  centerRect,
  clampDrag,
  clampResize,
  fitHeight,
  HEADER_HEIGHT,
  keepVisible,
  measureContent,
} from "./geometry"

const parent = { width: 1000, height: 800 }
const min = { minWidth: 200, minHeight: 100 }

describe("clampDrag", () => {
  it("keeps a point inside the parent unchanged", () => {
    expect(clampDrag({ x: 100, y: 50 }, 400, parent)).toEqual({ x: 100, y: 50 })
  })

  it("clamps to [0, parent − width] and [0, parent − header]", () => {
    expect(clampDrag({ x: -20, y: -5 }, 400, parent)).toEqual({ x: 0, y: 0 })
    expect(clampDrag({ x: 900, y: 790 }, 400, parent)).toEqual({ x: 600, y: 800 - HEADER_HEIGHT })
  })

  it("leaves an unmeasured parent axis alone and puts a too-wide window at 0", () => {
    expect(clampDrag({ x: -20, y: 5000 }, 400, { width: 0, height: 0 })).toEqual({
      x: -20,
      y: 5000,
    })
    expect(clampDrag({ x: 50, y: 0 }, 1200, parent)).toEqual({ x: 0, y: 0 })
  })
})

describe("clampResize", () => {
  it("trims edges that grow past the parent", () => {
    expect(clampResize({ x: 300, y: 100, width: 900, height: 900 }, parent, min)).toEqual({
      x: 300,
      y: 100,
      width: 700,
      height: 700,
    })
  })

  it("applies the min size and moves negative edges to 0", () => {
    expect(clampResize({ x: -10, y: -4, width: 50, height: 20 }, parent, min)).toEqual({
      x: 0,
      y: 0,
      width: 200,
      height: 100,
    })
  })

  it("lets the min size win over the parent limit", () => {
    expect(clampResize({ x: 900, y: 750, width: 300, height: 300 }, parent, min)).toEqual({
      x: 900,
      y: 750,
      width: 200,
      height: 100,
    })
  })

  it("only applies the min size on an unmeasured parent", () => {
    expect(
      clampResize({ x: 10, y: 10, width: 3000, height: 50 }, { width: 0, height: 0 }, min)
    ).toEqual({ x: 10, y: 10, width: 3000, height: 100 })
  })
})

describe("keepVisible", () => {
  it("moves and shrinks a window when the parent shrinks, never below the min size", () => {
    expect(
      keepVisible({ x: 700, y: 500, width: 400, height: 300 }, { width: 800, height: 400 }, min)
    ).toEqual({ x: 400, y: 360, width: 400, height: 300 })
    expect(
      keepVisible({ x: 50, y: 50, width: 400, height: 300 }, { width: 150, height: 80 }, min)
    ).toEqual({ x: 0, y: 40, width: 200, height: 100 })
  })

  it("leaves unmeasured axes unchanged", () => {
    const rect = { x: 5000, y: 5000, width: 400, height: 300 }
    expect(keepVisible(rect, { width: 0, height: 0 }, min)).toEqual(rect)
  })
})

describe("centerRect", () => {
  it("centers on the parent", () => {
    expect(centerRect({ x: 0, y: 0, width: 400, height: 300 }, parent)).toEqual({
      x: 300,
      y: 250,
      width: 400,
      height: 300,
    })
  })

  it("puts a rect larger than the parent at 0", () => {
    expect(centerRect({ x: 40, y: 40, width: 1200, height: 900 }, parent)).toMatchObject({
      x: 0,
      y: 0,
    })
  })
})

describe("fitHeight", () => {
  it("adds paddings, scrollbar, header and border", () => {
    expect(
      fitHeight({ contentHeight: 200, paddingY: 24, scrollbar: 0, minHeight: 100, maxHeight: 0 })
    ).toBe(200 + 24 + HEADER_HEIGHT + BORDER_HEIGHT)
    expect(
      fitHeight({ contentHeight: 200, paddingY: 24, scrollbar: 15, minHeight: 100, maxHeight: 0 })
    ).toBe(281)
  })

  it("respects the min and max height", () => {
    expect(
      fitHeight({ contentHeight: 10, paddingY: 0, scrollbar: 0, minHeight: 100, maxHeight: 0 })
    ).toBe(100)
    expect(
      fitHeight({ contentHeight: 900, paddingY: 0, scrollbar: 0, minHeight: 100, maxHeight: 500 })
    ).toBe(500)
  })
})

describe("measureContent", () => {
  it("reads the inner height, the vertical paddings and the horizontal scrollbar", () => {
    const content = document.createElement("div")
    const inner = document.createElement("div")
    content.style.paddingTop = "12px"
    content.style.paddingBottom = "10px"
    Object.defineProperty(inner, "scrollHeight", { configurable: true, value: 180 })
    Object.defineProperty(content, "offsetHeight", { configurable: true, value: 120 })
    Object.defineProperty(content, "clientHeight", { configurable: true, value: 105 })
    document.body.append(content)
    content.append(inner)
    expect(measureContent(content, inner)).toEqual({
      contentHeight: 180,
      paddingY: 22,
      scrollbar: 15,
    })
    content.remove()
  })

  it("treats missing paddings and layout as 0", () => {
    const content = document.createElement("div")
    const inner = document.createElement("div")
    content.append(inner)
    expect(measureContent(content, inner)).toEqual({ contentHeight: 0, paddingY: 0, scrollbar: 0 })
  })
})

describe("cascadeOrigin", () => {
  it("starts at 100 and moves 24 px per slot on both axes", () => {
    expect(CASCADE_OFFSET).toBe(24)
    expect(cascadeOrigin(0)).toEqual({ x: 100, y: 100 })
    expect(cascadeOrigin(2)).toEqual({ x: 148, y: 148 })
  })
})
