import type { WidgetProps } from "@tswebui/renderer/react"
import {
  DEFAULT_TOAST_POSITION,
  TOAST_POSITIONS,
  type ToastPosition,
} from "@tswebui/schemas/components/Toaster/constants"
import type { ToasterDef } from "@tswebui/schemas/components/Toaster/schema"
import { type ReactNode, useEffect, useMemo, useRef } from "react"
import { toast } from "sonner"
import { cn } from "../../lib/cn"
import { renderIcon } from "../../runtime/icons"
import { OVERLAY_Z_INDEX, OverlayLayer } from "../../runtime/overlay"
import { useT } from "../../runtime/strings"
import { Toaster as SonnerToaster } from "../../ui/sonner"
import {
  createToastTimers,
  effectiveDuration,
  normalizeToasts,
  TOAST_ICONS,
  TOAST_TONE_CLASSES,
  type ToastItem,
  type ToastTimers,
  withoutId,
} from "./toastModel"

/** Owner instance per surface: surfaceId → `componentId@scope` (one Toaster per surface). */
const owners = new Map<string, string>()
const warned = new Set<string>()

function warnOnce(key: string, message: string): void {
  if (warned.has(key)) return
  warned.add(key)
  console.warn(message)
}

/** Claims the surface for `instance` when it has no owner; returns the owner. */
function claim(surfaceId: string, instance: string): string {
  const owner = owners.get(surfaceId)
  if (owner !== undefined) return owner
  owners.set(surfaceId, instance)
  return instance
}

const instanceOf = (componentId: string, scope: string): string =>
  scope === "" ? componentId : `${componentId}@${scope}`

/** Non-empty `accessibility.label` of ComponentCommon, if any. */
function accessibilityLabel(props: object): string | undefined {
  const accessibility = (props as { accessibility?: unknown }).accessibility
  if (typeof accessibility !== "object" || accessibility === null) return undefined
  const label = (accessibility as { label?: unknown }).label
  return typeof label === "string" && label !== "" ? label : undefined
}

function isPosition(v: unknown): v is ToastPosition {
  return typeof v === "string" && (TOAST_POSITIONS as readonly string[]).includes(v)
}

/** Sonner toaster id of a surface; toasts are scoped to it (sonner `toasterId`). */
export const sonnerToasterId = (surfaceId: string): string => `tswebui-toaster:${surfaceId}`

/**
 * Toaster (C42): toasts from a two-way bound array, rendered through sonner. Sonner never owns
 * state: every entry maps 1:1 to a sonner toast with an infinite duration, the timers live here
 * and closing writes the array back without the entry. A second Toaster in a surface warns and
 * renders nothing.
 */
export function Toaster(p: WidgetProps<ToasterDef>): ReactNode {
  const { surfaceId, componentId, scope } = p.api
  const instance = instanceOf(componentId, scope)
  const owner = claim(surfaceId, instance)

  useEffect(() => {
    claim(surfaceId, instance)
    return () => {
      if (owners.get(surfaceId) === instance) owners.delete(surfaceId)
    }
  }, [surfaceId, instance])

  if (owner !== instance) {
    warnOnce(
      `${surfaceId}/${instance}`,
      `[a2ui] Toaster #${instance}: surface "${surfaceId}" already has Toaster #${owner}; rendering nothing.`
    )
    return null
  }
  return <ToasterView {...p} />
}

function ToasterView({ props, api }: WidgetProps<ToasterDef>): ReactNode {
  const t = useT()
  const raw: unknown = props.items
  const items = useMemo(() => normalizeToasts(raw), [raw])
  const duration = effectiveDuration(props.duration as unknown)
  const position: ToastPosition = isPosition(props.position)
    ? props.position
    : DEFAULT_TOAST_POSITION
  const toasterId = sonnerToasterId(api.surfaceId)
  const prefix = `${api.surfaceId}/${instanceOf(api.componentId, api.scope)}/`

  const rawRef = useRef<unknown>(raw)
  rawRef.current = raw
  const itemsRef = useRef<readonly ToastItem[]>(items)
  itemsRef.current = items
  const apiRef = useRef(api)
  apiRef.current = api

  const dismissRef = useRef<(key: string) => void>(() => {})
  dismissRef.current = (key: string) => {
    timersRef.current?.cancel(key)
    const item = itemsRef.current.find((i) => i.key === key)
    if (item === undefined) return
    apiRef.current.write("items", withoutId(rawRef.current, item.id))
  }

  const timersRef = useRef<ToastTimers | null>(null)
  timersRef.current ??= createToastTimers((key) => dismissRef.current(key))
  const timers = timersRef.current

  /** Shown toasts: key → content signature. */
  const shownRef = useRef(new Map<string, string>())

  useEffect(() => {
    timers.sync(items, duration)
    const shown = shownRef.current
    const present = new Set(items.map((item) => item.key))
    for (const key of [...shown.keys()]) {
      if (present.has(key)) continue
      toast.dismiss(prefix + key)
      shown.delete(key)
    }
    for (const item of items) {
      const signature = JSON.stringify([item.text, item.title ?? null, item.tone])
      if (shown.get(item.key) === signature) continue
      shown.set(item.key, signature)
      toast.custom(() => <ToastCard item={item} onDismiss={() => dismissRef.current(item.key)} />, {
        id: prefix + item.key,
        toasterId,
        duration: Number.POSITIVE_INFINITY,
        dismissible: false,
      })
    }
  }, [items, duration, timers, prefix, toasterId])

  useEffect(
    () => () => {
      timers.clear()
      for (const key of shownRef.current.keys()) toast.dismiss(prefix + key)
      shownRef.current.clear()
    },
    [timers, prefix]
  )

  return (
    <OverlayLayer kind="toast">
      <div
        data-slot="toaster"
        data-position={position}
        style={{ position: "relative", zIndex: OVERLAY_Z_INDEX.toast }}
      >
        <SonnerToaster
          id={toasterId}
          position={position}
          containerAriaLabel={accessibilityLabel(props) ?? t("toast.region")}
          toastOptions={{ unstyled: true }}
        />
      </div>
    </OverlayLayer>
  )
}

/** One toast: tone icon, optional title, text and the dismiss button. */
function ToastCard({ item, onDismiss }: { item: ToastItem; onDismiss: () => void }): ReactNode {
  const t = useT()
  return (
    <div
      data-slot="toast"
      data-toast-id={String(item.id)}
      data-tone={item.tone}
      className="flex w-[356px] max-w-[calc(100vw-2rem)] items-start gap-3 rounded-md border bg-popover p-3 text-sm text-popover-foreground shadow-lg"
    >
      <span
        data-slot="toast-icon"
        aria-hidden="true"
        className={cn("mt-0.5 shrink-0", TOAST_TONE_CLASSES[item.tone])}
      >
        {renderIcon(TOAST_ICONS[item.tone], { size: 16 })}
      </span>
      <div className="min-w-0 flex-1">
        {item.title !== undefined ? (
          <p data-slot="toast-title" className="font-heading">
            {item.title}
          </p>
        ) : null}
        <p data-slot="toast-text" className="break-words">
          {item.text}
        </p>
      </div>
      <button
        type="button"
        aria-label={t("toast.dismiss")}
        onClick={onDismiss}
        className="shrink-0 rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        {renderIcon("close", { size: 16 })}
      </button>
    </div>
  )
}
