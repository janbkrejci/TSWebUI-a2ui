import type { JsonValue } from "@tswebui/protocol/types"
import { isDataBinding } from "@tswebui/protocol/types"
import type { ImplicitCheck } from "@tswebui/renderer/core/checks"
import type { WidgetProps } from "@tswebui/renderer/react"
import type { MoneyFieldDef, MoneyValue } from "@tswebui/schemas/components/MoneyField/schema"
import { DEFAULT_CURRENCY } from "@tswebui/schemas/runtime/format"
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react"
import { FieldShell } from "../../field/FieldShell"
import { useField } from "../../field/useField"
import { cn } from "../../lib/cn"
import { useLocale } from "../../runtime/locale"
import { useT } from "../../runtime/strings"
import { Input } from "../../ui/input"
import {
  SelectContent,
  SelectItem,
  Select as SelectRoot,
  SelectTrigger,
  SelectValue,
} from "../../ui/select"
import {
  formatDecimalCurrency,
  formatLocaleDecimal,
  normalizeDecimal,
  normalizeScale,
  parseDecimalFieldInput,
} from "../NumberField/number-input"
import { exactRangeCheck, type NumberCodec, useNumberInput } from "../NumberField/useNumberInput"

/** Read-only look (as NumberField); no `select-none`, so the value can still be copied. */
const READ_ONLY_CLASSES = "focus-visible:ring-0 shadow-none cursor-default"

const CURRENCY_CODE = /^[A-Z]{3}$/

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

function currencyCode(value: unknown): string | undefined {
  return typeof value === "string" && CURRENCY_CODE.test(value) ? value : undefined
}

/** The valid, distinct codes of `currencies`, in order. */
function normalizeCurrencies(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const codes: string[] = []
  for (const item of value) {
    const code = currencyCode(item)
    if (code !== undefined && !codes.includes(code)) codes.push(code)
  }
  return codes
}

/** The amount and currency of an external value; anything without a valid amount is empty. */
function readValue(value: unknown, scale: number): { amount: string | null; currency?: string } {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return { amount: null }
  const obj = value as Record<string, unknown>
  const amount = typeof obj.amount === "string" ? normalizeDecimal(obj.amount, scale) : null
  const currency = currencyCode(obj.currency)
  return currency === undefined ? { amount } : { amount, currency }
}

/**
 * MoneyField (C49, RD15): an exact decimal amount with a currency picker. The amount input is the
 * exact decimal mode of NumberField (`useNumberInput` with `parseDecimalFieldInput`): typing writes
 * every amount that parses, blur and Enter evaluate the text (math expressions on BigInt
 * rationals), rounding is half-up to `scale`. The data model value is `{amount, currency}` with
 * `amount` the canonical decimal string (`"1234.50"`), or `null` while the amount is empty, so
 * `required` and the Form value path stay on the object.
 *
 * Blurred, the amount shows with the locale's currency symbol (cs `1 234,50 Kč`, en
 * `CZK 1,234.50`): a deliberate exception to D34, which keeps the ISO code elsewhere. The picker
 * sits to the right of the input; it is hidden with one currency and in readOnly. Picking a code
 * with an amount writes and commits the new value; with an empty amount it only changes the local
 * selection, and the next amount write carries it. Text that does not parse stays visible after
 * blur, writes `null` and shows `money.invalidAmount`; `min`/`max` compare exactly.
 */
