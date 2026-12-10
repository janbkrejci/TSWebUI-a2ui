import type { WidgetProps } from "@tswebui/renderer/react"
import type { IconDef, IconSize, IconTone } from "@tswebui/schemas/components/Icon/schema"
import type { ReactNode } from "react"
import { cn } from "../../lib/cn"
import { DEFAULT_ICON_SIZE, getIcon, renderIcon } from "../../runtime/icons"

/** Pixel size per `size` value (catalog.md C03). */
export const ICON_SIZE_PX: Record<IconSize, number> = { xs: 12, sm: 16, md: 20, lg: 24 }

/** Colour token class per `tone` (X9). No tone inherits `currentColor`. */
export const ICON_TONE_CLASSES: Record<IconTone, string> = {
  neutral: "text-foreground",
  muted: "text-muted-foreground",
  info: "text-info",
  success: "text-success",
  warning: "text-warning",
  danger: "text-destructive",
}

/**
 * The SVG path of a `{svgPath}` name, or null for another name. `svgPath` is a DynamicString
 * (basic 1.0), so a binding or a call is resolved here; a value that does not resolve to a string
 * gives "" (nothing is drawn).
 */
function svgPathOf(name: unknown, resolve: (value: unknown) => unknown): string | null {
  if (typeof name !== "object" || name === null || Array.isArray(name)) return null
  if (!Object.hasOwn(name, "svgPath")) return null
  const path = (name as { svgPath?: unknown }).svgPath
  if (typeof path === "string") return path
  const resolved = resolve(path)
  return typeof resolved === "string" ? resolved : ""
}

function labelOf(accessibility: unknown): string | null {
  if (typeof accessibility !== "object" || accessibility === null) return null
  const label = (accessibility as { label?: unknown }).label
  return typeof label === "string" && label !== "" ? label : null
}

/** Icon (C03): a registry icon or a custom SVG path, decorative unless labelled. */
export function Icon({ props, api }: WidgetProps<IconDef>): ReactNode {
  const size: unknown = props.size
  const tone: unknown = props.tone
  const px =
    typeof size === "string" && Object.hasOwn(ICON_SIZE_PX, size)
      ? ICON_SIZE_PX[size as IconSize]
      : DEFAULT_ICON_SIZE
  const toneClass =
    typeof tone === "string" && Object.hasOwn(ICON_TONE_CLASSES, tone)
      ? ICON_TONE_CLASSES[tone as IconTone]
      : undefined
  const label = labelOf((props as { accessibility?: unknown }).accessibility)
  const common = {
    className: cn("inline-block shrink-0", toneClass),
    focusable: "false" as const,
    "data-slot": "icon",
    ...(label !== null
      ? { role: "img", "aria-label": label, "aria-hidden": undefined }
      : { "aria-hidden": true as const }),
  }

  const name: unknown = props.name
  const svgPath = svgPathOf(name, (value) => api.resolve<unknown>(value))
  if (svgPath !== null) {
    if (svgPath === "") return null
    return (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 24 24"
        width={px}
        height={px}
        fill="currentColor"
        {...common}
      >
        <path d={svgPath} />
      </svg>
    )
  }

  const Lucide = getIcon(name)
  if (Lucide !== null) return <Lucide size={px} {...common} />
  // Unknown name: reuse the registry's warn-once-per-name, then render nothing (OB).
  if (typeof name === "string" && name !== "") renderIcon(name)
  return null
}
