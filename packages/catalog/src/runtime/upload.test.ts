/**
 * Upload service (RF8, D43) against a mock XHR: request shape, progress, FileRef result,
 * typed 413/415/server/network/invalid-response errors, abort before and during the
 * request, the URL passed per upload, `parseFileRef`, and the context provider.
 */

import { renderHook } from "@testing-library/react"
import { createElement, type ReactNode } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import {
  createXhrUploadService,
  DEFAULT_UPLOAD_URL,
  defaultUploadService,
  type FileRef,
  isUploadAborted,
  isUploadError,
  parseFileRef,
  type UploadError,
  type UploadProgress,
  type UploadService,
  UploadServiceProvider,
  uploadFile,
  useUploadService,
} from "./upload"

class FakeXhr {
  static instances: FakeXhr[] = []
  method = ""
  url = ""
  headers: Record<string, string> = {}
  body: unknown = undefined
  status = 0
  responseText = ""
  aborted = 0
  upload: { onprogress: ((e: ProgressEvent) => void) | null } = { onprogress: null }
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  ontimeout: (() => void) | null = null
  onabort: (() => void) | null = null

  constructor() {
    FakeXhr.instances.push(this)
  }
  open(method: string, url: string) {
    this.method = method
    this.url = url
  }
  setRequestHeader(name: string, value: string) {
    this.headers[name] = value
  }
  send(body: unknown) {
    this.body = body
  }
  abort() {
    this.aborted++
  }
  respond(status: number, body: unknown) {
    this.status = status
    this.responseText = typeof body === "string" ? body : JSON.stringify(body)
    this.onload?.()
  }
  progress(loaded: number, total: number, lengthComputable: boolean) {
    this.upload.onprogress?.({ loaded, total, lengthComputable } as ProgressEvent)
  }
  fail() {
    this.onerror?.()
  }
}

const SERVER_BODY = {
  id: "abc",
  name: "a.txt",
  size: 5,
  type: "text/plain",
  url: "/api/uploads/abc",
  uploadedAt: "2026-01-01T00:00:00Z",
}
const REF: FileRef = {
  id: "abc",
  name: "a.txt",
  size: 5,
  type: "text/plain",
  url: "/api/uploads/abc",
}

function makeFile() {
  return new File(["hello"], "a.txt", { type: "text/plain" })
}

function service() {
  const fake = new FakeXhr()
  const svc = createXhrUploadService({ createRequest: () => fake as unknown as XMLHttpRequest })
  return { fake, svc }
}

async function rejection(p: Promise<unknown>): Promise<UploadError> {
  try {
    await p
  } catch (e) {
    if (isUploadError(e)) return e
    throw e
  }
  throw new Error("expected rejection")
}

afterEach(() => {
  FakeXhr.instances = []
  vi.unstubAllGlobals()
})

describe("request", () => {
  it("POSTs multipart with field file to the default URL", () => {
    vi.stubGlobal("XMLHttpRequest", FakeXhr)
    void uploadFile(makeFile())
    const fake = FakeXhr.instances[0] as FakeXhr
    expect(fake.method).toBe("POST")
    expect(fake.url).toBe(DEFAULT_UPLOAD_URL)
    expect(fake.headers).toEqual({ Accept: "application/json" })
    expect(fake.body).toBeInstanceOf(FormData)
    const entry = (fake.body as FormData).get("file")
    expect(entry).toBeInstanceOf(File)
    expect((entry as File).name).toBe("a.txt")
  })
})

describe("progress", () => {
  it("reports computable and non-computable progress", () => {
    const { fake, svc } = service()
    const events: UploadProgress[] = []
    void svc.upload(makeFile(), { onProgress: (p) => events.push(p) })
    fake.progress(50, 200, true)
    fake.progress(10, 0, false)
    fake.progress(300, 200, true)
    expect(events).toEqual([
      { loaded: 50, total: 200, fraction: 0.25 },
      { loaded: 10, total: null, fraction: null },
      { loaded: 300, total: 200, fraction: 1 },
    ])
  })
})

