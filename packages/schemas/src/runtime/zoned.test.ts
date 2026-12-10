import { describe, expect, it } from "vitest"
import {
  browserTimeZone,
  dayKeyInZone,
  isTimeZone,
  offsetMinutes,
  toIsoInZone,
  wallDate,
  wallFieldsOf,
  wallParts,
  wallToInstant,
} from "./zoned"

const instant = Date.UTC(2026, 10, 20, 15, 0, 0) // 2026-11-20T15:00:00Z

describe("isTimeZone / browserTimeZone", () => {
  it("accepts IANA zones and UTC, refuses anything else", () => {
    expect(isTimeZone("Europe/Prague")).toBe(true)
    expect(isTimeZone("America/New_York")).toBe(true)
    expect(isTimeZone("UTC")).toBe(true)
    expect(isTimeZone("Mars/Base")).toBe(false)
    expect(isTimeZone("")).toBe(false)
    expect(isTimeZone(42)).toBe(false)
    expect(isTimeZone(null)).toBe(false)
  })

  it("the browser zone is valid", () => {
    expect(isTimeZone(browserTimeZone())).toBe(true)
  })
})

describe("wallParts / offsetMinutes / toIsoInZone", () => {
  it.each([
    ["America/New_York", 10, -300, "2026-11-20T10:00:00-05:00"],
    ["Europe/Prague", 16, 60, "2026-11-20T16:00:00+01:00"],
    ["Asia/Tokyo", 0, 540, "2026-11-21T00:00:00+09:00"],
    ["UTC", 15, 0, "2026-11-20T15:00:00+00:00"],
  ])("%s", (zone, hour, offset, iso) => {
    expect(wallParts(instant, zone).hour).toBe(hour)
    expect(offsetMinutes(instant, zone)).toBe(offset)
    expect(toIsoInZone(instant, zone)).toBe(iso)
  })

  it("summer offsets", () => {
    const july = Date.UTC(2026, 6, 1, 12)
    expect(offsetMinutes(july, "Europe/Prague")).toBe(120)
    expect(offsetMinutes(july, "America/New_York")).toBe(-240)
  })

  it("dayKeyInZone is the zone's calendar day", () => {
    expect(dayKeyInZone(instant, "Asia/Tokyo")).toBe("2026-11-21")
    expect(dayKeyInZone(instant, "America/New_York")).toBe("2026-11-20")
  })
})

describe("wallToInstant", () => {
  it("inverts wallParts", () => {
    for (const zone of ["America/New_York", "Europe/Prague", "Asia/Tokyo", "UTC"]) {
      expect(wallToInstant(wallParts(instant, zone), zone)).toBe(instant)
    }
  })

  it("a Prague spring-gap wall time resolves to the gap's end", () => {
    const ms = wallToInstant(
      { year: 2026, month: 3, day: 29, hour: 2, minute: 30, second: 0 },
      "Europe/Prague"
    )
    expect(ms).toBe(Date.UTC(2026, 2, 29, 1, 0))
    expect(toIsoInZone(ms, "Europe/Prague")).toBe("2026-03-29T03:00:00+02:00")
  })

  it("a New York spring-gap wall time resolves forward", () => {
    const ms = wallToInstant(
      { year: 2026, month: 3, day: 8, hour: 2, minute: 15, second: 0 },
      "America/New_York"
    )
    expect(toIsoInZone(ms, "America/New_York")).toBe("2026-03-08T03:00:00-04:00")
  })

  it("a Prague autumn-overlap wall time resolves to the earlier instant", () => {
    const ms = wallToInstant(
      { year: 2026, month: 10, day: 25, hour: 2, minute: 30, second: 0 },
      "Europe/Prague"
    )
    expect(ms).toBe(Date.UTC(2026, 9, 25, 0, 30))
    expect(toIsoInZone(ms, "Europe/Prague")).toBe("2026-10-25T02:30:00+02:00")
  })
})

describe("wallDate", () => {
  it("has the zone's wall fields as local fields", () => {
    const d = wallDate(instant, "America/New_York")
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()]).toEqual([
      2026, 10, 20, 10, 0,
    ])
    expect(wallFieldsOf(d)).toEqual(wallParts(instant, "America/New_York"))
    expect(wallDate(instant, "Asia/Tokyo").getDate()).toBe(21)
  })

  it("is the instant itself in the browser's zone", () => {
    expect(wallDate(instant + 123, browserTimeZone()).getTime()).toBe(instant + 123)
  })
})
