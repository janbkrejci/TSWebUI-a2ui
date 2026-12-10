/**
 * Columns of LineItems (catalog.md C50): the normalized column spec, the value codecs of the
 * typed cells, the readonly display and the implicit cell checks. Pure apart from Intl, so the
 * component and its cells share one rule set.
 */
import type { Action, JsonValue } from "@tswebui/protocol/types"
import {
  LINE_ITEM_COLUMN_TYPES,
  LINE_ITEM_FORMATS,
  type LineItemColumnType,
  type LineItemFormat,
} from "@tswebui/schemas/components/LineItems/constants"
import { formatDate } from "@tswebui/schemas/runtime/dates"
import { DEFAULT_CURRENCY, formatNumber, formatNumberInput } from "@tswebui/schemas/runtime/format"
import type { Translate } from "../../runtime/strings"
import {
  decimalBound,
  decimalInRange,
  formatDecimalCurrency,
  formatLocaleDecimal,
  normalizeDecimal,
  normalizeScale,
  parseDecimalFieldInput,
  parseNumberFieldInput,
} from "../NumberField/number-input"
import { type NormalizedOption, normalizeOptions } from "../Select/Select"

const KEY = /^[A-Za-z_][A-Za-z0-9_]*$/
const CURRENCY = /^[A-Z]{3}$/
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const WIDTH = /^\d+(\.\d+)?px$/

/** A column with every prop checked and defaulted. */
export interface ColumnSpec {
  readonly key: string
  readonly title: string
  readonly type: LineItemColumnType
  readonly width: string | undefined
  readonly required: boolean
  /** Numeric bound: text length, number or money value. */
  readonly min: number | undefined
  readonly max: number | undefined
  /** Date bound (YYYY-MM-DD). */
  readonly minDate: string | undefined
  readonly maxDate: string | undefined
  readonly decimal: boolean
  readonly scale: number
  readonly currency: string
  readonly options: readonly NormalizedOption[]
  readonly searchAction: Action | undefined
  readonly minQueryLength: number
  readonly format: LineItemFormat
  readonly align: "start" | "end"
}

/** Whether the column has an editor (everything but `readonly`). */
export function isEditable(column: ColumnSpec): boolean {
  return column.type !== "readonly"
}

/** Whether ArrowUp / ArrowDown in the cell editor move to the same column of the next row. */
export function navigatesByArrows(column: ColumnSpec): boolean {
  return column.type === "text" || column.type === "number" || column.type === "money"
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

function finite(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined
}

function isoDate(value: unknown): string | undefined {
  return typeof value === "string" && ISO_DATE.test(value) ? value : undefined
}

function widthOf(value: unknown): string | undefined {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) return `${value}px`
  if (typeof value === "string" && WIDTH.test(value)) return value
  return undefined
}

function isAction(value: unknown): value is Action {
  if (!isRecord(value)) return false
  if (isRecord(value.event)) return typeof value.event.name === "string"
  return isRecord(value.functionCall)
}

/**
 * The valid columns of `raw`, in order. A column without a valid key or type, or with a key used
 * before, is skipped; `warn` hears about it with the column index.
 */
