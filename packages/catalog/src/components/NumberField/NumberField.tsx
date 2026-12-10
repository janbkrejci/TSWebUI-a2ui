import { isDataBinding } from "@tswebui/protocol/types"
import { implicitNumeric } from "@tswebui/renderer/core/checks"
import type { WidgetProps } from "@tswebui/renderer/react"
import {
  DEFAULT_MAX_DISPLAY_DECIMALS,
  MAX_DECIMALS,
} from "@tswebui/schemas/components/NumberField/constants"
import type { NumberFieldDef } from "@tswebui/schemas/components/NumberField/schema"
import { formatCurrency, formatNumber, formatNumberInput } from "@tswebui/schemas/runtime/format"
import { type ReactNode, useEffect, useMemo } from "react"
import { FieldShell } from "../../field/FieldShell"
import { useField } from "../../field/useField"
import { cn } from "../../lib/cn"
import { useLocale } from "../../runtime/locale"
import { useT } from "../../runtime/strings"
import { Input } from "../../ui/input"
import {
  formatDecimalCurrency,
  formatLocaleDecimal,
  normalizeDecimal,
  normalizeScale,
  parseDecimalFieldInput,
  parseNumberFieldInput,
} from "./number-input"
import { exactRangeCheck, type NumberCodec, useNumberInput } from "./useNumberInput"

/** Read-only look (TS `getFieldClasses`); no `select-none`, so the value can still be copied. */
const READ_ONLY_CLASSES = "focus-visible:ring-0 shadow-none cursor-default"

const DISPLAY_FACTOR = 10 ** DEFAULT_MAX_DISPLAY_DECIMALS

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

function toValue(value: unknown): number | null {
  return finiteOrUndefined(value) ?? null
}

function normalizeDecimals(value: unknown): number | undefined {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= MAX_DECIMALS
    ? value
    : undefined
}

function normalizeCurrency(value: unknown): string | undefined {
  return typeof value === "string" && /^[A-Z]{3}$/.test(value) ? value : undefined
}

/** The blurred text (F2/F4): grouped (unless `grouping` is false) locale number, `decimals` digits or 0–2, or ISO currency. */
function formatBlurred(
  value: number | null,
  locale: string,
  decimals: number | undefined,
  currency: string | undefined,
  grouping = true
): string {
  if (value === null) return ""
  if (currency !== undefined) return formatCurrency(value, locale, currency, decimals)
  if (decimals !== undefined) return formatNumber(value, locale, decimals, grouping)
  // Display only: the stored value keeps every digit.
  const rounded = Math.round(value * DISPLAY_FACTOR) / DISPLAY_FACTOR
  return formatNumber(rounded === 0 ? 0 : rounded, locale, undefined, grouping)
}

/** The focused text: the plain locale form without grouping or rounding (OB `formatNumberInput`). */
function formatFocused(value: number | null, locale: string): string {
  return value === null ? "" : formatNumberInput(value, locale)
}

/**
 * NumberField (C20): a text input for numbers with locale formatting and math expressions. A port
 * of TSWebUI `widgets/number-widget.tsx`, with the number helpers of the Omnibus client.
 *
 * Blurred, the field shows the locale formatted value (grouping, `decimals`, ISO `currency`);
 * focused, the plain locale form. Typing keeps only number and expression characters; text that
 * parses (a number or an expression) is written at once, empty text writes `null`. Blur evaluates
 * the text. Enter after an expression only writes and reformats it and consumes the key (K1);
 * otherwise Enter follows K1. An external change replaces the shown value only while the field is
 * not focused (TS `lastCommittedValueRef`).
 *
 * `valueKind: "decimal"` (RD15) keeps the value exact: the data model holds the canonical decimal
 * string with exactly `scale` fraction digits (`"1234.50"`), parsing, rounding (half-up) and
 * expressions run on strings and BigInt, and `min`/`max` compare exactly. The input logic is
 * `useNumberInput`, shared with MoneyField.
 *
 * Fixes against TSWebUI: locale-aware parse (B13), no `aria-valuemin/max` on a textbox (B14),
 * `min`/`max` enforced through an implicit `numeric` check (B6). No `step`, no ArrowUp/ArrowDown
 * stepping and no spinner buttons (D33).
 */
