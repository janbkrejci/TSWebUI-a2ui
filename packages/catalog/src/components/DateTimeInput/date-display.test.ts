import { WEEK_STARTS_ON } from "@tswebui/schemas/runtime/dates"
import { startOfWeek } from "date-fns"
import { cs, enGB } from "date-fns/locale"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  DATE_PLACEHOLDERS,
  DEFAULT_DATE_PATTERNS,
  dateFnsLocale,
  datePlaceholder,
  displayText,
  formatDisplayDate,
  isValidPattern,
  resolveMode,
  TIME_PLACEHOLDER,
} from "./date-display"
import { parseSmartDate, serializeDate } from "./date-parse"

beforeEach(() => {
  vi.stubEnv("TZ", "Europe/Prague")
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("date-fns mapping", () => {
  it("maps locale tags", () => {
    expect(dateFnsLocale("cs-CZ")).toBe(cs)
    expect(dateFnsLocale("en-GB")).toBe(enGB)
    expect(dateFnsLocale("de-DE")).toBe(enGB)
  })

  it.each(["cs-CZ", "en-GB"])("weeks start on Monday in %s", (locale) => {
    expect(WEEK_STARTS_ON).toBe(1)
    const start = startOfWeek(new Date(2026, 9, 16), {
      weekStartsOn: WEEK_STARTS_ON,
      locale: dateFnsLocale(locale),
    })
    expect(start.getDay()).toBe(1)
  })
})

describe("resolveMode (S17)", () => {
  it.each([
    [undefined, undefined, "date"],
    [undefined, false, "date"],
    [undefined, true, "time"],
    [true, undefined, "date"],
    [true, false, "date"],
    [true, true, "datetime"],
    [false, true, "time"],
    [false, false, "date"],
    [false, undefined, "date"],
    ["yes", "yes", "date"],
  ] as const)("enableDate %o, enableTime %o -> %s", (enableDate, enableTime, mode) => {
    expect(resolveMode(enableDate, enableTime)).toBe(mode)
  })
})

describe("date display", () => {
  it("uses compact patterns per language", () => {
    expect(DEFAULT_DATE_PATTERNS).toEqual({ cs: "d.M.yyyy", en: "dd/MM/yyyy" })
    expect(displayText("2026-10-16", "date", DEFAULT_DATE_PATTERNS.cs, "cs-CZ")).toBe("16.10.2026")
    expect(displayText("2026-10-16", "date", DEFAULT_DATE_PATTERNS.en, "en-GB")).toBe("16/10/2026")
    expect(displayText("2026-04-05", "date", DEFAULT_DATE_PATTERNS.cs, "cs-CZ")).toBe("5.4.2026")
    expect(displayText("2026-04-05", "date", DEFAULT_DATE_PATTERNS.en, "en-GB")).toBe("05/04/2026")
  })

  it("empty values show nothing and an unparseable value shows the raw text", () => {
    expect(displayText("", "date", "d.M.yyyy", "cs-CZ")).toBe("")
    expect(displayText(null, "date", "d.M.yyyy", "cs-CZ")).toBe("")
    expect(displayText(undefined, "date", "d.M.yyyy", "cs-CZ")).toBe("")
    expect(displayText("nope", "date", "d.M.yyyy", "cs-CZ")).toBe("nope")
  })

  it("non-date modes use the F5 input text", () => {
    expect(displayText("14:30", "time", "d.M.yyyy", "cs-CZ")).toBe("14:30")
  })

  it("applies a custom pattern", () => {
    const date = new Date(2026, 9, 16)
    expect(formatDisplayDate(date, "dd.MM.yyyy", "cs-CZ")).toBe("16.10.2026")
    expect(formatDisplayDate(date, "yyyy-MM-dd", "en-GB")).toBe("2026-10-16")
  })

  it("an invalid pattern falls back to the locale default", () => {
    const date = new Date(2026, 9, 16)
    expect(isValidPattern("jjj")).toBe(false)
    expect(isValidPattern("dd.MM.yyyy")).toBe(true)
    expect(formatDisplayDate(date, "jjj", "cs-CZ")).toBe("16.10.2026")
    expect(formatDisplayDate(date, "jjj", "en-GB")).toBe("16/10/2026")
  })

  it("placeholders: the language mask, or the custom pattern lower-cased", () => {
    expect(DATE_PLACEHOLDERS).toEqual({ cs: "d.m.rrrr", en: "dd/mm/yyyy" })
    expect(datePlaceholder("cs")).toBe("d.m.rrrr")
    expect(datePlaceholder("en")).toBe("dd/mm/yyyy")
    expect(datePlaceholder("cs", "dd.MM.yyyy")).toBe("dd.mm.yyyy")
  })

  it.each([
    ["cs", "cs-CZ"],
    ["en", "en-GB"],
  ] as const)("the %s display text round-trips through parseSmartDate", (lang, locale) => {
    for (const wire of ["2026-10-16", "2026-01-05", "1999-12-31", "2024-02-29"]) {
      const text = displayText(wire, "date", DEFAULT_DATE_PATTERNS[lang], locale)
      const parsed = parseSmartDate(text)
      expect(parsed && serializeDate(parsed), text).toBe(wire)
    }
  })
})

describe("time-only display", () => {
  it("keeps seconds of an HH:mm:ss value and shows HH:mm otherwise", () => {
    expect(displayText("08:00:30", "time", "d.M.yyyy", "cs-CZ")).toBe("08:00:30")
    expect(displayText("07:30", "time", "d.M.yyyy", "cs-CZ")).toBe("07:30")
  })

  it("the time placeholder is hh:mm", () => {
    expect(TIME_PLACEHOLDER).toBe("hh:mm")
  })
})