export function normalizeColumns(
  raw: unknown,
  warn?: (index: number, reason: string) => void
): ColumnSpec[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const columns: ColumnSpec[] = []
  raw.forEach((item: unknown, index) => {
    if (!isRecord(item)) return warn?.(index, "is not an object")
    const key = item.key
    if (typeof key !== "string" || !KEY.test(key)) return warn?.(index, "has no valid key")
    if (seen.has(key)) return warn?.(index, `repeats the key "${key}"`)
    const type = item.type
    if (!(LINE_ITEM_COLUMN_TYPES as readonly unknown[]).includes(type)) {
      return warn?.(index, "has no valid type")
    }
    seen.add(key)
    const columnType = type as LineItemColumnType
    const format = (LINE_ITEM_FORMATS as readonly unknown[]).includes(item.format)
      ? (item.format as LineItemFormat)
      : "text"
    const numeric =
      columnType === "number" ||
      columnType === "money" ||
      (columnType === "readonly" && format !== "text" && format !== "date")
    const align = item.align === "start" || item.align === "end" ? item.align : undefined
    columns.push({
      key,
      title: typeof item.title === "string" ? item.title : key,
      type: columnType,
      width: widthOf(item.width),
      required: item.required === true && columnType !== "readonly",
      min: finite(item.min),
      max: finite(item.max),
      minDate: isoDate(item.min),
      maxDate: isoDate(item.max),
      decimal: item.valueKind === "decimal",
      scale: normalizeScale(item.scale ?? 2),
      currency:
        typeof item.currency === "string" && CURRENCY.test(item.currency)
          ? item.currency
          : DEFAULT_CURRENCY,
      options: normalizeOptions(item.options),
      searchAction: isAction(item.searchAction) ? item.searchAction : undefined,
      minQueryLength: finite(item.minQueryLength) ?? 1,
      format,
      align: align ?? (numeric ? "end" : "start"),
    })
  })
  return columns
}

// --- Number, decimal and money cells -------------------------------------------------------------

/** The typed value of a number-like cell: a number, a decimal string or `null` (empty). */
export type NumberValue = number | string | null

/** Parsing and formatting of a number-like cell and its JSON shape in the row. */
export interface CellCodec {
  /** The value of the cell's JSON (`null` when empty or invalid). */
  read(json: JsonValue | undefined): NumberValue
  /** The value of typed text (a number or an expression); `undefined` when it does not parse. */
  parse(text: string): NumberValue | undefined
  formatFocused(value: NumberValue): string
  formatBlurred(value: NumberValue): string
  /** The JSON written to the row. */
  toJson(value: NumberValue): JsonValue
}

/** The currency of a money cell: its own valid code, else the column's. */
export function cellCurrency(json: JsonValue | undefined, column: ColumnSpec): string {
  if (isRecord(json) && typeof json.currency === "string" && CURRENCY.test(json.currency)) {
    return json.currency
  }
  return column.currency
}

/** The codec of a number or money column for `locale`; `json` gives a money cell's currency. */
export function cellCodec(
  column: ColumnSpec,
  locale: string,
  json: JsonValue | undefined
): CellCodec {
  const { scale } = column
  if (column.type === "money") {
    const currency = cellCurrency(json, column)
    return {
      read: (value) => (isRecord(value) ? normalizeDecimal(value.amount, scale) : null),
      parse: (text) => parseDecimalFieldInput(text, locale, scale),
      formatFocused: (value) =>
        value === null ? "" : formatLocaleDecimal(String(value), locale, scale, false),
      formatBlurred: (value) =>
        value === null
          ? ""
          : formatDecimalCurrency(String(value), locale, currency, scale, "symbol"),
      toJson: (value) => (value === null ? null : { amount: String(value), currency }),
    }
  }
  if (column.decimal) {
    return {
      read: (value) => normalizeDecimal(value, scale),
      parse: (text) => parseDecimalFieldInput(text, locale, scale),
      formatFocused: (value) =>
        value === null ? "" : formatLocaleDecimal(String(value), locale, scale, false),
      formatBlurred: (value) =>
        value === null ? "" : formatLocaleDecimal(String(value), locale, scale),
      toJson: (value) => value,
    }
  }
  return {
    read: (value) => (typeof value === "number" && Number.isFinite(value) ? value : null),
    parse: (text) => parseNumberFieldInput(text, locale),
    formatFocused: (value) => (typeof value === "number" ? formatNumberInput(value, locale) : ""),
    formatBlurred: (value) => (typeof value === "number" ? formatNumber(value, locale) : ""),
    toJson: (value) => value,
  }
}

// --- Readonly display ---------------------------------------------------------------------------

function text(value: unknown): string {
  if (typeof value === "string") return value
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  return ""
}

