/** Pure window geometry (C46 part 2). A parent axis of 0 means "not measured" and is not clamped. */

/** Title bar height; also the visible strip kept inside the parent when dragging. */
export const HEADER_HEIGHT = 40
/** Top plus bottom border of the window frame. */
export const BORDER_HEIGHT = 2
/** Offset in pixels between cascaded windows (architecture §7.3). */
export const CASCADE_OFFSET = 24
/** Origin of the first cascaded window (the x and y defaults of C46). */
export const CASCADE_ORIGIN = 100
/** Minimized window size (title bar only, TS). */
export const MINIMIZED_WIDTH = 200
export const MINIMIZED_HEIGHT = 40

export interface Size {
  width: number
  height: number
}
export interface Point {
  x: number
  y: number
}
export interface Rect extends Point, Size {}
export interface MinSize {
  minWidth: number
  minHeight: number
}

const clamp = (value: number, low: number, high: number): number =>
  Math.min(Math.max(value, low), Math.max(low, high))

/** Drag stop: x in [0, parent.width − width], y in [0, parent.height − HEADER_HEIGHT]. */
export function clampDrag(pos: Point, width: number, parent: Size): Point {
  return {
    x: Math.round(parent.width > 0 ? clamp(pos.x, 0, parent.width - width) : pos.x),
    y: Math.round(parent.height > 0 ? clamp(pos.y, 0, parent.height - HEADER_HEIGHT) : pos.y),
  }
}

/** Resize stop: edges stay inside the parent, the min size wins over the parent limit. */
export function clampResize(rect: Rect, parent: Size, min: MinSize): Rect {
  const x = Math.max(0, rect.x)
  const y = Math.max(0, rect.y)
  const maxWidth = parent.width > 0 ? parent.width - x : Number.POSITIVE_INFINITY
  const maxHeight = parent.height > 0 ? parent.height - y : Number.POSITIVE_INFINITY
  return {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(Math.max(min.minWidth, Math.min(rect.width, maxWidth))),
    height: Math.round(Math.max(min.minHeight, Math.min(rect.height, maxHeight))),
  }
}

/** Parent resize of a normal window: shrink to fit (never below min), then move inside. */
export function keepVisible(rect: Rect, parent: Size, min: MinSize): Rect {
  let { x, y, width, height } = rect
  if (parent.width > 0) {
    width = Math.max(min.minWidth, Math.min(width, parent.width))
    x = clamp(x, 0, parent.width - width)
  }
  if (parent.height > 0) {
    height = Math.max(min.minHeight, Math.min(height, parent.height))
    y = clamp(y, 0, parent.height - HEADER_HEIGHT)
  }
  return {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height),
  }
}

/** Centers the rect on the parent; a parent smaller than the rect puts it at 0. */
export function centerRect(rect: Rect, parent: Size): Rect {
  return {
    ...rect,
    x: parent.width > 0 ? Math.max(0, Math.round((parent.width - rect.width) / 2)) : rect.x,
    y: parent.height > 0 ? Math.max(0, Math.round((parent.height - rect.height) / 2)) : rect.y,
  }
}

export interface ContentMetrics {
  contentHeight: number
  paddingY: number
  scrollbar: number
}

/** Fit-to-content height: content + paddings + scrollbar + header + border, within the limits. */
export function fitHeight(
  input: ContentMetrics & { minHeight: number; maxHeight: number }
): number {
  const raw = input.contentHeight + input.paddingY + input.scrollbar + HEADER_HEIGHT + BORDER_HEIGHT
  const capped = input.maxHeight > 0 ? Math.min(raw, input.maxHeight) : raw
  return Math.round(Math.max(input.minHeight, capped))
}

const px = (value: string): number => {
  const parsed = Number.parseFloat(value)
  return Number.isFinite(parsed) ? parsed : 0
}

/** Measures the content div (paddings, horizontal scrollbar) and its inner wrapper (height). */
export function measureContent(content: HTMLElement, inner: HTMLElement): ContentMetrics {
  const style = getComputedStyle(content)
  return {
    contentHeight: Math.round(inner.scrollHeight),
    paddingY: Math.round(px(style.paddingTop) + px(style.paddingBottom)),
    scrollbar: Math.max(0, content.offsetHeight - content.clientHeight),
  }
}

/** Top-left corner of the window in cascade `slot`: 100 px plus 24 px per slot on both axes. */
export function cascadeOrigin(slot: number): Point {
  const offset = CASCADE_ORIGIN + CASCADE_OFFSET * slot
  return { x: offset, y: offset }
}
