import type { TextVariant } from "@tswebui/schemas/components/Text/schema"

/** The look of a Text: a heading level written in Markdown, or the `variant`. */
export type TextStyle = TextVariant | `h${HeadingLevel}`

const HEADING = "font-heading leading-tight"

/**
 * Classes of each style, shared by Text and its Markdown renderer. A dense scale for working
 * screens: 1.75/1.5/1.25/1.125/1×, so `##`, the page title, is 24px at the
 * 16px base; the basic catalog guide's 2.5/2/1.75/1.5/1.25× made it 32px. Caption 0.8×.
 */
export const STYLE_CLASSES: Record<TextStyle, string> = {
  h1: `text-[1.75em] ${HEADING}`,
  h2: `text-[1.5em] ${HEADING}`,
  h3: `text-[1.25em] ${HEADING}`,
  h4: `text-[1.125em] ${HEADING}`,
  h5: `text-[1em] ${HEADING}`,
  caption: "text-[0.8em]",
  body: "",
}

export type HeadingLevel = 1 | 2 | 3 | 4 | 5

/** The style of a heading level (`h1`–`h5`). */
export const headingStyle = (level: HeadingLevel): TextStyle => `h${level}`

/** A Markdown heading level (1–6) capped at 5, the smallest Text heading. */
export const headingLevel = (depth: number): HeadingLevel =>
  Math.min(Math.max(Math.trunc(depth), 1), 5) as HeadingLevel
