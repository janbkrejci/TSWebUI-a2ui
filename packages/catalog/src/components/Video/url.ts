const SCHEME = /^([a-z][a-z0-9+.-]*):/i
// ASCII control characters, space and DEL: browsers ignore them inside a scheme (`java\tscript:`).
const IGNORED = /[\u0000- \u007f]/g
const SAFE_SCHEMES = new Set(["http", "https", "blob"])

export type MediaKind = "video" | "audio" | "image"

/** Safe media URL or null. Allows http(s), blob:, data:<kind>/…, and scheme-less relative URLs. */
export function safeMediaUrl(value: unknown, kind: MediaKind): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  if (trimmed === "") return null
  const cleaned = trimmed.replace(IGNORED, "")
  const match = SCHEME.exec(cleaned)
  if (match === null) return trimmed
  const scheme = (match[1] ?? "").toLowerCase()
  if (SAFE_SCHEMES.has(scheme)) return trimmed
  if (scheme === "data" && cleaned.toLowerCase().startsWith(`data:${kind}/`)) return trimmed
  return null
}

/** `accessibility.label` of a component, or null when missing or empty. */
export function labelOf(accessibility: unknown): string | null {
  if (typeof accessibility !== "object" || accessibility === null) return null
  const label = (accessibility as { label?: unknown }).label
  return typeof label === "string" && label !== "" ? label : null
}
