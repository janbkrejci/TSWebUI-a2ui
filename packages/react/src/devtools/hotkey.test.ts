/**
 * The Ctrl→Shift→Ctrl→Shift sequence detector, driven by a fake clock (ported from the Omnibus
 * `hotkey.test.ts`), and the `useInspectorHotkey` open state, which is never persisted (D15).
 */
import { act, fireEvent, renderHook } from "@testing-library/react"
import { beforeEach, describe, expect, it } from "vitest"
import {
  createSequenceDetector,
  type KeyLike,
  type SequenceDetector,
  useInspectorHotkey,
} from "./hotkey"

let t = 0
let triggers = 0
let d: SequenceDetector

type Mods = Partial<Omit<KeyLike, "key">>

function ev(key: string, mods: Mods = {}): KeyLike {
  return {
    key,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    metaKey: false,
    // A modifier's own flag is set on its own keydown, as browsers do.
    ...(key === "Control" ? { ctrlKey: true } : {}),
    ...(key === "Shift" ? { shiftKey: true } : {}),
    ...mods,
  }
}

const down = (key: string, mods?: Mods) => d.keydown(ev(key, mods))
const up = (key: string, mods?: Mods) => d.keyup(ev(key, mods))

/** Waits `gap` ms, then presses and releases `key`. */
function press(key: string, gap = 100, mods?: Mods) {
  t += gap
  down(key, mods)
  t += 30
  up(key)
}

function sequence(gap = 100) {
  for (const k of ["Control", "Shift", "Control", "Shift"]) press(k, gap)
}

beforeEach(() => {
  t = 0
  triggers = 0
  d = createSequenceDetector({
    onTrigger: () => {
      triggers += 1
    },
    now: () => t,
  })
})

describe("createSequenceDetector", () => {
  it("triggers once on the correct sequence", () => {
    sequence()
    expect(triggers).toBe(1)
  })

  it("triggers again on a repeated sequence", () => {
    sequence()
    sequence()
    expect(triggers).toBe(2)
  })

  it("rejects a gap over 600 ms and accepts exactly 600 ms", () => {
    press("Control")
    press("Shift")
    press("Control", 601)
    press("Shift")
    expect(triggers).toBe(0)

    d.reset()
    press("Control")
    press("Shift", 600)
    press("Control", 600)
    press("Shift", 600)
    expect(triggers).toBe(1)
  })

  it("does not trigger on Ctrl+Shift held together twice", () => {
    for (let i = 0; i < 2; i++) {
      t += 50
      down("Control")
      down("Shift", { ctrlKey: true })
      up("Shift", { ctrlKey: true })
      up("Control")
    }
    expect(triggers).toBe(0)
  })

  it("resets on any other key, and a clean sequence afterwards still works", () => {
    press("Control")
    press("Shift")
    press("a")
    press("Control")
    press("Shift")
    expect(triggers).toBe(0)
    sequence()
    expect(triggers).toBe(1)
  })

  it("ignores auto-repeat keydowns", () => {
    t += 100
    down("Control")
    down("Control", { repeat: true })
    down("Control", { repeat: true })
    t += 30
    up("Control")
    press("Shift")
    press("Control")
    press("Shift")
    expect(triggers).toBe(1)
  })

  it("lets the key that broke a sequence start a new one", () => {
    press("Control")
    press("Shift")
    press("Control")
    press("Control")
    press("Shift")
    press("Control")
    press("Shift")
    expect(triggers).toBe(1)
  })
})

/** Presses and releases the inspector sequence on `target` (real clock, no gaps). */
function pressInspectorSequence(target: Window = window): void {
  for (const key of ["Control", "Shift", "Control", "Shift"]) {
    const flags = { ctrlKey: key === "Control", shiftKey: key === "Shift" }
    fireEvent.keyDown(target, { key, ...flags })
    fireEvent.keyUp(target, { key })
  }
}

describe("useInspectorHotkey", () => {
  it("starts closed, toggles on the sequence and closes on Escape", () => {
    const { result } = renderHook(() => useInspectorHotkey())
    expect(result.current[0]).toBe(false)
    act(() => pressInspectorSequence())
    expect(result.current[0]).toBe(true)
    act(() => pressInspectorSequence())
    expect(result.current[0]).toBe(false)
    act(() => pressInspectorSequence())
    expect(result.current[0]).toBe(true)
    act(() => {
      fireEvent.keyDown(window, { key: "Escape" })
    })
    expect(result.current[0]).toBe(false)
  })

  it("also reads the keys of the given frame", () => {
    const frame = document.createElement("iframe")
    document.body.append(frame)
    const inner = frame.contentWindow
    if (inner === null) throw new Error("no frame window")
    const { result, rerender } = renderHook(({ target }) => useInspectorHotkey(target), {
      initialProps: { target: inner as Window | null },
    })
    act(() => pressInspectorSequence(inner))
    expect(result.current[0]).toBe(true)
    act(() => pressInspectorSequence())
    expect(result.current[0]).toBe(false)
    rerender({ target: null })
    act(() => pressInspectorSequence(inner))
    expect(result.current[0]).toBe(false)
    frame.remove()
  })

  it("setOpen opens and closes the inspector", () => {
    const { result } = renderHook(() => useInspectorHotkey())
    act(() => result.current[1](true))
    expect(result.current[0]).toBe(true)
    act(() => result.current[1](false))
    expect(result.current[0]).toBe(false)
  })

  it("persists nothing in localStorage (D15)", () => {
    const before = Object.keys(localStorage).sort()
    const { result, unmount } = renderHook(() => useInspectorHotkey())
    act(() => pressInspectorSequence())
    expect(result.current[0]).toBe(true)
    expect(Object.keys(localStorage).sort()).toEqual(before)
    unmount()
    const again = renderHook(() => useInspectorHotkey())
    expect(again.result.current[0]).toBe(false)
  })
})
