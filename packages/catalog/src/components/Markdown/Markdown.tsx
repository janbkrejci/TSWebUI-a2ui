import type { WidgetProps } from "@tswebui/renderer/react"
import type { MarkdownDef } from "@tswebui/schemas/components/Markdown/schema"
import { lazy, type ReactNode, Suspense } from "react"
import { useT } from "../../runtime/strings"
import { useTheme } from "../../runtime/theme"
import { toContentString } from "./content"

// The Markdown toolchain (react-markdown, remark-gfm, Prism) lives in its own lazy chunk.
const MarkdownRender = lazy(() => import("./MarkdownRender"))

const PROSE_CLASSES =
  "prose prose-sm max-w-none [&_table]:w-full [&_table]:border-collapse [&_th]:border [&_th]:border-border [&_th]:p-2 [&_td]:border [&_td]:border-border [&_td]:p-2"

/** Markdown (C06): a read-only GFM document with highlighted, copyable code blocks. */
export function Markdown({ props }: WidgetProps<MarkdownDef>): ReactNode {
  const content = toContentString(props.content as unknown)
  const theme = useTheme()
  const t = useT()
  return (
    <div data-slot="markdown" className={PROSE_CLASSES}>
      {content === "" ? null : (
        <Suspense fallback={null}>
          <MarkdownRender content={content} codeTheme={theme} copyLabel={t("common.copy")} />
        </Suspense>
      )}
    </div>
  )
}
