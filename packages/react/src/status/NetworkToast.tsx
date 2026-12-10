/** The network-error toast (one at a time, bottom right, above the catalog overlays). */
import { OVERLAY_Z_INDEX } from "@tswebui/catalog/runtime/overlayProvider"
import { useT } from "@tswebui/catalog/runtime/strings/index"
import { type ReactNode, useSyncExternalStore } from "react"
import type { NetworkToastStore } from "./networkToasts"

export interface NetworkToastProps {
  readonly store: NetworkToastStore
}

export function NetworkToast({ store }: NetworkToastProps): ReactNode {
  const t = useT()
  const open = useSyncExternalStore(store.subscribe, store.isOpen, store.isOpen)
  return (
    <section
      aria-label={t("toast.region")}
      className="pointer-events-none fixed right-4 bottom-4 flex flex-col gap-2"
      style={{ zIndex: OVERLAY_Z_INDEX.toast + 1 }}
    >
      {open ? (
        <div
          role="alert"
          className="pointer-events-auto flex items-center gap-3 rounded-md border border-destructive/50 bg-card px-4 py-3 text-sm text-foreground shadow-lg"
        >
          <span>{t("connection.networkError")}</span>
          <button
            type="button"
            aria-label={t("toast.dismiss")}
            className="rounded-sm px-1 text-muted-foreground hover:text-foreground"
            onClick={() => store.dismiss()}
          >
            ×
          </button>
        </div>
      ) : null}
    </section>
  )
}
