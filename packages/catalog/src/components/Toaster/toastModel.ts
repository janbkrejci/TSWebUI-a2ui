/**
 * Pure model of the Toaster (catalog.md C42): normalization of the bound array, the write-back
 * filter and a timer manager with one timer per id. No React, no DOM.
 */
import type { JsonValue } from "@tswebui/protocol/types"
import { DEFAULT_TOAST_DURATION } from "@tswebui/schemas/components/Toaster/constants"
import type { IconNameT } from "@tswebui/schemas/schema/common"
import { TONES, type ToneT } from "@tswebui/schemas/schema/constants"

export type ToastId = string | number

/** A valid toast entry of the bound array. */
export interface ToastItem {
  id: ToastId
  /** Identity key: `1` and `"1"` are distinct ids. */
  key: string
  text: string
  title?: string
  tone: ToneT
}

/** Identity key of an id; the type is part of it so `1` and `"1"` differ. */
export const toastKey = (id: ToastId): string => `${typeof id}:${String(id)}`

function isToastId(v: unknown): v is ToastId {
  return typeof v === "string" || (typeof v === "number" && Number.isFinite(v))
}

function isTone(v: unknown): v is ToneT {
  return typeof v === "string" && (TONES as readonly string[]).includes(v)
}

function toText(v: unknown): string {
  if (typeof v === "string") return v
  if (typeof v === "number" || typeof v === "boolean") return String(v)
  return ""
}

/**
 * Valid toasts of a resolved `items` value. Entries without a string or finite number id are
 * skipped; of entries sharing an id only the first is kept.
 */
export function normalizeToasts(raw: unknown): ToastItem[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: ToastItem[] = []
  for (const entry of raw as unknown[]) {
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) continue
    const rec = entry as Record<string, unknown>
    const id = rec.id
    if (!isToastId(id)) continue
    const key = toastKey(id)
    if (seen.has(key)) continue
    seen.add(key)
    const item: ToastItem = {
      id,
      key,
      text: toText(rec.text),
      tone: isTone(rec.tone) ? rec.tone : "info",
    }
    if (typeof rec.title === "string" && rec.title !== "") item.title = rec.title
    out.push(item)
  }
  return out
}

/** The raw array without every entry whose `id` is `id`; other entries stay untouched. */
export function withoutId(raw: unknown, id: ToastId): JsonValue[] {
  if (!Array.isArray(raw)) return []
  return (raw as JsonValue[]).filter(
    (entry) =>
      entry === null ||
      typeof entry !== "object" ||
      Array.isArray(entry) ||
      (entry as { id?: JsonValue }).id !== id
  )
}

/** A finite positive duration, else the default. */
export function effectiveDuration(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : DEFAULT_TOAST_DURATION
}

/** Icon per tone (X8). */
export const TOAST_ICONS: Readonly<Record<ToneT, IconNameT>> = {
  neutral: "info",
  info: "info",
  success: "checkCircle",
  warning: "warning",
  danger: "error",
}

/** Icon colour token per tone (X9). Written out literally so Tailwind can scan them. */
export const TOAST_TONE_CLASSES: Readonly<Record<ToneT, string>> = {
  neutral: "text-muted-foreground",
  info: "text-info",
  success: "text-success",
  warning: "text-warning",
  danger: "text-destructive",
}

export interface ToastTimers {
  /** Cancels timers of keys no longer present and starts one timer per new key. */
  sync(items: readonly ToastItem[], duration: number): void
  cancel(key: string): void
  clear(): void
  has(key: string): boolean
  readonly size: number
}

/**
 * One timer per toast key. A running timer is never restarted by a later `sync` (re-renders,
 * content or duration changes); a key that disappears loses its timer.
 */
export function createToastTimers(onExpire: (key: string) => void): ToastTimers {
  const timers = new Map<string, ReturnType<typeof setTimeout>>()
  const cancel = (key: string): void => {
    const handle = timers.get(key)
    if (handle === undefined) return
    globalThis.clearTimeout(handle)
    timers.delete(key)
  }
  return {
    sync(items, duration) {
      const present = new Set(items.map((item) => item.key))
      for (const key of [...timers.keys()]) if (!present.has(key)) cancel(key)
      for (const key of present) {
        if (timers.has(key)) continue
        timers.set(
          key,
          globalThis.setTimeout(() => {
            timers.delete(key)
            onExpire(key)
          }, duration)
        )
      }
    },
    cancel,
    clear() {
      for (const handle of timers.values()) globalThis.clearTimeout(handle)
      timers.clear()
    },
    has: (key) => timers.has(key),
    get size() {
      return timers.size
    },
  }
}
