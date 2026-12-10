/**
 * Tests for `downloadFile` and `isAllowedDownloadUrl` (client function `download`): text through
 * the runtime saver, content with a MIME type and URLs through a hidden `<a download>`.
 */

import { afterEach, describe, expect, it, vi } from "vitest"
import { downloadFile, isAllowedDownloadUrl } from "./download"

const restores: (() => void)[] = []

function stubProperty(target: object, key: string, value: unknown): void {
  const original = Object.getOwnPropertyDescriptor(target, key)
  Object.defineProperty(target, key, { configurable: true, writable: true, value })
  restores.push(() => {
    if (original) Object.defineProperty(target, key, original)
    else Reflect.deleteProperty(target, key)
  })
}

afterEach(() => {
  while (restores.length > 0) restores.pop()?.()
  vi.restoreAllMocks()
  vi.useRealTimers()
  document.body.innerHTML = ""
})

/** Stubs the object URL API and records anchor clicks. */
function captureDownloads() {
  const createObjectURL = vi.fn((_blob: Blob) => "blob:mock")
  const revokeObjectURL = vi.fn()
  stubProperty(URL, "createObjectURL", createObjectURL)
  stubProperty(URL, "revokeObjectURL", revokeObjectURL)
  const clicked: HTMLAnchorElement[] = []
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement
  ) {
    clicked.push(this)
  })
  return { createObjectURL, revokeObjectURL, clicked }
}

describe("downloadFile", () => {
  it("saves text content through the runtime saver by default", async () => {
    const { createObjectURL, clicked } = captureDownloads()
    downloadFile({ filename: "a.txt", content: "hello" })
    expect(clicked).toHaveLength(1)
    expect(clicked[0]?.download).toBe("a.txt")
    const blob = createObjectURL.mock.calls[0]?.[0]
    expect(blob?.type).toBe("text/plain;charset=utf-8")
    expect(await blob?.text()).toBe("hello")
  })

  it("hands plain content to an injected saver", () => {
    const saver = vi.fn()
    downloadFile({ filename: "b.txt", content: "x" }, saver)
    expect(saver).toHaveBeenCalledWith("b.txt", "x")
  })

  it("uses the MIME type for content and revokes the URL afterwards", async () => {
    vi.useFakeTimers()
    const { createObjectURL, revokeObjectURL, clicked } = captureDownloads()
    const saver = vi.fn()
    downloadFile({ filename: "a.csv", content: "a;b\n1;2\n", mimeType: "text/csv" }, saver)
    expect(saver).not.toHaveBeenCalled()
    const blob = createObjectURL.mock.calls[0]?.[0]
    expect(blob?.type).toBe("text/csv")
    expect(await blob?.text()).toBe("a;b\n1;2\n")
    expect(clicked[0]?.download).toBe("a.csv")
    expect(clicked[0]?.href).toBe("blob:mock")
    expect(clicked[0]?.isConnected).toBe(false)
    expect(revokeObjectURL).not.toHaveBeenCalled()
    vi.runAllTimers()
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:mock")
  })

  it("downloads a URL through the anchor without an object URL", () => {
    const { createObjectURL, clicked } = captureDownloads()
    downloadFile({ filename: "report.pdf", url: "/files/report.pdf" })
    expect(createObjectURL).not.toHaveBeenCalled()
    expect(clicked).toHaveLength(1)
    expect(clicked[0]?.download).toBe("report.pdf")
    expect(clicked[0]?.href).toMatch(/\/files\/report\.pdf$/)
    expect(document.body.querySelector("a[download]")).toBeNull()
  })
})

describe("isAllowedDownloadUrl", () => {
  it("allows http(s), relative, blob: and data: URLs", () => {
    expect(isAllowedDownloadUrl("https://example.com/a.csv")).toBe(true)
    expect(isAllowedDownloadUrl("http://example.com/a.csv")).toBe(true)
    expect(isAllowedDownloadUrl("/export/a.csv")).toBe(true)
    expect(isAllowedDownloadUrl("a.csv", "https://example.com/app/")).toBe(true)
    expect(isAllowedDownloadUrl("blob:https://example.com/1234")).toBe(true)
    expect(isAllowedDownloadUrl("data:text/plain,hi")).toBe(true)
  })

  it("rejects other protocols and unparsable URLs", () => {
    expect(isAllowedDownloadUrl("javascript:alert(1)")).toBe(false)
    expect(isAllowedDownloadUrl("file:///etc/passwd")).toBe(false)
    expect(isAllowedDownloadUrl("a.csv", "not a base")).toBe(false)
  })
})
