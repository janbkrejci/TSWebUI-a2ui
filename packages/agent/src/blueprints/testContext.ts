/** A scenario context for blueprint tests: pushes are recorded, timers never fire. */
import type { Language, ScenarioContext } from "../types"

export interface TestContext extends ScenarioContext {
  locale: Language
  path: string
  readonly abort: AbortController
}

let nextSession = 1

export function testContext(locale: Language = "cs", path = "/"): TestContext {
  const abort = new AbortController()
  return {
    sessionId: `test-${nextSession++}`,
    path,
    locale,
    capabilities: undefined,
    dataModel: undefined,
    push: () => {},
    callRenderer: () => Promise.resolve(null),
    setTimeout: () => 0,
    setInterval: () => 0,
    clearTimer: () => {},
    signal: abort.signal,
    abort,
  }
}
