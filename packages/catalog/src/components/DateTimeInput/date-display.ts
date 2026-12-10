/**
 * DateTimeInput display helpers (catalog.md C30, F5; S17): the mode from the enable flags, the
 * editable date pattern and placeholder mask per language, and the input text of a wire value.
 *
 * The editable date pattern (cs `d.M.yyyy`, en `dd/MM/yyyy`) is deliberately compact: it has no
 * spaces, so the text round-trips through `parseSmartDate` in both languages.
 */

import { format, type Locale } from "date-fns"
import { cs, enGB } from "date-fns/locale"
import { type Language, toLanguage } from "../../runtime/locale"
import { type DateTimeMode, formatInputText, hasWireSeconds, parseWireValue } from "./date-parse"

/** date-fns locale per language; any non-cs tag gets enGB. */
export function dateFnsLocale(locale: string): Locale {
  return toLanguage(locale) === "cs" ? cs : enGB
}

/** S17: `enableDate` defaults to `!enableTime`; neither flag set (or both false) is a date picker. */
export function resolveMode(enableDate: unknown, enableTime: unknown): DateTimeMode {
  const time = enableTime === true
  const date = typeof enableDate === "boolean" ? enableDate : !time
  if (date && time) return "datetime"
  if (!date && time) return "time"
  return "date"
}

/** F5: the editable date pattern per language (date-fns tokens). */
export const DEFAULT_DATE_PATTERNS: Readonly<Record<Language, string>> = {
  cs: "d.M.yyyy",
  en: "dd/MM/yyyy",
}

/** F5: the placeholder mask per language. A format mask, not prose, so not a library string. */
export const DATE_PLACEHOLDERS: Readonly<Record<Language, string>> = {
  cs: "d.m.rrrr",
  en: "dd/mm/yyyy",
}

/** The time-only placeholder mask (a format mask, not prose). */
export const TIME_PLACEHOLDER = "hh:mm"

/** The placeholder: a custom pattern lower-cased (TS behaviour), else the language mask. */
export function datePlaceholder(lang: Language, displayFormat?: string): string {
  return displayFormat ? displayFormat.toLowerCase() : DATE_PLACEHOLDERS[lang]
}

/** Whether `pattern` is a valid date-fns pattern. */
export function isValidPattern(pattern: string): boolean {
  try {
    format(new Date(2000, 0, 1), pattern, { locale: dateFnsLocale("cs-CZ") })
    return true
  } catch {
    return false
  }
}

/** `date` in `pattern`; an invalid pattern falls back to the locale default pattern. */
export function formatDisplayDate(date: Date, pattern: string, locale: string): string {
  const options = { locale: dateFnsLocale(locale) }
  try {
    return format(date, pattern, options)
  } catch {
    return format(date, DEFAULT_DATE_PATTERNS[toLanguage(locale) ?? "en"], options)
  }
}

/**
 * Input text of a wire value: `""` when empty, `String(value)` when it does not parse. A
 * date-time instant is shown in `zone` when given (TZ4).
 */
export function displayText(
  value: unknown,
  mode: DateTimeMode,
  pattern: string,
  locale: string,
  zone?: string
): string {
  if (value === null || value === undefined || value === "") return ""
  const date = parseWireValue(value, mode, undefined, zone)
  if (!date) return String(value)
  // A time with seconds stays as it is, so the seconds remain visible and editable.
  if (mode === "time" && hasWireSeconds(value)) return String(value).trim()
  return mode === "date"
    ? formatDisplayDate(date, pattern, locale)
    : formatInputText(date, mode, locale)
}
