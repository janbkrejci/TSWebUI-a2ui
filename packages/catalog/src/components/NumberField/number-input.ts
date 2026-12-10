/**
 * Pure NumberField input helpers (catalog.md NumberField, F2, B13): keystroke filtering,
 * locale number parsing and a safe math expression evaluator. No DOM, no React, no `eval`.
 *
 * The exact decimal mode (`valueKind: "decimal"`, RD15) keeps a value as a canonical decimal
 * string (`"1234.50"`: `.` as the separator, exactly `scale` fraction digits, never `-0`). Its
 * parsing, rounding (half away from zero), formatting and expression arithmetic run on digit
 * strings and `BigInt`, never through a floating point `Number`. MoneyField imports them.
 *
 * The evaluator is a port of the TSWebUI `evaluateMath` shunting-yard algorithm
 * (`ts-form/utils.ts`), made stricter where TS silently accepted malformed input.
 */
import {
  DEFAULT_CURRENCY,
  type NumberParts,
  numberSeparators,
  parseNumberInput,
  parseNumberParts,
} from "@tswebui/schemas/runtime/format"
import { DEFAULT_DECIMAL_SCALE, MAX_DECIMAL_SCALE } from "@tswebui/schemas/schema/constants"

/** Characters a NumberField accepts while typing; everything else is removed. */
export function filterNumberInput(text: string): string {
  return text.replace(/[^0-9   .,+\-*/^()]/g, "")
}

/**
 * Whether `text` looks like a math expression rather than a plain number: it contains
 * `* / ^ ( )`, or a `+`/`-` anywhere after the first character (a single leading sign
 * does not count).
 */
export function isExpression(text: string): boolean {
  const t = text.trim()
  if (/[*/^()]/.test(t)) return true
  return /[+-]/.test(t.slice(1))
}

/**
 * F2/B13 locale number parse via `runtime/format` `parseNumberInput`: the locale decimal
 * separator (plus `.` in cs), group separators only between whole 3-digit groups (space,
 * NBSP or NNBSP where the locale groups with a no-break space). Returns `undefined` for
 * empty or unparseable text.
 */
export function parseLocaleNumber(text: string, locale: string): number | undefined {
  const result = parseNumberInput(text, locale)
  return typeof result === "number" ? result : undefined
}

const PRECEDENCE: Readonly<Record<string, number>> = { "+": 1, "-": 1, "*": 2, "/": 2, "^": 3 }

/** The operations of one value type for {@link evaluateWith}; `undefined` means the expression fails. */
interface Arithmetic<T> {
  readonly zero: T
  add(a: T, b: T): T | undefined
  sub(a: T, b: T): T | undefined
  mul(a: T, b: T): T | undefined
  div(a: T, b: T): T | undefined
  pow(a: T, b: T): T | undefined
}

/** Pops one operator and two values, pushes the result; `false` when that is impossible. */
function applyOp<T>(values: T[], ops: string[], arith: Arithmetic<T>): boolean {
  const op = ops.pop()
  if (op === undefined || values.length < 2) return false
  const b = values.pop() as T
  const a = values.pop() as T
  let result: T | undefined
  switch (op) {
    case "+":
      result = arith.add(a, b)
      break
    case "-":
      result = arith.sub(a, b)
      break
    case "*":
      result = arith.mul(a, b)
      break
    case "/":
      result = arith.div(a, b)
      break
    case "^":
      result = arith.pow(a, b)
      break
    default:
      return false
  }
  if (result === undefined) return false
  values.push(result)
  return true
}

/**
 * The shunting-yard core shared by {@link evaluateMath} and {@link evaluateDecimal}: tokenizes
 * `text`, parses each number token with `parseToken` and computes with `arith`. Returns
 * `undefined` for empty or malformed input, unbalanced parentheses or a failed operation.
 */