describe("result", () => {
  it("resolves to exactly the five FileRef fields", async () => {
    const { fake, svc } = service()
    const p = svc.upload(makeFile())
    fake.respond(201, SERVER_BODY)
    expect(await p).toEqual(REF)
  })

  it.each([
    [413, "tooLarge"],
    [415, "unsupportedType"],
    [500, "server"],
  ])("HTTP %i rejects with kind %s", async (status, kind) => {
    const { fake, svc } = service()
    const p = svc.upload(makeFile())
    fake.respond(status, { error: "x" })
    const err = await rejection(p)
    expect(err.kind).toBe(kind)
    expect(err.status).toBe(status)
    expect(err.messageKey).toBe("file.uploadFailed")
    expect(err.name).toBe("UploadError")
  })

  it("network error and timeout reject with kind network", async () => {
    const a = service()
    const pa = a.svc.upload(makeFile())
    a.fake.fail()
    const ea = await rejection(pa)
    expect(ea.kind).toBe("network")
    expect(ea.status).toBeNull()

    const b = service()
    const pb = b.svc.upload(makeFile())
    b.fake.ontimeout?.()
    expect((await rejection(pb)).kind).toBe("network")
  })

  it("invalid 2xx bodies reject with kind invalidResponse", async () => {
    const a = service()
    const pa = a.svc.upload(makeFile())
    a.fake.respond(201, "not json")
    expect((await rejection(pa)).kind).toBe("invalidResponse")

    const b = service()
    const pb = b.svc.upload(makeFile())
    const { url: _url, ...noUrl } = SERVER_BODY
    b.fake.respond(201, noUrl)
    expect((await rejection(pb)).kind).toBe("invalidResponse")
  })
})

describe("abort", () => {
  it("aborts a running upload and ignores a later response", async () => {
    const { fake, svc } = service()
    const controller = new AbortController()
    const p = svc.upload(makeFile(), { signal: controller.signal })
    controller.abort()
    fake.respond(201, SERVER_BODY)
    const err = await rejection(p)
    expect(err.kind).toBe("aborted")
    expect(isUploadAborted(err)).toBe(true)
    expect(fake.aborted).toBe(1)
  })

  it("rejects an already aborted signal without creating a request", async () => {
    vi.stubGlobal("XMLHttpRequest", FakeXhr)
    const controller = new AbortController()
    controller.abort()
    const err = await rejection(uploadFile(makeFile(), { signal: controller.signal }))
    expect(err.kind).toBe("aborted")
    expect(FakeXhr.instances).toHaveLength(0)
  })

  it("isUploadAborted is false for other errors and values", () => {
    expect(isUploadAborted(new Error("x"))).toBe(false)
    expect(isUploadAborted(null)).toBe(false)
  })
})

describe("URL per upload (D43)", () => {
  it("uses the URL passed by the component", () => {
    vi.stubGlobal("XMLHttpRequest", FakeXhr)
    void uploadFile(makeFile(), { url: "https://uploads.example/api" })
    expect(FakeXhr.instances[0]?.url).toBe("https://uploads.example/api")
  })

  it("falls back to the default without a URL", () => {
    const { fake, svc } = service()
    void svc.upload(makeFile(), {})
    expect(fake.url).toBe(DEFAULT_UPLOAD_URL)
  })
})

describe("parseFileRef", () => {
  it("narrows a valid body and drops extra fields", () => {
    expect(parseFileRef(SERVER_BODY)).toEqual(REF)
  })

  it.each([
    ["string size", { ...REF, size: "5" }],
    ["negative size", { ...REF, size: -1 }],
    ["infinite size", { ...REF, size: Number.POSITIVE_INFINITY }],
    ["missing id", { ...REF, id: undefined }],
    ["null", null],
    ["array", [REF]],
  ])("rejects %s", (_label, value) => {
    expect(parseFileRef(value)).toBeNull()
  })
})

describe("UploadServiceProvider", () => {
  it("returns the default service without a provider", () => {
    const { result } = renderHook(() => useUploadService())
    expect(result.current).toBe(defaultUploadService)
  })

  it("returns the injected service", () => {
    const fake: UploadService = { upload: () => Promise.resolve(REF) }
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(UploadServiceProvider, { service: fake }, children)
    const { result } = renderHook(() => useUploadService(), { wrapper })
    expect(result.current).toBe(fake)
  })
})
