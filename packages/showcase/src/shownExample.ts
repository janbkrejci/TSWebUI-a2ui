/** The live example on the page, for the inspector: its client and the window it runs in. */
import type { A2UIClient } from "@tswebui/renderer/core/client"
import { useSyncExternalStore } from "react"

export interface ShownExample {
  readonly client: A2UIClient
  /** The window of the example's own document; null for an example in the page. */
  readonly window: Window | null
}

/** The event an example in its own document sends to its frame; `detail` is a `ShownExample`. */
export const EXAMPLE_EVENT = "showcase-example"

let shown: ShownExample | null = null
const listeners = new Set<() => void>()

function set(value: ShownExample | null): void {
  shown = value
  for (const listener of listeners) listener()
}

/** Makes `example` the shown one; the returned function takes it back, unless another one is shown. */
export function showExample(example: ShownExample): () => void {
  set(example)
  return () => {
    if (shown === example) set(null)
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const useShownExample = (): ShownExample | null =>
  useSyncExternalStore(subscribe, () => shown)
