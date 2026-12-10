import type { WidgetProps } from "@tswebui/renderer/react"
import {
  TEXT_TONES,
  TEXT_VARIANTS,
  type TextTone,
  type TextVariant,
} from "@tswebui/schemas/components/Text/constants"
import type { TextAlign, TextDef } from "@tswebui/schemas/components/Text/schema"
import { Component, lazy, type ReactNode, Suspense } from "react"
import { cn } from "../../lib/cn"
import {
  BLOCK_PARAGRAPH_CLASS,
  isPlainText,
  singleLineHeading,
  stripMarkdown,
  toDisplayString,
} from "./markdown"
import { headingLevel, headingStyle, STYLE_CLASSES, type TextStyle } from "./variants"

// react-markdown is loaded on demand so it stays out of the entry chunk (bundle:check).
const TextMarkdown = lazy(() => import("./TextMarkdown"))

type Tag = "h1" | "h2" | "h3" | "h4" | "h5" | "p"

const TAGS: Record<TextStyle, Tag> = {
  h1: "h1",
  h2: "h2",
  h3: "h3",
  h4: "h4",
  h5: "h5",
  caption: "p",
  body: "p",
}

// `default` adds no colour class so the text inherits (e.g. inside a primary Button).
const TONE_CLASSES: Record<TextTone, string> = {
  default: "",
  muted: "text-muted-foreground",
  info: "text-info",
  success: "text-success",
  warning: "text-warning",
  danger: "text-destructive",
}

const ALIGN_CLASSES: Record<TextAlign, string> = {
  start: "text-start",
  center: "text-center",
  end: "text-end",
}

// Bound values may resolve to anything; `includes` (not a record lookup) keeps "constructor" out.
const isVariant = (value: unknown): value is TextVariant =>
  typeof value === "string" && (TEXT_VARIANTS as readonly string[]).includes(value)
const isTone = (value: unknown): value is TextTone =>
  typeof value === "string" && (TEXT_TONES as readonly string[]).includes(value)

type FallbackProps = { readonly source: string; readonly children: ReactNode }

/** Renders the stripped plain text when Markdown rendering throws (catalog.md C01). */
class MarkdownFallback extends Component<FallbackProps, { failed: boolean }> {
  override state = { failed: false }

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true }
  }

  override render(): ReactNode {
    return this.state.failed ? stripMarkdown(this.props.source) : this.props.children
  }
}

/** Text (C01): heading, paragraph or caption with an inline Markdown subset. */
export function Text({ props }: WidgetProps<TextDef>): ReactNode {
  const text = toDisplayString(props.text as unknown)
  const rawVariant: unknown = props.variant
  const rawTone: unknown = props.tone
  // A text that is one Markdown heading line renders as that heading and wins over `variant`.
  const heading = singleLineHeading(text)
  const source = heading === undefined ? text : heading.content
  // A value outside the list (bound or computed) renders the default (catalog.md C01, G3).
  const style: TextStyle =
    heading !== undefined
      ? headingStyle(headingLevel(heading.depth))
      : isVariant(rawVariant)
        ? rawVariant
        : "body"
  const tone: TextTone = isTone(rawTone) ? rawTone : "default"
  const align = props.align ?? "start"
  const truncate = props.truncate === true
  const Tag = TAGS[style]

  const className = cn(
    "m-0",
    STYLE_CLASSES[style],
    style === "caption" && tone === "default" && "text-muted-foreground",
    TONE_CLASSES[tone],
    ALIGN_CLASSES[align],
    truncate && "min-w-0 truncate"
  )

  return (
    <Tag className={className} title={truncate ? stripMarkdown(source) : undefined}>
      {source === "" ? null : isPlainText(source) ? (
        // Exactly what react-markdown renders for a single plain paragraph.
        <span className={truncate ? undefined : BLOCK_PARAGRAPH_CLASS}>{source}</span>
      ) : (
        <MarkdownFallback key={source} source={source}>
          <Suspense fallback={stripMarkdown(source)}>
            <TextMarkdown source={source} truncate={truncate} />
          </Suspense>
        </MarkdownFallback>
      )}
    </Tag>
  )
}
