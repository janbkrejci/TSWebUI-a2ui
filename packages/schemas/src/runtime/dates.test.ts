import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  formatDate,
  formatDateTime,
  formatTime,
  isInstantValue,
  parseDateOnly,
  parseDateValue,
  toIsoDate,
  toIsoWithOffset,
} from "./dates"

const LOCALES = ["cs-CZ", "en-GB"] as const

beforeEach(() => {
  vi.stubEnv("TZ", "Europe/Prague")
})

afterEach(() => {
  vi.unstubAllEnvs()
})

it("runs in Europe/Prague", () => {
  expect(new Date(2026, 6, 1).getTimezoneOffset()).toBe(-120)
  expect(new Date(2026, 0, 1).getTimezoneOffset()).toBe(-60)
})

describe("F5 display", () => {
  it.each([
    ["cs-CZ", "16. 10. 2026", "16. 10. 2026 14:30", "16. 10. 2026 14:30:00"],
    ["en-GB", "16/10/2026", "16/10/2026, 14:30", "16/10/2026, 14:30:00"],
  ])("%s", (locale, date, dateTime, withSeconds) => {
    expect(formatDate("2026-10-16", locale)).toBe(date)
    expect(formatDateTime("2026-10-16T14:30:00+02:00", locale)).toBe(dateTime)
    expect(formatDateTime("2026-10-16T14:30:00+02:00", locale, { withSeconds: true })).toBe(
      withSeconds
    )
  })

  it.each(LOCALES)("formatTime in %s", (locale) => {
    expect(formatTime("14:30:15", locale)).toBe("14:30")
    expect(formatTime("14:30", locale)).toBe("14:30")
    expect(formatTime(new Date(2026, 0, 1, 9, 5), locale)).toBe("09:05")
  })

  it.each(LOCALES)("empty and invalid values in %s", (locale) => {
    for (const fn of [formatDate, formatDateTime, formatTime]) {
      expect(fn(null, locale)).toBe("")
      expect(fn(undefined, locale)).toBe("")
      expect(fn("", locale)).toBe("")
      expect(fn("garbage", locale)).toBe("garbage")
    }
  })

  it("formats epoch milliseconds and Date objects", () => {
    const d = new Date(2026, 9, 16, 14, 30)
    expect(formatDateTime(d, "cs-CZ")).toBe("16. 10. 2026 14:30")
    expect(formatDateTime(d.getTime(), "en-GB")).toBe("16/10/2026, 14:30")
  })
})

describe("F6 semantics", () => {
  it.each(["Europe/Prague", "America/Los_Angeles", "Pacific/Kiritimati"])(
    "a date-only value never shifts in %s",
    (zone) => {
      vi.stubEnv("TZ", zone)
      expect(formatDate("2026-10-16", "cs-CZ")).toBe("16. 10. 2026")
      expect(formatDate("2026-10-16", "en-GB")).toBe("16/10/2026")
      expect(parseDateOnly("2026-10-16")?.getDate()).toBe(16)
    }
  )

  it("rejects invalid date-only values", () => {
    expect(parseDateOnly("2026-02-30")).toBeNull()
    expect(parseDateOnly("2026-13-01")).toBeNull()
    expect(parseDateOnly("2026-10-16T00:00")).toBeNull()
    expect(parseDateValue("2026-10-16T25:00")).toBeNull()
    expect(parseDateValue(Number.NaN)).toBeNull()
  })

  it("converts an offset value to the browser zone", () => {
    expect(formatDateTime("2026-10-16T12:30:00Z", "cs-CZ")).toBe("16. 10. 2026 14:30")
    expect(formatDateTime("2026-01-16T12:30:00Z", "cs-CZ")).toBe("16. 1. 2026 13:30")
  })

  it.each(["Europe/Prague", "America/Los_Angeles"])(
    "a value without offset is local wall time in %s",
    (zone) => {
      vi.stubEnv("TZ", zone)
      expect(formatDateTime("2026-10-16T14:30", "en-GB")).toBe("16/10/2026, 14:30")
      expect(parseDateValue("2026-10-16T14:30:05")?.getSeconds()).toBe(5)
    }
  )
})

