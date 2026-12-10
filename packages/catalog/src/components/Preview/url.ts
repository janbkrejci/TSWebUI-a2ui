const SCHEME = /^([a-z][a-z0-9+.-]*):/i
// ASCII control characters, space and DEL: browsers ignore them inside a scheme (`java\tscript:`).
const IGNORED = /[\u0000- \u007f]/g
const SAFE_SCHEMES = new Set(["http", "https", "blob"])

export type PreviewKind = "image" | "pdf"

/**
 * Safe preview URL or null (B31). Allows http(s), blob:, data:image/…, data:application/pdf
 * and scheme-less relative URLs, which resolve to the page origin.
 */
export function safePreviewUrl(value: unknown): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  if (trimmed === "") return null
  const cleaned = trimmed.replace(IGNORED, "")
  const match = SCHEME.exec(cleaned)
  if (match === null) return trimmed
  const scheme = (match[1] ?? "").toLowerCase()
  if (SAFE_SCHEMES.has(scheme)) return trimmed
  if (scheme === "data") {
    const lower = cleaned.toLowerCase()
    if (lower.startsWith("data:image/") || lower.startsWith("data:application/pdf")) return trimmed
  }
  return null
}

/** True for a PDF data URI or a URL whose path (without `?` and `#`) ends with `.pdf`. */
export function isPdfSrc(src: string): boolean {
  const lower = src.toLowerCase()
  if (lower.startsWith("data:application/pdf")) return true
  const path = (lower.split("?")[0] ?? "").split("#")[0] ?? ""
  return path.endsWith(".pdf")
}

/** The explicit kind, or the kind detected from `src` for `auto` and any other value. */
export function resolveKind(kind: unknown, src: string): PreviewKind {
  if (kind === "image" || kind === "pdf") return kind
  return isPdfSrc(src) ? "pdf" : "image"
}