/** The text a readonly cell shows for its value. */
export function formatReadonly(
  value: JsonValue | undefined,
  column: ColumnSpec,
  locale: string
): string {
  if (value === null || value === undefined) return ""
  switch (column.format) {
    case "number":
      return typeof value === "number" ? formatNumber(value, locale) : text(value)
    case "decimal":
      return formatLocaleDecimal(text(value), locale, column.scale) || text(value)
    case "money": {
      const amount = isRecord(value) ? text(value.amount) : text(value)
      return (
        formatDecimalCurrency(
          amount,
          locale,
          cellCurrency(value, column),
          column.scale,
          "symbol"
        ) || amount
      )
    }
    case "date":
      return typeof value === "string" ? formatDate(value, locale) || value : text(value)
    default:
      return text(value)
  }
}

/** The text of a select or combobox cell: the label of its option, else the raw value. */
export function optionText(value: JsonValue | undefined, column: ColumnSpec): string {
  if (value === null || value === undefined) return ""
  const option = column.options.find((o) => o.value === value)
  return option !== undefined ? option.label : text(value) || JSON.stringify(value)
}

// --- Checks -------------------------------------------------------------------------------------

/** Whether a cell value counts as empty for `required`. */
export function isEmptyCell(value: JsonValue | undefined, column: ColumnSpec): boolean {
  if (value === null || value === undefined || value === "") return true
  if (column.type === "money") {
    return !isRecord(value) || normalizeDecimal(value.amount, column.scale) === null
  }
  return false
}

/** `min`/`max` of a number cell, compared exactly as decimals; `undefined` when it passes. */
function numberRangeMessage(
  value: NumberValue,
  column: ColumnSpec,
  locale: string,
  t: Translate
): string | undefined {
  const lo = decimalBound(column.min)
  const hi = decimalBound(column.max)
  if (lo === undefined && hi === undefined) return undefined
  const exact = value === null ? null : normalizeDecimal(value, 6)
  if (decimalInRange(exact, lo, hi)) return undefined
  const exactMode = column.decimal || column.type === "money"
  const show = (bound: string | undefined, raw: number | undefined): string => {
    if (bound === undefined || raw === undefined) return ""
    if (!exactMode) return formatNumber(raw, locale)
    const digits = Math.max(column.scale, bound.split(".")[1]?.length ?? 0)
    return formatLocaleDecimal(bound, locale, digits)
  }
  if (lo !== undefined && hi !== undefined) {
    return t("form.numberRange", { min: show(lo, column.min), max: show(hi, column.max) })
  }
  if (lo !== undefined) return t("form.numberMin", { min: show(lo, column.min) })
  return t("form.numberMax", { max: show(hi, column.max) })
}

/**
 * The failing implicit checks of one cell, in order: an unparsable number text, `required`, then
 * the column's bounds. Empty cells pass every bound.
 */
export function cellChecks(
  value: JsonValue | undefined,
  column: ColumnSpec,
  invalidText: boolean,
  locale: string,
  t: Translate
): string[] {
  if (column.type === "readonly") return []
  const failing: string[] = []
  if (invalidText) failing.push(t("lineItems.invalidNumber"))
  const empty = isEmptyCell(value, column)
  if (column.required && empty && !invalidText) failing.push(t("form.requiredMessage"))
  if (empty) return failing
  switch (column.type) {
    case "text": {
      const length = text(value).length
      if (column.min !== undefined && length < column.min) {
        failing.push(t("lineItems.textMin", { n: column.min }))
      }
      if (column.max !== undefined && length > column.max) {
        failing.push(t("lineItems.textMax", { n: column.max }))
      }
      break
    }
    case "number":
    case "money": {
      const message = numberRangeMessage(
        cellCodec(column, locale, value).read(value ?? null),
        column,
        locale,
        t
      )
      if (message !== undefined) failing.push(message)
      break
    }
    case "date": {
      const day = typeof value === "string" ? value : ""
      if (column.minDate !== undefined && day < column.minDate) {
        failing.push(t("lineItems.dateMin", { date: formatDate(column.minDate, locale) }))
      }
      if (column.maxDate !== undefined && day > column.maxDate) {
        failing.push(t("lineItems.dateMax", { date: formatDate(column.maxDate, locale) }))
      }
      break
    }
    default:
      break
  }
  return failing
}
