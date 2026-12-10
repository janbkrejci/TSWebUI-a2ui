import type { WidgetProps } from "@tswebui/renderer/react"
import { BADGE_VARIANTS, type BadgeVariant } from "@tswebui/schemas/components/Badge/constants"
import type { BadgeDef } from "@tswebui/schemas/components/Badge/schema"
import type { ToneT } from "@tswebui/schemas/schema/common"
import type { ReactNode } from "react"
import { getIcon, renderIcon } from "../../runtime/icons"
import { Badge as UiBadge } from "../../ui/badge"

/**
 * Token classes per tone × variant (X9). Every string is written out literally so Tailwind
 * can scan it; `danger` uses the destructive tokens.
 */
export const BADGE_CLASSES: Record<ToneT, Record<BadgeVariant, string>> = {
  neutral: {
    solid: "border-transparent bg-primary text-primary-foreground",
    soft: "border-transparent bg-muted text-muted-foreground",
    outline: "border-border bg-transparent text-foreground",
  },
  info: {
    solid: "border-transparent bg-info text-info-foreground",
    soft: "border-transparent bg-info/15 text-info",
    outline: "border-info bg-transparent text-info",
  },
  success: {
    solid: "border-transparent bg-success text-success-foreground",
    soft: "border-transparent bg-success/15 text-success",
    outline: "border-success bg-transparent text-success",
  },
  warning: {
    solid: "border-transparent bg-warning text-warning-foreground",
    soft: "border-transparent bg-warning/15 text-warning",
    outline: "border-warning bg-transparent text-warning",
  },
  danger: {
    solid: "border-transparent bg-destructive text-destructive-foreground",
    soft: "border-transparent bg-destructive/15 text-destructive",
    outline: "border-destructive bg-transparent text-destructive",
  },
}

/** Converts a resolved value to display text: strings as is, numbers and booleans via String. */
function toDisplayString(value: unknown): string {
  if (typeof value === "string") return value
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  return ""
}

/** Badge (C07): a pill label coloured by tone and variant, with an optional dot and icon. */
export function Badge({ props }: WidgetProps<BadgeDef>): ReactNode {
  const toneProp: unknown = props.tone
  const variantProp: unknown = props.variant
  const tone: ToneT =
    typeof toneProp === "string" && Object.hasOwn(BADGE_CLASSES, toneProp)
      ? (toneProp as ToneT)
      : "neutral"
  const variant: BadgeVariant =
    typeof variantProp === "string" && (BADGE_VARIANTS as readonly string[]).includes(variantProp)
      ? (variantProp as BadgeVariant)
      : "soft"

  const iconName: unknown = props.icon
  const Lucide = getIcon(iconName)
  // Unknown name: reuse the registry's warn-once-per-name, then render no icon.
  if (Lucide === null && typeof iconName === "string" && iconName !== "") renderIcon(iconName)

  return (
    <UiBadge className={BADGE_CLASSES[tone][variant]} data-tone={tone} data-variant={variant}>
      {props.dot === true ? (
        <span
          data-slot="badge-dot"
          aria-hidden="true"
          className="size-1.5 shrink-0 rounded-full bg-current"
        />
      ) : null}
      {Lucide !== null ? (
        <Lucide size={12} aria-hidden="true" focusable="false" data-slot="icon" />
      ) : null}
      {toDisplayString(props.text)}
    </UiBadge>
  )
}
