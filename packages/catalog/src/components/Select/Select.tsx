import type { JsonValue } from "@tswebui/protocol/types"
import type { WidgetProps } from "@tswebui/renderer/react"
import type { SelectDef } from "@tswebui/schemas/components/Select/schema"
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react"
import { FieldShell } from "../../field/FieldShell"
import { useFieldKeys } from "../../field/keys"
import { useField } from "../../field/useField"
import { cn } from "../../lib/cn"
import { useT } from "../../runtime/strings"
import {
  SelectContent,
  SelectItem,
  Select as SelectRoot,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "../../ui/select"

/** One option after normalization; `value` keeps its JSON type. */
export interface NormalizedOption {
  readonly label: string
  readonly value: string | number | boolean
  readonly disabled: boolean
  readonly description?: string | undefined
}

/** Radix value of a current value that matches no option (no item has it). */
const UNKNOWN = "unknown"
/** Radix value of the clear item. Radix forbids an empty item value. */
const CLEAR = "clear"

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

function isOptionValue(value: unknown): value is string | number | boolean {
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean"
}

/**
 * Normalizes resolved `options` (C25): strings become `{label: s, value: s}`, objects keep their
 * typed `value`. Items without a string, number or boolean value are skipped; `onInvalid` gets
 * their index. A non-array gives no options.
 */
export function normalizeOptions(
  raw: unknown,
  onInvalid?: (index: number) => void
): NormalizedOption[] {
  if (!Array.isArray(raw)) return []
  const result: NormalizedOption[] = []
  raw.forEach((item: unknown, index) => {
    if (typeof item === "string") {
      result.push({ label: item, value: item, disabled: false })
      return
    }
    if (item !== null && typeof item === "object" && !Array.isArray(item)) {
      const obj = item as Record<string, unknown>
      if (isOptionValue(obj.value)) {
        const description = toText(obj.description)
        result.push({
          label: toText(obj.label) || String(obj.value),
          value: obj.value,
          disabled: obj.disabled === true,
          description: description === "" ? undefined : description,
        })
        return
      }
    }
    onInvalid?.(index)
  })
  return result
}

/** Text of a value that matches no option. */
function displayValue(value: JsonValue): string {
  if (isOptionValue(value)) return String(value)
  return JSON.stringify(value)
}

/** Stable key of a JSON value, so a re-resolved array or object is not seen as a change. */
function valueKey(value: JsonValue): string {
  return JSON.stringify(value)
}

/**
 * Select (C25): a Radix select over `options`. A port of TSWebUI
 * `ts-form/widgets/select-widget.tsx`.
 *
 * Radix item values are option indices, so string, number and boolean option values round-trip
 * with their type (B7 not ported). A value that matches no option is shown muted. readOnly keeps
 * the list closed and ignores the pointer, but the trigger stays focusable (FB B12). `clearable`
 * (D31) adds a clear item that writes null. Commit happens on select.
 */
export function Select({ props, def, api }: WidgetProps<SelectDef>): ReactNode {
  const t = useT()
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
  const options = useMemo(() => normalizeOptions(rawOptions), [optionsKey])
  useEffect(() => {
    if (rawOptions !== undefined && !Array.isArray(rawOptions)) {
      warnOnce(`${where}/options`, `[a2ui] Select #${where}: options is not an array`)
      return
    }
    normalizeOptions(rawOptions, (index) =>
      warnOnce(
        `${where}/options/${index}`,
        `[a2ui] Select #${where}: option ${index} has no string, number or boolean value, skipped`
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

  const openRef = useRef(false)

  const keys = useFieldKeys(f, api, {
    enterAction: props.enterAction,
    enterBehavior: "none",
    escapeAction: props.escapeAction,
    getValue: () => currentRef.current,
  })

  const selectedIndex = current === null ? -1 : options.findIndex((o) => o.value === current)
  const radixValue = current === null ? "" : selectedIndex >= 0 ? String(selectedIndex) : UNKNOWN
  const selected = selectedIndex >= 0 ? options[selectedIndex] : undefined
  const showClear = props.clearable === true && current !== null
  // Without a label the empty <label for> would leave the combobox nameless; name it by the shown
  // value or placeholder instead.
  const valueId = `${f.ids.control}-value`
  const labelledBy = f.label === "" ? valueId : undefined

  const onValueChange = (v: string): void => {
    if (f.readOnly || f.disabled) return
    let next: JsonValue
    if (v === CLEAR) next = null
    else {
      const option = options[Number(v)]
      if (option === undefined) return
      next = option.value
    }
    setCurrent(next)
    currentRef.current = next
    api.write("value", next)
    f.onEdit()
    void f.commit(next)
  }

  const onOpenChange = (open: boolean): void => {
    openRef.current = open
    // The trigger blurs when Radix moves focus into the list; checks show once the list closes.
    if (!open) f.onBlur()
  }

  const onTriggerBlur = (): void => {
    if (!openRef.current) f.onBlur()
  }

  return (
    <FieldShell field={f}>
      <SelectRoot
        value={radixValue}
        onValueChange={onValueChange}
        disabled={f.disabled}
        {...(f.readOnly ? { open: false } : {})}
        onOpenChange={onOpenChange}
      >
        <SelectTrigger
          ref={f.elementRef}
          {...f.controlProps}
          aria-readonly={f.readOnly ? true : undefined}
          aria-labelledby={labelledBy}
          onBlur={onTriggerBlur}
          onKeyDown={keys.onKeyDown}
          className={cn(
            "w-full",
            f.readOnly && "pointer-events-none cursor-default",
            f.invalid && "border-destructive"
          )}
        >
          <SelectValue
            id={valueId}
            placeholder={toText(props.placeholder) || t("form.selectPlaceholder")}
          >
            {selected !== undefined ? (
              selected.label
            ) : current !== null ? (
              <span className="text-muted-foreground" data-unknown-value="">
                {displayValue(current)}
              </span>
            ) : null}
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          {showClear && (
            <>
              <SelectItem
                value={CLEAR}
                textValue={t("form.clear")}
                className="text-muted-foreground"
              >
                {t("form.clear")}
              </SelectItem>
              <SelectSeparator />
            </>
          )}
          {options.map((o, i) => (
            <SelectItem key={`${i}`} value={String(i)} disabled={o.disabled} textValue={o.label}>
              {o.label}
              {o.description !== undefined && (
                <span className="block text-xs text-muted-foreground">{o.description}</span>
              )}
            </SelectItem>
          ))}
        </SelectContent>
      </SelectRoot>
    </FieldShell>
  )
}
