import type { WidgetProps } from "@tswebui/renderer/react"
import {
  DIVIDER_AXES,
  DIVIDER_LABEL_ALIGNS,
  type DividerAxis,
  type DividerLabelAlign,
} from "@tswebui/schemas/components/Divider/constants"
import type { DividerDef } from "@tswebui/schemas/components/Divider/schema"
import type { ReactNode } from "react"
import { cn } from "../../lib/cn"
import { Separator } from "../../ui/separator"

/** Returns `value` when it is one of `values`, otherwise `fallback`. */
function pick<T extends string>(value: unknown, values: readonly T[], fallback: T): T {
  return typeof value === "string" && (values as readonly string[]).includes(value)
    ? (value as T)
    : fallback
}

/** Converts a resolved value to display text: strings as is, numbers and booleans via String. */
function toDisplayString(value: unknown): string {
  if (typeof value === "string") return value
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  return ""
}

/**
 * Divider (C17): a horizontal or vertical rule. The root element is the one semantic separator
 * (`role="separator"` with an explicit `aria-orientation`); the drawn line is the decorative
 * shadcn Separator. A label is shown only on horizontal dividers.
 */
export function Divider({ props }: WidgetProps<DividerDef>): ReactNode {
  const axis: DividerAxis = pick(props.axis, DIVIDER_AXES, "horizontal")
  const labelAlign: DividerLabelAlign = pick(props.labelAlign, DIVIDER_LABEL_ALIGNS, "center")

  if (axis === "vertical") {
    // No fixed height: inside a Row with align: stretch the root takes the row's height, and the
    // line stretches with it (the vertical h-full of the primitive is replaced, because h-full
    // collapses without a definite parent height).
    return (
      <div
        data-slot="divider"
        data-axis="vertical"
        role="separator"
        aria-orientation="vertical"
        className="flex self-stretch px-2"
      >
        <Separator
          orientation="vertical"
          className="self-stretch data-[orientation=vertical]:h-auto"
        />
      </div>
    )
  }

  const label = toDisplayString(props.label)
  const hasLabel = label !== ""

  // A separator's children are presentational, so the label's accessible name is aria-label.
  const rootProps = {
    "data-slot": "divider",
    "data-axis": "horizontal",
    "data-label-align": hasLabel ? labelAlign : undefined,
    role: "separator",
    "aria-orientation": "horizontal",
    "aria-label": hasLabel ? label : undefined,
    className: "w-full py-2",
  } as const

  if (!hasLabel) {
    return (
      <div {...rootProps}>
        <Separator />
      </div>
    )
  }

  if (labelAlign === "center") {
    // TS separator widget look: an uppercase label over the middle of the line.
    return (
      <div {...rootProps}>
        <div className="relative">
          <div data-slot="divider-line" className="absolute inset-0 flex items-center">
            <Separator />
          </div>
          <div
            data-slot="divider-label-row"
            className="relative flex justify-center text-xs uppercase"
          >
            <span
              data-slot="divider-label"
              className="bg-background px-2 font-label text-muted-foreground"
            >
              {label}
            </span>
          </div>
        </div>
      </div>
    )
  }

  // TS layout separator look: a small heading above the line. A div instead of the TS h4,
  // because a heading inside a separator is presentational and would break the heading order.
  return (
    <div {...rootProps}>
      <div
        data-slot="divider-label"
        className={cn(
          "mb-2 text-sm font-label text-muted-foreground",
          labelAlign === "end" ? "text-end" : "text-start"
        )}
      >
        {label}
      </div>
      <Separator />
    </div>
  )
}