describe("D17 wire form", () => {
  it("uses +02:00 in summer and +01:00 in winter in Europe/Prague", () => {
    expect(toIsoWithOffset(new Date(2026, 9, 16, 14, 30))).toBe("2026-10-16T14:30:00+02:00")
    expect(toIsoWithOffset(new Date(2026, 0, 16, 14, 30, 5))).toBe("2026-01-16T14:30:05+01:00")
  })

  it("writes negative and half-hour offsets", () => {
    vi.stubEnv("TZ", "America/New_York")
    expect(toIsoWithOffset(new Date(2026, 0, 16, 9, 0))).toBe("2026-01-16T09:00:00-05:00")
    vi.stubEnv("TZ", "Asia/Kolkata")
    expect(toIsoWithOffset(new Date(2026, 0, 16, 9, 0))).toBe("2026-01-16T09:00:00+05:30")
  })

  it("round-trips to the same instant", () => {
    const d = new Date(2026, 9, 16, 14, 30, 45)
    expect(new Date(toIsoWithOffset(d)).getTime()).toBe(d.getTime())
    expect(parseDateValue(toIsoWithOffset(d))?.getTime()).toBe(d.getTime())
  })

  it("writes date-only values from local parts", () => {
    expect(toIsoDate(new Date(2026, 0, 5))).toBe("2026-01-05")
  })
})

describe("TZ4 display in a time zone", () => {
  const instant = Date.UTC(2026, 10, 20, 15, 0, 0)

  it("shows an instant in the given zone", () => {
    for (const value of [
      instant,
      new Date(instant),
      "2026-11-20T15:00:00Z",
      "2026-11-20T16:00:00+01:00",
    ]) {
      expect(formatDateTime(value, "cs-CZ", { timeZone: "America/New_York" })).toBe(
        "20. 11. 2026 10:00"
      )
      expect(formatDateTime(value, "en-GB", { timeZone: "America/New_York" })).toBe(
        "20/11/2026, 10:00"
      )
      expect(formatTime(value, "cs-CZ", { timeZone: "Asia/Tokyo" })).toBe("00:00")
    }
    expect(formatDateTime(instant, "cs-CZ", { timeZone: "Europe/Prague" })).toBe(
      "20. 11. 2026 16:00"
    )
    expect(formatDateTime(instant, "cs-CZ", { withSeconds: true, timeZone: "UTC" })).toBe(
      "20. 11. 2026 15:00:00"
    )
  })

  it("never moves a date-only value, a wall time or a time of day", () => {
    const zone = { timeZone: "America/New_York" }
    expect(formatDateTime("2026-11-20", "cs-CZ", zone)).toBe("20. 11. 2026 00:00")
    expect(formatDateTime("2026-11-20T10:00", "cs-CZ", zone)).toBe("20. 11. 2026 10:00")
    expect(formatTime("10:00", "cs-CZ", zone)).toBe("10:00")
    expect(formatTime("2026-11-20T10:00", "cs-CZ", zone)).toBe("10:00")
  })

  it("isInstantValue", () => {
    expect(isInstantValue(0)).toBe(true)
    expect(isInstantValue(new Date())).toBe(true)
    expect(isInstantValue("2026-11-20T15:00:00Z")).toBe(true)
    expect(isInstantValue("2026-11-20T15:00:00-05:00")).toBe(true)
    expect(isInstantValue("2026-11-20T15:00:00")).toBe(false)
    expect(isInstantValue("2026-11-20")).toBe(false)
    expect(isInstantValue("10:00")).toBe(false)
    expect(isInstantValue(null)).toBe(false)
  })
})
