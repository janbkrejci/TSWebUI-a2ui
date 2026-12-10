import type { JsonValue } from "@tswebui/protocol/types"
import type { ResolvedProps, WidgetProps } from "@tswebui/renderer/react"
import {
  THUMBNAIL_SIZES,
  type ThumbnailSize,
} from "@tswebui/schemas/components/ImageUpload/constants"
import type { ImageUploadDef } from "@tswebui/schemas/components/ImageUpload/schema"
import type { PreviewDef } from "@tswebui/schemas/components/Preview/schema"
import { formatFileSize } from "@tswebui/schemas/runtime/format"
import { Dialog as DialogPrimitive } from "radix-ui"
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
import { OverlayLayer, overlayZIndex } from "../../runtime/overlay"
import { useT } from "../../runtime/strings"
import {
  DEFAULT_UPLOAD_URL,
  type FileRef,
  isUploadAborted,
  type UploadProgress,
  useUploadService,
} from "../../runtime/upload"
import {
  DIALOG_CLOSE_CLASS,
  DIALOG_FRAME_CLASS,
  DIALOG_PANEL_CLASS,
  Dialog,
  DialogClose,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
} from "../../ui/dialog"
import { matchesAccept, toFileRefs } from "../FileUpload/FileUpload"
import { Preview } from "../Preview/Preview"
import { safePreviewUrl } from "../Preview/url"

/** The fixed accept filter of ImageUpload (catalog.md C32). */
export const IMAGE_ACCEPT = "image/*"

/** Thumbnail edge in pixels per `thumbnailSize`. */
export const THUMBNAIL_PX: Readonly<Record<ThumbnailSize, number>> = { sm: 48, md: 64, lg: 96 }

const toThumbnailSize = (value: unknown): ThumbnailSize =>
  (THUMBNAIL_SIZES as readonly unknown[]).includes(value) ? (value as ThumbnailSize) : "md"

function toText(value: unknown): string {
  if (typeof value === "string") return value
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  return ""
}

const fileKey = (file: { readonly name: string; readonly size: number }): string =>
  `${file.name}\u0000${file.size}`

/** A local blob URL for a picked file, or null where the platform has none (jsdom). */
function createPreviewUrl(file: File): string | null {
  if (typeof URL.createObjectURL !== "function") return null
  try {
    return URL.createObjectURL(file)
  } catch {
    return null
  }
}

function revokePreviewUrl(url: string | null): void {
  if (url !== null && typeof URL.revokeObjectURL === "function") URL.revokeObjectURL(url)
}

/** An image that is uploading or whose upload failed. It lives in local state only, never in the model. */
type PendingUpload = {
  key: number
  file: File
  status: "uploading" | "failed"
  /** Upload progress in [0, 1], null when unknown. */
  fraction: number | null
  controller: AbortController | null
  /** Releases this upload's hold on the Form submit gate (RF4). */
  release: (() => void) | null
  /** Blob URL of the local thumbnail; revoked when the entry leaves the list. */
  previewUrl: string | null
}

const POSITION_CLASS = "fixed inset-0 flex items-end justify-center sm:items-center sm:p-4"

const THUMB_BOX_CLASS =
  "inline-flex shrink-0 items-center justify-center overflow-hidden rounded-sm border border-border bg-muted text-muted-foreground"

/**
 * ImageUpload (C32): FileUpload (C31) restricted to `image/*`, with a cover thumbnail per row. The
 * thumbnail comes from the file reference `url`, or while uploading from a blob URL of the local
 * file, which is revoked as soon as the row leaves the pending list (success, cancel, removal,
 * replacement, unmount). Clicking a thumbnail opens a dialog with the C09 Preview of the image.
 * A port of TSWebUI `ts-form-field.js` `case 'image'` (a file input with `accept="image/*"` and no
 * preview) on top of C31. Keeps the C31 fixes B22–B25 (size 0 shown, labelled row buttons, locked
 * field ignores drops, F7 sizes). Dropped non-image files are ignored, as C31 ignores any file
 * outside `accept`.
 *
 * Single mode (`multiple` not true) is one surface: without a value the drop zone (or
 * the add link); with one, a 160 px preview of the image (it opens the dialog) and the file name
 * with two small actions, Change (the file picker; the upload replaces the value) and Remove. A
 * replacement in flight shows its pending row under the surface. Multiple mode keeps the rows.
 */
