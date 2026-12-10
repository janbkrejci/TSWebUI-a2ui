/**
 * Full-page overlay with a spinner while client messages are pending; it also blocks input. It
 * shows only after BUSY_DELAY_MS, so quick replies do not flash it.
 */
import { OVERLAY_Z_INDEX } from "@tswebui/catalog/runtime/overlayProvider"
import { useT } from "@tswebui/catalog/runtime/strings/index"
import { usePendingActions } from "@tswebui/renderer/react"
import { type ReactNode, useEffect, useState } from "react"

export const BUSY_DELAY_MS = 300

export function BusyOverlay(): ReactNode {
  const t = useT()
  const pending = usePendingActions() > 0
  const [shown, setShown] = useState(false)
  useEffect(() => {
    if (!pending) {
      setShown(false)
      return
    }
    const timer = setTimeout(() => setShown(true), BUSY_DELAY_MS)
    return () => clearTimeout(timer)
  }, [pending])
  if (!pending || !shown) return null
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={t("common.loading")}
      data-testid="busy-overlay"
      className="fixed inset-0 flex items-center justify-center bg-background/40"
      style={{ zIndex: OVERLAY_Z_INDEX.toast + 1 }}
    >
      <div
        aria-hidden="true"
        className="size-8 animate-spin rounded-full border-4 border-muted border-t-primary"
      />
    </div>
  )
}
