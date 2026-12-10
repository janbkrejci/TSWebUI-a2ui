import { describe, expect, it, vi } from "vitest"
import { createNetworkToastStore, NETWORK_TOAST_MS } from "./networkToasts"

function fakeTimers() {
  const pending = new Map<number, () => void>()
  let next = 0
  const delays: number[] = []
  return {
    pending,
    delays,
    timers: {
      setTimeout: (callback: () => void, ms: number) => {
        delays.push(ms)
        pending.set(++next, callback)
        return next
      },
      clearTimeout: (handle: unknown) => {
        pending.delete(handle as number)
      },
    },
    fire() {
      const callbacks = [...pending.values()]
      pending.clear()
      for (const callback of callbacks) callback()
    },
  }
}

describe("createNetworkToastStore", () => {
  it("shows one toast, replaces it on repeat and auto-dismisses", () => {
    const clock = fakeTimers()
    const store = createNetworkToastStore({ timers: clock.timers })
    const listener = vi.fn()
    const unsubscribe = store.subscribe(listener)

    store.show()
    expect(store.isOpen()).toBe(true)
    store.show()
    expect(clock.pending.size).toBe(1)
    expect(listener).toHaveBeenCalledTimes(1)
    expect(clock.delays).toEqual([NETWORK_TOAST_MS, NETWORK_TOAST_MS])

    clock.fire()
    expect(store.isOpen()).toBe(false)
    expect(listener).toHaveBeenCalledTimes(2)
    unsubscribe()
    store.show()
    expect(listener).toHaveBeenCalledTimes(2)
  })

  it("dismiss closes the toast and stops its timer", () => {
    const clock = fakeTimers()
    const store = createNetworkToastStore({ timers: clock.timers, durationMs: 10 })
    store.show()
    store.dismiss()
    expect(store.isOpen()).toBe(false)
    expect(clock.pending.size).toBe(0)
    expect(clock.delays).toEqual([10])
  })

  it("uses the global timers by default", () => {
    vi.useFakeTimers()
    try {
      const store = createNetworkToastStore()
      store.show()
      vi.advanceTimersByTime(NETWORK_TOAST_MS - 1)
      expect(store.isOpen()).toBe(true)
      vi.advanceTimersByTime(1)
      expect(store.isOpen()).toBe(false)
      store.show()
      store.dismiss()
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })
})
