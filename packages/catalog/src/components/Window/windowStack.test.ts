import { describe, expect, it, vi } from "vitest"
import { createWindowStack, windowStackFor } from "./windowStack"

describe("windowStack", () => {
  it("raise puts a key on top and ranks stay compact", () => {
    const stack = createWindowStack()
    stack.raise("a")
    stack.raise("b")
    stack.raise("c")
    expect([stack.rank("a"), stack.rank("b"), stack.rank("c")]).toEqual([0, 1, 2])
    stack.raise("a")
    expect([stack.rank("b"), stack.rank("c"), stack.rank("a")]).toEqual([0, 1, 2])
  })

  it("remove drops a key and unknown keys rank -1", () => {
    const stack = createWindowStack()
    stack.raise("a")
    stack.raise("b")
    stack.remove("a")
    expect(stack.rank("a")).toBe(-1)
    expect(stack.rank("b")).toBe(0)
    expect(stack.rank("zzz")).toBe(-1)
  })

  it("keeps modal windows above non-modal ones", () => {
    const stack = createWindowStack()
    stack.raise("m", true)
    stack.raise("a")
    expect(stack.rank("a")).toBe(0)
    expect(stack.rank("m")).toBe(1)
    stack.raise("m2", true)
    stack.raise("m", true)
    expect([stack.rank("a"), stack.rank("m2"), stack.rank("m")]).toEqual([0, 1, 2])
  })

  it("notifies subscribers on changes only", () => {
    const stack = createWindowStack()
    const listener = vi.fn()
    const unsubscribe = stack.subscribe(listener)
    stack.raise("a")
    stack.raise("a")
    stack.remove("missing")
    expect(listener).toHaveBeenCalledTimes(1)
    expect(stack.version()).toBe(1)
    unsubscribe()
    stack.raise("b")
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it("windowStackFor returns one stack per owner", () => {
    const owner = {}
    expect(windowStackFor(owner)).toBe(windowStackFor(owner))
    expect(windowStackFor(owner)).not.toBe(windowStackFor({}))
  })

  it("order keeps open order across raises and drops removed keys", () => {
    const stack = createWindowStack()
    stack.raise("a")
    stack.raise("b")
    stack.raise("c")
    stack.raise("a")
    expect(stack.order()).toEqual(["a", "b", "c"])
    stack.remove("b")
    expect(stack.order()).toEqual(["a", "c"])
    stack.raise("b")
    expect(stack.order()).toEqual(["a", "c", "b"])
  })

  it("next wraps both ways, skips modal keys and needs another window", () => {
    const stack = createWindowStack()
    stack.raise("a")
    expect(stack.next("a")).toBeUndefined()
    expect(stack.next("missing")).toBeUndefined()
    stack.raise("m", true)
    expect(stack.next("a")).toBeUndefined()
    stack.raise("b")
    stack.raise("c")
    expect(stack.isModal("m")).toBe(true)
    expect(stack.isModal("a")).toBe(false)
    expect([stack.next("a"), stack.next("b"), stack.next("c")]).toEqual(["b", "c", "a"])
    expect([stack.next("a", true), stack.next("b", true), stack.next("c", true)]).toEqual([
      "c",
      "a",
      "b",
    ])
  })

  it("cascade slots are the lowest free ones, idempotent and reusable", () => {
    const stack = createWindowStack()
    const listener = vi.fn()
    stack.subscribe(listener)
    expect([stack.claimCascade("a"), stack.claimCascade("b"), stack.claimCascade("c")]).toEqual([
      0, 1, 2,
    ])
    expect(stack.claimCascade("b")).toBe(1)
    stack.releaseCascade("b")
    expect(stack.claimCascade("d")).toBe(1)
    expect(stack.claimCascade("e")).toBe(3)
    expect(listener).not.toHaveBeenCalled()
  })

  it("attach stores the element and a stale detach keeps a newer one", () => {
    const stack = createWindowStack()
    const first = document.createElement("div")
    const second = document.createElement("div")
    const detachFirst = stack.attach("a", first)
    expect(stack.element("a")).toBe(first)
    const detachSecond = stack.attach("a", second)
    detachFirst()
    expect(stack.element("a")).toBe(second)
    detachSecond()
    expect(stack.element("a")).toBeUndefined()
  })
})
