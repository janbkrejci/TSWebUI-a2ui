// Test-only module: never imported by production code.
//
// vitest does not cancel a test body after a timeout. The body keeps running in the worker, can
// render a second tree and opens act() scopes that overlap the next test, so later tests find
// "multiple elements". This guard remembers the running body and its abort signal, waits for a
// timed-out body before cleanup, and lets helpers stop such a body at its next step.
//
// Global for every jsdom test file (wired in vitest.setup.ts, no per-file code):
// - a beforeEach binds the running test's abort signal, so assertLive() throws in a timed-out
//   body; renderComponent() calls assertLive() before it renders;
// - the setup afterEach waits for a guarded body (settleBody) before it settles open act() scopes
//   and runs cleanup, and only then forgets the signal.
//
// Per file: body tracking. vitest wraps the raw test function in its timeout at collection time,
// and every public hook point (beforeEach/afterEach, aroundEach, TestRunner.getTestFn/setTestFn,
// a custom runner) only sees that wrapped function, whose promise settles at the timeout rather
// than when the body returns. A file therefore opts in by importing the guarded `it`:
//
//   import { describe, expect } from "vitest"
//   import { it } from "<relative>/testing/testGuard"
//
// Helpers should call assertLive() before each step that renders or touches the DOM. Call
// guardTestBodies() as the last top-level statement only when the file's own afterEach hooks must
// run after the body stopped.
import { afterEach, type TestContext, it as vitestIt } from "vitest"

/** Thrown by assertLive() once the running test has timed out or was aborted. */
export class TestBodyAborted extends Error {}

/** How long the guard waits for a timed-out body by default. */
export const BODY_SETTLE_LIMIT_MS = 25_000

type Awaitable<T> = T | PromiseLike<T>
type Body<Args extends readonly unknown[]> = (...args: Args) => Awaitable<unknown>

/** `it` whose body the guard tracks, with the call shapes the catalog tests use. */
export interface GuardedIt {
  (name: string, body: Body<[TestContext]>, timeout?: number): void
  each<T extends readonly unknown[] | [unknown]>(
    cases: readonly T[]
  ): (name: string, body: Body<T>, timeout?: number) => void
  each<T>(cases: readonly T[]): (name: string, body: Body<[T]>, timeout?: number) => void
}

// Shared through globalThis so that two module instances (package path and relative path from
// vitest.setup.ts) still share one state.
const KEY = Symbol.for("tswebui-a2ui.testing.bodyGuard")
type GuardState = { signal?: AbortSignal | undefined; pendingBody?: Promise<void> | undefined }
type Store = { [KEY]?: GuardState }
const store = globalThis as Store
store[KEY] ??= {}
const state: GuardState = store[KEY]

// Captured at module load: a test may still have fake timers installed when the guard waits.
const realSetTimeout = globalThis.setTimeout
const realClearTimeout = globalThis.clearTimeout

const noop = (): void => undefined

/** Makes `signal` the current test's signal for assertLive(). The setup beforeEach calls it. */
export function bindTestSignal(signal: AbortSignal): void {
  state.signal = signal
}

/** Forgets the current signal. The setup afterEach calls it after cleanup. */
export function releaseTestSignal(): void {
  state.signal = undefined
}

/** The signal assertLive() currently checks. */
export function boundTestSignal(): AbortSignal | undefined {
  return state.signal
}

/**
 * Runs `body` as the current guarded test body under `signal`. The returned promise settles with
 * the body, so failures still reach vitest; the settled body is kept for settleBody().
 */
export function runGuarded(signal: AbortSignal, body: () => Awaitable<unknown>): Promise<void> {
  state.signal = signal
  const run = (async () => {
    await body()
  })()
  state.pendingBody = run.then(noop, noop)
  return run
}

/**
 * Waits up to `limitMs` (real time) for the last guarded body to return, then forgets it. Rejects
 * when the body is still running at the limit. The signal stays bound, so an unguarded body that
 * is still running keeps failing assertLive() until releaseTestSignal().
 */
export async function settleBody(limitMs = BODY_SETTLE_LIMIT_MS): Promise<void> {
  const body = state.pendingBody
  state.pendingBody = undefined
  if (body === undefined) return
  let timer: ReturnType<typeof setTimeout> | undefined
  const limit = new Promise<"limit">((resolve) => {
    timer = realSetTimeout(() => resolve("limit"), limitMs)
  })
  const outcome = await Promise.race([body.then(() => "done" as const), limit])
  realClearTimeout(timer)
  if (outcome === "limit") {
    throw new Error(
      `the body of a timed-out test is still running after ${limitMs / 1000} s; later tests may see its DOM`
    )
  }
}

/** Throws TestBodyAborted when the current test has timed out or was aborted. */
export function assertLive(): void {
  if (state.signal?.aborted === true) {
    throw new TestBodyAborted("test timed out; its body stops here")
  }
}

function guardedIt(name: string, body: Body<[TestContext]>, timeout?: number): void {
  vitestIt(name, (context) => runGuarded(context.signal, () => body(context)), timeout)
}

function guardedEach<T>(
  cases: readonly T[]
): (name: string, body: (...args: never[]) => Awaitable<unknown>, timeout?: number) => void {
  return (name, body, timeout) => {
    // test.for keeps test.each's name formatting but also passes the context with its signal.
    // Like test.each, cases are spread only when every case is an array; a mixed list passes
    // each case (arrays included) as one argument.
    const spread = body as (...args: unknown[]) => Awaitable<unknown>
    const spreadCases = cases.every((testCase) => Array.isArray(testCase))
    vitestIt.for(cases)(name, timeout === undefined ? {} : { timeout }, (testCase, context) =>
      runGuarded(context.signal, () =>
        spreadCases && Array.isArray(testCase) ? spread(...testCase) : spread(testCase)
      )
    )
  }
}

export const it: GuardedIt = Object.assign(guardedIt, { each: guardedEach })

/**
 * Optional: registers an afterEach that waits for a timed-out body to return. The setup file
 * already waits for the body, but only after the file's own afterEach hooks. Call this as the LAST
 * top-level statement of a test file when those hooks must run after the body stopped (for
 * example a hook that restores timers or mocks the body still uses): vitest runs afterEach hooks
 * in reverse order, so this one then runs first.
 */
export function guardTestBodies(limitMs = BODY_SETTLE_LIMIT_MS): void {
  afterEach(() => settleBody(limitMs), limitMs + 5_000)
}
