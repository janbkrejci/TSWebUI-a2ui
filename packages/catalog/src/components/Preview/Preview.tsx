import type { WidgetProps } from "@tswebui/renderer/react"
import type { PreviewDef } from "@tswebui/schemas/components/Preview/schema"
import { type ReactNode, useState } from "react"
import { renderIcon } from "../../runtime/icons"
import { useT } from "../../runtime/strings"
import { resolveKind, safePreviewUrl } from "./url"

const nonEmpty = (value: unknown): string | undefined =>
  typeof value === "string" && value !== "" ? value : undefined

function heightOf(value: unknown): number | string | undefined {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) return value
  if (typeof value === "string" && value.trim() !== "") return value
  return undefined
}

/** Preview (C09): an image or a PDF iframe with an optional caption and a fallback notice. */
export function Preview({ props }: WidgetProps<PreviewDef>): ReactNode {
  const t = useT()
  // The failed URL is kept in state, so a new src compares unequal and loads again (OB useEffect reset).
  const [failedSrc, setFailedSrc] = useState<string>()
  const src = safePreviewUrl(props.src as unknown)
  const kind = src === null ? "image" : resolveKind(props.kind as unknown, src)
  const caption = nonEmpty(props.caption as unknown)
  const emptyText = nonEmpty(props.emptyText as unknown)
  const height = heightOf(props.height as unknown) ?? (kind === "pdf" ? 380 : 260)
  const style = { height }

  let content: ReactNode
  if (src === null || (kind === "image" && failedSrc === src)) {
    content = (
      <div
        data-slot="preview-empty"
        role="status"
        className="flex w-full flex-col items-center justify-center gap-2 rounded-md border border-dashed border-border bg-muted p-4 text-sm text-muted-foreground"
        style={style}
      >
        {renderIcon("photo", { size: 20 })}
        <span>{emptyText ?? t("preview.empty")}</span>
      </div>
    )
  } else if (kind === "pdf") {
    content = (
      <iframe
        key={src}
        src={src}
        title={t("preview.pdfTitle")}
        className="block w-full rounded-md border border-border bg-background"
        style={style}
      />
    )
  } else {
    content = (
      <img
        key={src}
        src={src}
        alt={caption ?? ""}
        className="block w-full rounded-md bg-muted object-contain"
        style={style}
        onError={() => setFailedSrc(src)}
      />
    )
  }

  return (
    <figure data-slot="preview" data-kind={kind} className="m-0 flex w-full flex-col gap-2">
      {content}
      {caption !== undefined && (
        <figcaption className="text-sm text-muted-foreground">{caption}</figcaption>
      )}
    </figure>
  )
}
