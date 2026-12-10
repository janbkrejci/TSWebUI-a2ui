/**
 * The resolved `visible` of a component's children (X3): a container that lays out its children
 * (Form rows and footer, AsideLayout) drops the box of a hidden child before layout. Subscribes to
 * the children's entries and to whatever their `visible` reads, so the caller re-renders when a
 * child shows or hides.
 */
import type { ComponentId, FunctionDependency, JsonValue } from "@tswebui/protocol/types"
import { collectDependencies } from "@tswebui/renderer/core/resolve"
import type { ComponentEntry, Surface } from "@tswebui/renderer/core/surface"
import {
  useClientDeps,
  useDataSnapshot,
  useFunctionScope,
  useRendererConfig,
  useSurface,
  type WidgetApi,
} from "@tswebui/renderer/react"
import { useCallback, useRef, useSyncExternalStore } from "react"

const NO_ENTRIES: readonly (ComponentEntry | undefined)[] = Object.freeze([])

/** The stored entries of `ids`; re-renders when one of them is upserted. */
function useChildEntries(
  surface: Surface,
  ids: readonly ComponentId[]
): readonly (ComponentEntry | undefined)[] {
  const key = ids.join("\u0000")
  const cache = useRef<{ key: string; entries: readonly (ComponentEntry | undefined)[] } | null>(
    null
  )
  const subscribe = useCallback(
    (listener: () => void) => {
      if (key === "") return () => {}
      const unsubscribes = key.split("\u0000").map((id) => surface.subscribeComponent(id, listener))
      return () => {
        for (const unsubscribe of unsubscribes) unsubscribe()
      }
    },
    [surface, key]
  )
  const getSnapshot = useCallback(() => {
    if (key === "") return NO_ENTRIES
    const entries = key.split("\u0000").map((id) => surface.getEntry(id))
    const prev = cache.current
    if (prev !== null && prev.key === key && prev.entries.every((e, i) => e === entries[i])) {
      return prev.entries
    }
    cache.current = { key, entries }
    return entries
  }, [surface, key])
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

export type ChildVisibility = {
  readonly byId: ReadonlyMap<string, ComponentEntry | undefined>
  /** False only when the child exists and its `visible` resolves to false. */
  readonly isVisible: (id: string) => boolean
}

/**
 * The entries of `ids` and their resolved `visible`; subscribes to whatever `visible` reads, so
 * the caller re-renders when a child shows or hides.
 */
export function useChildVisibility(ids: readonly string[], api: WidgetApi): ChildVisibility {
  const surface = useSurface()
  const { clientState } = useRendererConfig()
  const functions = useFunctionScope()
  const entries = useChildEntries(surface, ids)
  const byId = new Map<string, ComponentEntry | undefined>()
  ids.forEach((id, i) => {
    byId.set(id, entries[i])
  })

  const paths = new Set<string>()
  const deps = new Set<FunctionDependency>()
  for (const entry of entries) {
    if (entry === undefined || entry.def.visible === undefined) continue
    const found = collectDependencies(entry.def.visible, api.scope, functions)
    for (const path of found.paths) paths.add(path)
    for (const dep of found.deps) deps.add(dep)
  }
  useDataSnapshot(surface, [...paths])
  useClientDeps(clientState, [...deps])

  const isVisible = (id: string): boolean => {
    const entry = byId.get(id)
    if (entry === undefined || entry.def.visible === undefined) return true
    return api.resolve<JsonValue>(entry.def.visible) !== false
  }
  return { byId, isVisible }
}
