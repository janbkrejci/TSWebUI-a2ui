/**
 * Tracked async `act()` scopes for the test harness.
 *
 * vitest does not cancel a timed-out test body. When that body is inside an async `act()`, the
 * scope stays open while the next test enters its own `act()`; if the old scope closes first,
 * React restores its act depth to 1 for good and no later render in the file commits. The global
 * `afterEach` in `vitest.setup.ts` calls `settlePendingActs` so the next test starts only once
 * every tracked scope has closed.
 *
 * Test-only module: it imports Testing Library and must never ship in an app bundle.
 */
import { act } from "@testing-library/react"

// Shared through globalThis so that two module instances (package path and relative path from
// vitest.setup.ts) still share one set.
const KEY = Symbol.for("tswebui-a2ui.testing.pendingActs")
type Store = { [KEY]?: Set<Promise<void>> }
const store = globalThis as Store
store[KEY] ??= new Set()
const pendingActs: Set<Promise<void>> = store[KEY]

// Captured at module load: a test may still have fake timers installed when the afterEach hook
// runs, and the limit must use real time.
const realSetTimeout = globalThis.setTimeout
const realClearTimeout = globalThis.clearTimeout

/**
 * Async `act()` whose scope the global `afterEach` waits for, even after the test timed out.
 * Resolves or rejects like `callback`. A scope left open by a timed-out test would otherwise
 * overlap the next test's `act()` and leave React's act depth corrupted for the rest of the file.
 */
export function trackAct(callback: () => Promise<void> | void): Promise<void> {
  // React's act thenable pops its scope on every then() call: await it exactly once.
  const run = (async () => {
    await act(async () => {
      await callback()
    })
  })()
  const settled = run.then(
    () => undefined,
    () => undefined
  )
  pendingActs.add(settled)
  void settled.then(() => pendingActs.delete(settled))
  return run
}

/**
 * Waits until no `trackAct` scope is open. Resolves `true` once the set is empty, `false` when
 * `limitMs` passed first. Without pending scopes it resolves at once and starts no timer.
 */
export function settlePendingActs(limitMs: number): Promise<boolean> {
  if (pendingActs.size === 0) return Promise.resolve(true)
  return new Promise<boolean>((resolve) => {
    let timedOut = false
    const timer = realSetTimeout(() => {
      timedOut = true
      resolve(false)
    }, limitMs)
    const loop = async (): Promise<void> => {
      // A settling scope can start new ones; wait until the set stays empty.
      while (pendingActs.size > 0 && !timedOut) {
        await Promise.all([...pendingActs])
        // Let the delete callbacks of the settled entries run.
        await Promise.resolve()
      }
      realClearTimeout(timer)
      if (!timedOut) resolve(true)
    }
    void loop()
  })
}
