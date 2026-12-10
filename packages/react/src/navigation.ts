/**
 * Client navigation (decisions.md D43, N2–N3): every change of the client path (the client
 * function `navigate`, back and forward) becomes the action `navigate` with `context.path`. The
 * action goes to the AppShell surface, else to the first surface with a root, from its root
 * component. Before any surface exists there is nobody to tell: the next session creation sends
 * the path anyway (N1).
 */
import type { LocationStore } from "@tswebui/catalog/runtime/location"
import { PROTOCOL_VERSION } from "@tswebui/protocol/constants"
import { ROOT_COMPONENT_ID } from "@tswebui/protocol/integrity"
import type { OutgoingAction } from "@tswebui/renderer/core/actions"
import type { A2UIClient } from "@tswebui/renderer/core/client"
import { classifySurfaces } from "@tswebui/renderer/react"
import { useEffect } from "react"

/** Name of the action sent on every path change. */
export const NAVIGATE_ACTION = "navigate"

/**
 * The `navigate` action for `path`, or null when no surface can receive it.
 */
export function navigateMessage(
  client: A2UIClient,
  path: string,
  now: Date = new Date()
): OutgoingAction | null {
  const { shell, content } = classifySurfaces(client.store.list())
  const target = shell ?? content[0]
  if (target === undefined) return null
  const action = {
    name: NAVIGATE_ACTION,
    surfaceId: target.id,
    sourceComponentId: ROOT_COMPONENT_ID,
    timestamp: now.toISOString(),
    context: { path },
  }
  return { version: PROTOCOL_VERSION, action }
}

/** Sends `navigate` for every path change of `location` while mounted. */
export function useNavigationActions(client: A2UIClient, location: LocationStore): void {
  useEffect(
    () =>
      location.subscribe((path) => {
        const message = navigateMessage(client, path)
        if (message !== null) void client.dispatch(message, { coalesceKey: NAVIGATE_ACTION })
      }),
    [client, location]
  )
}
