import { randomUUID } from "node:crypto"
import { mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { toIsoWithOffset } from "@tswebui/schemas/runtime/dates"
import { type Context, Hono } from "hono"
import { bodyLimit } from "hono/body-limit"
import type { ContentfulStatusCode } from "hono/utils/http-status"
import { type Problem, problem } from "../session"

/** Default upload size limit: 10 MiB (architecture §9.1). */
export const DEFAULT_UPLOAD_MAX_BYTES = 10 * 1024 * 1024

/** Allowance for the multipart envelope on top of the file size limit. */
const MULTIPART_OVERHEAD_BYTES = 64 * 1024

/** Default MIME allowlist: covers the FileUpload `accept` aliases and the image field. */
export const DEFAULT_UPLOAD_MIME_ALLOWLIST: readonly string[] = [
  "image/*",
  "application/pdf",
  "text/plain",
  "text/csv",
  "text/markdown",
  "application/json",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/zip",
  "application/x-zip-compressed",
  "application/x-7z-compressed",
  "application/vnd.rar",
  "application/x-rar-compressed",
  "video/*",
  "audio/*",
]

/** Types that can run script when served inline from our origin; rejected even under wildcards. */
const MIME_DENYLIST: readonly string[] = ["image/svg+xml", "text/html", "application/xhtml+xml"]

/** Default storage: `.data/uploads` in the working directory (the demo: `apps/server`, gitignored). */
export const DEFAULT_UPLOAD_DIR: string = resolve(process.cwd(), ".data/uploads")

/**
 * Server-side FileRef returned by `POST /api/uploads` (architecture §9.1). Defined here
 * because the catalog's upload runtime pulls in React, which the server never imports.
 */
export type UploadedFileRef = {
  id: string
  name: string
  size: number
  type: string
  url: string
  uploadedAt: string
}

type Sidecar = {
  id: string
  name: string
  size: number
  type: string
  uploadedAt: string
}

export type UploadOptions = {
  /** Storage directory (default `DEFAULT_UPLOAD_DIR`). */
  readonly dir?: string
  /** Maximum file size in bytes (default env `UPLOAD_MAX_BYTES`, else 10 MiB). */
  readonly maxBytes?: number
  /** MIME allowlist, `major/*` wildcards allowed (default env `UPLOAD_ALLOWED_TYPES`, comma list). */
  readonly allowedTypes?: readonly string[]
  /** Clear the storage before the first request (default: demo mode, env `UPLOAD_PERSIST` !== "1"). */
  readonly clearOnStart?: boolean
  /** Clock, for tests. */
  readonly now?: () => Date
}

export type ResolvedUploadOptions = {
  readonly dir: string
  readonly maxBytes: number
  readonly allowedTypes: readonly string[]
  readonly clearOnStart: boolean
  readonly now: () => Date
}

type Env = Readonly<Record<string, string | undefined>>

function parseMaxBytes(raw: string | undefined): number | undefined {
  if (raw === undefined || !/^\d+$/.test(raw.trim())) return undefined
  const value = Number(raw.trim())
  return Number.isSafeInteger(value) && value > 0 ? value : undefined
}

function parseAllowedTypes(raw: string | undefined): readonly string[] | undefined {
  if (raw === undefined) return undefined
  const list = raw
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry !== "")
  return list.length > 0 ? list : undefined
}

/** Merges explicit options over environment variables over defaults. */
export function resolveUploadOptions(
  env: Env,
  overrides: UploadOptions = {}
): ResolvedUploadOptions {
  return {
    dir: overrides.dir ?? DEFAULT_UPLOAD_DIR,
    maxBytes: overrides.maxBytes ?? parseMaxBytes(env.UPLOAD_MAX_BYTES) ?? DEFAULT_UPLOAD_MAX_BYTES,
    allowedTypes:
      overrides.allowedTypes ??
      parseAllowedTypes(env.UPLOAD_ALLOWED_TYPES) ??
      DEFAULT_UPLOAD_MIME_ALLOWLIST,
    clearOnStart: overrides.clearOnStart ?? env.UPLOAD_PERSIST !== "1",
    now: overrides.now ?? (() => new Date()),
  }
}

/** Upload ids are restricted to `[A-Za-z0-9_-]{1,64}`: no dots or separators, so no path traversal. */
export function isSafeUploadId(id: string): boolean {
  return /^[A-Za-z0-9_-]{1,64}$/.test(id)
}

