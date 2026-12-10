/**
 * Installs the jsdom globals for a test file of the node-environment `renderer-core` project.
 *
 * A `@vitest-environment jsdom` docblock would do it, but it also switches the file to Vite's
 * client transform, which rewrites `new URL(path, import.meta.url)` to an http URL and breaks the
 * conformance loader (`fileURLToPath`). Import this module first, before React or Testing Library.
 */
import { afterAll } from "vitest"
import { builtinEnvironments } from "vitest/runtime"

const environment = await builtinEnvironments.jsdom.setup(globalThis, {})
// React's act() warns without this flag; the jsdom project sets it in its setup file.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

afterAll(async () => {
  await environment.teardown(globalThis)
})
