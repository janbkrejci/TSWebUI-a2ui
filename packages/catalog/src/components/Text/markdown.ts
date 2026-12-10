/**
 * Elements the inline Markdown subset of Text may render (catalog.md C01). Headings `#`–`######`
 * are the way to write a heading (VD6); `######` renders like `#####`.
 */
export const ALLOWED_ELEMENTS = [
  "p",
  "strong",
  "em",
  "code",
  "br",
  "ul",
  "ol",
  "li",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
] as const

/** Class of a paragraph in non-truncated Text: block spans with a gap between paragraphs. */
export const BLOCK_PARAGRAPH_CLASS = "block [&+&]:mt-[0.5em]"

// Characters that may start Markdown syntax, an entity or HTML, plus control characters (line
// breaks, tabs, NUL); text with any of them goes through the Markdown parser.
const MARKDOWN_SIGNIFICANT = /[\\`*_~[\]<>&#!|\u0000-\u001f\u007f]/
const LINE_START_MARKER = /^(?:[-+=]|\d+[.)])/

/**
 * True when react-markdown would render `source` as one paragraph holding the text verbatim, so
 * Text can skip the (lazily loaded) Markdown renderer. Conservative: any doubt returns false.
 */
export function isPlainText(source: string): boolean {
  if (source === "" || source !== source.trim()) return false
  if (MARKDOWN_SIGNIFICANT.test(source)) return false
  return !LINE_START_MARKER.test(source)
}

// One ATX heading line: up to three spaces, 1–6 `#`, a space or tab, the content, an optional
// closing sequence of `#`.
const ATX_HEADING = /^ {0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/

/**
 * The level (number of `#`, 1–6) and content of `source` when it is exactly one Markdown ATX
 * heading line with content, else undefined. Text renders such a source as one heading of
 * that level.
 */
export function singleLineHeading(
  source: string
): { readonly depth: number; readonly content: string } | undefined {
  if (source.includes("\n") || source.includes("\r")) return undefined
  const match = ATX_HEADING.exec(source)
  const hashes = match?.[1]
  const content = match?.[2]
  if (hashes === undefined || content === undefined || content.trim() === "") return undefined
  return { depth: hashes.length, content: content.trim() }
}

/**
 * Converts a resolved `text` value to a display string (spec type conversion): null and
 * undefined become "", numbers and booleans are stringified, anything else becomes "".
 */
export function toDisplayString(value: unknown): string {
  if (value === null || value === undefined) return ""
  if (typeof value === "string") return value
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  return ""
}

/**
 * Plain-text form of the Markdown subset: the C01 "if Markdown fails" fallback and the `title`
 * of truncated text. Drops images and HTML tags, keeps link labels, strips emphasis, code and
 * heading markers.
 */
export function stripMarkdown(text: string): string {
  return text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]*>/g, "")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/(\*\*|__)(.*?)\1/g, "$2")
    .replace(/(\*|_)(\S(?:.*?\S)?)\1/g, "$2")
    .replace(/`/g, "")
}

const NUMERIC_LIST_MARKER = /^([ \t]{0,3})(\d{1,9})([.)])(?=[ \t]+\d)/gm

/**
 * Escapes the delimiter of a line-leading ordered-list marker that is followed by a number, so a
 * date such as "5. 10. 2026" stays text: CommonMark would parse it as nested ordered lists and
 * show only "2026". Real list items ("1. Milk") and markers inside a line are unchanged.
 */
export function escapeNumericListMarkers(source: string): string {
  return source.replace(NUMERIC_LIST_MARKER, "$1$2\\$3")
}
