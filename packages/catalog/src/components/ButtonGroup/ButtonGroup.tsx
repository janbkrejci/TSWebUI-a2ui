import type { JsonValue } from "@tswebui/protocol/types"
import type { WidgetProps } from "@tswebui/renderer/react"
import type {
  ButtonGroupDef,
  ButtonGroupVariant,
} from "@tswebui/schemas/components/ButtonGroup/schema"
import { TONES, type ToneT } from "@tswebui/schemas/schema/constants"
import { RadioGroup as RadioGroupPrimitive } from "radix-ui"
import { type FocusEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react"
import { FieldShell } from "../../field/FieldShell"
import { useFieldKeys } from "../../field/keys"
import { useField } from "../../field/useField"
import { cn } from "../../lib/cn"
import { type NormalizedOption, normalizeOptions } from "../Select/Select"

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

/** Stable key of a JSON value, so a re-resolved array or object is not seen as a change. */
function valueKey(value: JsonValue): string {
  return JSON.stringify(value)
}

function isTone(value: unknown): value is ToneT {
  return typeof value === "string" && (TONES as readonly string[]).includes(value)
}

type ButtonOption = NormalizedOption & { readonly tone: ToneT | undefined }

/** Normalizes `options` like Select (C25) and keeps each item's `tone`. Invalid items are skipped. */
function normalizeButtonOptions(raw: unknown): ButtonOption[] {
  if (!Array.isArray(raw)) return []
  const result: ButtonOption[] = []
  for (const item of raw as unknown[]) {
    const option = normalizeOptions([item])[0]
    if (option === undefined) continue
    const tone =
      item !== null && typeof item === "object" ? (item as { tone?: unknown }).tone : undefined
    result.push({ ...option, tone: isTone(tone) ? tone : undefined })
  }
  return result
}

// Tone classes (X9: theme tokens only). Every class is a full literal so Tailwind finds it.

/** Fill of the active button, per tone; `default` is the primary colour. */
export const ACTIVE_CLASSES: Record<ToneT | "default", string> = {
  default: "bg-primary text-primary-foreground hover:bg-primary/90",
  neutral: "bg-secondary text-secondary-foreground hover:bg-secondary/80",
  info: "bg-info text-info-foreground hover:bg-info/90",
  success: "bg-success text-success-foreground hover:bg-success/90",
  warning: "bg-warning text-warning-foreground hover:bg-warning/90",
  danger: "bg-destructive text-destructive-foreground hover:bg-destructive/90",
}

/** Soft tint of an inactive button that has a tone. */
export const INACTIVE_SOFT_CLASSES: Record<ToneT, string> = {
  neutral: "bg-secondary/30 text-secondary-foreground hover:bg-secondary/50",
  info: "bg-info/15 text-info hover:bg-info/25",
  success: "bg-success/15 text-success hover:bg-success/25",
  warning: "bg-warning/15 text-warning hover:bg-warning/25",
  danger: "bg-destructive/15 text-destructive hover:bg-destructive/25",
}

const SEGMENTED_OUTLINE =
  "border-input bg-background text-foreground hover:bg-accent hover:text-accent-foreground"
const PROCESS_MUTED = "bg-muted text-muted-foreground hover:bg-accent hover:text-accent-foreground"

/** Width of the process chevron and the overlap between two steps, in px. */
export const PROCESS_ARROW = 12

/** Chevron shape of a process step: a notch on the left, a point on the right. */
export const PROCESS_CLIP_PATH =
  "polygon(0 0, calc(100% - 12px) 0, 100% 50%, calc(100% - 12px) 100%, 0 100%, 12px 50%)"

function segmentedEdges(index: number, count: number): string {
  const isFirst = index === 0
  const isLast = index === count - 1
  if (isFirst && isLast) return "rounded-md"
  if (isFirst) return "rounded-l-md rounded-r-none"
  if (isLast) return "-ml-px rounded-r-md rounded-l-none"
  return "-ml-px rounded-none"
}

/**
 * ButtonGroup (C29): a single choice drawn as buttons. A port of TSWebUI
 * `ts-form/widgets/button-group-widget.tsx` with its `segmented` (joined buttons) and `process`
 * (overlapping chevron steps) variants.
 *
 * Options are JSON objects or plain strings only; a string is never parsed as the TS
 * `"value/enabled/variant/label"` DSL (B17 not ported), and the TS per-option `variant` became
 * `tone`. Radix item values are option indices, so string, number and boolean values round-trip
 * with their type (B7 not ported). The TS widget had no selected state for assistive tech: here
 * the group is a Radix `radiogroup` of `radio` buttons with `aria-checked` and roving focus (Tab
 * enters on the active button, Left/Up and Right/Down move and select, wrapping around). Clicking the
 * active option does nothing. readOnly ignores changes but keeps the buttons focusable (FB B12).
 * Commit happens on select; checks show once focus leaves the group.
 */
export function ButtonGroup({ props, def, api }: WidgetProps<ButtonGroupDef>): ReactNode {
  const where = `${api.surfaceId}/${api.componentId}`

  const f = useField<HTMLButtonElement>({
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

  const rawOptions: unknown = props.options
  const optionsKey = JSON.stringify(rawOptions ?? null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: options are keyed by their JSON so a re-resolved but equal array keeps the memo.
  const options = useMemo(() => normalizeButtonOptions(rawOptions), [optionsKey])
  useEffect(() => {
    if (rawOptions !== undefined && !Array.isArray(rawOptions)) {
      warnOnce(`${where}/options`, `[a2ui] ButtonGroup #${where}: options is not an array`)
      return
    }
    normalizeOptions(rawOptions, (index) =>
      warnOnce(
        `${where}/options/${index}`,
        `[a2ui] ButtonGroup #${where}: option ${index} has no string, number or boolean value, skipped`
      )
    )
  }, [rawOptions, where])

  // Mirror state (X6): a literal value changes locally, an external change always wins.
  const external: JsonValue = (props.value as JsonValue | undefined) ?? null
  const externalKey = valueKey(external)
  const [current, setCurrent] = useState<JsonValue>(external)
  const [seenExternal, setSeenExternal] = useState(externalKey)
  if (externalKey !== seenExternal) {
    setSeenExternal(externalKey)
    setCurrent(external)
  }
  const currentRef = useRef(current)
  currentRef.current = current

  const keys = useFieldKeys(f, api, {
    enterAction: props.enterAction,
    enterBehavior: "none",
    escapeAction: props.escapeAction,
    getValue: () => currentRef.current,
  })

  const variant: ButtonGroupVariant = props.variant === "process" ? "process" : "segmented"
  const selectedIndex = current === null ? -1 : options.findIndex((o) => o.value === current)
  const radixValue = selectedIndex >= 0 ? String(selectedIndex) : ""
  // The focusable control for autofocus and Form focus: the active button, else the first enabled.
  const focusIndex =
    selectedIndex >= 0 && options[selectedIndex]?.disabled !== true
      ? selectedIndex
      : options.findIndex((o) => !o.disabled)

  const onValueChange = (v: string): void => {
    if (f.readOnly || f.disabled) return
    const option = options[Number(v)]
    // Clicking the active option does nothing (C29).
    if (option === undefined || option.disabled || option.value === currentRef.current) return
    const next: JsonValue = option.value
    setCurrent(next)
    currentRef.current = next
    api.write("value", next)
    f.onEdit()
    void f.commit(next)
  }

  const onGroupBlur = (event: FocusEvent<HTMLDivElement>): void => {
    // Moving between buttons keeps focus inside the group; checks show once it leaves.
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) f.onBlur()
  }

  const count = options.length

  return (
    <FieldShell field={f}>
      <RadioGroupPrimitive.Root
        {...f.controlProps}
        aria-labelledby={!f.hideLabel && f.label !== "" ? f.ids.label : undefined}
        aria-readonly={f.readOnly ? true : undefined}
        value={radixValue}
        onValueChange={onValueChange}
        disabled={f.disabled}
        // No roving orientation, so all four arrows move (WAI-ARIA radio group); the buttons are
        // laid out in a row, which aria-orientation states. It overrides Radix's own attribute.
        aria-orientation="horizontal"
        loop
        onBlur={onGroupBlur}
        data-variant={variant}
        className={cn(variant === "process" ? "flex items-stretch" : "inline-flex items-stretch")}
      >
        {options.map((o, i) => {
          const isActive = i === selectedIndex
          const isDisabled = o.disabled || f.disabled
          const colours = isActive
            ? ACTIVE_CLASSES[o.tone ?? "default"]
            : o.tone !== undefined
              ? INACTIVE_SOFT_CLASSES[o.tone]
              : variant === "process"
                ? PROCESS_MUTED
                : SEGMENTED_OUTLINE
          const className =
            variant === "process"
              ? cn(
                  "relative h-control-lg px-10 text-sm font-label whitespace-nowrap transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset",
                  colours
                )
              : cn(
                  "relative inline-flex h-control items-center justify-center border px-4 text-sm font-label whitespace-nowrap transition-colors outline-none focus-visible:z-20 focus-visible:ring-[3px] focus-visible:ring-ring/50",
                  segmentedEdges(i, count),
                  colours,
                  (isActive || o.tone !== undefined) && "border-transparent",
                  isActive && "z-10",
                  f.invalid && !isActive && "border-destructive"
                )
          return (
            <RadioGroupPrimitive.Item
              key={`${i}`}
              ref={i === focusIndex ? f.elementRef : undefined}
              id={`${f.ids.control}-${i}`}
              value={String(i)}
              disabled={o.disabled}
              aria-invalid={f.invalid ? true : undefined}
              onKeyDown={keys.onKeyDown}
              data-active={isActive ? "true" : undefined}
              data-tone={o.tone}
              className={cn(
                className,
                isDisabled
                  ? "cursor-not-allowed opacity-50"
                  : f.readOnly
                    ? "cursor-default"
                    : "cursor-pointer"
              )}
              style={
                variant === "process"
                  ? {
                      clipPath: PROCESS_CLIP_PATH,
                      marginLeft: i > 0 ? -PROCESS_ARROW : undefined,
                      zIndex: isActive ? 10 : count - i,
                    }
                  : undefined
              }
            >
              {o.label}
            </RadioGroupPrimitive.Item>
          )
        })}
      </RadioGroupPrimitive.Root>
    </FieldShell>
  )
}
