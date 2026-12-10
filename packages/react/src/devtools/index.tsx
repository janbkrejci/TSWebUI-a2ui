/**
 * Protocol inspector (architecture.md §3.1), mounted by `A2UIApp` with `devtools`. Hidden until
 * the Ctrl, Shift, Ctrl, Shift sequence, which also loads the panel; while closed it renders
 * nothing and does not touch the client. The open state is not persisted (D15).
 */
import type { A2UIClient } from "@tswebui/renderer/core/client"
import { lazy, type ReactNode, Suspense } from "react"
import { useInspectorHotkey } from "./hotkey"
import type { InspectorPanelProps } from "./InspectorPanel"

/** The panel is loaded on the first open; the hotkey listener is live from the start. */
const LazyPanel = lazy(() =>
  import("./InspectorPanel").then((module) => ({ default: module.InspectorPanel }))
)

/** The panel alone, for an app that opens it itself (`useInspectorHotkey`). */
export function InspectorPanel(props: InspectorPanelProps): ReactNode {
  return (
    <Suspense fallback={null}>
      <LazyPanel {...props} />
    </Suspense>
  )
}

export interface InspectorProps {
  readonly client: A2UIClient
}

export function Inspector({ client }: InspectorProps): ReactNode {
  const [open, setOpen] = useInspectorHotkey()
  if (!open) return null
  return <InspectorPanel log={client} onClose={() => setOpen(false)} />
}
