import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  type DateTimeMode,
  formatInputText,
  formatWireValue,
  hasWireSeconds,
  isDateWithinBounds,
  nowIn,
  parseBoundaryDate,
  parseInputText,
  parseSmartDate,
  parseSmartDateTime,
  parseTimeOfDay,
  parseWireValue,
  resolveMaxDateBound,
  resolveMinDateBound,
  resolveTimeBound,
  serializeDate,
  serializeDateTime,
  serializeTime,
  serializeValue,
  withTimeOf,
} from "./date-parse"

beforeEach(() => {
  vi.stubEnv("TZ", "Europe/Prague")
})

afterEach(() => {
  vi.unstubAllEnvs()
})

/** Built lazily so the wall time is interpreted in the stubbed zone. */
const now = () => new Date(2026, 9, 22, 10, 0)

/** Local wall-clock parts `[y, m, d, h, mi, s]`, month 1-based. */
function parts(date: Date | undefined): number[] | undefined {
  if (!date) return undefined
  return [
    date.getFullYear(),
    date.getMonth() + 1,
    date.getDate(),
    date.getHours(),
    date.getMinutes(),
    date.getSeconds(),
  ]
}

it("runs in Europe/Prague", () => {
  expect(new Date(2026, 6, 1).getTimezoneOffset()).toBe(-120)
  expect(new Date(2026, 0, 1).getTimezoneOffset()).toBe(-60)
})

describe("parseSmartDate", () => {
  it.each([
    ["16.10.2026", [2026, 10, 16]],
    ["1.2.2026", [2026, 2, 1]],
    ["01.02.2026", [2026, 2, 1]],
    ["16.10.26", [2026, 10, 16]],
    ["16.10.51", [1951, 10, 16]],
    ["16.10.50", [2050, 10, 16]],
    ["1.1.00", [2000, 1, 1]],
    ["16.10", [2026, 10, 16]],
    ["16.10.", [2026, 10, 16]],
    ["16. 10. 2026", [2026, 10, 16]],
    ["16. 10. 2026.", [2026, 10, 16]],
    ["  16.10.2026  ", [2026, 10, 16]],
    ["16102026", [2026, 10, 16]],
    ["161026", [2026, 10, 16]],
    ["010199", [1999, 1, 1]],
    ["1610", [2026, 10, 16]],
    ["16/10/2026", [2026, 10, 16]],
    ["16/10/26", [2026, 10, 16]],
    ["16/10", [2026, 10, 16]],
    ["16-10-2026", [2026, 10, 16]],
    ["16-10", [2026, 10, 16]],
    ["2026-10-16", [2026, 10, 16]],
    ["29.2.2024", [2024, 2, 29]],
  ])("parses %j", (text, ymd) => {
    expect(parts(parseSmartDate(text, now()))).toEqual([...ymd, 0, 0, 0])
  })

  it("takes the current year from now", () => {
    expect(parts(parseSmartDate("1.3", new Date(2030, 0, 5)))?.[0]).toBe(2030)
    expect(parts(parseSmartDate("0103", new Date(2030, 0, 5)))?.[0]).toBe(2030)
  })

  it.each([
    "",
    "   ",
    "31.2.2024",
    "29.2.2023",
    "31.4.2026",
    "0.1.2026",
    "1.13.2026",
    "32.1.2026",
    "31022024",
    "310224",
    "3102",
    "16.10.202",
    "16/10.2026",
    "16a10b2026",
    "123",
    "12345",
    "1234567",
    "abc",
    "Oct 16 2026",
    "2026-02-31",
  ])("rejects %j", (text) => {
    expect(parseSmartDate(text, now())).toBeUndefined()
  })

  it.each(["2026/10/16", "October 16, 2026", "2026-10-16T10:00", "Fri Oct 16 2026", "16 Oct 2026"])(
    "does not fall back to new Date(text) for %j",
    (text) => {
      expect(parseSmartDate(text, now())).toBeUndefined()
    }
  )
})

