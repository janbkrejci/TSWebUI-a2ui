import type { WidgetProps } from "@tswebui/renderer/react"
import type { WindowDef } from "@tswebui/schemas/components/Window/schema"
import { lazy, type ReactNode, Suspense } from "react"

// The whole implementation is lazy (not just Rnd): Window's ref-based effects must run only once
// its frame is mounted. Keeps react-rnd out of the entry chunk (bundle:check).
const WindowImpl = lazy(() => import("./Window").then((m) => ({ default: m.Window })))

/** Window (C46) loaded on demand; renders nothing until the implementation chunk is in. */
export function LazyWindow(props: WidgetProps<WindowDef>): ReactNode {
  return (
    <Suspense fallback={null}>
      <WindowImpl {...props} />
    </Suspense>
  )
}
