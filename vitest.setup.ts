import "@testing-library/jest-dom/vitest"
import { cleanup } from "@testing-library/react"
import { afterEach, beforeEach, expect, vi } from "vitest"
import * as axeMatchers from "vitest-axe/matchers"
import {
  BODY_SETTLE_LIMIT_MS,
  bindTestSignal,
  releaseTestSignal,
  settleBody,
} from "./packages/catalog/src/testing/testGuard"
import { settlePendingActs } from "./packages/renderer/src/react/testing/actTracker"

expect.extend(axeMatchers)

const ACT_SETTLE_LIMIT_MS = 30_000

// Bind the running test's abort signal, so assertLive() (renderComponent, Table helpers) stops a
// timed-out body at its next step in every file.
beforeEach((context) => {
  bindTestSignal(context.signal)
})

// A timed-out test body keeps running; it can render into the next test's DOM, and if it is
// inside an async act(), the next test's act() overlaps it and React's act depth stays at 1 for
// the rest of the file (no render commits). The setup hooks are registered first, so this
// afterEach runs after every file-level afterEach. It waits for a guarded body (`it` from
// packages/catalog/src/testing/testGuard), then for open act scopes, both bounded, then cleans up
// and forgets the signal. The body error is reported first.
afterEach(
  async () => {
    let bodyError: unknown
    let settled = true
    try {
      try {
        await settleBody(BODY_SETTLE_LIMIT_MS)
      } catch (error) {
        bodyError = error
      }
      settled = await settlePendingActs(ACT_SETTLE_LIMIT_MS)
    } finally {
      cleanup()
      releaseTestSignal()
    }
    if (bodyError !== undefined) throw bodyError
    if (!settled) {
      throw new Error(
        "an act() scope of a timed-out test is still open after 30 s; later renders in this file cannot commit"
      )
    }
  },
  BODY_SETTLE_LIMIT_MS + ACT_SETTLE_LIMIT_MS + 5_000
)

// Mock ResizeObserver
class ResizeObserverMock {
  observe = vi.fn()
  unobserve = vi.fn()
  disconnect = vi.fn()
}

vi.stubGlobal("ResizeObserver", ResizeObserverMock)

// Mock scrollIntoView
window.HTMLElement.prototype.scrollIntoView = vi.fn()

// Radix primitives call pointer-capture APIs that jsdom does not implement.
window.Element.prototype.hasPointerCapture = vi.fn(() => false)
window.Element.prototype.setPointerCapture = vi.fn()
window.Element.prototype.releasePointerCapture = vi.fn()

// matchMedia is missing in jsdom; Radix and theme code query it.
Object.defineProperty(window, "matchMedia", {
  writable: true,
  configurable: true,
  value: vi.fn((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(() => false),
  })),
})

// axe-core probes canvas; jsdom has no canvas backend and would log "Not implemented".
vi.spyOn(window.HTMLCanvasElement.prototype, "getContext").mockReturnValue(null)
