import type { WidgetProps } from "@tswebui/renderer/react"
import type { CheckBoxDef } from "@tswebui/schemas/components/CheckBox/schema"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { FieldShell, INLINE_ROW_CLASS } from "../../field/FieldShell"
import { useFieldKeys } from "../../field/keys"
import { useField } from "../../field/useField"
import { cn } from "../../lib/cn"
import { useT } from "../../runtime/strings"
import { Checkbox } from "../../ui/checkbox"
import { Label } from "../../ui/label"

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

/**
 * CheckBox (C22): a Radix checkbox with a clickable label on its right. A port of TSWebUI
 * `ts-form/widgets/checkbox-widget.tsx`.
 *
 * Every toggle writes the bound boolean (2W) and commits: `changeAction` fires with `{value}`.
 * `required` means the box must be checked (implicit `mustBeTrue` check, X4). In a Form row the
 * external label slot stays empty so the control lines up with its neighbours. readOnly keeps the
 * control focusable (FB B12) but a click or Space changes nothing.
 */
export function CheckBox({ props, def, api }: WidgetProps<CheckBoxDef>): ReactNode {
  const t = useT()
  const where = `${api.surfaceId}/${api.componentId}`

  const f = useField<HTMLButtonElement>({
    api,
    def,
    requiredRule: "mustBeTrue",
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

  const rawValue: unknown = props.value
  useEffect(() => {
    if (rawValue !== undefined && rawValue !== null && typeof rawValue !== "boolean") {
      warnOnce(
        `${where}/value`,
        `[a2ui] CheckBox #${where}: value ${JSON.stringify(rawValue)} is not a boolean, showing unchecked`
      )
    }
  }, [rawValue, where])

  // Mirror state (X6): a literal value toggles locally, an external change always wins.
  const external = rawValue === true
  const [checked, setChecked] = useState(external)
  const [seenExternal, setSeenExternal] = useState(external)
  if (external !== seenExternal) {
    setSeenExternal(external)
    setChecked(external)
  }
  const checkedRef = useRef(checked)
  checkedRef.current = checked

  const keys = useFieldKeys(f, api, {
    enterAction: props.enterAction,
    enterBehavior: "none",
    escapeAction: props.escapeAction,
    getValue: () => checkedRef.current,
  })

  const onCheckedChange = (next: boolean | "indeterminate"): void => {
    if (f.readOnly || f.disabled) return
    const value = next === true
    setChecked(value)
    checkedRef.current = value
    api.write("value", value)
    f.onEdit()
    void f.commit(value)
  }

  return (
    <FieldShell field={f} inlineLabel>
      <div className={INLINE_ROW_CLASS}>
        <Checkbox
          ref={f.elementRef}
          {...f.controlProps}
          checked={checked}
          onCheckedChange={onCheckedChange}
          disabled={f.disabled}
          aria-readonly={f.readOnly ? true : undefined}
          onBlur={f.onBlur}
          onKeyDown={keys.onKeyDown}
          className={cn(f.readOnly && "cursor-default")}
        />
        {f.hideLabel ? null : (
          <Label
            id={f.ids.label}
            htmlFor={f.ids.control}
            className={cn(
              "cursor-pointer leading-4 font-normal",
              f.invalid && "text-destructive",
              f.readOnly && "cursor-default",
              f.disabled && "cursor-not-allowed opacity-50"
            )}
          >
            {f.label}
            {f.required && (
              <>
                {" "}
                <span aria-hidden="true">*</span>
                <span className="sr-only">{t("form.required")}</span>
              </>
            )}
          </Label>
        )}
      </div>
    </FieldShell>
  )
}
