import { describe, expect, it } from "vitest"
// Tests may import runtime/dates (React is available in the test project); the engine itself
// must not, because runtime/locale imports React and the server stays React-free.
import { formatDate, formatDateTime, parseDateValue } from "../runtime/dates"
import {
  cellTimeZone,
  formatCellDate,
  formatCellDateTime,
  isInstantCell,
  parseCellDate,
  parseCellWallDate,
} from "./dates"

describe("parseCellDate", () => {
  it("parses YYYY-MM-DD as local midnight", () => {
    const d = parseCellDate("2024-05-31")
    expect([d?.getFullYear(), d?.getMonth(), d?.getDate(), d?.getHours()]).toEqual([2024, 4, 31, 0])
  })

  it("parses local date-times as wall time", () => {
    const d = parseCellDate("2024-05-31T23:30:15.5")
    expect([d?.getDate(), d?.getHours(), d?.getMinutes(), d?.getSeconds()]).toEqual([
      31, 23, 30, 15,
    ])
    expect(d?.getMilliseconds()).toBe(500)
    expect(parseCellDate("2024-05-31 08:00")?.getHours()).toBe(8)
  })

  it("parses instants, epoch numbers and Date instances", () => {
    expect(parseCellDate("2024-05-31T10:00:00Z")?.getTime()).toBe(Date.UTC(2024, 4, 31, 10))
    expect(parseCellDate("2024-05-31T10:00:00+02:00")?.getTime()).toBe(Date.UTC(2024, 4, 31, 8))
    expect(parseCellDate(0)?.getTime()).toBe(0)
    const date = new Date(2024, 0, 1)
    expect(parseCellDate(date)).toBe(date)
  })

  it.each<[unknown]>([
    ["2024-02-31"],
    ["2024-13-01"],
    ["2024-05-31T25:00"],
    ["31.5.2024"],
    ["nonsense"],
    [""],
    [Number.NaN],
    [new Date(Number.NaN)],
    [null],
    [true],
  ])("rejects %j", (value) => {
    expect(parseCellDate(value)).toBeNull()
  })

  it("agrees with runtime parseDateValue", () => {
    for (const v of ["2024-05-31", "2024-05-31T23:30", "2024-05-31T10:00:00Z", "x", "2024-02-30"]) {
      expect(parseCellDate(v)?.getTime()).toBe(parseDateValue(v)?.getTime())
    }
  })
})

describe("formatCellDate / formatCellDateTime parity with runtime/dates", () => {
  it.each([["cs-CZ"], ["en-GB"]])("%s", (locale) => {
    const d = new Date(2026, 9, 16, 14, 30, 5)
    expect(formatCellDate(d, locale)).toBe(formatDate(d, locale))
    expect(formatCellDateTime(d, locale)).toBe(formatDateTime(d, locale, { withSeconds: true }))
    for (const timeZone of ["America/New_York", "Asia/Tokyo"]) {
      expect(formatCellDateTime(d, locale, timeZone)).toBe(
        formatDateTime(d, locale, { withSeconds: true, timeZone })
      )
    }
  })
})

describe("TZ4 instants in a time zone", () => {
  const instant = Date.UTC(2026, 10, 20, 15, 0, 0)

  it("isInstantCell / cellTimeZone", () => {
    expect(isInstantCell(instant)).toBe(true)
    expect(isInstantCell(new Date(instant))).toBe(true)
    expect(isInstantCell("2026-11-20T15:00:00Z")).toBe(true)
    expect(isInstantCell("2026-11-20T15:00:00+01:00")).toBe(true)
    expect(isInstantCell("2026-11-20T15:00:00")).toBe(false)
    expect(isInstantCell("2026-11-20")).toBe(false)
    expect(isInstantCell(null)).toBe(false)
    expect(cellTimeZone(instant, "UTC")).toBe("UTC")
    expect(cellTimeZone("2026-11-20", "UTC")).toBeUndefined()
    expect(cellTimeZone(instant, undefined)).toBeUndefined()
  })

  it("formatCellDateTime shows an instant in the zone", () => {
    expect(formatCellDateTime(new Date(instant), "cs-CZ", "America/New_York")).toBe(
      "20. 11. 2026 10:00:00"
    )
    expect(formatCellDateTime(new Date(instant), "en-GB", "Europe/Prague")).toBe(
      "20/11/2026, 16:00:00"
    )
  })

  it("parseCellWallDate gives the zone's wall time of an instant, a wall time as it is", () => {
    const d = parseCellWallDate(instant, "Asia/Tokyo")
    expect([d?.getDate(), d?.getHours()]).toEqual([21, 0])
    const wall = parseCellWallDate("2026-11-20T10:00", "Asia/Tokyo")
    expect([wall?.getDate(), wall?.getHours()]).toEqual([20, 10])
    expect(parseCellWallDate(instant)?.getTime()).toBe(instant)
    expect(parseCellWallDate("x", "UTC")).toBeNull()
  })
})
