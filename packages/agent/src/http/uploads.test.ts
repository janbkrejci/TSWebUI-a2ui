import { existsSync } from "node:fs"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { toIsoWithOffset } from "@tswebui/schemas/runtime/dates"
import type { Hono } from "hono"
import { afterEach, describe, expect, it } from "vitest"
import { createAgentApp } from "./app"
import { NO_AGENT } from "./testAgent"
import {
  contentDisposition,
  DEFAULT_UPLOAD_MAX_BYTES,
  DEFAULT_UPLOAD_MIME_ALLOWLIST,
  isSafeUploadId,
  resolveUploadOptions,
  type UploadedFileRef,
  type UploadOptions,
} from "./uploads"

const FIXED = new Date(2026, 9, 16, 14, 30, 0)
const MAX = 1024
const tempDirs: string[] = []

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "uploads-"))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((d) => rm(d, { recursive: true, force: true })))
})

async function setup(extra: UploadOptions = {}): Promise<{ app: Hono; dir: string; root: string }> {
  const root = await tempDir()
  const dir = join(root, "uploads")
  const app = createAgentApp({
    agent: NO_AGENT,
    uploads: { dir, maxBytes: MAX, now: () => FIXED, ...extra },
  })
  return { app, dir, root }
}

function form(bytes: Uint8Array | string, name: string, type: string): FormData {
  const fd = new FormData()
  fd.append("file", new File([bytes], name, { type }))
  return fd
}

function upload(app: Hono, fd: FormData): Promise<Response> {
  return Promise.resolve(app.request("/api/uploads", { method: "POST", body: fd }))
}

async function uploadOk(app: Hono, fd: FormData): Promise<UploadedFileRef> {
  const res = await upload(app, fd)
  expect(res.status).toBe(201)
  return (await res.json()) as UploadedFileRef
}

describe("POST /api/uploads + GET /api/uploads/:id", () => {
  it("stores the file with a sidecar and returns a FileRef with an offset timestamp", async () => {
    const { app, dir } = await setup()
    const bytes = new Uint8Array([37, 80, 68, 70, 0, 1, 2, 255])
    const ref = await uploadOk(app, form(bytes, "faktura.pdf", "application/pdf"))

    expect(Object.keys(ref).sort()).toEqual(["id", "name", "size", "type", "uploadedAt", "url"])
    expect(isSafeUploadId(ref.id)).toBe(true)
    expect(ref).toMatchObject({ name: "faktura.pdf", size: 8, type: "application/pdf" })
    expect(ref.url).toBe(`/api/uploads/${ref.id}`)
    expect(ref.uploadedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/)
    expect(ref.uploadedAt).toBe(toIsoWithOffset(FIXED))

    const sidecar: unknown = JSON.parse(await readFile(join(dir, `${ref.id}.json`), "utf8"))
    expect(sidecar).toMatchObject({ id: ref.id, name: "faktura.pdf", type: "application/pdf" })

    const res = await app.request(ref.url)
    expect(res.status).toBe(200)
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(bytes)
  })

  it("sends safe download headers with an RFC 5987 filename", async () => {
    const { app } = await setup()
    const ref = await uploadOk(app, form("hello", "faktura č. 1 (2026).pdf", "application/pdf"))
    const res = await app.request(ref.url)
    expect(res.headers.get("content-type")).toBe("application/pdf")
    expect(res.headers.get("content-length")).toBe("5")
    expect(res.headers.get("x-content-type-options")).toBe("nosniff")
    const disposition = res.headers.get("content-disposition") ?? ""
    expect(disposition.startsWith("inline;")).toBe(true)
    expect(disposition).toContain("filename*=UTF-8''faktura%20%C4%8D.%201%20%282026%29.pdf")
  })

  it("contentDisposition escapes quotes, backslashes and non-ASCII in the fallback", () => {
    expect(contentDisposition('a"b\\c č.txt')).toBe(
      "inline; filename=\"a_b_c _.txt\"; filename*=UTF-8''a%22b%5Cc%20%C4%8D.txt"
    )
  })

  it("keeps only the basename of the uploaded file name", async () => {
    const { app } = await setup()
    const ref = await uploadOk(app, form("x", "../../evil.txt", "text/plain"))
    expect(ref.name).toBe("evil.txt")
    const win = await uploadOk(app, form("x", "C:\\temp\\\u0001doc.txt", "text/plain"))
    expect(win.name).toBe("doc.txt")
  })
})

describe("upload limits", () => {
  it("returns 413 for a file over the limit and writes nothing", async () => {
    const { app, dir } = await setup()
    const res = await upload(app, form(new Uint8Array(MAX + 1), "big.pdf", "application/pdf"))
    expect(res.status).toBe(413)
    expect(res.headers.get("content-type")).toBe("application/problem+json")
    expect(await res.json()).toMatchObject({ status: 413, title: "Payload Too Large" })
    expect(existsSync(dir)).toBe(false)
  })

  it("returns 413 via the body limit for a body far over the limit", async () => {
    const { app, dir } = await setup()
    const res = await upload(
      app,
      form(new Uint8Array(MAX + 128 * 1024), "huge.pdf", "application/pdf")
    )
    expect(res.status).toBe(413)
    expect(existsSync(dir)).toBe(false)
  })

  it("accepts a file exactly at the limit", async () => {
    const { app } = await setup()
    const ref = await uploadOk(app, form(new Uint8Array(MAX), "edge.pdf", "application/pdf"))
    expect(ref.size).toBe(MAX)
  })

  it.each([["application/x-msdownload"], ["image/svg+xml"], ["text/html"], [""]])(
    "returns 415 for type %j",
    async (type) => {
      const { app } = await setup()
      const res = await upload(app, form("x", "f.bin", type))
      expect(res.status).toBe(415)
      expect(await res.json()).toMatchObject({ status: 415, title: "Unsupported Media Type" })
    }
  )

  it("normalizes the MIME type and accepts wildcard matches", async () => {
    const { app } = await setup()
    const ref = await uploadOk(app, form("x", "p.png", "IMAGE/PNG; foo=bar"))
    expect(ref.type).toBe("image/png")
    const res = await app.request(ref.url)
    expect(res.headers.get("content-type")).toBe("image/png")
  })

  it("respects a custom allowlist", async () => {
    const { app } = await setup({ allowedTypes: ["text/plain"] })
    expect((await upload(app, form("x", "a.pdf", "application/pdf"))).status).toBe(415)
    expect((await upload(app, form("x", "a.txt", "text/plain"))).status).toBe(201)
  })

  it("returns 400 for a missing file field or a non-multipart body", async () => {
    const { app } = await setup()
    const fd = new FormData()
    fd.append("other", "value")
    const missing = await upload(app, fd)
    expect(missing.status).toBe(400)
    expect(await missing.json()).toMatchObject({ path: "/file" })
    const json = await app.request("/api/uploads", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ file: "x" }),
    })
    expect(json.status).toBe(400)
  })
})