function encodeRfc5987(value: string): string {
  return encodeURIComponent(value).replace(
    /['()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`
  )
}

/** `inline` disposition with an ASCII fallback and the RFC 5987 UTF-8 filename (RFC 6266). */
export function contentDisposition(name: string): string {
  const fallback = name.replace(/[^\x20-\x7e]|["\\]/g, "_")
  return `inline; filename="${fallback}"; filename*=UTF-8''${encodeRfc5987(name)}`
}

function normalizeMime(type: string): string {
  return (type.split(";")[0] ?? "").trim().toLowerCase()
}

function isAllowedMime(type: string, allowed: readonly string[]): boolean {
  if (type === "" || !type.includes("/") || MIME_DENYLIST.includes(type)) return false
  const major = type.slice(0, type.indexOf("/"))
  return allowed.some((entry) => entry === type || entry === `${major}/*`)
}

function sanitizeName(raw: string): string {
  const base = raw.slice(Math.max(raw.lastIndexOf("/"), raw.lastIndexOf("\\")) + 1)
  const clean = base.replace(/[\u0000-\u001f\u007f]/g, "").trim()
  return clean === "" ? "file" : clean.slice(0, 255)
}

function isSidecar(value: unknown): value is Sidecar {
  if (typeof value !== "object" || value === null) return false
  const v = value as Record<string, unknown>
  return (
    typeof v.id === "string" &&
    typeof v.name === "string" &&
    typeof v.size === "number" &&
    typeof v.type === "string" &&
    typeof v.uploadedAt === "string"
  )
}

function problemResponse(c: Context, body: Problem): Response {
  return c.body(JSON.stringify(body), body.status as ContentfulStatusCode, {
    "content-type": "application/problem+json",
  })
}

const invalidId = (): Problem => problem(400, "Bad Request", "Invalid upload id", "")
const unknownUpload = (id: string): Problem =>
  problem(404, "Not Found", `No upload with id "${id}"`, "")
const tooLarge = (maxBytes: number): Problem =>
  problem(413, "Payload Too Large", `File exceeds the limit of ${maxBytes} bytes`, "/file")

async function readSidecar(dir: string, id: string): Promise<Sidecar | undefined> {
  try {
    const parsed: unknown = JSON.parse(await readFile(join(dir, `${id}.json`), "utf8"))
    return isSidecar(parsed) && parsed.id === id ? parsed : undefined
  } catch {
    return undefined
  }
}

/**
 * Routes for `/api/uploads` (architecture §9.1), relative to the mount point. Storage is
 * prepared lazily on the first request, so importing the app never touches the disk.
 */
export function uploadRoutes(options: UploadOptions = {}): Hono {
  const opts = resolveUploadOptions(process.env, options)
  const { dir, maxBytes, allowedTypes, now } = opts
  let readyPromise: Promise<void> | undefined
  const ready = (): Promise<void> => {
    readyPromise ??= (async () => {
      if (opts.clearOnStart) await rm(dir, { recursive: true, force: true })
      await mkdir(dir, { recursive: true })
    })()
    return readyPromise
  }

  const routes = new Hono()

  routes.post(
    "/",
    bodyLimit({
      maxSize: maxBytes + MULTIPART_OVERHEAD_BYTES,
      onError: (c) => problemResponse(c, tooLarge(maxBytes)),
    }),
    async (c) => {
      const contentType = c.req.header("content-type") ?? ""
      const notMultipart = problem(
        400,
        "Bad Request",
        "Body must be multipart/form-data with a file field",
        ""
      )
      if (!contentType.toLowerCase().startsWith("multipart/form-data")) {
        return problemResponse(c, notMultipart)
      }
      let form: Record<string, string | File>
      try {
        form = await c.req.parseBody()
      } catch {
        return problemResponse(c, notMultipart)
      }
      const file = form.file
      if (!(file instanceof File)) {
        return problemResponse(c, problem(400, "Bad Request", "Missing file field", "/file"))
      }
      if (file.size > maxBytes) return problemResponse(c, tooLarge(maxBytes))
      const type = normalizeMime(file.type)
      if (!isAllowedMime(type, allowedTypes)) {
        return problemResponse(
          c,
          problem(
            415,
            "Unsupported Media Type",
            `File type "${type || "(none)"}" is not allowed`,
            "/file"
          )
        )
      }

      await ready()
      const id = randomUUID()
      const sidecar: Sidecar = {
        id,
        name: sanitizeName(file.name),
        size: file.size,
        type,
        uploadedAt: toIsoWithOffset(now()),
      }
      await writeFile(join(dir, id), Buffer.from(await file.arrayBuffer()))
      await writeFile(join(dir, `${id}.json`), JSON.stringify(sidecar))
      const body: UploadedFileRef = {
        id,
        name: sidecar.name,
        size: sidecar.size,
        type: sidecar.type,
        url: `/api/uploads/${id}`,
        uploadedAt: sidecar.uploadedAt,
      }
      return c.json(body, 201)
    }
  )

  routes.get("/:id", async (c) => {
    const id = c.req.param("id")
    if (!isSafeUploadId(id)) return problemResponse(c, invalidId())
    await ready()
    const sidecar = await readSidecar(dir, id)
    if (!sidecar) return problemResponse(c, unknownUpload(id))
    let bytes: Buffer
    try {
      bytes = await readFile(join(dir, id))
    } catch {
      return problemResponse(c, unknownUpload(id))
    }
    return c.body(new Uint8Array(bytes), 200, {
      "content-type": sidecar.type,
      "content-length": String(bytes.byteLength),
      "content-disposition": contentDisposition(sidecar.name),
      "x-content-type-options": "nosniff",
    })
  })

  routes.delete("/:id", async (c) => {
    const id = c.req.param("id")
    if (!isSafeUploadId(id)) return problemResponse(c, invalidId())
    await ready()
    const sidecar = await readSidecar(dir, id)
    if (!sidecar) return problemResponse(c, unknownUpload(id))
    await rm(join(dir, id), { force: true })
    await rm(join(dir, `${id}.json`), { force: true })
    return c.body(null, 204)
  })

  return routes
}
