/**
 * `FieldShell`: the shared frame of a form field (catalog.md §2.1), ported from TSWebUI
 * `ts-form/ts-form-field.tsx`. Three slots keep fields aligned in a grid: a `min-h-6` label slot
 * aligned to the bottom, the control, and a message slot. The label is 4px above the control and
 * the message 4px below it, whatever the control is; a control brings no outer space of its own.
 * Dense: an empty message slot is 4px, so a field row is about
 * 64px (24 label + 36 control + 4). Fields in one row stay aligned, because every label slot and
 * control starts at the same offset; a message grows only its own row, pushing the rows below.
 *
 * The label turns `text-destructive` when the field is invalid. A required field shows `*`
 * (aria-hidden) plus a screen-reader-only "(required)". With `hideLabel` the label slot stays empty
 * and the label moves to the control's `aria-label`. The control spreads `field.controlProps`
 * (id and ARIA) and `field.elementRef`; its red border is the component's job through
 * `aria-invalid:border-destructive`.
 */
import type { ReactNode } from "react"
import { cn } from "../lib/cn"
import { useT } from "../runtime/strings/index"
import { Label } from "../ui/label"
import type { FieldState } from "./useField"

/** The label and message slots; a control without a FieldShell gets them as empty spacers. */
export const LABEL_SLOT_CLASS = "min-h-6"
export const MESSAGE_SLOT_CLASS = "min-h-1"

/**
 * The row of an inline control and its label (CheckBox, Switch): the first 16px line is centred on
 * the inputs beside it, a wrapped label grows down. The message slot takes over the space below, so
 * the field is as high as an input's (with its 4px message slot).
 */
export const INLINE_ROW_CLASS = "flex items-start gap-2 pt-[calc((var(--control-height)-1rem)/2)]"
const INLINE_MESSAGE_SLOT_CLASS = "min-h-[calc(0.25rem+(var(--control-height)-1rem)/2)]"

/** The part of a field state the frame reads; any `FieldState<E>` satisfies it. */
export type FieldShellState = Pick<
  FieldState,
  "ids" | "label" | "hideLabel" | "required" | "invalid" | "message"
>

export interface FieldShellProps {
  field: FieldShellState
  /** The control; it spreads `field.controlProps` and `field.elementRef`. */
  children?: ReactNode
  className?: string | undefined
  /** CheckBox/Switch render their label inline: the shell keeps only an empty label slot. */
  inlineLabel?: boolean | undefined
}

export function FieldShell(props: FieldShellProps): ReactNode {
  const { field, children, className, inlineLabel = false } = props
  const t = useT()
  const { ids, message } = field
  const showLabel = !field.hideLabel && !inlineLabel
  return (
    <div className={cn("space-y-0", className)} data-field={ids.control}>
      {showLabel ? (
        <div className={cn("flex items-end", LABEL_SLOT_CLASS)}>
          <Label
            id={ids.label}
            htmlFor={ids.control}
            className={cn("pb-1 leading-tight", field.invalid && "text-destructive")}
          >
            {field.label}
            {field.required && (
              <>
                {" "}
                <span aria-hidden="true">*</span>
                <span className="sr-only">{t("form.required")}</span>
              </>
            )}
          </Label>
        </div>
      ) : (
        <div className={LABEL_SLOT_CLASS} aria-hidden="true" />
      )}
      {children}
      <div className={inlineLabel ? INLINE_MESSAGE_SLOT_CLASS : MESSAGE_SLOT_CLASS}>
        {message !== undefined && (
          <p
            id={ids.message}
            className={cn(
              "pt-1 text-xs leading-tight",
              message.kind === "error"
                ? "text-destructive"
                : message.kind === "warning"
                  ? "text-warning"
                  : "text-muted-foreground"
            )}
          >
            {message.text}
          </p>
        )}
      </div>
    </div>
  )
}
