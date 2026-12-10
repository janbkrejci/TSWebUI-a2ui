const SCHEME = /^([a-z][a-z0-9+.-]*):/i
// ASCII control characters, space and DEL: browsers ignore them inside a scheme (`java\tscript:`).
const IGNORED = /[\u0000- \u007f]/g
const SAFE_SCHEMES = new Set(["http", "https", "blob"])

/** Safe image src or null. Allows http(s), blob:, data:image/…, and scheme-less relative URLs. */
export function safeImageUrl(value: unknown): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  if (trimmed === "") return null
  const cleaned = trimmed.replace(IGNORED, "")
  const match = SCHEME.exec(cleaned)
  if (match === null) return trimmed
  const scheme = (match[1] ?? "").toLowerCase()
  if (SAFE_SCHEMES.has(scheme)) return trimmed
  if (scheme === "data" && /^data:image\//i.test(cleaned)) return trimmed
  return null
}