describe("parseTimeOfDay", () => {
  it.each([
    ["14", { hours: 14, minutes: 0, seconds: 0 }],
    ["9:05", { hours: 9, minutes: 5, seconds: 0 }],
    ["14:30", { hours: 14, minutes: 30, seconds: 0 }],
    ["14.30", { hours: 14, minutes: 30, seconds: 0 }],
    ["14:30:15", { hours: 14, minutes: 30, seconds: 15 }],
    ["0:00", { hours: 0, minutes: 0, seconds: 0 }],
    ["23:59:59", { hours: 23, minutes: 59, seconds: 59 }],
  ])("parses %j", (text, time) => {
    expect(parseTimeOfDay(text)).toEqual(time)
  })

  it.each(["24:00", "12:60", "12:00:60", "1:5", "abc", ""])("rejects %j", (text) => {
    expect(parseTimeOfDay(text)).toBeUndefined()
  })
})

describe("parseSmartDateTime", () => {
  it.each([
    ["16.10.2026 14:30", [2026, 10, 16, 14, 30, 0]],
    ["16.10.2026 9", [2026, 10, 16, 9, 0, 0]],
    ["16. 10. 2026 14:30", [2026, 10, 16, 14, 30, 0]],
    ["16/10/2026, 14:30", [2026, 10, 16, 14, 30, 0]],
    ["16102026 14:30:15", [2026, 10, 16, 14, 30, 15]],
    ["16.10 8:15", [2026, 10, 16, 8, 15, 0]],
    ["14:30", [2026, 10, 22, 14, 30, 0]],
    ["16.10.2026", [2026, 10, 16, 0, 0, 0]],
  ])("parses %j", (text, expected) => {
    expect(parts(parseSmartDateTime(text, now()))).toEqual(expected)
  })

  it.each(["", "31.2.2024 10:00", "16.10.2026 25:00", "16.10.2026 abc", "14", "1430", "abc 14:30"])(
    "rejects %j",
    (text) => {
      expect(parseSmartDateTime(text, now())).toBeUndefined()
    }
  )
})

describe("parseInputText", () => {
  /** Built lazily so the wall time is interpreted in the stubbed zone, not the host zone. */
  const cases = (): [DateTimeMode, Date][] => [
    ["date", new Date(2026, 9, 16)],
    ["datetime", new Date(2026, 9, 16, 14, 30)],
  ]

  it.each(["cs-CZ", "en-GB"])("reads the F5 display text of %s", (locale) => {
    for (const [mode, date] of cases()) {
      const text = formatInputText(date, mode, locale)
      expect(parseInputText(text, mode, now())?.getTime()).toBe(date.getTime())
    }
  })

  it("puts a time on now's day in time mode", () => {
    expect(parts(parseInputText("14:30", "time", now()))).toEqual([2026, 10, 22, 14, 30, 0])
    expect(parseInputText("25:00", "time", now())).toBeUndefined()
  })
})

