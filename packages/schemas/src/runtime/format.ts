/**
 * Locale-aware number formatting (RF5, catalog.md §6: F2, F3, F4, F7, F10).
 *
 * The server sends raw values (1234.5); the client renders them for the app locale
 * (`cs-CZ` or `en-GB`, D16). Ported from the Omnibus client's formatters: they
 * are cached per (locale, key) because constructing Intl objects is comparatively
 * expensive and tables build thousands of cells.
 *
 * Currency always uses the ISO code (D34), never a symbol.
 */

/** F4: the currency used when a component gives none. */
export const DEFAULT_CURRENCY = "CZK"

const cache = new Map<string, Intl.NumberFormat | Intl.Collator>()

function numberFormat(
  locale: string,
  key: string,
  opts: Intl.NumberFormatOptions
): Intl.NumberFormat {
  const id = `n:${locale}:${key}`
  let fmt = cache.get(id) as Intl.NumberFormat | undefined
  if (!fmt) {
    fmt = new Intl.NumberFormat(locale, opts)
    cache.set(id, fmt)
  }
  return fmt
}

/**
 * F2 display: grouping on (off when `grouping` is false), locale default fraction digits, or
 * exactly `decimals` when given (F12).
 */
export function formatNumber(
  value: number,
  locale: string,
  decimals?: number,
  grouping = true
): string {
  const g = grouping ? "" : ":ungrouped"
  const useGrouping = grouping ? {} : { useGrouping: false }
  if (decimals === undefined) return numberFormat(locale, `plain${g}`, useGrouping).format(value)
  return numberFormat(locale, `plain:${decimals}${g}`, {
    ...useGrouping,
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value)
}

/** F2 input form: `1234,56` in cs, `1234.56` in en; never grouped or rounded. */
export function formatNumberInput(value: number, locale: string): string {
  return numberFormat(locale, "input", { useGrouping: false, maximumFractionDigits: 20 }).format(
    value
  )
}

const separatorCache = new Map<string, { decimal: string; group: string }>()

/** The locale's decimal and group separators, read from formatToParts (cs groups with U+00A0). */
export function numberSeparators(locale: string): { decimal: string; group: string } {
  let seps = separatorCache.get(locale)
  if (!seps) {
    const parts = numberFormat(locale, "plain", {}).formatToParts(12345.6)
    seps = {
      decimal: parts.find((p) => p.type === "decimal")?.value ?? ".",
      group: parts.find((p) => p.type === "group")?.value ?? ",",
    }
    separatorCache.set(locale, seps)
  }
  return seps
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/** The sign and digit strings of a locale number, as parsed by {@link parseNumberParts}. */
export interface NumberParts {
  readonly negative: boolean
  /** The integer digits, group separators removed. */
  readonly whole: string
  /** The fraction digits; `""` when there is none. */
  readonly fraction: string
}

/**
 * F2 parse into digit strings, never through floating point: the locale's decimal separator
 * (plus `.` where neither separator is `.`, as in cs), group separators only between whole
 * 3-digit groups (a plain space too where the locale groups with a no-break space), and a
 * leading `-` or `−`. Returns `undefined` for empty or unparseable text.
 */
export function parseNumberParts(text: string, locale: string): NumberParts | undefined {
  const t = text.trim()
  if (t === "") return undefined
  const { decimal, group } = numberSeparators(locale)
  const spaceLike = /^[ \u00a0\u202f]$/.test(group)
  const groupClass = spaceLike ? "[ \u00a0\u202f]" : escapeRe(group)
  const decimals =
    decimal !== "." && group !== "." ? `(?:${escapeRe(decimal)}|\\.)` : escapeRe(decimal)
  const re = new RegExp(`^([-−]?)(\\d+|\\d{1,3}(?:${groupClass}\\d{3})+)(?:${decimals}(\\d+))?$`)
  const m = re.exec(t)
  if (!m) return undefined
  return {
    negative: m[1] !== "",
    whole: (m[2] ?? "").replace(/\D/g, ""),
    fraction: m[3] ?? "",
  }
}

/**
 * F2 parse: a number when `text` parses with the locale's separators, `""` for empty text,
 * else the original text. A group separator is accepted only between whole 3-digit groups;
 * where the locale groups with a no-break space, a plain space is accepted too. When neither
 * the decimal nor the group separator is `.` (cs), `.` is accepted as a decimal separator too.
 */
export function parseNumberInput(text: string, locale: string): number | string {
  if (text.trim() === "") return ""
  const parts = parseNumberParts(text, locale)
  if (parts === undefined) return text
  const { negative, whole, fraction } = parts
  const n = Number(`${negative ? "-" : ""}${whole}${fraction !== "" ? `.${fraction}` : ""}`)
  return Number.isFinite(n) ? n : text
}

/** F3: `value` is a fraction (0.12 -> `12 %` / `12%`). Default 0 fraction digits; pass 1 for tooltips. */
export function formatPercent(value: number, locale: string, maxFractionDigits = 0): string {
  return numberFormat(locale, `pct:${maxFractionDigits}`, {
    style: "percent",
    minimumFractionDigits: 0,
    maximumFractionDigits: maxFractionDigits,
  }).format(value)
}

function currencyFormat(locale: string, currency: string, decimals?: number): Intl.NumberFormat {
  const digits: Intl.NumberFormatOptions =
    decimals === undefined
      ? {}
      : { minimumFractionDigits: decimals, maximumFractionDigits: decimals }
  return numberFormat(locale, `cur:${currency}:${decimals ?? ""}`, {
    style: "currency",
    currency,
    currencyDisplay: "code",
    ...digits,
  })
}

/**
 * F4 / D34: the ISO code in every locale, never a symbol (cs `1 234,00 CZK`, en `CZK 1,234.00`).
 * An invalid currency code falls back to DEFAULT_CURRENCY.
 */
export function formatCurrency(
  value: number,
  locale: string,
  currency: string = DEFAULT_CURRENCY,
  decimals?: number
): string {
  try {
    return currencyFormat(locale, currency, decimals).format(value)
  } catch {
    return currencyFormat(locale, DEFAULT_CURRENCY, decimals).format(value)
  }
}

/** F7: the units a file size is shown in. */
export type ByteUnit = "byte" | "kilobyte" | "megabyte" | "gigabyte"

const BYTE_UNITS: readonly ByteUnit[] = ["byte", "kilobyte", "megabyte", "gigabyte"]

/**
 * F7: 1024 steps, at most 1 fraction digit (`1,5 MB` / `1.5 MB`); GB is the largest unit.
 * A negative or non-finite size returns `""` (shown as an empty value, F11).
 */
export function formatFileSize(bytes: number, locale: string): string {
  if (!Number.isFinite(bytes) || bytes < 0) return ""
  let value = bytes
  let index = 0
  while (value >= 1024 && index < BYTE_UNITS.length - 1) {
    value /= 1024
    index++
  }
  const unit = BYTE_UNITS[index] ?? "byte"
  return numberFormat(locale, `size:${unit}`, {
    style: "unit",
    unit,
    unitDisplay: "short",
    maximumFractionDigits: 1,
  }).format(value)
}

/** F10: a cached `Intl.Collator(locale, { sensitivity: "accent" })`. */
export function getCollator(locale: string): Intl.Collator {
  const id = `c:${locale}`
  let collator = cache.get(id) as Intl.Collator | undefined
  if (!collator) {
    collator = new Intl.Collator(locale, { sensitivity: "accent" })
    cache.set(id, collator)
  }
  return collator
}

/** F10 comparator, e.g. `arr.sort((a, b) => compareText(a, b, locale))`. */
export function compareText(a: string, b: string, locale: string): number {
  return getCollator(locale).compare(a, b)
}
