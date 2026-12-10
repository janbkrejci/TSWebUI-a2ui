import type { JsonValue } from "@tswebui/protocol/types"
import type { WidgetProps } from "@tswebui/renderer/react"
import type { FileUploadDef } from "@tswebui/schemas/components/FileUpload/schema"
import { formatFileSize } from "@tswebui/schemas/runtime/format"
import {
  type ChangeEvent,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from "react"
import { FieldShell } from "../../field/FieldShell"
import { useFieldKeys } from "../../field/keys"
import { useField } from "../../field/useField"
import { cn } from "../../lib/cn"
import { useAgentUrl } from "../../runtime/agentUrl"
import { renderIcon } from "../../runtime/icons"
import { useLocale } from "../../runtime/locale"
import { useT } from "../../runtime/strings"
import {
  DEFAULT_UPLOAD_URL,
  type FileRef,
  isUploadAborted,
  parseFileRef,
  type UploadProgress,
  useUploadService,
} from "../../runtime/upload"

/** TS `accept` aliases (catalog.md C31), each expanded to extensions and MIME types. */
export const ACCEPT_ALIASES: Readonly<Record<string, readonly string[]>> = {
  excel: [
    ".xls",
    ".xlsx",
    "application/vnd.ms-excel",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ],
  word: [
    ".doc",
    ".docx",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ],
  image: ["image/*"],
  pdf: [".pdf", "application/pdf"],
  text: [".txt", "text/plain"],
  json: [".json", "application/json"],
  markdown: [".md", "text/markdown"],
  zip: [
    ".zip",
    ".7z",
    ".rar",
    "application/zip",
    "application/x-7z-compressed",
    "application/vnd.rar",
  ],
}

/**
 * Expands an `accept` prop to a native `accept` string: aliases become their lists, MIME types and
 * `.ext` stay, a bare `ext` becomes `.ext`. Duplicates are dropped; an empty result is `undefined`.
 */
export function expandAccept(accept: string | undefined): string | undefined {
  if (accept === undefined) return undefined
  const out: string[] = []
  for (const raw of accept.split(",")) {
    const token = raw.trim()
    if (token === "") continue
    const alias = ACCEPT_ALIASES[token.toLowerCase()]
    const items = alias ?? [token.includes("/") || token.startsWith(".") ? token : `.${token}`]
    for (const item of items) if (!out.includes(item)) out.push(item)
  }
  return out.length === 0 ? undefined : out.join(",")
}

/** Whether a file matches an expanded `accept` string (drop bypasses the native filter). */
export function matchesAccept(
  file: { readonly name: string; readonly type: string },
  expanded: string | undefined
): boolean {
  if (expanded === undefined) return true
  const name = file.name.toLowerCase()
  const type = file.type.toLowerCase()
  return expanded.split(",").some((raw) => {
    const token = raw.trim().toLowerCase()
    if (token === "") return false
    if (token.startsWith(".")) return name.endsWith(token)
    if (token.endsWith("/*")) return type.startsWith(token.slice(0, -1))
    return type === token
  })
}

/** The valid `FileRef` items of a value; anything that is not an array is empty. */
export function toFileRefs(value: unknown): FileRef[] {
  if (!Array.isArray(value)) return []
  const out: FileRef[] = []
  for (const item of value) {
    const ref = parseFileRef(item)
    if (ref !== null) out.push(ref)
  }
  return out
}

function toText(value: unknown): string {
  if (typeof value === "string") return value
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  return ""
}

const fileKey = (file: { readonly name: string; readonly size: number }): string =>
  `${file.name}\u0000${file.size}`

/** A file that is uploading or whose upload failed. It lives in local state only, never in the model. */
type PendingUpload = {
  key: number
  file: File
  status: "uploading" | "failed"
  /** Upload progress in [0, 1], null when unknown. */
  fraction: number | null
  controller: AbortController | null
  /** Releases this upload's hold on the Form submit gate (RF4). */
  release: (() => void) | null
}

/**
 * FileUpload (C31): a drop zone (or add link) that uploads each chosen or dropped file through the
 * injected upload service and writes the `FileRef[]` value (D29). Each uploading file shows a row
 * with progress and a cancel button; a failed upload shows a row with retry and remove. Files are
 * written only after their upload succeeds, and inside a Form each upload in flight blocks submit
 * (RF4, RF8). A port of TSWebUI
 * `ts-form/widgets/file-widget.tsx`, with the drag counter and dedupe of the Omnibus client.
 *
 * Fixes: size 0 is shown as a size, not "0" (B22); download and remove have aria-labels (B23);
 * a disabled or readOnly field ignores drops (B24); sizes use F7 (B25).
 */
export function FileUpload({ props, def, api }: WidgetProps<FileUploadDef>): ReactNode {
  const t = useT()
  const locale = useLocale()
  const service = useUploadService()
  const uploadUrl = useAgentUrl(
    typeof props.uploadUrl === "string" && props.uploadUrl.trim() !== ""
      ? props.uploadUrl.trim()
      : DEFAULT_UPLOAD_URL
  )

  const f = useField<HTMLElement>({
    api,
    def,
    props: {
      label: toText(props.label),
      required: props.required === true,
      disabled: props.disabled === true,
      readOnly: props.readOnly === true,
      hint: typeof props.hint === "string" ? props.hint : undefined,
      error: typeof props.error === "string" ? props.error : undefined,
      hideLabel: props.hideLabel === true,
      autofocus: props.autofocus === true,
      excludeFromSubmit: props.excludeFromSubmit === true,
      visible: (props as { visible?: unknown }).visible !== false,
      changeAction: props.changeAction,
    },
  })

  const multiple = props.multiple === true
  const maxSize = typeof props.maxSize === "number" ? props.maxSize : undefined
  const maxFiles = typeof props.maxFiles === "number" ? props.maxFiles : undefined
  const accept = expandAccept(typeof props.accept === "string" ? props.accept : undefined)
  const locked = f.readOnly || f.disabled
  const showDropZone = props.showDropZone !== false

  // Mirror state (X6): an external change always wins.
  const allExternal = toFileRefs(props.value)
  const external = multiple ? allExternal : allExternal.slice(0, 1)
  const externalKey = JSON.stringify(external)
  const [current, setCurrent] = useState<FileRef[]>(external)
  const [seenExternal, setSeenExternal] = useState(externalKey)
  if (externalKey !== seenExternal) {
    setSeenExternal(externalKey)
    setCurrent(external)
  }
  const currentRef = useRef(current)
  currentRef.current = current

  const [pending, setPending] = useState<PendingUpload[]>([])
  const pendingRef = useRef<PendingUpload[]>(pending)
  const nextKey = useRef(0)

  const [rejections, setRejections] = useState<string[]>([])
  const [dragging, setDragging] = useState(false)
  const dragDepth = useRef(0)
  const inputRef = useRef<HTMLInputElement | null>(null)

  const keys = useFieldKeys(f, api, {
    enterAction: props.enterAction,
    enterBehavior: "none",
    escapeAction: props.escapeAction,
    getValue: () => currentRef.current,
  })

  const write = (next: FileRef[]): void => {
    if (locked) return
    setCurrent(next)
    currentRef.current = next
    const value = next as unknown as JsonValue
    api.write("value", value)
    f.onEdit()
    void f.commit(value)
  }

  const setPendingList = (next: PendingUpload[]): void => {
    pendingRef.current = next
    setPending(next)
  }
  const findEntry = (key: number): PendingUpload | undefined =>
    pendingRef.current.find((entry) => entry.key === key)
  const updateEntry = (key: number, patch: Partial<PendingUpload>): void => {
    if (findEntry(key) === undefined) return
    setPendingList(
      pendingRef.current.map((entry) => (entry.key === key ? { ...entry, ...patch } : entry))
    )
  }
  const removeEntry = (key: number): void => {
    setPendingList(pendingRef.current.filter((entry) => entry.key !== key))
  }

  // Unmount: abort every upload in flight and release the Form gate.
  useEffect(
    () => () => {
      for (const entry of pendingRef.current) {
        entry.controller?.abort()
        entry.release?.()
      }
    },
    []
  )

  const startEntry = (key: number, file: File): PendingUpload => ({
    key,
    file,
    status: "uploading",
    fraction: null,
    controller: new AbortController(),
    release: f.form.beginUpload(),
  })

  /** Uploads one entry; resolves with the FileRef on success, null on failure or cancel. */
  const uploadEntry = async (entry: PendingUpload): Promise<FileRef | null> => {
    const { controller } = entry
    if (controller === null) return null
    const isCurrent = (): boolean => findEntry(entry.key)?.controller === controller
    try {
      const ref = await service.upload(entry.file, {
        url: uploadUrl,
        signal: controller.signal,
        onProgress: (p: UploadProgress) => {
          if (isCurrent()) updateEntry(entry.key, { fraction: p.fraction })
        },
      })
      if (!isCurrent()) return null
      entry.release?.()
      removeEntry(entry.key)
      return ref
    } catch (e) {
      if (isUploadAborted(e) || !isCurrent()) return null
      entry.release?.()
      updateEntry(entry.key, { status: "failed", fraction: null, controller: null, release: null })
      return null
    }
  }

  const commitBatch = (batch: readonly FileRef[]): void => {
    if (batch.length === 0) return
    if (!multiple) {
      write([batch[0] as FileRef])
      return
    }
    const seen = new Set(currentRef.current.map(fileKey))
    const added = batch.filter((ref) => {
      const key = fileKey(ref)
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    if (added.length === 0) return
    write([...currentRef.current, ...added])
  }

  /** One pick, drop or retry is one batch: its successful uploads are written in one write. */
  const runBatch = async (entries: readonly PendingUpload[]): Promise<void> => {
    const results = await Promise.all(entries.map(uploadEntry))
    commitBatch(results.filter((ref): ref is FileRef => ref !== null))
  }

  const dropEntry = (entry: PendingUpload): void => {
    entry.controller?.abort()
    entry.release?.()
  }

  const addFiles = async (incoming: readonly File[]): Promise<void> => {
    if (locked || incoming.length === 0) return
    const messages: string[] = []
    let files = incoming.filter((file) => matchesAccept(file, accept))
    if (multiple) {
      const seen = new Set([
        ...currentRef.current.map(fileKey),
        ...pendingRef.current.map((entry) => fileKey(entry.file)),
      ])
      files = files.filter((file) => {
        const key = fileKey(file)
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })
    } else {
      files = files.slice(0, 1)
    }
    if (maxSize !== undefined) {
      files = files.filter((file) => {
        if (file.size <= maxSize) return true
        messages.push(
          t("file.tooLarge", { name: file.name, size: formatFileSize(maxSize, locale) })
        )
        return false
      })
    }
    if (multiple && maxFiles !== undefined) {
      const room = Math.max(0, maxFiles - currentRef.current.length - pendingRef.current.length)
      if (files.length > room) {
        files = files.slice(0, room)
        messages.push(t("file.tooMany", { n: maxFiles }))
      }
    }
    setRejections(messages)
    if (files.length === 0) return

    // Single mode: only the newest upload can win.
    let kept = pendingRef.current
    if (!multiple) {
      for (const entry of kept) dropEntry(entry)
      kept = []
    }
    const entries = files.map((file) => {
      nextKey.current += 1
      return startEntry(nextKey.current, file)
    })
    setPendingList([...kept, ...entries])
    await runBatch(entries)
  }

  const focusField = (): void => {
    // The row's button unmounts; keep focus on the field.
    f.elementRef.current?.focus()
  }

  const cancel = (key: number): void => {
    const entry = findEntry(key)
    if (entry === undefined) return
    dropEntry(entry)
    removeEntry(key)
    focusField()
  }

  const removeFailed = (key: number): void => {
    removeEntry(key)
    focusField()
  }

  const retry = (key: number): void => {
    const entry = findEntry(key)
    if (entry === undefined || locked) return
    const next = startEntry(key, entry.file)
    setPendingList(pendingRef.current.map((item) => (item.key === key ? next : item)))
    focusField()
    void runBatch([next])
  }

  const remove = (index: number): void => {
    setRejections([])
    write(currentRef.current.filter((_, i) => i !== index))
    focusField()
  }

  const openPicker = (): void => {
    if (!locked) inputRef.current?.click()
  }

  const onInputChange = (e: ChangeEvent<HTMLInputElement>): void => {
    const files = Array.from(e.currentTarget.files ?? [])
    // Reset so the same file can be chosen again.
    e.currentTarget.value = ""
    void addFiles(files)
  }

  const onZoneKeyDown = (e: KeyboardEvent<HTMLElement>): void => {
    if (e.key === "Enter" && props.enterAction === undefined) {
      e.preventDefault()
      openPicker()
      return
    }
    if (e.key === " ") {
      e.preventDefault()
      openPicker()
      return
    }
    keys.onKeyDown(e)
  }

  const onDragEnter = (e: DragEvent<HTMLElement>): void => {
    if (locked) return
    e.preventDefault()
    dragDepth.current += 1
    setDragging(true)
  }
  const onDragOver = (e: DragEvent<HTMLElement>): void => {
    if (locked) return
    e.preventDefault()
  }
  const onDragLeave = (e: DragEvent<HTMLElement>): void => {
    if (locked) return
    e.preventDefault()
    dragDepth.current = Math.max(0, dragDepth.current - 1)
    if (dragDepth.current === 0) setDragging(false)
  }
  const onDrop = (e: DragEvent<HTMLElement>): void => {
    if (locked) return
    e.preventDefault()
    dragDepth.current = 0
    setDragging(false)
    void addFiles(Array.from(e.dataTransfer?.files ?? []))
  }

  const textId = `${f.ids.control}-text`
  const showLabel = f.label !== "" && !f.hideLabel
  // A <label for> does not name a div: reference the visible label plus the control's own text.
  const labelledBy = showLabel ? `${f.ids.label} ${textId}` : f.hideLabel ? undefined : textId
  // aria-required is not allowed on role=button or group (axe aria-allowed-attr); the visible
  // label that names the control carries the required marker.
  const controlProps = { ...f.controlProps, "aria-required": undefined }
  const elementRef = f.elementRef as RefObject<HTMLDivElement | null>
  const buttonRef = f.elementRef as RefObject<HTMLButtonElement | null>

  let control: ReactNode = null
  if (locked) {
    control = (
      <div
        ref={elementRef}
        {...controlProps}
        role="group"
        aria-labelledby={showLabel ? f.ids.label : undefined}
        aria-label={showLabel ? undefined : (controlProps["aria-label"] ?? t("file.fileUpload"))}
        aria-disabled={f.disabled ? true : undefined}
        tabIndex={f.disabled ? -1 : 0}
        onBlur={f.onBlur}
        className={cn(
          "rounded-md focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
          f.disabled && "opacity-50"
        )}
      >
        {renderRows()}
      </div>
    )
  } else if (showDropZone) {
    control = (
      <>
        <div
          ref={elementRef}
          {...controlProps}
          role="button"
          tabIndex={0}
          aria-labelledby={labelledBy}
          data-dragging={dragging ? "" : undefined}
          onClick={openPicker}
          onKeyDown={onZoneKeyDown}
          onBlur={f.onBlur}
          onDragEnter={onDragEnter}
          onDragOver={onDragOver}
          onDragLeave={onDragLeave}
          onDrop={onDrop}
          className={cn(
            "flex cursor-pointer flex-col items-center justify-center gap-2 rounded-md border-2 border-dashed border-input p-6 text-center text-sm text-muted-foreground",
            "focus-visible:border-ring focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
            dragging && "border-primary bg-primary/5",
            f.invalid && "border-destructive"
          )}
        >
          {renderIcon("upload", { size: 24 })}
          <span id={textId}>
            {toText(props.dropLabel) || t(multiple ? "file.dropFiles" : "file.dropFile")}
          </span>
        </div>
        {renderRows("mt-2")}
      </>
    )
  } else {
    control = (
      <>
        {renderRows()}
        <button
          ref={buttonRef}
          type="button"
          {...controlProps}
          aria-labelledby={labelledBy}
          onClick={openPicker}
          onKeyDown={keys.onKeyDown}
          onBlur={f.onBlur}
          className={cn(
            "flex w-fit cursor-pointer items-center gap-1 rounded-sm text-sm text-primary underline-offset-4 hover:underline",
            "focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
            f.invalid && "text-destructive"
          )}
        >
          {renderIcon("attachFile", { size: 16 })}
          <span id={textId}>
            {toText(props.addFileLabel) || t(multiple ? "file.addFiles" : "file.addFile")}
          </span>
        </button>
      </>
    )
  }

  function renderRows(className?: string): ReactNode {
    if (current.length === 0 && pending.length === 0) return null
    return (
      <ul className={cn("space-y-1", className)}>
        {current.map((file, i) => {
          const size = formatFileSize(file.size, locale)
          return (
            <li
              key={file.id === "" ? `${i}` : file.id}
              data-file-row=""
              className="flex items-center gap-2 rounded-md border border-border px-2 py-1 text-sm"
            >
              {renderIcon("description", { size: 16, className: "shrink-0 text-muted-foreground" })}
              <span className="min-w-0 flex-1 truncate">{file.name}</span>
              {size !== "" && (
                <span className="shrink-0 text-xs text-muted-foreground">{size}</span>
              )}
              {file.url !== "" && (
                <a
                  href={file.url}
                  download={file.name}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`${t("common.download")} ${file.name}`}
                  className="inline-flex shrink-0 items-center rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                >
                  {renderIcon("download", { size: 16 })}
                </a>
              )}
              {!locked && (
                <button
                  type="button"
                  aria-label={`${t("common.remove")} ${file.name}`}
                  onClick={() => remove(i)}
                  className="inline-flex shrink-0 cursor-pointer items-center rounded-sm text-muted-foreground hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                >
                  {renderIcon("close", { size: 16 })}
                </button>
              )}
            </li>
          )
        })}
        {pending.map(renderPending)}
      </ul>
    )
  }

  function renderPending(entry: PendingUpload): ReactNode {
    const { file } = entry
    const failed = entry.status === "failed"
    const pct = entry.fraction === null ? null : Math.round(entry.fraction * 100)
    const buttonClass =
      "inline-flex shrink-0 cursor-pointer items-center rounded-sm text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
    return (
      <li
        key={`pending-${entry.key}`}
        data-file-pending={entry.status}
        className={cn(
          "flex items-center gap-2 rounded-md border px-2 py-1 text-sm",
          failed ? "border-destructive" : "border-border"
        )}
      >
        {failed
          ? renderIcon("error", { size: 16, className: "shrink-0 text-destructive" })
          : renderIcon("description", { size: 16, className: "shrink-0 text-muted-foreground" })}
        <span className="min-w-0 flex-1 truncate">{file.name}</span>
        {failed ? (
          <span className="shrink-0 text-xs text-destructive">{t("file.uploadFailed")}</span>
        ) : (
          <>
            <span className="shrink-0 text-xs text-muted-foreground">
              {formatFileSize(file.size, locale)}
            </span>
            <div
              role="progressbar"
              aria-label={file.name}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={pct === null ? undefined : pct}
              className="h-1.5 w-24 shrink-0 overflow-hidden rounded-full bg-muted"
            >
              {pct === null ? (
                <div className="h-full w-1/3 animate-pulse rounded-full bg-primary" />
              ) : (
                <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
              )}
            </div>
          </>
        )}
        {!locked && failed && (
          <>
            <button
              type="button"
              aria-label={`${t("file.retry")} ${file.name}`}
              onClick={() => retry(entry.key)}
              className={cn(buttonClass, "gap-1 text-xs hover:text-foreground")}
            >
              {renderIcon("refresh", { size: 14 })}
              <span>{t("file.retry")}</span>
            </button>
            <button
              type="button"
              aria-label={`${t("common.remove")} ${file.name}`}
              onClick={() => removeFailed(entry.key)}
              className={cn(buttonClass, "hover:text-destructive")}
            >
              {renderIcon("close", { size: 16 })}
            </button>
          </>
        )}
        {!locked && !failed && (
          <button
            type="button"
            aria-label={`${t("file.cancelUpload")} ${file.name}`}
            onClick={() => cancel(entry.key)}
            className={cn(buttonClass, "hover:text-destructive")}
          >
            {renderIcon("close", { size: 16 })}
          </button>
        )}
      </li>
    )
  }

  return (
    <FieldShell field={f}>
      <input
        ref={inputRef}
        type="file"
        hidden
        tabIndex={-1}
        aria-hidden="true"
        accept={accept}
        multiple={multiple}
        disabled={locked}
        onChange={onInputChange}
      />
      {control}
      <div aria-live="polite">
        {rejections.map((message, i) => (
          <p key={`${i}`} className="pt-1 text-xs leading-tight text-destructive">
            {message}
          </p>
        ))}
        {pending
          .filter((entry) => entry.status === "failed")
          .map((entry) => (
            <p key={`failed-${entry.key}`} className="sr-only">
              {`${entry.file.name}: ${t("file.uploadFailed")}`}
            </p>
          ))}
      </div>
    </FieldShell>
  )
}
