/**
 * Upload service for FileUpload and image fields (catalog.md RF8, architecture.md §9.1–§9.2).
 *
 * `uploadFile` sends one file as `multipart/form-data` (field `file`) by XHR `POST` so it can
 * report progress and be aborted. The endpoint is passed per upload: the component resolves its
 * `uploadUrl` prop (default `/api/uploads`) against the agent server (decisions.md D43, `agentUrl.ts`).
 * A successful response is narrowed to a `FileRef`; failures reject with a typed `UploadError`
 * whose `messageKey` is a library string key. `UploadServiceProvider` lets tests and the gallery
 * inject a fake service.
 */

import { createContext, createElement, type ReactElement, type ReactNode, useContext } from "react"
import type { StringKey } from "./strings"

/** Reference to an uploaded file as stored in the data model (§9.2). */
export type FileRef = { id: string; name: string; size: number; type: string; url: string }

/** Default `uploadUrl` prop, relative to the agent server. */
export const DEFAULT_UPLOAD_URL = "/api/uploads"

export interface UploadProgress {
  /** Bytes sent. */
  loaded: number
  /** Total bytes, null when the length is not computable. */
  total: number | null
  /** `loaded / total` clamped to [0, 1], null when `total` is null or 0. */
  fraction: number | null
}

/** Per-upload options. */
export interface UploadOptions {
  /** Endpoint, already resolved by the component; default `DEFAULT_UPLOAD_URL`. */
  url?: string
  onProgress?: (progress: UploadProgress) => void
  signal?: AbortSignal
}

export type UploadErrorKind =
  | "tooLarge"
  | "unsupportedType"
  | "network"
  | "server"
  | "invalidResponse"
  | "aborted"

export class UploadError extends Error {
  readonly kind: UploadErrorKind
  /** HTTP status, null for network errors and aborts. */
  readonly status: number | null
  readonly messageKey: StringKey = "file.uploadFailed"

  constructor(kind: UploadErrorKind, status: number | null) {
    super(`Upload failed: ${kind}${status === null ? "" : ` (HTTP ${status})`}`)
    this.name = "UploadError"
    this.kind = kind
    this.status = status
  }
}

export function isUploadError(e: unknown): e is UploadError {
  return e instanceof UploadError
}

export function isUploadAborted(e: unknown): boolean {
  return isUploadError(e) && e.kind === "aborted"
}

/** Narrows a parsed response body to a `FileRef`; null when a field is missing or invalid. */
export function parseFileRef(value: unknown): FileRef | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null
  const v = value as Record<string, unknown>
  const { id, name, size, type, url } = v
  if (typeof id !== "string" || typeof name !== "string") return null
  if (typeof type !== "string" || typeof url !== "string") return null
  if (typeof size !== "number" || !Number.isFinite(size) || size < 0) return null
  return { id, name, size, type, url }
}

export interface UploadService {
  upload(file: File, options?: UploadOptions): Promise<FileRef>
}

export interface XhrUploadServiceConfig {
  /** Request factory for tests; defaults to `new XMLHttpRequest()`. */
  createRequest?: () => XMLHttpRequest
}

function toProgress(loaded: number, lengthComputable: boolean, total: number): UploadProgress {
  const t = lengthComputable ? total : null
  const fraction = t === null || t === 0 ? null : Math.min(1, Math.max(0, loaded / t))
  return { loaded, total: t, fraction }
}

function errorForStatus(status: number): UploadError | null {
  if (status === 413) return new UploadError("tooLarge", status)
  if (status === 415) return new UploadError("unsupportedType", status)
  if (status < 200 || status > 299) return new UploadError("server", status)
  return null
}

export function createXhrUploadService(config: XhrUploadServiceConfig = {}): UploadService {
  const createRequest = config.createRequest ?? (() => new XMLHttpRequest())
  return {
    upload(file, options = {}) {
      const { onProgress, signal, url = DEFAULT_UPLOAD_URL } = options
      if (signal?.aborted) return Promise.reject(new UploadError("aborted", null))

      return new Promise<FileRef>((resolve, reject) => {
        const xhr = createRequest()
        let settled = false
        const onAbort = () => {
          xhr.abort()
          fail(new UploadError("aborted", null))
        }
        const done = () => {
          if (settled) return false
          settled = true
          signal?.removeEventListener("abort", onAbort)
          return true
        }
        const fail = (error: UploadError) => {
          if (done()) reject(error)
        }

        xhr.open("POST", url)
        xhr.setRequestHeader("Accept", "application/json")
        xhr.upload.onprogress = (e) => {
          if (!settled) onProgress?.(toProgress(e.loaded, e.lengthComputable, e.total))
        }
        xhr.onload = () => {
          const statusError = errorForStatus(xhr.status)
          if (statusError) return fail(statusError)
          let ref: FileRef | null = null
          try {
            ref = parseFileRef(JSON.parse(xhr.responseText))
          } catch {
            ref = null
          }
          if (ref === null) return fail(new UploadError("invalidResponse", xhr.status))
          if (done()) resolve(ref)
        }
        xhr.onerror = () => fail(new UploadError("network", null))
        xhr.ontimeout = () => fail(new UploadError("network", null))
        xhr.onabort = () => fail(new UploadError("aborted", null))
        signal?.addEventListener("abort", onAbort, { once: true })

        const body = new FormData()
        body.append("file", file, file.name)
        xhr.send(body)
      })
    },
  }
}

const xhrService = createXhrUploadService()

/** Uploads `file` to `options.url` (default `DEFAULT_UPLOAD_URL`). */
export function uploadFile(file: File, options?: UploadOptions): Promise<FileRef> {
  return xhrService.upload(file, options)
}

export const defaultUploadService: UploadService = { upload: uploadFile }

const UploadServiceContext = createContext<UploadService | null>(null)

/** Injects an upload service (a fake in tests and the gallery). */
export function UploadServiceProvider(props: {
  service: UploadService
  children?: ReactNode
}): ReactElement {
  return createElement(UploadServiceContext.Provider, { value: props.service }, props.children)
}

/** The injected upload service, else `defaultUploadService`. */
export function useUploadService(): UploadService {
  return useContext(UploadServiceContext) ?? defaultUploadService
}
