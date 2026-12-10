/**
 * Serialised vitest-axe `axe()` for catalog tests.
 *
 * Test-only module: it imports vitest-axe and must never be imported from production code.
 */
import { axe } from "vitest-axe"

let tail: Promise<unknown> = Promise.resolve()

/**
 * vitest-axe `axe()` serialised: waits for the previous run, including one leaked by a timed-out
 * test, so axe-core never rejects with "Axe is already running".
 */
export function axeSerial(...args: Parameters<typeof axe>): ReturnType<typeof axe> {
  const start = (): ReturnType<typeof axe> => axe(...args)
  const run = tail.then(start, start)
  tail = run.catch(() => undefined)
  return run
}
