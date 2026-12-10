/**
 * Tests for the clipboard and download runtime utilities.
 *
 * `copyTextToClipboard`: the Clipboard API path in a secure context, and the
 * textarea + `execCommand("copy")` fallback (insecure context, missing API,
 * rejected write, failing or throwing `execCommand`). `saveFile`: the file is
 * saved through a hidden anchor with `download`, and the blob URL is revoked.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { copyTextToClipboard } from "./clipboard"
import { type FileSaver, saveFile } from "./download"

type Restore = () => void
const restores: Restore[] = []

/** Defines a configurable property for one test and restores the original afterwards. */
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

describe("copyTextToClipboard", () => {
  let execCommand: ReturnType<typeof vi.fn>
  let seenTextarea: HTMLTextAreaElement | null

  beforeEach(() => {
    seenTextarea = null
    execCommand = vi.fn(() => {
      seenTextarea = document.body.querySelector("textarea")
      return true
    })
    stubProperty(document, "execCommand", execCommand)
  })

  it("uses the Clipboard API in a secure context", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    stubProperty(window, "isSecureContext", true)
    stubProperty(navigator, "clipboard", { writeText })

    await expect(copyTextToClipboard("hello")).resolves.toBe(true)
    expect(writeText).toHaveBeenCalledWith("hello")
    expect(execCommand).not.toHaveBeenCalled()
  })

  it("falls back to execCommand outside a secure context", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    stubProperty(window, "isSecureContext", false)
    stubProperty(navigator, "clipboard", { writeText })

    await expect(copyTextToClipboard("fallback text")).resolves.toBe(true)
    expect(writeText).not.toHaveBeenCalled()
    expect(execCommand).toHaveBeenCalledWith("copy")
    expect(seenTextarea?.value).toBe("fallback text")
    expect(seenTextarea?.hasAttribute("readonly")).toBe(true)
    expect(document.body.querySelector("textarea")).toBeNull()
  })

  it("falls back to execCommand when writeText rejects", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("denied"))
    stubProperty(window, "isSecureContext", true)
    stubProperty(navigator, "clipboard", { writeText })

    await expect(copyTextToClipboard("x")).resolves.toBe(true)
    expect(writeText).toHaveBeenCalledWith("x")
    expect(execCommand).toHaveBeenCalledWith("copy")
  })

  it("resolves false when there is no clipboard and execCommand fails", async () => {
    stubProperty(window, "isSecureContext", true)
    stubProperty(navigator, "clipboard", undefined)
    execCommand.mockImplementation(() => false)

    await expect(copyTextToClipboard("x")).resolves.toBe(false)
    expect(execCommand).toHaveBeenCalledWith("copy")
    expect(document.body.querySelector("textarea")).toBeNull()
  })

  it("resolves false and leaves no textarea when execCommand throws", async () => {
    stubProperty(window, "isSecureContext", false)
    execCommand.mockImplementation(() => {
      throw new Error("unsupported")
    })

    await expect(copyTextToClipboard("x")).resolves.toBe(false)
    expect(document.body.querySelector("textarea")).toBeNull()
  })
})

describe("saveFile", () => {
  it("clicks a hidden download anchor and revokes the blob URL afterwards", async () => {
    vi.useFakeTimers()
    const createObjectURL = vi.fn((_blob: Blob) => "blob:mock")
    const revokeObjectURL = vi.fn()
    stubProperty(URL, "createObjectURL", createObjectURL)
    stubProperty(URL, "revokeObjectURL", revokeObjectURL)

    let clicked: HTMLAnchorElement | null = null
    let attachedAtClick = false
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement
    ) {
      clicked = this
      attachedAtClick = document.body.contains(this)
    })

    const save: FileSaver = saveFile
    save("x.json", '{"a":1}\n')

    expect(createObjectURL).toHaveBeenCalledTimes(1)
    const blob = createObjectURL.mock.calls[0]?.[0]
    expect(blob).toBeInstanceOf(Blob)
    expect(blob?.type).toBe("text/plain;charset=utf-8")
    expect(await blob?.text()).toBe('{"a":1}\n')

    const anchor = clicked as HTMLAnchorElement | null
    expect(anchor).not.toBeNull()
    expect(anchor?.download).toBe("x.json")
    expect(anchor?.href).toBe("blob:mock")
    expect(anchor?.style.display).toBe("none")
    expect(attachedAtClick).toBe(true)
    expect(anchor?.isConnected).toBe(false)
    expect(document.body.querySelector("a[download]")).toBeNull()

    expect(revokeObjectURL).not.toHaveBeenCalled()
    vi.runAllTimers()
    expect(revokeObjectURL).toHaveBeenCalledTimes(1)
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:mock")
  })
})
