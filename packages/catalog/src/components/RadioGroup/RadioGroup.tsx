import type { JsonValue } from "@tswebui/protocol/types"
import type { WidgetProps } from "@tswebui/renderer/react"
import type { RadioGroupDef } from "@tswebui/schemas/components/RadioGroup/schema"
import { type FocusEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react"
import { FieldShell } from "../../field/FieldShell"
import { useFieldKeys } from "../../field/keys"
import { useField } from "../../field/useField"
import { cn } from "../../lib/cn"
import { Label } from "../../ui/label"
import { RadioGroupItem, RadioGroup as RadioGroupRoot } from "../../ui/radio-group"
import { normalizeOptions } from "../Select/Select"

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

/**
 * RadioGroup (C28): a Radix radio group over `options`. A port of TSWebUI
 * `ts-form/widgets/radio-widget.tsx`.
 *
 * Radix item values are option indices, so string, number and boolean option values round-trip
 * with their type (B7 not ported). Roving focus: Tab enters on the checked item, the arrow keys
 * move and select, following `orientation` (TS: vertical only). Item ids are `<id>-<index>` and
 * every label is clickable. `autofocus` and the Form focus land on the checked item (TS). readOnly
 * ignores changes but keeps the items focusable (FB B12). Commit happens on select; checks show
 * once focus leaves the group.
 */
export function RadioGroup({ props, def, api }: WidgetProps<RadioGroupDef>): ReactNode {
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
      warnOnce(`${where}/options`, `[a2ui] RadioGroup #${where}: options is not an array`)
      return
    }
    normalizeOptions(rawOptions, (index) =>
      warnOnce(
        `${where}/options/${index}`,
        `[a2ui] RadioGroup #${where}: option ${index} has no string, number or boolean value, skipped`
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

  const orientation = props.orientation === "horizontal" ? "horizontal" : "vertical"
  const selectedIndex = current === null ? -1 : options.findIndex((o) => o.value === current)
  const radixValue = selectedIndex >= 0 ? String(selectedIndex) : ""
  // The focusable control for autofocus and Form focus: the checked item, else the first enabled.
  const focusIndex =
    selectedIndex >= 0 && options[selectedIndex]?.disabled !== true
      ? selectedIndex
      : options.findIndex((o) => !o.disabled)

  const onValueChange = (v: string): void => {
    if (f.readOnly || f.disabled) return
    const option = options[Number(v)]
    if (option === undefined || option.value === currentRef.current) return
    const next: JsonValue = option.value
    setCurrent(next)
    currentRef.current = next
    api.write("value", next)
    f.onEdit()
    void f.commit(next)
  }

  const onGroupBlur = (event: FocusEvent<HTMLDivElement>): void => {
    // Moving between items keeps focus inside the group; checks show once it leaves.
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) f.onBlur()
  }

  return (
    <FieldShell field={f}>
      <RadioGroupRoot
        {...f.controlProps}
        aria-labelledby={!f.hideLabel && f.label !== "" ? f.ids.label : undefined}
        aria-readonly={f.readOnly ? true : undefined}
        value={radixValue}
        onValueChange={onValueChange}
        disabled={f.disabled}
        orientation={orientation}
        onBlur={onGroupBlur}
        className={cn(
          orientation === "horizontal"
            ? "flex flex-row flex-wrap gap-x-4 gap-y-2"
            : "flex flex-col gap-2"
        )}
      >
        {options.map((o, i) => {
          const itemId = `${f.ids.control}-${i}`
          const descriptionId = `${itemId}-description`
          return (
            <div key={`${i}`} className="flex items-start gap-2">
              <RadioGroupItem
                ref={i === focusIndex ? f.elementRef : undefined}
                id={itemId}
                value={String(i)}
                disabled={o.disabled}
                aria-invalid={f.invalid ? true : undefined}
                aria-describedby={o.description !== undefined ? descriptionId : undefined}
                onKeyDown={keys.onKeyDown}
                className={cn(f.readOnly && "cursor-default")}
              />
              <div className="grid gap-0.5">
                <Label
                  htmlFor={itemId}
                  className={cn(
                    "font-normal leading-4",
                    f.readOnly ? "cursor-default" : "cursor-pointer",
                    f.invalid && "text-destructive",
                    o.disabled && "cursor-not-allowed opacity-50"
                  )}
                >
                  {o.label}
                </Label>
                {o.description !== undefined && (
                  <span id={descriptionId} className="text-xs text-muted-foreground">
                    {o.description}
                  </span>
                )}
              </div>
            </div>
          )
        })}
      </RadioGroupRoot>
    </FieldShell>
  )
}
