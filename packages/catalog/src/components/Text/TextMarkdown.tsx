import type { ReactNode } from "react"
import Markdown, { type Components } from "react-markdown"
import { cn } from "../../lib/cn"
import { ALLOWED_ELEMENTS, BLOCK_PARAGRAPH_CLASS, escapeNumericListMarkers } from "./markdown"
import { type HeadingLevel, headingLevel, headingStyle, STYLE_CLASSES } from "./variants"

// The outer element is <p> or <hN> (phrasing content only), so block elements become spans.
const listComponents: Components = {
  ul: ({ children }) => (
    <span role="list" className="block list-disc ps-5">
      {children}
    </span>
  ),
  ol: ({ children }) => (
    <span role="list" className="block list-decimal ps-5">
      {children}
    </span>
  ),
  li: ({ children }) => (
    <span role="listitem" className="list-item">
      {children}
    </span>
  ),
  code: ({ children }) => (
    <code className="rounded bg-muted px-1 font-mono text-[0.9em]">{children}</code>
  ),
}

/**
 * A Markdown heading inside a longer text. The outer element is phrasing content, so
 * it is a block span with the heading role and level and the classes of the matching variant;
 * `######` renders like `#####`.
 */
const heading =
  (depth: number, block: boolean): NonNullable<Components["h1"]> =>
  ({ children }) => {
    const level: HeadingLevel = headingLevel(depth)
    return (
      <span
        role="heading"
        aria-level={level}
        className={cn(block && "block [&+*]:mt-[0.5em]", STYLE_CLASSES[headingStyle(level)])}
      >
        {children}
      </span>
    )
  }

const headingComponents = (block: boolean): Components => ({
  h1: heading(1, block),
  h2: heading(2, block),
  h3: heading(3, block),
  h4: heading(4, block),
  h5: heading(5, block),
  h6: heading(6, block),
})

const blockComponents: Components = {
  ...listComponents,
  ...headingComponents(true),
  p: ({ children }) => <span className={BLOCK_PARAGRAPH_CLASS}>{children}</span>,
}

const inlineComponents: Components = {
  ...listComponents,
  ...headingComponents(false),
  p: ({ children }) => <span>{children}</span>,
}

export type TextMarkdownProps = { readonly source: string; readonly truncate: boolean }

/**
 * The Markdown renderer of Text (C01). Loaded lazily by Text so react-markdown stays out of the
 * entry chunk; plain text never needs it.
 */
export default function TextMarkdown({ source, truncate }: TextMarkdownProps): ReactNode {
  return (
    <Markdown
      allowedElements={ALLOWED_ELEMENTS}
      unwrapDisallowed
      skipHtml
      components={truncate ? inlineComponents : blockComponents}
    >
      {escapeNumericListMarkers(source)}
    </Markdown>
  )
}
