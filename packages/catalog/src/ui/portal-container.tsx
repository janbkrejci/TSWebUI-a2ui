import { createContext, type ReactNode, useContext } from "react"

const PortalContainerContext = createContext<HTMLElement | null>(null)

/**
 * Provides the element that Radix portals in `src/ui` mount into (the overlay
 * layer, RF10). `null` means `document.body`.
 */
export function PortalContainerProvider({
  container,
  children,
}: {
  container: HTMLElement | null
  children: ReactNode
}) {
  return (
    <PortalContainerContext.Provider value={container}>{children}</PortalContainerContext.Provider>
  )
}

/** Portal container for the current layer; `undefined` lets Radix fall back to `document.body`. */
export function usePortalContainer(): HTMLElement | undefined {
  return useContext(PortalContainerContext) ?? undefined
}
