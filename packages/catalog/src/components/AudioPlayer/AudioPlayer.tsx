import type { WidgetProps } from "@tswebui/renderer/react"
import type { AudioPlayerDef } from "@tswebui/schemas/components/AudioPlayer/schema"
import { type ReactNode, useState } from "react"
import { MediaFallback } from "../Video/MediaFallback"
import { labelOf, safeMediaUrl } from "../Video/url"

/** AudioPlayer (C05): the native audio player at full width with an optional caption above it. */
export function AudioPlayer({ props }: WidgetProps<AudioPlayerDef>): ReactNode {
  const [failedUrl, setFailedUrl] = useState<string>()
  const src = safeMediaUrl(props.url as unknown, "audio")
  const rawDescription = props.description as unknown
  const description = typeof rawDescription === "string" ? rawDescription : ""
  const label =
    description !== ""
      ? description
      : (labelOf((props as { accessibility?: unknown }).accessibility) ?? undefined)
  const failed = src === null || failedUrl === src

  return (
    <div data-slot="audio-player" className="flex w-full flex-col gap-1.5">
      {description !== "" && (
        <span data-slot="audio-caption" className="text-sm font-label text-foreground">
          {description}
        </span>
      )}
      {failed ? (
        <MediaFallback url={src} description="" />
      ) : (
        // `key` remounts the element on a URL change, which reloads the media without calling load().
        <audio
          key={src}
          src={src}
          controls
          preload="metadata"
          aria-label={label}
          className="block w-full"
          onError={() => setFailedUrl(src)}
        >
          <track kind="captions" />
        </audio>
      )}
    </div>
  )
}
