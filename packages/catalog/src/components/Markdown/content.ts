/** Pure helpers of the Markdown component (C06). */

/** Converts a resolved `content` value to the Markdown source; non-scalars become "". */
export function toContentString(value: unknown): string {
  if (typeof value === "string") return value
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  return ""
}

/** Minimal structural hast node, enough to read code blocks. */
export type HastNode = {
  readonly type: string
  readonly value?: string
  readonly tagName?: string
  readonly properties?: Readonly<Record<string, unknown>>
  readonly children?: readonly HastNode[]
}

/** Concatenates the text of all descendant text nodes. */
export function hastText(node: HastNode): string {
  if (node.type === "text") return node.value ?? ""
  return (node.children ?? []).map(hastText).join("")
}

const LANGUAGE = /(?:^|\s)language-([\w#+-]+)/

/** Reads the fenced code language from a hast `className` (string or string array). */
export function codeLanguage(className: unknown): string | null {
  const joined =
    typeof className === "string"
      ? className
      : Array.isArray(className)
        ? className.filter((c): c is string => typeof c === "string").join(" ")
        : ""
  return LANGUAGE.exec(joined)?.[1] ?? null
}
