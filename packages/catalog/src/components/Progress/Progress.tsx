import type { WidgetProps } from "@tswebui/renderer/react"
import type { ProgressDef } from "@tswebui/schemas/components/Progress/schema"
import { formatPercent } from "@tswebui/schemas/runtime/format"
import type { ToneT } from "@tswebui/schemas/schema/common"
import { type ReactNode, useId } from "react"
import { cn } from "../../lib/cn"
import { useLocale } from "../../runtime/locale"
import { useT } from "../../runtime/strings"

/** Indicator token class per tone (X9). Written out literally so Tailwind can scan them. */
export const PROGRESS_TONE_CLASSES: Record<ToneT, string> = {
  neutral: "bg-primary",
  info: "bg-info",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-destructive",
}

/** Clamps a resolved value to 0..1; non-numbers and non-finite numbers give 0. */
export function clampFraction(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0
  return Math.min(1, Math.max(0, value))
}

/** Converts a resolved value to display text: strings as is, numbers and booleans via String. */
function toDisplayString(value: unknown): string {
  if (typeof value === "string") return value
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  return ""
}

/** The non-empty `accessibility.label`, or null. */
function labelOf(accessibility: unknown): string | null {
  if (typeof accessibility !== "object" || accessibility === null) return null
  const label = (accessibility as { label?: unknown }).label
  return typeof label === "string" && label !== "" ? label : null
}

/** Progress (C48): a token-coloured bar for a fraction 0..1 or an indeterminate busy state. */
export function Progress({ props }: WidgetProps<ProgressDef>): ReactNode {
  const locale = useLocale()
  const t = useT()
  const labelId = useId()

  const fraction = clampFraction(props.value as unknown)
  const percent = Math.round(fraction * 100)
  const indeterminate = (props.indeterminate as unknown) === true
  const toneProp: unknown = props.tone
  const tone: ToneT =
    typeof toneProp === "string" && Object.hasOwn(PROGRESS_TONE_CLASSES, toneProp)
      ? (toneProp as ToneT)
      : "info"
  const label = toDisplayString(props.label as unknown)
  const showPercent = (props.showValue as unknown) === true && !indeterminate
  const showHeader = label !== "" || showPercent

  const a11yLabel = labelOf((props as { accessibility?: unknown }).accessibility)
  const name =
    a11yLabel !== null
      ? { "aria-label": a11yLabel }
      : label !== ""
        ? { "aria-labelledby": labelId }
        : { "aria-label": t("common.loading") }

  return (
    <div
      data-slot="progress"
      data-tone={tone}
      data-indeterminate={indeterminate ? "true" : undefined}
      className="flex w-full min-w-0 flex-col gap-1.5"
    >
      {showHeader ? (
        <div className="flex items-center justify-between gap-2 text-sm">
          <span
            id={labelId}
            data-slot="progress-label"
            className="min-w-0 truncate text-foreground"
          >
            {label}
          </span>
          {showPercent ? (
            <span
              data-slot="progress-value"
              className="shrink-0 text-muted-foreground tabular-nums"
            >
              {formatPercent(fraction, locale, 0)}
            </span>
          ) : null}
        </div>
      ) : null}
      <div
        role="progressbar"
        data-slot="progress-track"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={indeterminate ? undefined : percent}
        {...name}
        className="relative h-2 w-full overflow-hidden rounded-full bg-muted"
      >
        <div
          data-slot="progress-indicator"
          className={cn(
            "h-full rounded-full",
            PROGRESS_TONE_CLASSES[tone],
            indeterminate
              ? "w-full animate-pulse motion-reduce:animate-none"
              : "transition-[width] duration-300 motion-reduce:transition-none"
          )}
          style={indeterminate ? undefined : { width: `${fraction * 100}%` }}
        />
      </div>
    </div>
  )
}