function evaluateWith<T>(
  text: string,
  arith: Arithmetic<T>,
  parseToken: (token: string) => T | undefined
): T | undefined {
  const expr = text.replace(/\s/g, "")
  if (expr === "" || !/^[0-9.,+\-*/^()]+$/.test(expr)) return undefined
  const tokens = expr.match(/[0-9.,]+|[+\-*/^()]/g) ?? []
  const values: T[] = []
  const ops: string[] = []

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i] ?? ""
    const prev = i === 0 ? undefined : tokens[i - 1]
    if (/^[0-9.,]+$/.test(token)) {
      const n = parseToken(token)
      if (n === undefined) return undefined
      values.push(n)
    } else if (token === "(") {
      ops.push(token)
    } else if (token === ")") {
      while (ops.length > 0 && ops[ops.length - 1] !== "(") {
        if (!applyOp(values, ops, arith)) return undefined
      }
      if (ops.pop() !== "(") return undefined
    } else if ((token === "-" || token === "+") && (prev === undefined || prev === "(")) {
      if (token === "-") {
        values.push(arith.zero)
        ops.push("-")
      }
    } else {
      const precedence = PRECEDENCE[token] ?? 0
      while (ops.length > 0) {
        const top = ops[ops.length - 1] ?? "("
        if (top === "(" || (PRECEDENCE[top] ?? 0) < precedence) break
        if (!applyOp(values, ops, arith)) return undefined
      }
      ops.push(token)
    }
  }

  while (ops.length > 0) {
    if (!applyOp(values, ops, arith)) return undefined
  }
  if (values.length !== 1) return undefined
  return values[0]
}

const NUMBER_ARITHMETIC: Arithmetic<number> = {
  zero: 0,
  add: (a, b) => a + b,
  sub: (a, b) => a - b,
  mul: (a, b) => a * b,
  div: (a, b) => a / b,
  pow: (a, b) => a ** b,
}

function toNumber(token: string, locale: string | undefined): number | undefined {
  const n =
    locale === undefined ? Number(token.replace(/,/g, ".")) : parseLocaleNumber(token, locale)
  return n !== undefined && Number.isFinite(n) ? n : undefined
}

/**
 * Evaluates `+ - * / ^` with parentheses (shunting-yard, no `eval`). Precedence: `+ -` 1,
 * `* /` 2, `^` 3; all operators are left-associative (`2^3^2` = 64). Whitespace is ignored.
 *
 * A unary sign is recognized only as the first token or right after `(`: `-3^2` = -9, but
 * `2^-1` and `2*-3` are rejected (write `2^(-1)`). Without `locale`, number tokens use `,`
 * or `.` as the decimal separator; with `locale`, each token is parsed by
 * {@link parseLocaleNumber} (so `1,234.5` is one number in en). The result is rounded to
 * 1e-12. Returns `undefined` for empty or malformed input, unbalanced parentheses or a
 * non-finite result (division by zero).
 */
export function evaluateMath(text: string, locale?: string): number | undefined {
  const raw = evaluateWith(text, NUMBER_ARITHMETIC, (token) => toNumber(token, locale))
  if (raw === undefined || !Number.isFinite(raw)) return undefined
  const rounded = Math.round(raw * 1e12) / 1e12
  const result = Number.isFinite(rounded) ? rounded : raw
  return result === 0 ? 0 : result
}

/**
 * B13 order: a plain locale number first, then a math expression evaluated with the
 * locale's number tokens. Returns `undefined` for empty or invalid text.
 */
export function parseNumberFieldInput(text: string, locale: string): number | undefined {
  const plain = parseLocaleNumber(text, locale)
  if (plain !== undefined) return plain
  if (text.trim() === "") return undefined
  return evaluateMath(text, locale)
}

// --- Exact decimals (RD15) ----------------------------------------------------------------------

/** Highest `scale` of a decimal value: fraction digits stored and shown. */
export const MAX_SCALE = MAX_DECIMAL_SCALE

/** `scale` of a decimal value when none is given. */
export const DEFAULT_SCALE = DEFAULT_DECIMAL_SCALE

/** A valid `scale` (an integer 0 to {@link MAX_SCALE}), else {@link DEFAULT_SCALE}. */
export function normalizeScale(value: unknown): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= MAX_SCALE
    ? value
    : DEFAULT_SCALE
}

/** A plain decimal string: optional `-`, digits, optional `.` and digits (leading zeros allowed). */
const PLAIN_DECIMAL = /^(-?)(\d+)(?:\.(\d+))?$/

