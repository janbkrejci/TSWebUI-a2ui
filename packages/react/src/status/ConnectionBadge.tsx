/**
 * Floating connection indicator of the plain mode (§3.10.6). In shell mode the TopBar shows the
 * connection state, so the badge renders nothing.
 */
import { useT } from "@tswebui/catalog/runtime/strings/index"
import type { ConnectionState } from "@tswebui/renderer/core/connection"
import type { SurfaceStore } from "@tswebui/renderer/core/surfaceStore"
import { useConnectionState, useSurfaceClassification } from "@tswebui/renderer/react"
import type { ReactNode } from "react"

const DOT: Readonly<Record<ConnectionState, string>> = {
  connecting: "bg-muted-foreground",
  online: "bg-success",
  reconnecting: "bg-warning",
  offline: "bg-destructive",
}

export interface ConnectionBadgeProps {
  readonly store: SurfaceStore
}

export function ConnectionBadge({ store }: ConnectionBadgeProps): ReactNode {
  const t = useT()
  const state = useConnectionState()
  const { shell } = useSurfaceClassification(store)
  if (shell !== undefined) return null
  return (
    <div
      role="status"
      aria-live="polite"
      data-connection-state={state}
      className="fixed bottom-4 left-4 z-40 flex items-center gap-2 rounded-full border bg-card px-3 py-1 text-xs text-foreground shadow-sm"
    >
      <span aria-hidden="true" className={`size-2 rounded-full ${DOT[state]}`} />
      {t(`connection.${state}`)}
    </div>
  )
}
