/**
 * Server-driven navigation (amends decisions.md D43): the agent moves the URL by writing a client
 * path to the reserved data path `NAVIGATE_POINTER` (`/$navigate`) of any surface, with a plain
 * `updateDataModel`. The app watches that pointer on every surface of its store. A string starting
 * with "/" is pushed as a new history entry below the base through `LocationStore.follow`, which
 * does not notify: no `navigate` action echoes back, the agent already shows that path. Back and
 * forward still report the old path as `navigate`.
 *
 * The agent may also make the page leave the app with a full page load: it writes a same-origin
 * absolute path to `LOAD_POINTER` (`/$load`), and the app calls `load(path)`
 * (`window.location.assign` by default), for a sign-in at an identity provider that starts on a
 * server route, say. Only a value `isLoadablePath` accepts is loaded (no other origin, no "//").
 *
 * Both values are one-shot (`reservedPointers.ts`). A `/$navigate` value equal to the current path
 * pushes nothing; any other value (not a string, no leading "/", `null`, for `/$load` also another
 * origin) is ignored with one warning per surface, pointer and value.
 */
import { isLoadablePath, type LocationStore } from "@tswebui/catalog/runtime/location"
import type { A2UIClient } from "@tswebui/renderer/core/client"
import type { Surface } from "@tswebui/renderer/core/surface"
import type { SurfaceStore } from "@tswebui/renderer/core/surfaceStore"
import { LOAD_POINTER, NAVIGATE_POINTER } from "@tswebui/schemas/runtime/pointers"
import { useEffect } from "react"
import { watchReservedPointers } from "./reservedPointers"

/** Leaves the app for `path` with a full page load. */
export type PageLoad = (path: string) => void

const defaultLoad: PageLoad = (path) => {
  if (typeof window !== "undefined") window.location.assign(path)
}

/**
 * Follows every `NAVIGATE_POINTER` write of `store`'s surfaces and loads every `LOAD_POINTER`
 * write through `load`; returns the dispose.
 */
export function watchServerNavigation(
  store: SurfaceStore,
  location: LocationStore,
  load: PageLoad = defaultLoad
): () => void {
  const warned = new WeakMap<Surface, Set<string>>()

  const warn = (surface: Surface, pointer: string, value: unknown, why: string): void => {
    const shown = JSON.stringify(value)
    const key = `${pointer} ${shown}`
    const seen = warned.get(surface) ?? new Set<string>()
    if (seen.has(key)) return
    seen.add(key)
    warned.set(surface, seen)
    console.warn(`[a2ui] surface #${surface.id}: ${pointer} ${shown} is not ${why}, ignored`)
  }

  return watchReservedPointers(store, {
    [NAVIGATE_POINTER]: (value, surface) => {
      if (typeof value === "string" && value.startsWith("/")) location.follow(value)
      else warn(surface, NAVIGATE_POINTER, value, 'a path starting with "/"')
    },
    [LOAD_POINTER]: (value, surface) => {
      if (isLoadablePath(value)) load(value)
      else warn(surface, LOAD_POINTER, value, "a same-origin path")
    },
  })
}

/** Follows the agent's `NAVIGATE_POINTER` and `LOAD_POINTER` writes on `client`'s surfaces while mounted. */
export function useServerNavigation(client: A2UIClient, location: LocationStore): void {
  useEffect(() => watchServerNavigation(client.store, location), [client, location])
}