/** `10^n` as a BigInt. */
function pow10(n: number): bigint {
  let result = 1n
  for (let i = 0; i < n; i++) result *= 10n
  return result
}

/** The canonical string of `scaled / 10^scale` (no `-0`, exactly `scale` fraction digits). */
function fromScaled(scaled: bigint, scale: number): string {
  const negative = scaled < 0n
  const digits = (negative ? -scaled : scaled).toString().padStart(scale + 1, "0")
  const whole = digits.slice(0, digits.length - scale)
  const fraction = digits.slice(digits.length - scale)
  const body = scale === 0 ? whole : `${whole}.${fraction}`
  return negative ? `-${body}` : body
}

/** Rounds the digit strings half away from zero to `scale` fraction digits, canonical. */
function roundHalfUp(negative: boolean, whole: string, fraction: string, scale: number): string {
  let magnitude = BigInt(`${whole}${fraction.slice(0, scale).padEnd(scale, "0")}`)
  if (fraction.charAt(scale) >= "5") magnitude += 1n
  return fromScaled(negative ? -magnitude : magnitude, scale)
}

/** The digits of a plain decimal string, or `undefined`. */
function plainParts(value: string): NumberParts | undefined {
  const m = PLAIN_DECIMAL.exec(value)
  if (m === null) return undefined
  return { negative: m[1] === "-", whole: m[2] ?? "0", fraction: m[3] ?? "" }
}

/**
 * The canonical decimal string of `value` rounded half up to `scale`: a plain decimal string
 * (`"12.5"`, `"-0.125"`, leading zeros allowed) or a finite number (`String(n)`; an exponent
 * form such as `1e21` is refused). `null` for `null`, `""` and anything else.
 */
export function normalizeDecimal(value: unknown, scale: number): string | null {
  let text: string
  if (typeof value === "string") text = value.trim()
  else if (typeof value === "number" && Number.isFinite(value)) text = String(value)
  else return null
  const parts = plainParts(text)
  if (parts === undefined) return null
  return roundHalfUp(parts.negative, parts.whole, parts.fraction, normalizeScale(scale))
}

/** A plain decimal string as `[scaled, fractionDigits]`, or `undefined`. */
function toScaled(value: string): [bigint, number] | undefined {
  const parts = plainParts(value)
  if (parts === undefined) return undefined
  const magnitude = BigInt(`${parts.whole}${parts.fraction}`)
  return [parts.negative ? -magnitude : magnitude, parts.fraction.length]
}

/**
 * Compares two plain decimal strings of any scale exactly (BigInt after aligning the scale).
 * An invalid string compares as zero.
 */
export function compareDecimal(a: string, b: string): -1 | 0 | 1 {
  const [an, as] = toScaled(a) ?? [0n, 0]
  const [bn, bs] = toScaled(b) ?? [0n, 0]
  const scale = Math.max(as, bs)
  const x = an * pow10(scale - as)
  const y = bn * pow10(scale - bs)
  return x < y ? -1 : x > y ? 1 : 0
}

/**
 * Parses locale text (the separators of {@link parseNumberInput}) into the canonical decimal
 * string rounded half up to `scale`, without floating point: cs `1 234,505` scale 2 →
 * `"1234.51"`. `undefined` for empty or unparseable text.
 */
export function parseLocaleDecimal(
  text: string,
  locale: string,
  scale: number
): string | undefined {
  const parts = parseNumberParts(text, locale)
  if (parts === undefined) return undefined
  return roundHalfUp(parts.negative, parts.whole, parts.fraction, normalizeScale(scale))
}

const intlCache = new Map<string, Intl.NumberFormat>()

function cachedFormat(
  id: string,
  locale: string,
  opts: Intl.NumberFormatOptions
): Intl.NumberFormat {
  let fmt = intlCache.get(id)
  if (fmt === undefined) {
    fmt = new Intl.NumberFormat(locale, opts)
    intlCache.set(id, fmt)
  }
  return fmt
}

/** The locale's minus sign, read from formatToParts. */
function minusSign(locale: string): string {
  const parts = cachedFormat(`plain:${locale}`, locale, {}).formatToParts(-1)
  return parts.find((p) => p.type === "minusSign")?.value ?? "-"
}

