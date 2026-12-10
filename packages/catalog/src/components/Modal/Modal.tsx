import type { WidgetProps } from "@tswebui/renderer/react"
import { MODAL_SIZES, type ModalSize } from "@tswebui/schemas/components/Modal/constants"
import type { ModalDef } from "@tswebui/schemas/components/Modal/schema"
import { Dialog as DialogPrimitive } from "radix-ui"
import { type ReactNode, useRef, useState } from "react"
import { cn } from "../../lib/cn"
import { renderIcon } from "../../runtime/icons"
import { OverlayLayer, overlayZIndex } from "../../runtime/overlay"
import { useT } from "../../runtime/strings"
import {
  DIALOG_CLOSE_CLASS,
  DIALOG_FRAME_CLASS,
  DIALOG_PANEL_CLASS,
  Dialog,
  DialogClose,
  DialogDescription,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
} from "../../ui/dialog"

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

const toSize = (value: unknown): ModalSize =>
  (MODAL_SIZES as readonly unknown[]).includes(value) ? (value as ModalSize) : "md"

/** Max width from 640px up (24/32/48/64rem/98vw); below 640px the box is full width. */
const SIZE_CLASS: Readonly<Record<ModalSize, string>> = {
  sm: "sm:max-w-sm",
  md: "sm:max-w-lg",
  lg: "sm:max-w-3xl",
  xl: "sm:max-w-5xl",
  full: "sm:max-w-[98vw]",
}

/** Positioning wrapper: bottom sheet below 640px, centered from 640px up. */
const POSITION_CLASS = "fixed inset-0 flex items-end justify-center sm:items-center sm:p-4"

/**
 * Modal (C16): a Radix dialog opened by a click inside its trigger or by its two-way `open`.
 * A user close (X, Escape, backdrop) writes `open=false` first and then fires `closeAction`;
 * an agent close (data write) fires nothing. Radix provides the focus trap and focus return (B33).
 */
export function Modal({ props, api }: WidgetProps<ModalDef>): ReactNode {
  const t = useT()
  const bound = api.isBound("open")
  const literal = props.open === true

  // Unbound: local state seeded from the literal; a changed literal re-seeds it.
  const [local, setLocal] = useState<boolean>(literal)
  const [seed, setSeed] = useState<boolean>(literal)
  if (!bound && seed !== literal) {
    setSeed(literal)
    setLocal(literal)
  }

  const open = bound ? literal : local
  const dismissible = props.dismissible !== false
  const size = toSize(props.size)
  const title = toDisplayString(props.title)
  const description = toDisplayString(props.description)
  const trigger: unknown = props.trigger
  const content: unknown = props.content

  // No stopPropagation or preventDefault: the trigger's own click handler (its action) runs
  // first and the click then bubbles here (S17).
  const openFromTrigger = (): void => {
    if (open) return
    setLocal(true)
    if (bound) api.write("open", true)
  }

  const userClose = (): void => {
    setLocal(false)
    // Write before dispatch, so a context bound to the open path sees false (OB order).
    if (bound) api.write("open", false)
    if (props.closeAction !== undefined) void api.dispatch(props.closeAction)
  }

  // Radix modal content returns focus to its DialogTrigger, which Modal does not use (the trigger
  // is any component), so the element focused before opening is kept and refocused on close.
  const returnFocus = useRef<HTMLElement | null>(null)
  const rememberFocus = (): void => {
    const active = document.activeElement
    returnFocus.current = active instanceof HTMLElement && active !== document.body ? active : null
  }
  const restoreFocus = (event: Event): void => {
    const target = returnFocus.current
    returnFocus.current = null
    if (target === null || !target.isConnected) return
    event.preventDefault()
    target.focus()
  }

  const block = (event: Event): void => {
    if (!dismissible) event.preventDefault()
  }

  return (
    <>
      <div data-slot="modal-trigger" className="contents" onClick={openFromTrigger}>
        {typeof trigger === "string" && trigger !== "" ? api.renderChild(trigger) : null}
      </div>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          // Opening comes only from the trigger or the data model.
          if (!next) userClose()
        }}
      >
        <DialogPortal>
          <DialogOverlay style={{ zIndex: overlayZIndex("modal") }} />
          <div className={POSITION_CLASS} style={{ zIndex: overlayZIndex("modal") }}>
            <DialogPrimitive.Content
              data-slot="modal-content"
              data-size={size}
              className={cn(DIALOG_FRAME_CLASS, SIZE_CLASS[size])}
              {...(description === "" ? { "aria-describedby": undefined } : {})}
              onOpenAutoFocus={rememberFocus}
              onCloseAutoFocus={restoreFocus}
              onEscapeKeyDown={block}
              onPointerDownOutside={block}
              onInteractOutside={block}
            >
              <OverlayLayer kind="modal" open={open}>
                <div
                  data-slot="modal-panel"
                  className={cn(
                    DIALOG_PANEL_CLASS,
                    "grid overflow-y-auto rounded-b-none sm:rounded-b-lg"
                  )}
                >
                  {title === "" && description === "" ? (
                    <DialogTitle className="sr-only">
                      {accessibilityLabel(props) ?? t("modal.dialog")}
                    </DialogTitle>
                  ) : (
                    <DialogHeader className="pr-8">
                      <DialogTitle className={title === "" ? "sr-only" : undefined}>
                        {title !== "" ? title : (accessibilityLabel(props) ?? t("modal.dialog"))}
                      </DialogTitle>
                      {description !== "" ? (
                        <DialogDescription>{description}</DialogDescription>
                      ) : null}
                    </DialogHeader>
                  )}
                  <div
                    data-slot="modal-body"
                    // Without a title the close button stands beside the body's first line.
                    className={cn(
                      "min-w-0",
                      dismissible && title === "" && description === "" && "pr-8"
                    )}
                  >
                    {typeof content === "string" && content !== ""
                      ? api.renderChild(content)
                      : null}
                  </div>
                  {dismissible ? (
                    <DialogClose className={DIALOG_CLOSE_CLASS} aria-label={t("common.close")}>
                      {renderIcon("close", { size: 16 })}
                    </DialogClose>
                  ) : null}
                </div>
              </OverlayLayer>
            </DialogPrimitive.Content>
          </div>
        </DialogPortal>
      </Dialog>
    </>
  )
}
