import type { WidgetProps } from "@tswebui/renderer/react"
import type { VideoDef } from "@tswebui/schemas/components/Video/schema"
import { type ReactNode, useState } from "react"
import { MediaFallback } from "./MediaFallback"
import { labelOf, safeMediaUrl } from "./url"

/** Video (C04): the native video player at full width with a fallback notice on failure. */
export function Video({ props }: WidgetProps<VideoDef>): ReactNode {
  const [failedUrl, setFailedUrl] = useState<string>()
  const src = safeMediaUrl(props.url as unknown, "video")
  const poster = safeMediaUrl(props.posterUrl as unknown, "image") ?? undefined
  const rawDescription = props.description as unknown
  const description = typeof rawDescription === "string" ? rawDescription : ""
  const label =
    description !== ""
      ? description
      : (labelOf((props as { accessibility?: unknown }).accessibility) ?? undefined)

  if (src === null || failedUrl === src) {
    return <MediaFallback url={src} description={description} />
  }

  // `key` remounts the element on a URL change, which reloads the media without calling load().
  return (
    <video
      key={src}
      src={src}
      poster={poster}
      controls
      preload="metadata"
      playsInline
      aria-label={label}
      className="block w-full rounded-md bg-black"
      onError={() => setFailedUrl(src)}
    >
      <track kind="captions" />
      {description}
    </video>
  )
}