export function MoneyField({ props, def, api }: WidgetProps<MoneyFieldDef>): ReactNode {
  const t = useT()
  const locale = useLocale()
  const where = `${api.surfaceId}/${api.componentId}`

  const scale = normalizeScale(props.scale ?? 2)
  const min = finiteOrUndefined(props.min)
  const max = finiteOrUndefined(props.max)
  const rawCurrencies: unknown = props.currencies
  const listed = normalizeCurrencies(rawCurrencies)
  const defaultCurrency = currencyCode(props.defaultCurrency) ?? listed[0] ?? DEFAULT_CURRENCY

  const external = readValue(props.value, scale)
  const externalAmount = external.amount
  const externalCurrency = external.currency

  // The selected currency follows the external one; picking with an empty amount stays local.
  const [currency, setCurrency] = useState(externalCurrency ?? defaultCurrency)
  const [seenCurrency, setSeenCurrency] = useState(externalCurrency)
  if (externalCurrency !== seenCurrency) {
    setSeenCurrency(externalCurrency)
    if (externalCurrency !== undefined) setCurrency(externalCurrency)
  }
  const currencyRef = useRef(currency)
  currencyRef.current = currency

  const options = listed.length > 0 ? [...listed] : [defaultCurrency]
  const foreign = !options.includes(currency)
  if (foreign) options.unshift(currency)
  useEffect(() => {
    if (foreign) {
      warnOnce(
        `${where}/currency/${currency}`,
        `[a2ui] MoneyField #${where}: currency "${currency}" is not in currencies; it is shown and kept`
      )
    }
  }, [foreign, currency, where])

  const [invalidText, setInvalidText] = useState(false)

  const implicitChecks = useMemo(() => {
    const rules: ImplicitCheck[] = []
    const range = exactRangeCheck(externalAmount, min, max, scale, locale, t)
    if (range !== undefined) rules.push(range)
    const message = t("money.invalidAmount")
    const condition = !invalidText
    rules.push(() => ({ condition, message }))
    return rules
  }, [externalAmount, min, max, scale, locale, t, invalidText])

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

  /** The data model value ({@link MoneyValue}) of an amount in the selected currency. */
  const toMoney = (amount: string | null, code = currencyRef.current): JsonValue =>
    amount === null ? null : { amount, currency: code }

  const codec: NumberCodec<string> = {
    parse: (text) => parseDecimalFieldInput(text, locale, scale),
    formatFocused: (value) =>
      value === null ? "" : formatLocaleDecimal(value, locale, scale, false),
    formatBlurred: (value) =>
      value === null ? "" : formatDecimalCurrency(value, locale, currency, scale, "symbol"),
  }

  const amountInput = useNumberInput<string>({
    field: f,
    api,
    codec,
    external: externalAmount,
    bound: isDataBinding(def.value),
    write: (amount) => api.write("value", toMoney(amount)),
    commit: (amount) => void f.commit(toMoney(amount)),
    toJson: (amount) => toMoney(amount),
    selectAllOnFocus: props.selectAllOnFocus !== false,
    enterAction: props.enterAction,
    enterBehavior: props.enterBehavior,
    escapeAction: props.escapeAction,
    keepInvalidText: true,
    onInvalidTextChange: setInvalidText,
  })

  const onCurrencyChange = (code: string): void => {
    if (f.readOnly || f.disabled || code === currencyRef.current) return
    currencyRef.current = code
    setCurrency(code)
    const amount = amountInput.value
    if (amount === null) return
    const next = toMoney(amount, code)
    api.write("value", next)
    f.onEdit()
    void f.commit(next)
  }

  const showPicker = options.length > 1 && !f.readOnly
  const label = f.label
  const pickerName = label === "" ? t("money.currency") : t("money.currencyFor", { label })

  return (
    <FieldShell field={f}>
      <div className="flex gap-2">
        <Input
          ref={f.elementRef}
          {...f.controlProps}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          {...amountInput.inputProps}
          placeholder={typeof props.placeholder === "string" ? props.placeholder : undefined}
          disabled={f.disabled}
          readOnly={f.readOnly}
          className={cn("min-w-0 flex-1 text-right tabular-nums", f.readOnly && READ_ONLY_CLASSES)}
        />
        {showPicker ? (
          <SelectRoot value={currency} onValueChange={onCurrencyChange} disabled={f.disabled}>
            <SelectTrigger
              aria-label={pickerName}
              data-slot="money-currency"
              className="w-24 shrink-0"
            >
              <SelectValue>{currency}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {options.map((code) => (
                <SelectItem key={code} value={code} textValue={code}>
                  {code}
                </SelectItem>
              ))}
            </SelectContent>
          </SelectRoot>
        ) : null}
      </div>
    </FieldShell>
  )
}