describe("bounds", () => {
  it("parses date-only boundaries in local time (not UTC)", () => {
    const start = parseBoundaryDate("2026-04-01", "start")
    expect(parts(start)).toEqual([2026, 4, 1, 0, 0, 0])
    expect(start?.getMilliseconds()).toBe(0)
    const end = parseBoundaryDate("2026-04-01", "end")
    expect(parts(end)).toEqual([2026, 4, 1, 23, 59, 59])
    expect(end?.getMilliseconds()).toBe(999)
  })

  it.each([undefined, "   ", "not-a-date", "14:00", "2026-02-31", "2026/04/01"])(
    "returns undefined for %j",
    (value) => {
      expect(parseBoundaryDate(value, "start")).toBeUndefined()
      expect(parseBoundaryDate(value, "end")).toBeUndefined()
    }
  )

  it("keeps a date-time bound as the exact instant", () => {
    const bound = parseBoundaryDate("2026-04-01T12:00:00+02:00", "end")
    expect(bound?.toISOString()).toBe("2026-04-01T10:00:00.000Z")
    expect(parts(parseBoundaryDate("2026-04-01T12:00", "start"))).toEqual([2026, 4, 1, 12, 0, 0])
  })

  it("allows selecting the min day itself (no off-by-one)", () => {
    const minBound = resolveMinDateBound("2026-04-01")
    expect(isDateWithinBounds(new Date(2026, 3, 1), minBound, undefined)).toBe(true)
    expect(isDateWithinBounds(new Date(2026, 2, 31), minBound, undefined)).toBe(false)
    expect(isDateWithinBounds(new Date(2026, 3, 2), minBound, undefined)).toBe(true)
  })

  it("combines disableFuture with max, taking the earlier bound", () => {
    const today = new Date(2026, 4, 15, 9, 0)
    const maxBound = resolveMaxDateBound({ disableFuture: true, max: "2026-04-01", now: today })
    expect(maxBound?.getTime()).toBe(new Date(2026, 3, 1, 23, 59, 59, 999).getTime())
    expect(isDateWithinBounds(new Date(2026, 3, 1, 12, 0), undefined, maxBound)).toBe(true)
    expect(isDateWithinBounds(new Date(2026, 3, 2), undefined, maxBound)).toBe(false)
  })

  it("lets today win over a later max", () => {
    const today = new Date(2026, 4, 15, 9, 0)
    const maxBound = resolveMaxDateBound({ disableFuture: true, max: "2026-12-31", now: today })
    expect(maxBound?.getTime()).toBe(new Date(2026, 4, 15, 23, 59, 59, 999).getTime())
    expect(today.getTime()).toBe(new Date(2026, 4, 15, 9, 0).getTime())
  })

  it("uses end-of-today for disableFuture alone", () => {
    const today = new Date(2026, 3, 10, 8, 0)
    const maxBound = resolveMaxDateBound({ disableFuture: true, now: today })
    expect(maxBound?.getTime()).toBe(new Date(2026, 3, 10, 23, 59, 59, 999).getTime())
  })

  it("uses max alone", () => {
    expect(resolveMaxDateBound({ max: "2026-04-01" })?.getTime()).toBe(
      new Date(2026, 3, 1, 23, 59, 59, 999).getTime()
    )
  })

  it("returns no bound when neither disableFuture nor max is set", () => {
    expect(resolveMaxDateBound({})).toBeUndefined()
    expect(resolveMinDateBound(undefined)).toBeUndefined()
  })

  it("is inclusive at both exact edges", () => {
    const min = new Date(2026, 3, 1)
    const max = new Date(2026, 3, 1, 23, 59, 59, 999)
    expect(isDateWithinBounds(min, min, max)).toBe(true)
    expect(isDateWithinBounds(max, min, max)).toBe(true)
    expect(isDateWithinBounds(new Date(max.getTime() + 1), min, max)).toBe(false)
    expect(isDateWithinBounds(new Date(min.getTime() - 1), min, max)).toBe(false)
    expect(isDateWithinBounds(new Date(1999, 0, 1))).toBe(true)
  })
})

describe("serialization (D17)", () => {
  it("writes date-times with the summer and winter Prague offset", () => {
    expect(serializeDateTime(new Date(2026, 6, 1, 14, 30))).toBe("2026-07-01T14:30:00+02:00")
    expect(serializeDateTime(new Date(2026, 0, 15, 9, 5, 7))).toBe("2026-01-15T09:05:07+01:00")
  })

  it("writes dates and times", () => {
    const date = new Date(2026, 9, 16, 9, 5, 7)
    expect(serializeDate(date)).toBe("2026-10-16")
    expect(serializeTime(date)).toBe("09:05")
    expect(serializeTime(date, { withSeconds: true })).toBe("09:05:07")
    expect(serializeValue(date, "date")).toBe("2026-10-16")
    expect(serializeValue(date, "time")).toBe("09:05")
    expect(serializeValue(date, "datetime")).toBe("2026-10-16T09:05:07+02:00")
  })

  it.each(["date", "datetime", "time"] as const)(
    "writes an empty %s as an empty string",
    (mode) => {
      expect(serializeValue(undefined, mode)).toBe("")
    }
  )
})

