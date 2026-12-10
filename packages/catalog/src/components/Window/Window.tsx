import { useWindowLayer, type WidgetProps } from "@tswebui/renderer/react"
import { WINDOW_STATES, type WindowState } from "@tswebui/schemas/components/Window/constants"
import type { WindowDef } from "@tswebui/schemas/components/Window/schema"
import {
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"
import { createPortal } from "react-dom"
import { Rnd, type RndDragCallback, type RndResizeCallback } from "react-rnd"
import { cn } from "../../lib/cn"
import { renderIcon } from "../../runtime/icons"
import { OVERLAY_Z_INDEX, OverlayLayer, overlayZIndex } from "../../runtime/overlay"
import { useT } from "../../runtime/strings"
import { usePortalContainer } from "../../ui/portal-container"
import {
  cascadeOrigin,
  centerRect,
  clampDrag,
  clampResize,
  fitHeight,
  keepVisible,
  MINIMIZED_HEIGHT,
  MINIMIZED_WIDTH,
  measureContent,
  type Point,
  type Rect,
  type Size,
} from "./geometry"
import { windowStackFor } from "./windowStack"

/** Converts a resolved value to display text: strings as is, numbers and booleans via String. */
function toDisplayString(value: unknown): string {
  if (typeof value === "string") return value
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  return ""
}

/** Reads the `accessibility.label` of ComponentCommon. */
function accessibilityLabel(props: unknown): string | undefined {
  const accessibility = (props as { accessibility?: unknown }).accessibility
  if (accessibility === null || typeof accessibility !== "object") return undefined
  const label = (accessibility as { label?: unknown }).label
  return typeof label === "string" && label !== "" ? label : undefined
}

/** Unknown or missing values map to `normal`. */
export const toWindowState = (value: unknown): WindowState =>
  (WINDOW_STATES as readonly unknown[]).includes(value) ? (value as WindowState) : "normal"

const num = (value: unknown, fallback: number): number =>
  typeof value === "number" && Number.isFinite(value) ? value : fallback

const TABBABLE =
  'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'

/** Tabbable elements inside `root`, skipping content under a `hidden` ancestor. */
function tabbables(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(TABBABLE)].filter(
    (el) => el.closest("[hidden]") === null
  )
}

const BUTTON_CLASS =
  "text-muted-foreground hover:bg-accent hover:text-accent-foreground focus-visible:ring-ring inline-flex size-6 shrink-0 items-center justify-center rounded-sm outline-none focus-visible:ring-2"

const stop = (event: { stopPropagation(): void }): void => event.stopPropagation()

/**
 * Window (C46): a floating window portaled into the window layer (inline when there is no
 * layer), with two-way `open` and `state`, title buttons (B10), a per-layer z-order (B50) and
 * `modal` (backdrop, focus trap, Escape, D18, D23).
 * A react-rnd frame drags by the title bar and resizes in normal state; drag and resize stops
 * clamp to the parent, maximized follows the parent size, and center and fit-to-content adjust
 * the client-local rectangle. A window without x and y cascades by 24 px per open auto-placed
 * window of the layer; Ctrl+F6 (Ctrl+Shift+F6) moves focus to the next (previous) non-modal
 * window in open order and raises it (D31); Tab cycles inside every window (architecture §7.3).
 * A modal window portals, together with its backdrop, into its own fixed full-viewport host on
 * `document.body` at the modal z level (like the catalog Modal), so the backdrop dims the whole
 * viewport, shell included, and its geometry is relative to the viewport; it still shares the
 * window stack of its layer.
 * The frame is transformed and clips, so popovers and dialogs opened inside a window portal outside
 * it: into the surrounding overlay layer, of a modal window into its own host beside the frame. Without x and y it takes no cascade slot and is centred on the
 * viewport on every open.
 */