export function ImageUpload({ props, def, api }: WidgetProps<ImageUploadDef>): ReactNode {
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
  const thumbPx = THUMBNAIL_PX[toThumbnailSize(props.thumbnailSize)]
  const thumbStyle = { width: thumbPx, height: thumbPx }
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

  const [previewFile, setPreviewFile] = useState<FileRef | null>(null)
  const returnFocus = useRef<HTMLElement | null>(null)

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
  /** Removes an entry from the list and revokes its blob URL. */
  const removeEntry = (key: number): void => {
    const entry = findEntry(key)
    if (entry === undefined) return
    revokePreviewUrl(entry.previewUrl)
    setPendingList(pendingRef.current.filter((item) => item.key !== key))
  }

  // Unmount: abort every upload in flight, release the Form gate and revoke the blob URLs.
  useEffect(
    () => () => {
      for (const entry of pendingRef.current) {
        entry.controller?.abort()
        entry.release?.()
        revokePreviewUrl(entry.previewUrl)
      }
      pendingRef.current = []
    },
    []
  )

  const startEntry = (key: number, file: File, previewUrl: string | null): PendingUpload => ({
    key,
    file,
    status: "uploading",
    fraction: null,
    controller: new AbortController(),
    release: f.form.beginUpload(),
    previewUrl,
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

  const abortEntry = (entry: PendingUpload): void => {
    entry.controller?.abort()
    entry.release?.()
  }

  const addFiles = async (incoming: readonly File[]): Promise<void> => {
    if (locked || incoming.length === 0) return
    const messages: string[] = []
    let files = incoming.filter((file) => matchesAccept(file, IMAGE_ACCEPT))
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
      for (const entry of kept) {
        abortEntry(entry)
        revokePreviewUrl(entry.previewUrl)
      }
      kept = []
    }
    const entries = files.map((file) => {
      nextKey.current += 1
      return startEntry(nextKey.current, file, createPreviewUrl(file))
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
    abortEntry(entry)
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
    // The retry keeps the blob URL of the failed entry.
    const next = startEntry(key, entry.file, entry.previewUrl)
    setPendingList(pendingRef.current.map((item) => (item.key === key ? next : item)))
    focusField()
    void runBatch([next])
  }

  const remove = (index: number): void => {
    setRejections([])
    write(currentRef.current.filter((_, i) => i !== index))
    focusField()
  }

  // Removing the single image swaps the surface for the drop zone: focus it after the render.
  const focusAfterRender = useRef(false)
  useEffect(() => {
    if (!focusAfterRender.current) return
    focusAfterRender.current = false
    f.elementRef.current?.focus()
  })
  const removeSingle = (): void => {
    setRejections([])
    focusAfterRender.current = true
    write([])
  }

  const openPicker = (): void => {
    if (!locked) inputRef.current?.click()
  }

  const openPreview = (file: FileRef): void => {
    const active = document.activeElement
    returnFocus.current = active instanceof HTMLElement && active !== document.body ? active : null
    setPreviewFile(file)
  }
  // Radix returns focus to a DialogTrigger, which is not used here: refocus the thumbnail.
  const restoreFocus = (event: Event): void => {
    const target = returnFocus.current
    returnFocus.current = null
    if (target === null || !target.isConnected) return
    event.preventDefault()
    target.focus()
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

  const single = current[0]
  let control: ReactNode = null
  if (!multiple && single !== undefined) {
    control = (
      <>
        {renderSurface(single)}
        {renderRows("mt-2", true)}
      </>
    )
  } else if (locked) {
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

  function renderThumbnail(file: FileRef): ReactNode {
    const src = safePreviewUrl(file.url)
    if (src === null) {
      return (
        <span className={THUMB_BOX_CLASS} style={thumbStyle} data-thumbnail-empty="">
          {renderIcon("photo", { size: 16 })}
        </span>
      )
    }
    // Viewing is not editing: the thumbnail opens the preview also when readOnly or disabled.
    return (
      <button
        type="button"
        aria-label={file.name}
        data-thumbnail=""
        onClick={() => openPreview(file)}
        className={cn(
          THUMB_BOX_CLASS,
          "cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        )}
        style={thumbStyle}
      >
        <img src={src} alt="" className="size-full object-cover" />
      </button>
    )
  }

  /** The single-mode surface of one image: its preview, its name, Change and Remove. */
  function renderSurface(file: FileRef): ReactNode {
    const src = safePreviewUrl(file.url)
    const actionClass = cn(
      "inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-sm text-xs text-primary underline-offset-4 hover:underline",
      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
    )
    return (
      <div
        ref={elementRef}
        {...controlProps}
        role="group"
        tabIndex={-1}
        aria-labelledby={showLabel ? f.ids.label : undefined}
        aria-label={showLabel ? undefined : (controlProps["aria-label"] ?? file.name)}
        aria-disabled={f.disabled ? true : undefined}
        data-slot="image-upload-surface"
        data-dragging={dragging ? "" : undefined}
        onBlur={f.onBlur}
        onDragEnter={onDragEnter}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
        className={cn(
          "flex flex-col gap-2 rounded-md border border-border bg-muted/40 p-2 focus-visible:outline-none",
          dragging && "border-primary bg-primary/5",
          f.invalid && "border-destructive",
          f.disabled && "opacity-50"
        )}
      >
        {src === null ? (
          <span
            className="flex h-40 w-full items-center justify-center rounded-sm bg-muted text-muted-foreground"
            data-thumbnail-empty=""
          >
            {renderIcon("photo", { size: 24 })}
          </span>
        ) : (
          <button
            type="button"
            aria-label={file.name}
            data-thumbnail=""
            onClick={() => openPreview(file)}
            className="flex h-40 w-full cursor-pointer items-center justify-center overflow-hidden rounded-sm bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <img src={src} alt="" className="max-h-full max-w-full object-contain" />
          </button>
        )}
        <div data-file-row="" className="flex min-w-0 items-center gap-3 text-sm">
          <span id={textId} className="min-w-0 flex-1 truncate">
            {file.name}
          </span>
          {!locked && (
            <>
              <button
                type="button"
                aria-label={`${t("file.changeImage")} ${file.name}`}
                data-slot="image-upload-change"
                onClick={openPicker}
                className={actionClass}
              >
                {renderIcon("upload", { size: 14 })}
                <span>{t("file.changeImage")}</span>
              </button>
              <button
                type="button"
                aria-label={`${t("file.removeImage")} ${file.name}`}
                data-slot="image-upload-remove"
                onClick={removeSingle}
                className={cn(actionClass, "text-muted-foreground hover:text-destructive")}
              >
                {renderIcon("close", { size: 14 })}
                <span>{t("file.removeImage")}</span>
              </button>
            </>
          )}
        </div>
      </div>
    )
  }

  function renderRows(className?: string, pendingOnly = false): ReactNode {
    const shown = pendingOnly ? [] : current
    if (shown.length === 0 && pending.length === 0) return null
    return (
      <ul className={cn("space-y-1", className)}>
        {shown.map((file, i) => {
          const size = formatFileSize(file.size, locale)
          return (
            <li
              key={file.id === "" ? `${i}` : file.id}
              data-file-row=""
              className="flex items-center gap-2 rounded-md border border-border px-2 py-1 text-sm"
            >
              {renderThumbnail(file)}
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
        <span
          className={cn(THUMB_BOX_CLASS, failed && "border-destructive text-destructive")}
          style={thumbStyle}
        >
          {entry.previewUrl !== null ? (
            <img
              src={entry.previewUrl}
              alt=""
              data-thumbnail-pending=""
              className="size-full object-cover"
            />
          ) : (
            renderIcon(failed ? "error" : "photo", { size: 16 })
          )}
        </span>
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

  const previewProps: ResolvedProps<PreviewDef> | null =
    previewFile === null
      ? null
      : {
          component: "Preview",
          src: previewFile.url,
          kind: "image",
          caption: previewFile.name,
          height: "70vh",
        }

  return (
    <FieldShell field={f}>
      <input
        ref={inputRef}
        type="file"
        hidden
        tabIndex={-1}
        aria-hidden="true"
        accept={IMAGE_ACCEPT}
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
      <Dialog
        open={previewFile !== null}
        onOpenChange={(next) => {
          if (!next) setPreviewFile(null)
        }}
      >
        <DialogPortal>
          <DialogOverlay style={{ zIndex: overlayZIndex("modal") }} />
          <div className={POSITION_CLASS} style={{ zIndex: overlayZIndex("modal") }}>
            <DialogPrimitive.Content
              data-slot="image-preview"
              className={cn(DIALOG_FRAME_CLASS, "sm:max-w-3xl")}
              aria-describedby={undefined}
              onCloseAutoFocus={restoreFocus}
            >
              <OverlayLayer kind="modal" open={previewFile !== null}>
                <div
                  className={cn(
                    DIALOG_PANEL_CLASS,
                    "grid overflow-y-auto rounded-b-none sm:rounded-b-lg"
                  )}
                >
                  <DialogTitle className="pr-8">{previewFile?.name ?? ""}</DialogTitle>
                  {previewProps !== null && <Preview props={previewProps} def={def} api={api} />}
                  <DialogClose className={DIALOG_CLOSE_CLASS} aria-label={t("common.close")}>
                    {renderIcon("close", { size: 16 })}
                  </DialogClose>
                </div>
              </OverlayLayer>
            </DialogPrimitive.Content>
          </div>
        </DialogPortal>
      </Dialog>
    </FieldShell>
  )
}