describe("reading the wire", () => {
  it("reads a Z instant in the browser zone (summer)", () => {
    const date = parseWireValue("2026-10-16T12:00:00Z", "datetime")
    expect(parts(date)).toEqual([2026, 10, 16, 14, 0, 0])
    expect(date && serializeDateTime(date)).toBe("2026-10-16T14:00:00+02:00")
    expect(formatWireValue("2026-10-16T12:00:00Z", "datetime", "cs-CZ")).toBe("16. 10. 2026 14:00")
    expect(formatWireValue("2026-10-16T12:00:00Z", "datetime", "en-GB")).toBe("16/10/2026, 14:00")
  })

  it("reads a Z instant in winter", () => {
    const date = parseWireValue("2026-12-01T12:00:00Z", "datetime")
    expect(parts(date)).toEqual([2026, 12, 1, 13, 0, 0])
    expect(date && serializeDateTime(date)).toBe("2026-12-01T13:00:00+01:00")
  })

  it("reads an explicit offset", () => {
    expect(parts(parseWireValue("2026-10-16T12:00:00+05:30", "datetime"))).toEqual([
      2026, 10, 16, 8, 30, 0,
    ])
  })

  it("reads offset-less and date-only values as local", () => {
    expect(parts(parseWireValue("2026-10-16T14:30:00", "datetime"))).toEqual([
      2026, 10, 16, 14, 30, 0,
    ])
    expect(parts(parseWireValue("2026-10-16", "datetime"))).toEqual([2026, 10, 16, 0, 0, 0])
    expect(parts(parseWireValue("2026-10-16", "date"))).toEqual([2026, 10, 16, 0, 0, 0])
  })

  it("reads times onto now's day", () => {
    expect(parts(parseWireValue("09:05", "time", now()))).toEqual([2026, 10, 22, 9, 5, 0])
    expect(parts(parseWireValue("09:05:30", "time", now()))).toEqual([2026, 10, 22, 9, 5, 30])
    expect(formatWireValue("09:05", "time", "cs-CZ")).toBe("09:05")
  })

  it("formats date wire values", () => {
    expect(formatWireValue("2026-10-16", "date", "cs-CZ")).toBe("16. 10. 2026")
    expect(formatWireValue("2026-10-16", "date", "en-GB")).toBe("16/10/2026")
  })

  it.each<[unknown, DateTimeMode]>([
    ["x", "datetime"],
    ["2026-02-31", "date"],
    ["2026-02-31", "datetime"],
    ["25:00", "time"],
    ["", "date"],
    ["  ", "datetime"],
    [null, "datetime"],
    [undefined, "date"],
    [42, "datetime"],
  ])("rejects %j in %s mode", (value, mode) => {
    expect(parseWireValue(value, mode, now())).toBeUndefined()
  })

  it("displays empty and invalid values", () => {
    expect(formatWireValue("", "datetime", "cs-CZ")).toBe("")
    expect(formatWireValue(null, "date", "cs-CZ")).toBe("")
    expect(formatWireValue("x", "datetime", "cs-CZ")).toBe("x")
  })
})

describe("in another zone", () => {
  it("follows the browser zone, not a constant", () => {
    vi.stubEnv("TZ", "America/New_York")
    const date = parseWireValue("2026-10-16T12:00:00Z", "datetime")
    expect(parts(date)).toEqual([2026, 10, 16, 8, 0, 0])
    expect(date && serializeDateTime(date)).toBe("2026-10-16T08:00:00-04:00")
  })
})

describe("time-only helpers and withTimeOf", () => {
  it("resolveTimeBound places HH:mm[:ss] on now's day", () => {
    expect(resolveTimeBound("08:00", now())).toEqual(new Date(2026, 9, 22, 8, 0, 0))
    expect(resolveTimeBound(" 08:00:30 ", now())).toEqual(new Date(2026, 9, 22, 8, 0, 30))
  })

  it.each(["24:00", "12:60", "2026-10-16", "", "8:00"])(
    "resolveTimeBound(%j) is undefined",
    (value) => {
      expect(resolveTimeBound(value, now())).toBeUndefined()
    }
  )

  it("resolveTimeBound(undefined) is undefined", () => {
    expect(resolveTimeBound(undefined, now())).toBeUndefined()
  })

  it("hasWireSeconds detects HH:mm:ss only", () => {
    expect(hasWireSeconds("14:30:15")).toBe(true)
    expect(hasWireSeconds("14:30")).toBe(false)
    expect(hasWireSeconds("2026-10-16T14:30:00+02:00")).toBe(false)
    expect(hasWireSeconds(42)).toBe(false)
  })

  it("serializeValue writes seconds in time mode only with withSeconds", () => {
    const d = new Date(2026, 9, 16, 14, 30, 15)
    expect(serializeValue(d, "time", { withSeconds: true })).toBe("14:30:15")
    expect(serializeValue(d, "time")).toBe("14:30")
    expect(serializeValue(d, "date", { withSeconds: true })).toBe("2026-10-16")
  })

  it("withTimeOf keeps the wall time across DST", () => {
    const next = withTimeOf(new Date(2026, 9, 27), new Date(2026, 9, 16, 14, 30, 5, 123))
    expect(serializeDateTime(next)).toBe("2026-10-27T14:30:05+01:00")
    expect(next.getMilliseconds()).toBe(0)
  })

  it("withTimeOf without a time is local midnight", () => {
    const next = withTimeOf(new Date(2026, 9, 20, 9, 15), undefined)
    expect(serializeDateTime(next)).toBe("2026-10-20T00:00:00+02:00")
  })
})