export function Window({ props, api }: WidgetProps<WindowDef>): ReactNode {
  const t = useT()
  const layer = useWindowLayer()
  const titleId = useId()
  const windowRef = useRef<HTMLDivElement>(null)
  const outerPortal = usePortalContainer()
  // Popups of a modal window: inside its fixed layer, outside its frame.
  const [modalPortal, setModalPortal] = useState<HTMLElement | null>(null)
  const modalPortalId = useId()

  // open (2W): unbound windows keep a local copy seeded from the literal.
  const openBound = api.isBound("open")
  const literalOpen = props.open !== false
  const [localOpen, setLocalOpen] = useState<boolean>(literalOpen)
  const [openSeed, setOpenSeed] = useState<boolean>(literalOpen)
  if (!openBound && openSeed !== literalOpen) {
    setOpenSeed(literalOpen)
    setLocalOpen(literalOpen)
  }
  const visible = openBound ? literalOpen : localOpen

  // state (2W): same seeding; a literal state is never written.
  const stateBound = api.isBound("state")
  const literalState = toWindowState(props.state)
  const [localState, setLocalState] = useState<WindowState>(literalState)
  const [stateSeed, setStateSeed] = useState<WindowState>(literalState)
  if (!stateBound && stateSeed !== literalState) {
    setStateSeed(literalState)
    setLocalState(literalState)
  }
  const state = stateBound ? literalState : localState

  const modal = props.modal === true
  const closable = props.closable !== false

  // Z-order: one stack per layer (document.body without a layer); the component is the key (B50).
  const stack = windowStackFor(layer ?? document.body)
  const key = `${api.surfaceId}\u0000${api.componentId}\u0000${api.scope}`
  const rank = useSyncExternalStore(stack.subscribe, () => stack.rank(key))
  const raise = useCallback(() => stack.raise(key, modal), [stack, key, modal])

  useEffect(() => {
    if (!visible) return
    stack.raise(key, modal)
    return () => stack.remove(key)
  }, [stack, key, modal, visible])

  // The root element is the Ctrl+F6 focus target of this window.
  useEffect(() => {
    const el = windowRef.current
    if (!visible || el === null) return
    return stack.attach(key, el)
  }, [stack, key, visible])

  const setState = (next: WindowState): void => {
    setLocalState(next)
    if (stateBound) api.write("state", next)
    raise()
  }

  const userClose = (): void => {
    // Write before dispatch, so a context bound to the open path sees false (architecture §7.3).
    if (openBound) api.write("open", false)
    if (props.closeAction !== undefined) void api.dispatch(props.closeAction)
    if (!openBound && props.closeAction === undefined) {
      setLocalOpen(false)
      console.info(
        `[tswebui-a2ui] Window "${api.componentId}" closed locally: bind open or set closeAction.`
      )
    }
  }

  const toggleMaximize = (): void => setState(state === "normal" ? "maximized" : "normal")

  // Geometry is client-local (architecture §7.3): props seed it once, nothing is written.
  const minWidth = num(props.minWidth, 200)
  const minHeight = num(props.minHeight, 100)
  // Cascade (architecture §7.3): only a window with neither x nor y takes a slot in its layer.
  const autoPlaced = props.x === undefined && props.y === undefined
  // A modal auto-placed window is centred on open instead of cascading.
  const cascades = autoPlaced && !modal
  const [rect, setRect] = useState<Rect>(() => {
    const origin = cascades
      ? cascadeOrigin(stack.claimCascade(key))
      : { x: num(props.x, 100), y: num(props.y, 100) }
    return { ...origin, width: num(props.width, 400), height: num(props.height, 300) }
  })
  useEffect(() => {
    if (!cascades) return
    stack.claimCascade(key)
    return () => stack.releaseCascade(key)
  }, [stack, key, cascades])
  const [minimizedPos, setMinimizedPos] = useState<Point | null>(null)
  const [parentSize, setParentSize] = useState<Size>({ width: 0, height: 0 })
  const [measured, setMeasured] = useState(false)
  const contentRef = useRef<HTMLDivElement>(null)
  const innerRef = useRef<HTMLDivElement>(null)

  /** Current size of the element the frame is positioned in (0×0 when not laid out). */
  const readParentSize = useCallback((): Size => {
    const parent = windowRef.current?.parentElement?.parentElement
    return parent == null
      ? { width: 0, height: 0 }
      : { width: parent.clientWidth, height: parent.clientHeight }
  }, [])

  /** Fit-to-content height, or null when the content has no layout (jsdom, display none). */
  const fittedHeight = useCallback(
    (top: number, parentHeight: number): number | null => {
      const content = contentRef.current
      const inner = innerRef.current
      if (content === null || inner === null) return null
      const metrics = measureContent(content, inner)
      if (metrics.contentHeight <= 0) return null
      return fitHeight({
        ...metrics,
        minHeight,
        maxHeight: parentHeight > 0 ? parentHeight - top : 0,
      })
    },
    [minHeight]
  )

  // Mount invisible, measure (autoFit), then fade in. Runs again when a closed window reopens.
  const autoFit = props.autoFit !== false
  const stateRef = useRef(state)
  stateRef.current = state
  useLayoutEffect(() => {
    if (!visible) {
      setMeasured(false)
      return
    }
    const normal = stateRef.current === "normal"
    const centre = modal && autoPlaced && normal
    if ((autoFit && normal) || centre) {
      const parent = readParentSize()
      setRect((r) => {
        // A centred modal is capped to the whole viewport height, then centred.
        const height = autoFit && normal ? fittedHeight(centre ? 0 : r.y, parent.height) : null
        const fitted = height === null ? r : { ...r, height }
        return centre ? centerRect(fitted, parent) : fitted
      })
    }
    setMeasured(true)
  }, [visible, autoFit, modal, autoPlaced, fittedHeight, readParentSize])

  // Parent ResizeObserver: maximized windows follow the parent size, normal ones stay visible.
  useLayoutEffect(() => {
    if (!visible) return
    const parent = windowRef.current?.parentElement?.parentElement
    if (parent == null) return
    const update = (): void => {
      const size = readParentSize()
      setParentSize((prev) =>
        prev.width === size.width && prev.height === size.height ? prev : size
      )
      if (size.width === 0 && size.height === 0) return
      setRect((r) => keepVisible(r, size, { minWidth, minHeight }))
      setMinimizedPos((p) => (p === null ? p : clampDrag(p, MINIMIZED_WIDTH, size)))
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(parent)
    return () => observer.disconnect()
  }, [visible, minWidth, minHeight, readParentSize])

  // Global user-select: none while dragging or resizing, restored after (and on unmount).
  const savedUserSelect = useRef<string | null>(null)
  const endInteraction = useCallback((): void => {
    if (savedUserSelect.current === null) return
    document.body.style.userSelect = savedUserSelect.current
    savedUserSelect.current = null
  }, [])
  useEffect(() => endInteraction, [endInteraction])
  const beginInteraction = (): void => {
    raise()
    if (savedUserSelect.current !== null) return
    savedUserSelect.current = document.body.style.userSelect
    document.body.style.userSelect = "none"
  }

  const onDragStop: RndDragCallback = (_event, data) => {
    endInteraction()
    const parent = readParentSize()
    if (state === "normal") {
      setRect((r) => ({ ...r, ...clampDrag({ x: data.x, y: data.y }, r.width, parent) }))
    } else if (state === "minimized") {
      setMinimizedPos(clampDrag({ x: data.x, y: data.y }, MINIMIZED_WIDTH, parent))
    }
  }

  const onResizeStop: RndResizeCallback = (_event, _dir, ref, _delta, position) => {
    endInteraction()
    const width = ref.offsetWidth || Number.parseFloat(ref.style.width) || rect.width
    const height = ref.offsetHeight || Number.parseFloat(ref.style.height) || rect.height
    setRect(
      clampResize({ x: position.x, y: position.y, width, height }, readParentSize(), {
        minWidth,
        minHeight,
      })
    )
  }

  const center = (): void => {
    raise()
    const parent = readParentSize()
    setRect((r) => centerRect(r, parent))
  }

  const fitToContent = (): void => {
    raise()
    const parent = readParentSize()
    setRect((r) => {
      const height = fittedHeight(r.y, parent.height)
      return height === null ? r : clampResize({ ...r, height }, parent, { minWidth, minHeight })
    })
  }

  // Modal focus trap: focus moves in on open, stays in, and returns on close.
  useEffect(() => {
    if (!visible || !modal) return
    const root = windowRef.current
    if (root === null) return
    const active = document.activeElement
    const previous = active instanceof HTMLElement && active !== document.body ? active : null
    const focusFirst = (): void => (tabbables(root)[0] ?? root).focus()
    if (!root.contains(document.activeElement)) focusFirst()
    // The modal layer holds the frame and the popups opened in it.
    const trap = root.closest('[data-slot="window-modal-layer"]') ?? root
    const onFocusIn = (event: FocusEvent): void => {
      if (event.target instanceof Node && !trap.contains(event.target)) focusFirst()
    }
    document.addEventListener("focusin", onFocusIn)
    return () => {
      document.removeEventListener("focusin", onFocusIn)
      if (previous?.isConnected === true) previous.focus()
    }
  }, [visible, modal])

  // Keys are handled by the innermost window only (stopPropagation for nested windows).
  // React events bubble here from popups outside the frame too; those keep their own keys.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.target instanceof Node && windowRef.current?.contains(event.target) !== true) return
    if (event.key === "F6" && event.ctrlKey) {
      event.preventDefault()
      event.stopPropagation()
      // The modal focus trap wins: no switching away from a modal window.
      if (modal) return
      const target = stack.next(key, event.shiftKey)
      if (target === undefined) return
      stack.element(target)?.focus()
      stack.raise(target)
      return
    }
    if (event.key !== "Tab") return
    const root = windowRef.current
    if (root === null) return
    event.stopPropagation()
    const items = tabbables(root)
    const first = items[0]
    const last = items[items.length - 1]
    if (first === undefined || last === undefined) {
      event.preventDefault()
      return
    }
    if (event.shiftKey && (document.activeElement === first || document.activeElement === root)) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }

  if (!visible) return null

  const title = toDisplayString(props.title)
  const child: unknown = props.child
  const zIndex = OVERLAY_Z_INDEX.window + Math.max(rank, 0)
  const restoreOrMaximize = state === "normal" ? "maximize" : "restore"
  const position: Point =
    state === "maximized"
      ? { x: 0, y: 0 }
      : state === "minimized"
        ? (minimizedPos ?? { x: rect.x, y: rect.y })
        : { x: rect.x, y: rect.y }
  const size =
    state === "maximized"
      ? { width: parentSize.width || "100%", height: parentSize.height || "100%" }
      : state === "minimized"
        ? { width: MINIMIZED_WIDTH, height: MINIMIZED_HEIGHT }
        : { width: rect.width, height: rect.height }

  const tree = (
    <>
      {modal ? (
        <div
          data-slot="window-backdrop"
          aria-hidden="true"
          className="bg-overlay/50 absolute inset-0"
          style={{ zIndex, pointerEvents: "auto" }}
        />
      ) : null}
      <Rnd
        className="transition-opacity duration-150 motion-reduce:transition-none"
        style={{ zIndex, pointerEvents: "auto", opacity: measured ? 1 : 0 }}
        position={position}
        size={size}
        minWidth={state === "normal" ? minWidth : undefined}
        minHeight={state === "normal" ? minHeight : undefined}
        dragHandleClassName="window-drag-handle"
        cancel='[data-slot="window-controls"]'
        disableDragging={state === "maximized"}
        enableResizing={state === "normal"}
        onDragStart={beginInteraction}
        onDragStop={onDragStop}
        onResizeStart={beginInteraction}
        onResizeStop={onResizeStop}
      >
        <div
          ref={windowRef}
          data-slot="window"
          data-state={state}
          data-modal={modal ? "true" : "false"}
          data-z-order={rank}
          role="dialog"
          aria-modal={modal ? true : undefined}
          aria-labelledby={titleId}
          aria-owns={modal ? modalPortalId : undefined}
          tabIndex={-1}
          className="bg-background text-foreground flex size-full flex-col overflow-hidden rounded-lg border shadow-lg outline-none"
          onMouseDownCapture={raise}
          onPointerDownCapture={raise}
          onFocusCapture={raise}
          onKeyDown={onKeyDown}
        >
          <div
            data-slot="window-titlebar"
            className="window-drag-handle bg-muted flex h-10 shrink-0 items-center gap-2 border-b px-3 select-none"
            onDoubleClick={() => (state === "minimized" ? setState("normal") : toggleMaximize())}
          >
            <span
              id={titleId}
              data-slot="window-title"
              className="min-w-0 flex-1 truncate text-sm font-label"
            >
              {title !== "" ? (
                title
              ) : (
                <span className="sr-only">{accessibilityLabel(props) ?? t("window.untitled")}</span>
              )}
            </span>
            <div
              data-slot="window-controls"
              className="flex shrink-0 items-center gap-1"
              onDoubleClick={stop}
            >
              {state === "normal" ? (
                <>
                  <button
                    type="button"
                    className={BUTTON_CLASS}
                    aria-label={t("window.centerOnScreen")}
                    title={t("window.centerOnScreen")}
                    onClick={center}
                  >
                    {renderIcon("locationOn", { size: 14 })}
                  </button>
                  <button
                    type="button"
                    className={BUTTON_CLASS}
                    aria-label={t("window.fitToContent")}
                    title={t("window.fitToContent")}
                    onClick={fitToContent}
                  >
                    {renderIcon("expandMore", { size: 14 })}
                  </button>
                </>
              ) : null}
              {state !== "minimized" ? (
                <button
                  type="button"
                  className={BUTTON_CLASS}
                  aria-label={t("window.minimize")}
                  onClick={() => setState("minimized")}
                >
                  {renderIcon("remove", { size: 14 })}
                </button>
              ) : null}
              <button
                type="button"
                className={BUTTON_CLASS}
                aria-label={t(`window.${restoreOrMaximize}`)}
                onClick={() => setState(state === "normal" ? "maximized" : "normal")}
              >
                {renderIcon(state === "normal" ? "stop" : "contentCopy", { size: 14 })}
              </button>
              {closable ? (
                <button
                  type="button"
                  className={cn(BUTTON_CLASS, "hover:bg-destructive/10 hover:text-destructive")}
                  aria-label={t("window.close")}
                  onClick={userClose}
                >
                  {renderIcon("close", { size: 14 })}
                </button>
              ) : null}
            </div>
          </div>
          <div
            ref={contentRef}
            data-slot="window-content"
            className="min-h-0 flex-1 overflow-auto p-3"
            hidden={state === "minimized"}
          >
            <div ref={innerRef} data-slot="window-content-inner">
              <OverlayLayer
                kind="window"
                open={modal}
                onEscape={modal ? userClose : undefined}
                container={modal ? modalPortal : (outerPortal ?? document.body)}
              >
                {typeof child === "string" && child !== "" ? api.renderChild(child) : null}
              </OverlayLayer>
            </div>
          </div>
        </div>
      </Rnd>
    </>
  )

  if (modal) {
    // The whole modal tree leaves the window layer: a backdrop above the shell must not cover
    // a frame left in the content region (TopBar z 50 > window z 40 + rank).
    return createPortal(
      <div
        data-slot="window-modal-layer"
        style={{
          position: "fixed",
          inset: 0,
          zIndex: overlayZIndex("modal"),
          pointerEvents: "none",
        }}
      >
        {tree}
        <div ref={setModalPortal} id={modalPortalId} style={{ pointerEvents: "auto" }} />
      </div>,
      document.body
    )
  }
  return layer === null ? tree : createPortal(tree, layer)
}
