/**
 * Copies text to the system clipboard. Ported from TsTable's `columns.tsx`.
 *
 * Uses the async Clipboard API in a secure context. Otherwise, or when the API
 * rejects, it falls back to a hidden readonly textarea and
 * `document.execCommand("copy")`.
 */

/** Copies `text`; resolves true on success, false when no path worked. Never throws. */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // Fall through to the legacy path below.
    }
  }

  if (typeof document === "undefined") {
    return false
  }

  const textarea = document.createElement("textarea")
  try {
    textarea.value = text
    textarea.setAttribute("readonly", "")
    textarea.style.position = "fixed"
    textarea.style.top = "-9999px"
    textarea.style.left = "-9999px"
    document.body.appendChild(textarea)
    textarea.select()
    return document.execCommand("copy")
  } catch {
    return false
  } finally {
    textarea.remove()
  }
}
