import type { WidgetProps } from "@tswebui/renderer/react"
import type { SliderDef } from "@tswebui/schemas/components/Slider/schema"
import { formatNumber } from "@tswebui/schemas/runtime/format"
import { Slider as SliderPrimitive } from "radix-ui"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { FieldShell } from "../../field/FieldShell"
import { useFieldKeys } from "../../field/keys"
import { useField } from "../../field/useField"
import { cn } from "../../lib/cn"
import { useLocale } from "../../runtime/locale"
import { FloatingTip } from "../../ui/floating-tip"

/** How long the value tooltip stays after a commit (TS `slider-widget.tsx`). */
const TOOLTIP_HIDE_MS = 300

const warned = new Set<string>()

function warnOnce(key: string, message: string): void {
  if (warned.has(key)) return
  warned.add(key)
  console.warn(message)
}

function toText(value: unknown): string {
  if (typeof value === "string") return value
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  return ""
}

function finiteOrUndefined(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/**
 * Slider (C21): a single-thumb horizontal Radix slider. A port of TSWebUI
 * `ts-form/widgets/slider-widget.tsx` with these changes:
 *
 * - The bound value is written on every move while dragging or on every key step (D29); TS wrote
 *   only on release. `changeAction` still fires once per commit (Radix `onValueCommit`: pointer
 *   release with a changed value, or each key step).
 * - A tooltip with the locale-formatted value and `unit` shows above the thumb on hover and while
 *   dragging, and hides 300 ms after a commit (TS).
 * - A `null` or missing value shows the thumb at `min` and writes nothing; an out-of-range value is
 *   shown clamped and is not written either.
 * - The ARIA, id and ref sit on the focusable thumb (`role="slider"`), so the parts are composed
 *   here instead of through `ui/slider.tsx`. readOnly keeps the thumb focusable (FB B12) but no
 *   pointer or key moves it. An invalid field colours the thumb destructive.
 */
export function Slider({ props, def, api }: WidgetProps<SliderDef>): ReactNode {
  const locale = useLocale()
  const where = `${api.surfaceId}/${api.componentId}`

  const f = useField<HTMLSpanElement>({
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

  const min = finiteOrUndefined(props.min) ?? 0
  const rawMax = finiteOrUndefined(props.max)
  const badRange = rawMax === undefined || rawMax <= min
  // Radix must never get an inverted range.
  const max = badRange ? min + 1 : rawMax
  const rawStep = finiteOrUndefined(props.step)
  const steps = finiteOrUndefined(props.steps)
  // the basic `steps` (number of divisions) wins over the `step` extension.
  const step =
    steps !== undefined && steps >= 1 && !badRange
      ? (max - min) / Math.floor(steps)
      : rawStep !== undefined && rawStep > 0
        ? rawStep
        : 1
  const unit = toText(props.unit) || undefined

  const rawValue: unknown = props.value
  const badValue =
    rawValue !== undefined && rawValue !== null && finiteOrUndefined(rawValue) === undefined
  useEffect(() => {
    if (badRange) {
      warnOnce(
        `${where}/max`,
        `[a2ui] Slider #${where}: max ${JSON.stringify(rawMax ?? null)} is not greater than min ${min}`
      )
    }
  }, [badRange, rawMax, min, where])
  useEffect(() => {
    if (badValue) {
      warnOnce(
        `${where}/value`,
        `[a2ui] Slider #${where}: value ${JSON.stringify(rawValue)} is not a number, showing min`
      )
    }
  }, [badValue, rawValue, where])

  // Mirror state (X6): a literal value moves locally, an external change always wins.
  const external = finiteOrUndefined(rawValue) ?? null
  const [current, setCurrent] = useState<number | null>(external)
  const [seenExternal, setSeenExternal] = useState<number | null>(external)
  if (external !== seenExternal) {
    setSeenExternal(external)
    setCurrent(external)
  }
  const currentRef = useRef(current)
  currentRef.current = current

  const display = clamp(current ?? min, min, max)
  const valueText = `${formatNumber(display, locale)}${unit === undefined ? "" : ` ${unit}`}`

  const keys = useFieldKeys(f, api, {
    enterAction: props.enterAction,
    enterBehavior: "none",
    escapeAction: props.escapeAction,
    getValue: () => currentRef.current,
  })

  // Tooltip: shown on hover and while dragging, hidden 300 ms after a commit.
  const [tooltip, setTooltip] = useState(false)
  const hoverRef = useRef(false)
  const draggingRef = useRef(false)
  const hideTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const clearHideTimer = (): void => {
    if (hideTimer.current !== undefined) clearTimeout(hideTimer.current)
    hideTimer.current = undefined
  }
  const hideLater = (): void => {
    clearHideTimer()
    hideTimer.current = setTimeout(() => {
      hideTimer.current = undefined
      setTooltip(false)
    }, TOOLTIP_HIDE_MS)
  }
  useEffect(
    () => () => {
      if (hideTimer.current !== undefined) clearTimeout(hideTimer.current)
    },
    []
  )

  const inert = f.readOnly || f.disabled

  // For key steps Radix calls onValueCommit before onValueChange, so onValueChange must not cancel
  // the hide timer that the commit started.
  const onValueChange = (values: number[]): void => {
    if (inert) return
    const value = values[0]
    if (value === undefined) return
    setCurrent(value)
    currentRef.current = value
    api.write("value", value)
    f.onEdit()
    setTooltip(true)
  }

  const onValueCommit = (values: number[]): void => {
    if (inert) return
    const value = values[0]
    if (value === undefined) return
    draggingRef.current = false
    hideLater()
    void f.commit(value)
  }

  return (
    // Full width: the track has no intrinsic width, so a centring Column would shrink it to zero.
    <div className="relative w-full">
      <FieldShell field={f}>
        <div
          className="relative"
          data-slot="slider-field"
          onPointerEnter={() => {
            hoverRef.current = true
            clearHideTimer()
            setTooltip(true)
          }}
          onPointerLeave={() => {
            hoverRef.current = false
            if (draggingRef.current) return
            clearHideTimer()
            setTooltip(false)
          }}
        >
          {tooltip && (
            <FloatingTip
              anchor={f.elementRef}
              side="top"
              sideOffset={4}
              aria-hidden="true"
              data-slot="slider-tooltip"
              className="whitespace-nowrap px-2 py-0.5 tabular-nums"
            >
              {valueText}
            </FloatingTip>
          )}
          <SliderPrimitive.Root
            data-slot="slider"
            value={[display]}
            min={min}
            max={max}
            step={step}
            disabled={f.disabled}
            onValueChange={onValueChange}
            onValueCommit={onValueCommit}
            onPointerDown={() => {
              if (inert) return
              draggingRef.current = true
              clearHideTimer()
            }}
            onPointerUp={() => {
              draggingRef.current = false
              if (!hoverRef.current) hideLater()
            }}
            className={cn(
              "relative flex h-4 w-full touch-none select-none items-center data-[disabled]:opacity-50",
              f.readOnly && "cursor-default"
            )}
          >
            <SliderPrimitive.Track
              data-slot="slider-track"
              className="relative h-1.5 w-full grow overflow-hidden rounded-full bg-muted"
            >
              <SliderPrimitive.Range
                data-slot="slider-range"
                className="absolute h-full bg-primary"
              />
            </SliderPrimitive.Track>
            <SliderPrimitive.Thumb
              ref={f.elementRef}
              {...f.controlProps}
              aria-labelledby={f.hideLabel || f.label === "" ? undefined : f.ids.label}
              aria-valuetext={valueText}
              aria-readonly={f.readOnly ? true : undefined}
              onBlur={f.onBlur}
              onKeyDown={keys.onKeyDown}
              data-slot="slider-thumb"
              className={cn(
                "block size-4 shrink-0 rounded-full border border-primary bg-background shadow-sm ring-ring/50 transition-[color,box-shadow] hover:ring-4 focus-visible:outline-hidden focus-visible:ring-4 disabled:pointer-events-none disabled:opacity-50",
                f.invalid && "border-destructive bg-destructive",
                f.readOnly && "cursor-default"
              )}
            />
          </SliderPrimitive.Root>
        </div>
      </FieldShell>
      {props.showValue === true && (
        <span
          aria-hidden="true"
          data-slot="slider-value"
          className="pointer-events-none absolute top-0 right-0 flex min-h-6 items-end pb-1 text-muted-foreground text-sm tabular-nums"
        >
          {valueText}
        </span>
      )}
    </div>
  )
}
