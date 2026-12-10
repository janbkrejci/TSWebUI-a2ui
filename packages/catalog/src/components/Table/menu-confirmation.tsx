/**
 * The confirmation dialog of a Table `rowMenu` / `bulkMenu` item, the same dialog
 * as the Button `confirmation` (catalog.md C18): the footer buttons with the default Cancel /
 * Confirm pair (D36), grouped left, center and right. One instance per Table, never per row (R5).
 * A confirm button calls `onConfirm` (the Table then dispatches the payload captured when the item
 * was chosen); a button without confirm dispatches its own action, if any (D35), and closes.
 * Escape and the overlay close the dialog without dispatching.
 */

import type { Action } from "@tswebui/protocol/types"
import { type ReactNode, useRef } from "react"
import { cn } from "../../lib/cn"
import { useT } from "../../runtime/strings"
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../../ui/alert-dialog"
import {
  type ConfirmationButtonSpec,
  groupByPosition,
  normalizeConfirmationButtons,
} from "../Button/confirmation"
import { buttonClasses } from "../Button/variants"

const GROUP_CLASSES = "flex items-center gap-2"

export interface MenuConfirmationProps {
  /** The item's `confirmation` (resolved props: title, text, buttons). */
  readonly config: Record<string, unknown>
  readonly onConfirm: () => void
  /** Closes the dialog without dispatching the item. */
  readonly onCancel: () => void
  /** Dispatches a non-confirm button's own action. */
  readonly onOwnAction: (action: Action) => void
}

export function MenuConfirmation({
  config,
  onConfirm,
  onCancel,
  onOwnAction,
}: MenuConfirmationProps): ReactNode {
  const t = useT()
  const contentRef = useRef<HTMLDivElement>(null)
  const groups = groupByPosition(normalizeConfirmationButtons(config.buttons, t))
  const onButton = (spec: ConfirmationButtonSpec): void => {
    if (spec.confirm) {
      onConfirm()
      return
    }
    onCancel()
    if (spec.action !== undefined) onOwnAction(spec.action)
  }
  const renderGroup = (specs: readonly ConfirmationButtonSpec[]): ReactNode[] =>
    specs.map((spec) => (
      <button
        key={spec.index}
        type="button"
        data-slot="confirmation-button"
        data-variant={spec.variant}
        {...(spec.confirm ? { "data-confirm": "" } : {})}
        className={buttonClasses(spec.variant, "md")}
        onClick={() => onButton(spec)}
      >
        {spec.label}
      </button>
    ))
  return (
    <AlertDialog
      open
      onOpenChange={(next) => {
        if (!next) onCancel()
      }}
    >
      <AlertDialogContent
        ref={contentRef}
        data-table-menu-confirmation=""
        className="max-w-2xl"
        onOpenAutoFocus={(event) => {
          // No AlertDialogCancel here: focus the first non-confirm button, else the first one.
          event.preventDefault()
          const root = contentRef.current
          const target =
            root?.querySelector<HTMLElement>(
              '[data-slot="confirmation-button"]:not([data-confirm])'
            ) ?? root?.querySelector<HTMLElement>('[data-slot="confirmation-button"]')
          target?.focus()
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>
            {typeof config.title === "string" ? config.title : ""}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {typeof config.text === "string" ? config.text : ""}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="flex w-full flex-row items-center justify-between gap-2 sm:justify-between">
          <div data-slot="confirmation-left" className={GROUP_CLASSES}>
            {renderGroup(groups.left)}
          </div>
          <div data-slot="confirmation-center" className={GROUP_CLASSES}>
            {renderGroup(groups.center)}
          </div>
          <div data-slot="confirmation-right" className={cn(GROUP_CLASSES, "sm:justify-end")}>
            {renderGroup(groups.right)}
          </div>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
