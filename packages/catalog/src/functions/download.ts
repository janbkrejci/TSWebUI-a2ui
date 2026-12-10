/**
 * Browser side of the client function `download`: saves text content or the
 * resource at a URL under a file name. Plain text goes through the runtime `saveFile`; content
 * with its own MIME type and URLs use the same hidden `<a download>` click.
 */
import { type FileSaver, saveFile } from "../runtime/download"

/** One validated `download` call: exactly one of `content` and `url` is set. */
export interface DownloadRequest {
  readonly filename: string
  readonly content?: string
  readonly url?: string
  /** MIME type of `content`; ignored with `url`. */
  readonly mimeType?: string
}

/** Protocols `download` may fetch from (blocks `javascript:` and friends). */
const DOWNLOAD_PROTOCOLS: ReadonlySet<string> = new Set(["http:", "https:", "blob:", "data:"])

/** True when `url` (absolute or relative to `base`, default `location.href`) may be downloaded. */
export function isAllowedDownloadUrl(url: string, base?: string): boolean {
  const resolvedBase = base ?? (typeof location === "undefined" ? undefined : location.href)
  try {
    return DOWNLOAD_PROTOCOLS.has(new URL(url, resolvedBase).protocol)
  } catch {
    return false
  }
}

function clickDownload(href: string, filename: string): void {
  const a = document.createElement("a")
  a.href = href
  a.download = filename
  a.style.display = "none"
  document.body.appendChild(a)
  a.click()
  a.remove()
}

/** Saves the file of `request` in the browser. */
export function downloadFile(request: DownloadRequest, saver: FileSaver = saveFile): void {
  if (request.url !== undefined) {
    clickDownload(request.url, request.filename)
    return
  }
  const content = request.content ?? ""
  if (request.mimeType === undefined) {
    saver(request.filename, content)
    return
  }
  const url = URL.createObjectURL(new Blob([content], { type: request.mimeType }))
  clickDownload(url, request.filename)
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