/**
 * Formats a decimal value for `locale` with exactly `scale` fraction digits, exact for any size:
 * the integer part goes to Intl as a BigInt (grouped unless `grouping` is false), then the
 * locale decimal separator and the fraction digits. cs `"1234.5"` → `1 234,50` (U+00A0), en
 * `1,234.50`; ungrouped is the input form (`1234,50`). The value is normalized first; invalid
 * input gives `""`.
 */
export function formatLocaleDecimal(
  value: string,
  locale: string,
  scale: number,
  grouping = true
): string {
  const digits = normalizeScale(scale)
  const canonical = normalizeDecimal(value, digits)
  if (canonical === null) return ""
  const negative = canonical.startsWith("-")
  const [whole = "0", fraction = ""] = (negative ? canonical.slice(1) : canonical).split(".")
  const integer = cachedFormat(`int:${locale}:${grouping}`, locale, {
    useGrouping: grouping,
    maximumFractionDigits: 0,
  }).format(BigInt(whole))
  const body = digits === 0 ? integer : `${integer}${numberSeparators(locale).decimal}${fraction}`
  return negative ? `${minusSign(locale)}${body}` : body
}

const NUMBER_PART_TYPES: ReadonlySet<string> = new Set(["integer", "group", "decimal", "fraction"])

function currencyParts(
  locale: string,
  currency: string,
  scale: number,
  display: "code" | "symbol",
  negative: boolean
): Intl.NumberFormatPart[] {
  return cachedFormat(`cur:${locale}:${currency}:${scale}:${display}`, locale, {
    style: "currency",
    currency,
    currencyDisplay: display,
    minimumFractionDigits: scale,
    maximumFractionDigits: scale,
  }).formatToParts(negative ? -1 : 1)
}

/**
 * Formats a decimal value as money with exactly `scale` fraction digits: the locale's currency
 * pattern (from formatToParts of a sample) around the exact {@link formatLocaleDecimal} digits.
 * `display` `"code"` is the ISO code (D34: cs `1 234,50 CZK`, en `CZK 1,234.50`), `"symbol"` the
 * locale symbol (MoneyField: cs `1 234,50 Kč`, en `CZK 1,234.50`, `€1,234.50`). An invalid
 * currency code falls back to DEFAULT_CURRENCY; invalid input gives `""`.
 */
export function formatDecimalCurrency(
  value: string,
  locale: string,
  currency: string,
  scale: number,
  display: "code" | "symbol"
): string {
  const digits = normalizeScale(scale)
  const canonical = normalizeDecimal(value, digits)
  if (canonical === null) return ""
  const negative = canonical.startsWith("-")
  let parts: Intl.NumberFormatPart[]
  try {
    parts = currencyParts(locale, currency, digits, display, negative)
  } catch {
    parts = currencyParts(locale, DEFAULT_CURRENCY, digits, display, negative)
  }
  const number = formatLocaleDecimal(negative ? canonical.slice(1) : canonical, locale, digits)
  let out = ""
  let placed = false
  for (const part of parts) {
    if (NUMBER_PART_TYPES.has(part.type)) {
      if (!placed) out += number
      placed = true
    } else {
      out += part.value
    }
  }
  return out
}

/** An exact rational `n / d` with `d > 0`, reduced. */
interface Rational {
  readonly n: bigint
  readonly d: bigint
}

/** Exponents of `^` beyond this are refused in decimal mode (the BigInts would explode). */
const MAX_DECIMAL_EXPONENT = 64n

function gcd(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a
  let y = b < 0n ? -b : b
  while (y !== 0n) {
    const r = x % y
    x = y
    y = r
  }
  return x
}

function rational(n: bigint, d: bigint): Rational | undefined {
  if (d === 0n) return undefined
  const sign = d < 0n ? -1n : 1n
  const g = gcd(n, d) || 1n
  return { n: (sign * n) / g, d: (sign * d) / g }
}

function bigPow(base: bigint, exp: bigint): bigint {
  let result = 1n
  for (let i = 0n; i < exp; i++) result *= base
  return result
}

