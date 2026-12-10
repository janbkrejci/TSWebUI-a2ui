import type { ReactNode } from "react"
import { useT } from "../../runtime/strings"

/** Notice shown when media cannot be played: L-`media.unavailable` plus a link to a safe URL. */
export function MediaFallback({
  url,
  description,
}: {
  url: string | null
  description: string
}): ReactNode {
  const t = useT()
  return (
    <div
      data-slot="media-fallback"
      role="status"
      className="flex w-full flex-col gap-1 rounded-md border border-border bg-muted p-3 text-sm text-muted-foreground"
    >
      {description !== "" && <span className="font-label text-foreground">{description}</span>}
      <span>{t("media.unavailable")}</span>
      {url !== null && (
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="break-all text-primary underline underline-offset-4"
        >
          {url}
        </a>
      )}
    </div>
  )
}
