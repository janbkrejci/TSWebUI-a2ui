import type { WidgetProps } from "@tswebui/renderer/react"
import type { AvatarDef, AvatarSize } from "@tswebui/schemas/components/Avatar/schema"
import { INITIALS_LIGHTNESS_THRESHOLD } from "@tswebui/schemas/skin/contrast"
import { type ReactNode, useState } from "react"
import { cn } from "../../lib/cn"
import { renderIcon } from "../../runtime/icons"
import { useT } from "../../runtime/strings"
import { safeImageUrl } from "../Image/url"
import { labelOf } from "../Video/url"

/** Box and font size per size; the font is 40 % of the box (catalog.md C47). */
export const SIZE_CLASSES: Record<AvatarSize, string> = {
  sm: "size-6 text-[10px]",
  md: "size-8 text-[13px]",
  lg: "size-10 text-[16px]",
}

/** Icon size per size: 50 % of the box. */
export const ICON_SIZES: Record<AvatarSize, number> = { sm: 12, md: 16, lg: 20 }

/** Stable non-negative string hash (1:1 port of Omnibus `hashName`). */
export function hashName(s: string): number {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  return Math.abs(h)
}

/** First letters of up to two words, upper-cased. Keeps surrogate pairs whole. */
export function initialsOf(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .filter((word) => word !== "")
    .slice(0, 2)
    .map((word) => Array.from(word)[0] ?? "")
    .join("")
    .toUpperCase()
}

/** Chart token index 1..6 for a name. */
export function chartIndex(name: string): number {
  return (hashName(name) % 6) + 1
}

/** Returns `value` when it is a key of `map`, otherwise `fallback` (guards unvalidated input). */
function pick<K extends string>(map: Record<K, string>, value: unknown, fallback: K): K {
  return typeof value === "string" && Object.hasOwn(map, value) ? (value as K) : fallback
}

const BASE =
  "inline-flex shrink-0 select-none items-center justify-center overflow-hidden rounded-full"

/** Avatar (C47): an image, initials on a chart colour, or a person icon. */
export function Avatar({ props }: WidgetProps<AvatarDef>): ReactNode {
  const t = useT()
  const [failedSrc, setFailedSrc] = useState<string>()
  const rawName = props.name as unknown
  const name = typeof rawName === "string" ? rawName : ""
  const src = safeImageUrl(props.src as unknown)
  const size: AvatarSize = pick<AvatarSize>(SIZE_CLASSES, props.size, "md")
  const label =
    name.trim() !== ""
      ? name
      : (labelOf((props as { accessibility?: unknown }).accessibility) ?? t("avatar.unknown"))

  if (src !== null && failedSrc !== src) {
    return (
      <img
        key={src}
        src={src}
        alt={label}
        data-slot="avatar"
        className={cn("inline-block shrink-0 rounded-full object-cover", SIZE_CLASSES[size])}
        onError={() => setFailedSrc(src)}
      />
    )
  }

  const initials = initialsOf(name)
  if (initials === "") {
    return (
      <span
        role="img"
        aria-label={label}
        data-slot="avatar"
        className={cn(BASE, "bg-muted text-muted-foreground", SIZE_CLASSES[size])}
      >
        {renderIcon("person", { size: ICON_SIZES[size] })}
      </span>
    )
  }

  const idx = chartIndex(name)
  return (
    <span
      role="img"
      aria-label={label}
      data-slot="avatar"
      data-chart={idx}
      className={cn(BASE, "font-label leading-none", SIZE_CLASSES[size])}
      style={{
        backgroundColor: `var(--chart-${idx})`,
        // Contrasting foreground derived from the chart token: white on dark, black on light.
        color: `oklch(from var(--chart-${idx}) clamp(0, (${INITIALS_LIGHTNESS_THRESHOLD} - l) * 1000, 1) 0 0)`,
      }}
    >
      <span aria-hidden="true">{initials}</span>
    </span>
  )
}