const RATIONAL_ARITHMETIC: Arithmetic<Rational> = {
  zero: { n: 0n, d: 1n },
  add: (a, b) => rational(a.n * b.d + b.n * a.d, a.d * b.d),
  sub: (a, b) => rational(a.n * b.d - b.n * a.d, a.d * b.d),
  mul: (a, b) => rational(a.n * b.n, a.d * b.d),
  div: (a, b) => rational(a.n * b.d, a.d * b.n),
  pow: (a, b) => {
    if (b.d !== 1n) return undefined
    const k = b.n < 0n ? -b.n : b.n
    if (k > MAX_DECIMAL_EXPONENT) return undefined
    const n = bigPow(a.n, k)
    const d = bigPow(a.d, k)
    return b.n < 0n ? rational(d, n) : rational(n, d)
  },
}

/** A number token as an exact rational: locale separators with `locale`, else `,` or `.`. */
function toRational(token: string, locale: string | undefined): Rational | undefined {
  let parts: NumberParts | undefined
  if (locale !== undefined) parts = parseNumberParts(token, locale)
  else {
    const m = /^(\d*)(?:\.(\d*))?$/.exec(token.replace(/,/g, "."))
    if (m !== null && `${m[1] ?? ""}${m[2] ?? ""}` !== "") {
      parts = { negative: false, whole: m[1] || "0", fraction: m[2] ?? "" }
    }
  }
  if (parts === undefined) return undefined
  const n = BigInt(`${parts.whole}${parts.fraction}`)
  return rational(parts.negative ? -n : n, pow10(parts.fraction.length))
}

/** Rounds a rational half away from zero to `scale` fraction digits, canonical. */
function roundRational(value: Rational, scale: number): string {
  const scaled = value.n * pow10(scale)
  const magnitude = scaled < 0n ? -scaled : scaled
  let q = magnitude / value.d
  if ((magnitude % value.d) * 2n >= value.d) q += 1n
  return fromScaled(scaled < 0n ? -q : q, scale)
}

/**
 * The exact counterpart of {@link evaluateMath} for decimal mode: the same tokens, precedence
 * and unary sign rules, computed on exact BigInt rationals and rounded half away from zero to
 * `scale` (`0.1 + 0.2` → `"0.30"`, `2/3` scale 2 → `"0.67"`). `^` needs an integer exponent
 * of at most 64 (a negative one gives the reciprocal). Returns `undefined` for malformed input,
 * division by zero or a refused power.
 */
export function evaluateDecimal(text: string, scale: number, locale?: string): string | undefined {
  const result = evaluateWith(text, RATIONAL_ARITHMETIC, (token) => toRational(token, locale))
  return result === undefined ? undefined : roundRational(result, normalizeScale(scale))
}

/**
 * B13 order in decimal mode: a plain locale decimal first, then an exact expression with the
 * locale's number tokens. Returns `undefined` for empty or invalid text.
 */
export function parseDecimalFieldInput(
  text: string,
  locale: string,
  scale: number
): string | undefined {
  const plain = parseLocaleDecimal(text, locale, scale)
  if (plain !== undefined) return plain
  if (text.trim() === "") return undefined
  return evaluateDecimal(text, scale, locale)
}

/**
 * A numeric bound (`min`, `max`) as a plain decimal string for {@link compareDecimal}: 6
 * fraction digits at most, trailing zeros dropped (`0.01` → `"0.01"`). `undefined` for a
 * missing or non-finite bound.
 */
export function decimalBound(bound: number | undefined): string | undefined {
  if (bound === undefined || !Number.isFinite(bound)) return undefined
  const fixed = normalizeDecimal(bound.toFixed(MAX_SCALE), MAX_SCALE)
  if (fixed === null) return undefined
  return fixed.includes(".") ? fixed.replace(/0+$/, "").replace(/\.$/, "") : fixed
}

/** Whether a decimal value lies within the bounds, compared exactly; `null` (empty) passes. */
export function decimalInRange(
  value: string | null,
  min: string | undefined,
  max: string | undefined
): boolean {
  if (value === null) return true
  if (min !== undefined && compareDecimal(value, min) < 0) return false
  if (max !== undefined && compareDecimal(value, max) > 0) return false
  return true
}