export function NumberField({ props, def, api }: WidgetProps<NumberFieldDef>): ReactNode {
  const t = useT()
  const locale = useLocale()
  const where = `${api.surfaceId}/${api.componentId}`

  const min = finiteOrUndefined(props.min)
  const max = finiteOrUndefined(props.max)
  const decimals = normalizeDecimals(props.decimals)
  const rawCurrency: unknown = props.currency
  const currency = normalizeCurrency(rawCurrency)
  const unit = toText(props.unit) || undefined
  const grouping = props.grouping !== false
  useEffect(() => {
    if (rawCurrency !== undefined && currency === undefined) {
      warnOnce(
        `${where}/currency`,
        `[a2ui] NumberField #${where}: currency "${String(rawCurrency)}" is not an ISO 4217 code; the value is shown as a number`
      )
    }
  }, [rawCurrency, currency, where])

  const decimalMode = props.valueKind === "decimal"
  const scale = normalizeScale(props.scale)
  const external: number | string | null = decimalMode
    ? normalizeDecimal(props.value, scale)
    : toValue(props.value)
  const bound = isDataBinding(def.value)

  const implicitChecks = useMemo(() => {
    if (decimalMode) {
      const rule = exactRangeCheck(
        typeof external === "string" ? external : null,
        min,
        max,
        scale,
        locale,
        t
      )
      return rule === undefined ? [] : [rule]
    }
    const minText = min === undefined ? "" : formatNumber(min, locale)
    const maxText = max === undefined ? "" : formatNumber(max, locale)
    const rule = implicitNumeric(min, max, {
      range: t("form.numberRange", { min: minText, max: maxText }),
      min: t("form.numberMin", { min: minText }),
      max: t("form.numberMax", { max: maxText }),
    })
    return rule === undefined ? [] : [rule]
  }, [decimalMode, external, scale, min, max, t, locale])

  const f = useField<HTMLInputElement>({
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
    implicitChecks,
  })

  const codec: NumberCodec<number | string> = decimalMode
    ? {
        parse: (text) => parseDecimalFieldInput(text, locale, scale),
        formatFocused: (value) =>
          value === null ? "" : formatLocaleDecimal(String(value), locale, scale, false),
        formatBlurred: (value) => {
          if (value === null) return ""
          return currency === undefined
            ? formatLocaleDecimal(String(value), locale, scale, grouping)
            : formatDecimalCurrency(String(value), locale, currency, scale, "code")
        },
      }
    : {
        parse: (text) => parseNumberFieldInput(text, locale),
        formatFocused: (value) => (typeof value === "number" ? formatFocused(value, locale) : ""),
        formatBlurred: (value) =>
          typeof value === "number"
            ? formatBlurred(value, locale, decimals, currency, grouping)
            : "",
      }

  const numberInput = useNumberInput<number | string>({
    field: f,
    api,
    codec,
    external,
    bound,
    write: (value) => api.write("value", value),
    commit: (value) => void f.commit(value),
    selectAllOnFocus: props.selectAllOnFocus !== false,
    enterAction: props.enterAction,
    enterBehavior: props.enterBehavior,
    escapeAction: props.escapeAction,
  })

  return (
    <FieldShell field={f}>
      <div className="relative">
        <Input
          ref={f.elementRef}
          {...f.controlProps}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          {...numberInput.inputProps}
          placeholder={typeof props.placeholder === "string" ? props.placeholder : undefined}
          disabled={f.disabled}
          readOnly={f.readOnly}
          className={cn(
            "text-right tabular-nums",
            unit !== undefined && "pr-12",
            f.readOnly && READ_ONLY_CLASSES
          )}
        />
        {unit !== undefined ? (
          <span
            aria-hidden="true"
            data-slot="number-unit"
            className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted-foreground"
          >
            {unit}
          </span>
        ) : null}
      </div>
    </FieldShell>
  )
}