describe("TZ4 date-time in a time zone", () => {
  const NY = "America/New_York"
  const instant = Date.UTC(2026, 10, 20, 15, 0, 0)

  it("parseWireValue reads an instant as the zone's wall time in date-time mode only", () => {
    expect(parts(parseWireValue("2026-11-20T15:00:00Z", "datetime", now(), NY))).toEqual([
      2026, 11, 20, 10, 0, 0,
    ])
    expect(parts(parseWireValue("2026-11-20T15:00:00Z", "datetime", now(), "Asia/Tokyo"))).toEqual([
      2026, 11, 21, 0, 0, 0,
    ])
    // A wall time and a date-only value never move; the date mode takes no zone.
    expect(parts(parseWireValue("2026-11-20T15:00:00", "datetime", now(), NY))).toEqual([
      2026, 11, 20, 15, 0, 0,
    ])
    expect(parts(parseWireValue("2026-11-20", "date", now(), NY))).toEqual([2026, 11, 20, 0, 0, 0])
  })

  it("serializeDateTime writes the zone's offset", () => {
    expect(serializeDateTime(new Date(2026, 10, 20, 10, 0), NY)).toBe("2026-11-20T10:00:00-05:00")
    expect(serializeDateTime(new Date(2026, 6, 1, 10, 0), NY)).toBe("2026-07-01T10:00:00-04:00")
    expect(serializeValue(new Date(2026, 10, 20, 10, 0), "datetime", { timeZone: "UTC" })).toBe(
      "2026-11-20T10:00:00+00:00"
    )
    // Date and time modes ignore the zone.
    expect(serializeValue(new Date(2026, 10, 20, 10, 0), "date", { timeZone: NY })).toBe(
      "2026-11-20"
    )
    expect(serializeValue(new Date(2026, 10, 20, 10, 0), "time", { timeZone: NY })).toBe("10:00")
  })

  it("in the browser's zone the output is the D17 output", () => {
    const d = new Date(2026, 9, 16, 14, 30, 5)
    expect(serializeDateTime(d, "Europe/Prague")).toBe(serializeDateTime(d))
    const wire = "2026-10-16T12:00:00Z"
    expect(parseWireValue(wire, "datetime", now(), "Europe/Prague")?.getTime()).toBe(
      parseWireValue(wire, "datetime", now())?.getTime()
    )
  })

  it("an overlap wall time is the earlier instant", () => {
    vi.stubEnv("TZ", "Asia/Tokyo")
    expect(serializeDateTime(new Date(2026, 9, 25, 2, 30), "Europe/Prague")).toBe(
      "2026-10-25T02:30:00+02:00"
    )
    expect(serializeDateTime(new Date(2026, 2, 29, 2, 30), "Europe/Prague")).toBe(
      "2026-03-29T03:00:00+02:00"
    )
  })

  it("formatWireValue shows an instant in the zone", () => {
    expect(formatWireValue("2026-11-20T15:00:00Z", "datetime", "cs-CZ", NY)).toBe(
      "20. 11. 2026 10:00"
    )
    expect(formatWireValue("2026-11-20T15:00:00Z", "datetime", "en-GB", NY)).toBe(
      "20/11/2026, 10:00"
    )
    expect(formatWireValue("2026-11-20T15:00:00Z", "datetime", "cs-CZ", "Europe/Prague")).toBe(
      "20. 11. 2026 16:00"
    )
  })

  it("nowIn and the bounds use the zone", () => {
    expect(parts(nowIn("Asia/Tokyo", instant))).toEqual([2026, 11, 21, 0, 0, 0])
    expect(nowIn(undefined, instant).getTime()).toBe(instant)
    expect(parts(parseBoundaryDate("2026-11-20T15:00:00Z", "end", NY))).toEqual([
      2026, 11, 20, 10, 0, 0,
    ])
    expect(parts(resolveMinDateBound("2026-11-20T15:00:00Z", NY))).toEqual([2026, 11, 20, 10, 0, 0])
    const max = resolveMaxDateBound({ disableFuture: true, timeZone: "Asia/Tokyo" })
    expect(max?.getHours()).toBe(23)
    expect(
      parts(resolveMaxDateBound({ max: "2026-11-20T15:00:00Z", timeZone: "Asia/Tokyo" }))
    ).toEqual([2026, 11, 21, 0, 0, 0])
  })
})
