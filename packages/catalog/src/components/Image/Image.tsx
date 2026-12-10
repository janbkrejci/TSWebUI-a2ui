import type { WidgetProps } from "@tswebui/renderer/react"
import type { ImageDef, ImageFit, ImageVariant } from "@tswebui/schemas/components/Image/schema"
import { type ReactNode, useState } from "react"
import { cn } from "../../lib/cn"
import { renderIcon } from "../../runtime/icons"
import { useT } from "../../runtime/strings"
import { safeImageUrl } from "./url"

/** Size and shape per variant (catalog.md C02). */
export const VARIANT_CLASSES: Record<ImageVariant, string> = {
  icon: "size-6",
  avatar: "size-10 rounded-full",
  smallFeature: "size-[100px]",
  mediumFeature: "w-full max-w-[300px]",
  largeFeature: "w-full max-h-[400px]",
  header: "w-full h-[200px]",
}

/** CSS object-fit per `fit` value; `scaleDown` maps to `scale-down`. */
export const FIT_CLASSES: Record<ImageFit, string> = {
  contain: "object-contain",
  cover: "object-cover",
  fill: "object-fill",
  none: "object-none",
  scaleDown: "object-scale-down",
}

// Full-width variants have no intrinsic height, so the placeholder gets one.
const PLACEHOLDER_EXTRA: Partial<Record<ImageVariant, string>> = {
  mediumFeature: "aspect-video",
  largeFeature: "aspect-video",
}

/** Returns `value` when it is a key of `map`, otherwise `fallback` (guards unvalidated input). */
function pick<K extends string>(map: Record<K, string>, value: unknown, fallback: K): K {
  return typeof value === "string" && Object.hasOwn(map, value) ? (value as K) : fallback
}

/** Image (C02): an image with a size variant, object-fit and a placeholder on failure. */
export function Image({ props }: WidgetProps<ImageDef>): ReactNode {
  const t = useT()
  const [failedUrl, setFailedUrl] = useState<string>()
  const src = safeImageUrl(props.url as unknown)
  const rawDescription = props.description as unknown
  const description = typeof rawDescription === "string" ? rawDescription : ""
  const variant: ImageVariant = pick<ImageVariant>(VARIANT_CLASSES, props.variant, "mediumFeature")
  const fit: ImageFit = pick<ImageFit>(FIT_CLASSES, props.fit, "fill")
  const sizeClass = VARIANT_CLASSES[variant]

  if (src === null || failedUrl === src) {
    return (
      <div
        role="img"
        aria-label={description !== "" ? description : t("media.unavailable")}
        data-slot="image-placeholder"
        className={cn(
          "flex items-center justify-center overflow-hidden bg-muted text-muted-foreground",
          sizeClass,
          PLACEHOLDER_EXTRA[variant]
        )}
      >
        {renderIcon("photo", { size: variant === "icon" ? 16 : 24 })}
      </div>
    )
  }

  return (
    <img
      key={src}
      src={src}
      alt={description}
      className={cn(
        "block",
        sizeClass,
        variant === "header" ? FIT_CLASSES.cover : FIT_CLASSES[fit]
      )}
      onError={() => setFailedUrl(src)}
    />
  )
}