describe("upload ids", () => {
  it.each([
    ["abc-DEF_1", true],
    ["", false],
    ["../x", false],
    ["a/b", false],
    ["a\\b", false],
    ["..", false],
    ["a.b", false],
    ["a\u0000b", false],
    ["x".repeat(64), true],
    ["x".repeat(65), false],
  ])("isSafeUploadId(%j) is %s", (id, expected) => {
    expect(isSafeUploadId(id)).toBe(expected)
  })

  it("rejects traversal ids on GET and DELETE without touching files outside", async () => {
    const { app, root } = await setup()
    const outside = join(root, "secret.json")
    await writeFile(outside, "{}")
    await writeFile(join(root, "secret"), "secret")

    for (const id of ["a.b", "..%2Fsecret", "%2e%2e%2Fsecret", "a%00b", "x".repeat(65)]) {
      for (const method of ["GET", "DELETE"]) {
        const res = await app.request(`/api/uploads/${id}`, { method })
        expect(res.status, `${method} ${id}`).toBe(400)
      }
    }
    for (const id of ["..%2F..%2Fpackage.json", "../secret"]) {
      for (const method of ["GET", "DELETE"]) {
        const res = await app.request(`/api/uploads/${id}`, { method })
        expect([400, 404], `${method} ${id}`).toContain(res.status)
      }
    }
    expect(existsSync(outside)).toBe(true)
    expect(existsSync(join(root, "secret"))).toBe(true)
  })

  it("returns 404 for an unknown safe id", async () => {
    const { app } = await setup()
    expect((await app.request("/api/uploads/unknown-id")).status).toBe(404)
  })
})

describe("DELETE /api/uploads/:id", () => {
  it("removes the file and its sidecar", async () => {
    const { app, dir } = await setup()
    const ref = await uploadOk(app, form("x", "a.txt", "text/plain"))
    const res = await app.request(ref.url, { method: "DELETE" })
    expect(res.status).toBe(204)
    expect(await res.text()).toBe("")
    expect(existsSync(join(dir, ref.id))).toBe(false)
    expect(existsSync(join(dir, `${ref.id}.json`))).toBe(false)
    expect((await app.request(ref.url)).status).toBe(404)
    expect((await app.request(ref.url, { method: "DELETE" })).status).toBe(404)
  })
})

describe("clear on start", () => {
  it.each([
    [true, false],
    [false, true],
  ])("clearOnStart=%s keeps stray files: %s", async (clearOnStart, kept) => {
    const root = await tempDir()
    const stray = join(root, "stray")
    await writeFile(stray, "old")
    const app = createAgentApp({ agent: NO_AGENT, uploads: { dir: root, clearOnStart } })
    expect((await app.request("/api/uploads/some-id")).status).toBe(404)
    expect(existsSync(stray)).toBe(kept)
  })
})

describe("resolveUploadOptions", () => {
  it("reads env and falls back to defaults", () => {
    expect(resolveUploadOptions({ UPLOAD_MAX_BYTES: "2048" }).maxBytes).toBe(2048)
    expect(resolveUploadOptions({ UPLOAD_MAX_BYTES: "abc" }).maxBytes).toBe(
      DEFAULT_UPLOAD_MAX_BYTES
    )
    expect(resolveUploadOptions({ UPLOAD_MAX_BYTES: "0" }).maxBytes).toBe(DEFAULT_UPLOAD_MAX_BYTES)
    expect(
      resolveUploadOptions({ UPLOAD_ALLOWED_TYPES: "text/plain, IMAGE/*" }).allowedTypes
    ).toEqual(["text/plain", "image/*"])
    expect(resolveUploadOptions({ UPLOAD_ALLOWED_TYPES: " , " }).allowedTypes).toBe(
      DEFAULT_UPLOAD_MIME_ALLOWLIST
    )
    expect(resolveUploadOptions({}).clearOnStart).toBe(true)
    expect(resolveUploadOptions({ UPLOAD_PERSIST: "1" }).clearOnStart).toBe(false)
  })

  it("lets explicit options win over env", () => {
    const resolved = resolveUploadOptions(
      { UPLOAD_MAX_BYTES: "2048", UPLOAD_ALLOWED_TYPES: "text/plain", UPLOAD_PERSIST: "1" },
      { maxBytes: 10, allowedTypes: ["audio/*"], clearOnStart: true }
    )
    expect(resolved).toMatchObject({ maxBytes: 10, allowedTypes: ["audio/*"], clearOnStart: true })
  })
})
