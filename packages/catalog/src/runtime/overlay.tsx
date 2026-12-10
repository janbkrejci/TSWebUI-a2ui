/**
 * Overlay layering, portal containers and the Escape stack (catalog.md RF10, D18).
 *
 * - Z-order: Window < Modal < popover < Toaster. The values mirror the tokens
 *   `--z-window`, `--z-modal`, `--z-popover` and `--z-toast` in
 *   `styles/tokens.css` (a parity test keeps them in sync). Components apply
 *   the layer z-index to their own element (Window: `window`, Modal content:
 *   `modal`, Toaster wrapper: `toast`) via `OVERLAY_Z_INDEX` or `overlayZIndex`.
 * - Portal containers: `OverlayProvider` adds a root portal host to the body, so
 *   no style of the embedding page applies to it; every `OverlayLayer` adds a
 *   host and hands it to the `src/ui` primitives through `PortalContainerProvider`,
 *   so popovers and dialogs opened inside a Window or Modal portal into the nearest
 *   layer. The host follows the layer's children, or stands in `container`: it must
 *   not be inside an element that scrolls, clips or is transformed (a Window's
 *   frame), or the popups would be clipped with it. The host is a stacking context
 *   at the popover level, so portaled content sits above the layer's own content.
 * - Escape stack: open overlays register with `useOverlayEscape` (or
 *   `OverlayLayer onEscape`); one Escape closes only the innermost one (highest
 *   nesting depth, ties go to the one opened last).
 *
 * Escape-handled convention: any code that handles an Escape keydown calls
 * `event.preventDefault()`, and the stack ignores already-prevented events.
 * Radix `DismissableLayer` (Popover, Dialog, Select, DropdownMenu…) listens on
 * the document in the capture phase and calls `preventDefault()` when it
 * dismisses, so an open Radix popover closes first and the stack stays put.
 * The stack listens on the document in the bubble phase, so it runs after the
 * Radix capture listeners and after React handlers (for example Form K2 cancel)
 * and lets them take the key first. An Escape nobody handled bubbles on (D18).
 */

import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { createPortal } from "react-dom"
import { PortalContainerProvider } from "../ui/portal-container"

export type OverlayKind = "window" | "modal" | "popover" | "toast"

/** Ascending stacking order (RF10). */
export const OVERLAY_KINDS: readonly OverlayKind[] = ["window", "modal", "popover", "toast"]

/** Mirrors tokens.css `--z-<kind>`; overlay.test.tsx asserts parity with tokens.css. */
export const OVERLAY_Z_INDEX: Readonly<Record<OverlayKind, number>> = {
  window: 40,
  modal: 50,
  popover: 60,
  toast: 70,
}

/** CSS value for a layer: the token with the numeric fallback, e.g. `var(--z-modal, 50)`. */
export function overlayZIndex(kind: OverlayKind): string {
  return `var(--z-${kind}, ${OVERLAY_Z_INDEX[kind]})`
}

interface StackEntry {
  depth: number
  seq: number
  handler: { current: () => void }
}

interface EscapeStack {
  register(entry: Omit<StackEntry, "seq">): () => void
}

interface OverlayContextValue {
  stack: EscapeStack
  depth: number
}

const OverlayContext = createContext<OverlayContextValue | null>(null)

function createEscapeStack(): EscapeStack & { innermost(): StackEntry | undefined } {
  const entries = new Set<StackEntry>()
  let seq = 0
  return {
    register(entry) {
      seq += 1
      const full: StackEntry = { ...entry, seq }
      entries.add(full)
      return () => {
        entries.delete(full)
      }
    },
    innermost() {
      let best: StackEntry | undefined
      for (const entry of entries) {
        if (
          best === undefined ||
          entry.depth > best.depth ||
          (entry.depth === best.depth && entry.seq > best.seq)
        ) {
          best = entry
        }
      }
      return best
    },
  }
}

function RootOverlayProvider({ children }: { children: ReactNode }) {
  const [stack] = useState(createEscapeStack)
  const [host, setHost] = useState<HTMLElement | null>(null)
  const [value] = useState<OverlayContextValue>(() => ({ stack, depth: 0 }))

  // Made by hand: a React portal cannot be rendered on the server.
  useLayoutEffect(() => {
    const element = document.createElement("div")
    element.dataset.overlayPortal = "root"
    document.body.append(element)
    setHost(element)
    return () => element.remove()
  }, [])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return
      const entry = stack.innermost()
      if (entry === undefined) return
      event.preventDefault()
      entry.handler.current()
    }
    document.addEventListener("keydown", onKeyDown)
    return () => document.removeEventListener("keydown", onKeyDown)
  }, [stack])

  return (
    <OverlayContext.Provider value={value}>
      <PortalContainerProvider container={host}>{children}</PortalContainerProvider>
    </OverlayContext.Provider>
  )
}

/**
 * Root of the overlay system: the Escape stack, one document keydown listener
 * and the root portal host. A provider nested in another one passes through.
 */
export function OverlayProvider({ children }: { children: ReactNode }) {
  const outer = useContext(OverlayContext)
  if (outer !== null) return <>{children}</>
  return <RootOverlayProvider>{children}</RootOverlayProvider>
}

/**
 * Registers `onEscape` in the nearest provider's Escape stack while `active`.
 * The entry sits one level inside the nearest layer. Without a provider it is a
 * no-op, so components still render standalone.
 */
export function useOverlayEscape(onEscape: () => void, active = true): void {
  const context = useContext(OverlayContext)
  const handler = useRef(onEscape)

  useEffect(() => {
    handler.current = onEscape
  }, [onEscape])

  useEffect(() => {
    if (context === null || !active) return
    return context.stack.register({ depth: context.depth + 1, handler })
  }, [context, active])
}

export interface OverlayLayerProps {
  /** Layer the wrapped content belongs to. */
  kind: Exclude<OverlayKind, "popover">
  /** Escape handler of this layer (e.g. close a modal Window). Omit = not registered in the stack. */
  onEscape?: () => void
  /** Whether the layer is open; registered only while true. Default true. */
  open?: boolean
  /** Element that holds the portal host; default: in place, right after the children. */
  container?: HTMLElement | null | undefined
  children: ReactNode
}

const noop = () => {}

/**
 * Marks a Window, Modal or toast layer: its children get a nested Escape depth
 * and a portal host. It adds no wrapper element; the
 * component applies the layer z-index to its own element.
 */
export function OverlayLayer({
  kind,
  onEscape,
  open = true,
  container,
  children,
}: OverlayLayerProps) {
  const parent = useContext(OverlayContext)
  const [host, setHost] = useState<HTMLElement | null>(null)

  useOverlayEscape(onEscape ?? noop, open && onEscape !== undefined)

  const value = useMemo<OverlayContextValue | null>(
    () => (parent === null ? null : { stack: parent.stack, depth: parent.depth + 1 }),
    [parent]
  )
  const hostZIndex = kind === "toast" ? OVERLAY_Z_INDEX.toast : OVERLAY_Z_INDEX.popover

  const portalHost = (
    <div
      ref={setHost}
      data-overlay-portal={kind}
      data-overlay-layer={kind === "toast" ? "toast" : "popover"}
      style={{ position: "relative", zIndex: hostZIndex }}
    />
  )

  return (
    <>
      <OverlayContext.Provider value={value}>
        <PortalContainerProvider container={host}>{children}</PortalContainerProvider>
      </OverlayContext.Provider>
      {container == null ? portalHost : createPortal(portalHost, container)}
    </>
  )
}
