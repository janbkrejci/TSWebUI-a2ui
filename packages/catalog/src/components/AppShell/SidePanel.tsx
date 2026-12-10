/**
 * The AppShell side panel (C43, G10): an `aside` landmark on the right of the content with a
 * close button, a resize separator on desktop (drag and keyboard) and, below the mobile
 * breakpoint, a fixed overlay with a backdrop that Escape closes through the overlay stack.
 */
import {
  SIDE_PANEL_KEY_STEP_PX,
  SIDE_PANEL_MAX_PX,
  SIDE_PANEL_MIN_PX,
} from "@tswebui/schemas/components/AppShell/constants"
import {
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react"
import { cn } from "../../lib/cn"
import { renderIcon } from "../../runtime/icons"
import { useOverlayEscape } from "../../runtime/overlay"
import { useT } from "../../runtime/strings"
import { Button } from "../../ui/button"
import { clampPx, type SidePanelState, toPx } from "./useSidePanelState"

export interface SidePanelProps {
  readonly state: SidePanelState
  readonly isMobile: boolean
  readonly topBarHeight: number
  readonly children: ReactNode
}

type Drag = { readonly stop: () => void }

export function SidePanel({ state, isMobile, topBarHeight, children }: SidePanelProps): ReactNode {
  const t = useT()
  const asideId = useId()
  const asideRef = useRef<HTMLElement>(null)
  const { isOpen, width, close, setWidthPx } = state
  // Live preview while dragging; the bound value is written once on release.
  const [dragPx, setDragPx] = useState<number | null>(null)
  const drag = useRef<Drag | null>(null)

  useOverlayEscape(close, isMobile && isOpen)

  useEffect(() => () => drag.current?.stop(), [])

  const length = dragPx !== null ? `${dragPx}px` : width
  const currentPx = (): number => dragPx ?? toPx(width, asideRef.current)

  const onPointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return
    event.preventDefault()
    drag.current?.stop()
    const el = event.currentTarget
    if (typeof el.setPointerCapture === "function") {
      try {
        el.setPointerCapture(event.pointerId)
      } catch {
        // An inactive pointer id cannot be captured; the window listeners still track it.
      }
    }
    const startX = event.clientX
    const startPx = toPx(width, asideRef.current)
    const next = (clientX: number): number => clampPx(startPx + startX - clientX)
    let last = startPx
    const onMove = (e: globalThis.PointerEvent): void => {
      last = next(e.clientX)
      setDragPx(last)
    }
    const onUp = (e: globalThis.PointerEvent): void => {
      if (Number.isFinite(e.clientX)) last = next(e.clientX)
      stop()
      setDragPx(null)
      setWidthPx(last, true)
    }
    const stop = (): void => {
      window.removeEventListener("pointermove", onMove)
      window.removeEventListener("pointerup", onUp)
      window.removeEventListener("pointercancel", onUp)
      drag.current = null
    }
    window.addEventListener("pointermove", onMove)
    window.addEventListener("pointerup", onUp)
    window.addEventListener("pointercancel", onUp)
    drag.current = { stop }
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const step = event.shiftKey ? SIDE_PANEL_KEY_STEP_PX * 4 : SIDE_PANEL_KEY_STEP_PX
    let px: number
    switch (event.key) {
      // The handle is on the left edge: left widens, right narrows.
      case "ArrowLeft":
        px = currentPx() + step
        break
      case "ArrowRight":
        px = currentPx() - step
        break
      case "Home":
        px = SIDE_PANEL_MIN_PX
        break
      case "End":
        px = SIDE_PANEL_MAX_PX
        break
      default:
        return
    }
    event.preventDefault()
    setWidthPx(px, true)
  }

  const header = (
    <div data-slot="app-shell-side-panel-header" className="flex shrink-0 justify-end border-b p-1">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        data-slot="app-shell-side-panel-close"
        aria-label={t("appShell.closePanel")}
        onClick={close}
      >
        {renderIcon("close", { size: 16 })}
      </Button>
    </div>
  )

  const heightStyle = { top: topBarHeight, height: `calc(100vh - ${topBarHeight}px)` }

  return (
    <>
      {isMobile && isOpen ? (
        <div
          data-slot="app-shell-side-panel-backdrop"
          aria-hidden="true"
          className="bg-background/80 fixed inset-x-0 bottom-0 z-48 backdrop-blur-sm"
          style={{ top: topBarHeight }}
          onClick={close}
        />
      ) : null}
      <aside
        id={asideId}
        ref={asideRef}
        hidden={!isOpen}
        aria-label={t("appShell.sidePanel")}
        data-slot="app-shell-side-panel"
        data-state={isOpen ? "open" : "closed"}
        data-mobile={String(isMobile)}
        className={cn(
          "bg-surface text-surface-foreground border-divider flex flex-col border-l",
          isMobile ? "fixed right-0 z-49 shadow-lg" : "sticky shrink-0"
        )}
        style={
          {
            ...heightStyle,
            "--app-shell-side-panel-width": length,
            width: isMobile
              ? "min(var(--app-shell-side-panel-width), 100vw)"
              : `clamp(${SIDE_PANEL_MIN_PX}px, var(--app-shell-side-panel-width), ${SIDE_PANEL_MAX_PX}px)`,
          } as CSSProperties
        }
      >
        {isMobile ? null : (
          <div
            role="separator"
            aria-orientation="vertical"
            tabIndex={0}
            aria-label={t("appShell.resizePanel")}
            aria-controls={asideId}
            aria-valuenow={currentPx()}
            aria-valuemin={SIDE_PANEL_MIN_PX}
            aria-valuemax={SIDE_PANEL_MAX_PX}
            data-slot="app-shell-side-panel-resize"
            className="hover:bg-border focus-visible:ring-ring/50 absolute inset-y-0 -left-[3px] z-10 w-1.5 cursor-col-resize touch-none outline-none focus-visible:ring-[3px]"
            onPointerDown={onPointerDown}
            onKeyDown={onKeyDown}
          />
        )}
        {header}
        <div
          data-slot="app-shell-side-panel-content"
          className="flex min-h-0 flex-1 flex-col overflow-auto"
        >
          {children}
        </div>
      </aside>
    </>
  )
}
