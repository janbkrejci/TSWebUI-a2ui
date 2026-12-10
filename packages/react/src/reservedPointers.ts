/**
 * Reserved one-shot data paths: the agent writes a value with a plain `updateDataModel` on any
 * surface, the frontend acts on it. The value is deleted from the surface's local data model before
 * it is handled, so the next write of the same value is a change again and is acted on again. A value
 * already present when a surface is first watched is handled at once.
 */
import type { JsonValue } from "@tswebui/protocol/types"
import type { Surface } from "@tswebui/renderer/core/surface"
import type { SurfaceStore } from "@tswebui/renderer/core/surfaceStore"

/** Handles a value written to the data path (the key). */
export type PointerHandlers = Readonly<Record<string, (value: JsonValue, surface: Surface) => void>>

/** Watches the paths of `handlers` on every surface of `store`; returns the dispose. */
export function watchReservedPointers(store: SurfaceStore, handlers: PointerHandlers): () => void {
  const watched = new Map<Surface, () => void>()

  const watch = (surface: Surface): (() => void) => {
    const unsubscribes = Object.entries(handlers).map(([pointer, handle]) => {
      const check = (): void => {
        const value = surface.data.get(pointer)
        if (value === undefined) return
        // Before handling: the delete re-enters `check` with `undefined`, which returns.
        surface.data.delete(pointer)
        handle(value, surface)
      }
      const unsubscribe = surface.data.subscribe(pointer, check)
      check()
      return unsubscribe
    })
    return () => {
      for (const unsubscribe of unsubscribes) unsubscribe()
    }
  }

  const sync = (): void => {
    const live = new Set(store.list())
    for (const [surface, unsubscribe] of watched) {
      if (live.has(surface)) continue
      unsubscribe()
      watched.delete(surface)
    }
    for (const surface of live) {
      if (!watched.has(surface)) watched.set(surface, watch(surface))
    }
  }

  sync()
  const unsubscribeStore = store.subscribe(sync)
  return () => {
    unsubscribeStore()
    for (const unsubscribe of watched.values()) unsubscribe()
    watched.clear()
  }
}
