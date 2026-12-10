import { TONES } from "@tswebui/schemas/schema/common"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { isIconName } from "../../runtime/icons"
import {
  createToastTimers,
  effectiveDuration,
  normalizeToasts,
  TOAST_ICONS,
  TOAST_TONE_CLASSES,
  type ToastItem,
  toastKey,
  withoutId,
} from "./toastModel"

describe("normalizeToasts", () => {
  it("returns [] for a non-array", () => {
    expect(normalizeToasts(undefined)).toEqual([])
    expect(normalizeToasts({ id: 1 })).toEqual([])
    expect(normalizeToasts("x")).toEqual([])
  })

  it("skips entries without a string or finite number id", () => {
    const items = normalizeToasts([
      null,
      [1],
      "x",
      { text: "no id" },
      { id: true, text: "bool" },
      { id: {}, text: "obj" },
      { id: Number.NaN, text: "nan" },
      { id: 3, text: "ok" },
    ])
    expect(items.map((i) => i.text)).toEqual(["ok"])
  })

  it("coerces text, drops an empty title and defaults the tone to info", () => {
    const [a, b, c] = normalizeToasts([
      { id: "a", text: 5, title: "", tone: "loud" },
      { id: "b", text: { x: 1 }, title: "T", tone: "danger" },
      { id: "c", text: true },
    ])
    expect(a).toEqual({ id: "a", key: "string:a", text: "5", tone: "info" })
    expect(b).toEqual({ id: "b", key: "string:b", text: "", title: "T", tone: "danger" })
    expect(c?.text).toBe("true")
  })

  it("keeps the first of duplicate ids and treats 1 and '1' as distinct", () => {
    const items = normalizeToasts([
      { id: 1, text: "A" },
      { id: 1, text: "B" },
      { id: "1", text: "C" },
    ])
    expect(items.map((i) => [i.key, i.text])).toEqual([
      ["number:1", "A"],
      ["string:1", "C"],
    ])
    expect(toastKey(1)).not.toBe(toastKey("1"))
  })
})

describe("withoutId", () => {
  it("removes every entry with the id and keeps the rest untouched", () => {
    const raw = [null, { id: 1, text: "A" }, { text: "x" }, { id: 1, text: "B" }, { id: "1" }, 7]
    expect(withoutId(raw, 1)).toEqual([null, { text: "x" }, { id: "1" }, 7])
  })

  it("returns [] for a non-array", () => {
    expect(withoutId(undefined, 1)).toEqual([])
  })
})

describe("effectiveDuration", () => {
  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY, "x", undefined])(
    "falls back to 4000 for %s",
    (v) => {
      expect(effectiveDuration(v)).toBe(4000)
    }
  )
  it("uses a positive finite number", () => {
    expect(effectiveDuration(1500)).toBe(1500)
  })
})

describe("tone mapping", () => {
  it("maps every tone to a registered icon and a token class", () => {
    expect(TOAST_ICONS).toEqual({
      neutral: "info",
      info: "info",
      success: "checkCircle",
      warning: "warning",
      danger: "error",
    })
    for (const tone of TONES) {
      expect(isIconName(TOAST_ICONS[tone])).toBe(true)
      expect(TOAST_TONE_CLASSES[tone]).toMatch(/^text-/)
    }
  })
})

describe("createToastTimers", () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  const items = (...ids: (string | number)[]): ToastItem[] =>
    normalizeToasts(ids.map((id) => ({ id, text: String(id) })))

  it("fires once after the duration and is not restarted by a later sync", () => {
    const expired: string[] = []
    const timers = createToastTimers((key) => expired.push(key))
    timers.sync(items(1), 4000)
    vi.advanceTimersByTime(2000)
    timers.sync(items(1), 9000)
    vi.advanceTimersByTime(1999)
    expect(expired).toEqual([])
    vi.advanceTimersByTime(1)
    expect(expired).toEqual(["number:1"])
    expect(timers.has("number:1")).toBe(false)
    vi.advanceTimersByTime(10000)
    expect(expired).toEqual(["number:1"])
  })

  it("cancels a key that disappears from sync", () => {
    const onExpire = vi.fn()
    const timers = createToastTimers(onExpire)
    timers.sync(items(1, 2), 1000)
    timers.sync(items(2), 1000)
    expect(timers.size).toBe(1)
    vi.advanceTimersByTime(1000)
    expect(onExpire).toHaveBeenCalledTimes(1)
    expect(onExpire).toHaveBeenCalledWith("number:2")
  })

  it("cancel and clear stop timers", () => {
    const onExpire = vi.fn()
    const timers = createToastTimers(onExpire)
    timers.sync(items(1, 2, 3), 1000)
    timers.cancel("number:1")
    expect(timers.size).toBe(2)
    timers.clear()
    expect(timers.size).toBe(0)
    vi.advanceTimersByTime(5000)
    expect(onExpire).not.toHaveBeenCalled()
  })

  it("starts one timer for duplicate keys", () => {
    const onExpire = vi.fn()
    const timers = createToastTimers(onExpire)
    const [a] = items(1)
    if (a === undefined) throw new Error("no item")
    timers.sync([a, a], 1000)
    expect(timers.size).toBe(1)
    vi.advanceTimersByTime(1000)
    expect(onExpire).toHaveBeenCalledTimes(1)
  })
})
