/**
 * Calendar model (ported from the Omnibus client's Calendar tests, model-level cases): a Monday-first
 * month grid in UTC, events on their days, "+N", today from the local date, month shifting with
 * year wrap, the action contexts and the Intl names. The DOM cases live in `Calendar.test.tsx`.
 */
import { describe, expect, it } from "vitest"
import {
  addDays,
  buildMonth,
  buildTimeGrid,
  type CalendarDay,
  type CalendarEvent,
  createContext,
  dayLabel,
  isDateKey,
  layoutDay,
  MAX_VISIBLE,
  monthTitle,
  navigateContext,
  normalizeEvents,
  openContext,
  parseMonth,
  parseTime,
  rangeTitle,
  resolveAnchor,
  shiftMonth,
  startOfWeek,
  timeLabel,
  toDayTotals,
  todayKey,
  toMaxVisible,
  toView,
  viewContext,
  visibleRange,
  weekdayNames,
} from "./calendarModel"

const ev = (id: string | number, date: string, title = `Event ${id}`): CalendarEvent => ({
  id,
  date,
  title,
})

const cell = (weeks: CalendarDay[][], w: number, d: number): CalendarDay => {
  const day = weeks[w]?.[d]
  if (day === undefined) throw new Error(`no cell ${w}/${d}`)
  return day
}

const daysOf = (month: string, events: CalendarEvent[] = [], maxVisible?: number) =>
  new Map(
    buildMonth(month, events, "", maxVisible)
      .weeks.flat()
      .map((d) => [d.date, d])
  )

const dayOf = (days: Map<string, CalendarDay>, date: string): CalendarDay => {
  const day = days.get(date)
  if (day === undefined) throw new Error(`no day ${date}`)
  return day
}

describe("Calendar grid", () => {
  it("lays out a month starting on a Sunday with 31 days (2026-03), Monday first", () => {
    const g = buildMonth("2026-03", [], "2000-01-01")
    expect(g.month).toBe("2026-03")
    expect(g.year).toBe(2026)
    expect(g.monthNumber).toBe(3)
    expect(g.weeks).toHaveLength(6)
    for (const w of g.weeks) expect(w).toHaveLength(7)
    expect(cell(g.weeks, 0, 0).date).toBe("2026-02-23")
    expect(cell(g.weeks, 0, 0).inMonth).toBe(false)
    const sunday = cell(g.weeks, 0, 6)
    expect(sunday.date).toBe("2026-03-01")
    expect(sunday.inMonth).toBe(true)
    expect(sunday.day).toBe(1)
    expect(cell(g.weeks, 5, 6).date).toBe("2026-04-05")
    const inMonth = g.weeks.flat().filter((d) => d.inMonth)
    expect(inMonth).toHaveLength(31)
    expect(inMonth.map((d) => d.day)).toEqual(Array.from({ length: 31 }, (_, i) => i + 1))
  })

  it("handles other month shapes", () => {
    expect(buildMonth("2026-02", [], "").weeks).toHaveLength(5) // Sunday start, 28 days
    const feb27 = buildMonth("2027-02", [], "") // Monday start, 28 days
    expect(feb27.weeks).toHaveLength(4)
    expect(cell(feb27.weeks, 0, 0).date).toBe("2027-02-01")
    expect(buildMonth("2025-12", [], "").weeks).toHaveLength(5) // Monday start, 31 days
    expect(
      buildMonth("2028-02", [], "")
        .weeks.flat()
        .filter((d) => d.inMonth)
    ).toHaveLength(29)
  })

  it("lays out February 2026: 5 weeks from 26 January to 1 March", () => {
    const g = buildMonth("2026-02", [], "")
    const cells = g.weeks.flat()
    expect(g.weeks).toHaveLength(5)
    expect(cells).toHaveLength(35)
    expect(cells[0]).toMatchObject({ date: "2026-01-26", inMonth: false })
    expect(cells[6]).toMatchObject({ date: "2026-02-01", inMonth: true, day: 1 })
    expect(cells[34]).toMatchObject({ date: "2026-03-01", inMonth: false })
    expect(cells.filter((d) => d.inMonth)).toHaveLength(28)
  })

  it("wraps December into January", () => {
    const dec = buildMonth("2026-12", [], "")
    expect(dec.weeks).toHaveLength(5)
    expect(cell(dec.weeks, 0, 0).date).toBe("2026-11-30")
    expect(cell(dec.weeks, 4, 6).date).toBe("2027-01-03")
    expect(shiftMonth("2026-12", 1)).toBe("2027-01")
    const jan = buildMonth(shiftMonth("2026-12", 1), [], "")
    expect(jan.month).toBe("2027-01")
    expect(cell(jan.weeks, 0, 0).date).toBe("2026-12-28")
  })

  it("falls back to the current month for an invalid month", () => {
    const current = todayKey().slice(0, 7)
    expect(buildMonth("nope", [], todayKey()).month).toBe(current)
    expect(buildMonth(undefined, [], todayKey()).month).toBe(current)
    expect(buildMonth("2026-13", [], todayKey()).month).toBe(current)
    expect(buildMonth(202602, [], todayKey()).month).toBe(current)
  })

  it("parses only YYYY-MM months", () => {
    expect(parseMonth("2026-02")).toEqual({ year: 2026, month: 2 })
    expect(parseMonth("2026-00")).toBeNull()
    expect(parseMonth("2026-2")).toBeNull()
    expect(parseMonth(null)).toBeNull()
  })

  it("keeps years below 100 (no Date.UTC 19xx mapping)", () => {
    const g = buildMonth("0050-03", [], "")
    expect(g.month).toBe("0050-03")
    expect(g.weeks.flat().filter((d) => d.inMonth)).toHaveLength(31)
    expect(isDateKey("0050-03-31")).toBe(true)
  })
})

describe("Calendar dates", () => {
  it("accepts only real calendar dates", () => {
    expect(isDateKey("2026-02-28")).toBe(true)
    expect(isDateKey("2024-02-29")).toBe(true)
    expect(isDateKey("2026-02-29")).toBe(false)
    expect(isDateKey("2026-02-30")).toBe(false)
    expect(isDateKey("2026-13-01")).toBe(false)
    expect(isDateKey("2026-01-00")).toBe(false)
    expect(isDateKey("2026-1-01")).toBe(false)
    expect(isDateKey(20260101)).toBe(false)
  })
})

describe("Calendar events", () => {
  const e1 = ev("a", "2026-03-01", "First of March")
  const e2 = ev("b", "2026-03-31", "End of March")
  const e3 = ev("c", "2026-03-15", "Ides")
  const e4 = ev(4, "2026-03-15", "Ides again")
  const lead = ev("d", "2026-02-27", "Leading day")
  const may = ev("m", "2026-05-01", "May Day")
  const raw: unknown[] = [
    e1,
    e2,
    e3,
    lead,
    may,
    e4,
    { id: "bad1", date: "2026-02-30", title: "Nope" },
    { id: "bad2", date: "soon", title: "Nope" },
    { date: "2026-03-02", title: "No id" },
    { id: true, date: "2026-03-02", title: "Boolean id" },
    "junk",
    null,
  ]

  it("normalizeEvents drops invalid entries, falls back to the id, and rejects non-arrays", () => {
    const evs = normalizeEvents(raw)
    expect(evs.map((e) => e.id)).toEqual(["a", "b", "c", "d", "m", 4])
    expect(normalizeEvents([{ id: 7, date: "2026-03-02" }])[0]?.title).toBe("7")
    expect(normalizeEvents([{ id: 7, date: "2026-03-02", title: 5 }])[0]?.title).toBe("7")
    expect(normalizeEvents({ id: "a" })).toEqual([])
    expect(normalizeEvents(undefined)).toEqual([])
  })

  it("keeps the first of duplicate ids (string and number ids collide)", () => {
    const evs = normalizeEvents([
      ev("x", "2026-03-02", "First"),
      ev("x", "2026-03-03", "Second"),
      ev(1, "2026-03-04", "Number"),
      ev("1", "2026-03-05", "String"),
    ])
    expect(evs.map((e) => e.title)).toEqual(["First", "Number"])
  })

  it("keeps known tones, drops unknown ones and keeps further keys", () => {
    const evs = normalizeEvents([
      { id: "i", date: "2026-03-02", tone: "info", owner: "Jana" },
      { id: "a", date: "2026-03-02", tone: "accent" },
      { id: "n", date: "2026-03-02", tone: 3 },
      { id: "d", date: "2026-03-02", tone: "danger" },
    ])
    expect(evs[0]).toEqual({ id: "i", date: "2026-03-02", title: "i", tone: "info", owner: "Jana" })
    expect(evs[1]).toEqual({ id: "a", date: "2026-03-02", title: "a" })
    expect("tone" in (evs[2] ?? {})).toBe(false)
    expect(evs[3]?.tone).toBe("danger")
  })

  it("places each event on the day with its date, in array order", () => {
    const g = buildMonth("2026-03", normalizeEvents(raw), "")
    const days = new Map(g.weeks.flat().map((d) => [d.date, d]))
    expect(dayOf(days, "2026-03-01").events).toEqual([e1])
    expect(dayOf(days, "2026-03-31").events).toEqual([e2])
    expect(dayOf(days, "2026-03-15").events).toEqual([e3, e4])
    expect(dayOf(days, "2026-02-27").events).toEqual([lead])
    expect(dayOf(days, "2026-02-27").inMonth).toBe(false)
    const all = g.weeks.flat().flatMap((d) => d.events)
    expect(all.map((e) => e.id)).not.toContain("m")
    expect(all).toHaveLength(5)
    for (const d of g.weeks.flat()) for (const e of d.events) expect(e.date).toBe(d.date)
  })
})

describe('Calendar "+N"', () => {
  const five = [1, 2, 3, 4, 5].map((i) => ev(`f${i}`, "2026-03-10", `Busy ${i}`))
  const three = [1, 2, 3].map((i) => ev(`t${i}`, "2026-03-11", `Three ${i}`))

  it("shows three events and counts the rest", () => {
    const days = daysOf("2026-03", [...five, ...three])
    const busy = dayOf(days, "2026-03-10")
    expect(busy.events).toHaveLength(5)
    expect(busy.visible).toEqual(five.slice(0, 3))
    expect(busy.more).toBe(2)
    expect(dayOf(days, "2026-03-11").more).toBe(0)
    expect(dayOf(days, "2026-03-11").visible).toHaveLength(3)
  })

  it("honours a custom maxVisible", () => {
    const days = daysOf("2026-03", [...five, ...three], 1)
    expect(dayOf(days, "2026-03-10").visible).toEqual(five.slice(0, 1))
    expect(dayOf(days, "2026-03-10").more).toBe(4)
    expect(dayOf(days, "2026-03-11").more).toBe(2)
  })

  it("normalises maxVisible", () => {
    expect(MAX_VISIBLE).toBe(3)
    expect(toMaxVisible(undefined)).toBe(3)
    expect(toMaxVisible(0)).toBe(3)
    expect(toMaxVisible(-2)).toBe(3)
    expect(toMaxVisible(Number.NaN)).toBe(3)
    expect(toMaxVisible(Number.POSITIVE_INFINITY)).toBe(3)
    expect(toMaxVisible("2")).toBe(3)
    expect(toMaxVisible(2.7)).toBe(2)
    expect(toMaxVisible(5)).toBe(5)
  })
  it("counts every undrawn event of a server total (dayTotals)", () => {
    const grid = buildMonth("2026-03", [...five, ...three], "", 5, {
      "2026-03-10": 12,
      "2026-03-11": 2,
      "2026-03-12": 4,
      "2026-03-13": -3,
      "2026-03-14": 1.5,
    })
    const days = new Map(grid.weeks.flat().map((d) => [d.date, d]))
    expect(dayOf(days, "2026-03-10").more).toBe(7)
    // A total below the sent events never hides any.
    expect(dayOf(days, "2026-03-11").more).toBe(0)
    // A day with no events sent shows only "+N".
    expect(dayOf(days, "2026-03-12").more).toBe(4)
    expect(dayOf(days, "2026-03-13").more).toBe(0)
    expect(dayOf(days, "2026-03-14").more).toBe(0)
    expect(toDayTotals([1])).toEqual(new Map())
    expect(toDayTotals({ a: 2, b: "3" })).toEqual(new Map([["a", 2]]))
  })
})

describe("Calendar marks today", () => {
  it("flags exactly the today cell", () => {
    const today = buildMonth("2026-03", [], "2026-03-15")
      .weeks.flat()
      .filter((d) => d.isToday)
    expect(today.map((d) => d.date)).toEqual(["2026-03-15"])
    expect(
      buildMonth("1999-01", [], "2026-03-15")
        .weeks.flat()
        .some((d) => d.isToday)
    ).toBe(false)
  })

  it("uses the client's local calendar date", () => {
    expect(todayKey(new Date(2026, 8, 24, 23, 30))).toBe("2026-09-24")
    expect(todayKey(new Date(2026, 0, 1, 0, 5))).toBe("2026-01-01")
  })

  it("todayKey in a zone is the zone's day (TZ8)", () => {
    const instant = new Date(Date.UTC(2026, 10, 20, 15, 0))
    expect(todayKey(instant, "Asia/Tokyo")).toBe("2026-11-21")
    expect(todayKey(instant, "America/New_York")).toBe("2026-11-20")
    expect(todayKey(new Date(Date.UTC(2026, 10, 21, 2, 0)), "America/Los_Angeles")).toBe(
      "2026-11-20"
    )
  })
})

describe("Calendar navigate", () => {
  it("wraps the year", () => {
    expect(shiftMonth("2026-01", -1)).toBe("2025-12")
    expect(shiftMonth("2026-12", 1)).toBe("2027-01")
    expect(shiftMonth("2026-03", 12)).toBe("2027-03")
    expect(shiftMonth("2026-03", -15)).toBe("2024-12")
  })

  it("shifts the current month for an invalid input", () => {
    const now = new Date()
    const next = new Date(now.getFullYear(), now.getMonth() + 1, 1)
    expect(shiftMonth("nope", 1)).toBe(todayKey(next).slice(0, 7))
  })
})

describe("Calendar action contexts", () => {
  it("navigate in the month view adds the adjacent month and its grid range", () => {
    const today = "2026-02-11"
    expect(navigateContext("month", "2026-03-01", -1, today)).toEqual({
      view: "month",
      month: "2026-02",
      date: "2026-02-11",
      from: "2026-01-26",
      to: "2026-03-01",
    })
    expect(navigateContext("month", "2026-03-01", 1, today)).toEqual({
      view: "month",
      month: "2026-04",
      date: "2026-04-01",
      from: "2026-03-30",
      to: "2026-05-03",
    })
    expect(navigateContext("month", "2026-01-05", -1, today).month).toBe("2025-12")
  })

  it("navigate in the week and day views moves by 7 days and by 1 day", () => {
    expect(navigateContext("week", "2026-02-11", 1, "")).toEqual({
      view: "week",
      month: "2026-02",
      date: "2026-02-18",
      from: "2026-02-16",
      to: "2026-02-22",
    })
    expect(navigateContext("week", "2026-03-04", -1, "")).toEqual({
      view: "week",
      month: "2026-02",
      date: "2026-02-25",
      from: "2026-02-23",
      to: "2026-03-01",
    })
    expect(navigateContext("day", "2026-12-31", 1, "")).toEqual({
      view: "day",
      month: "2027-01",
      date: "2027-01-01",
      from: "2027-01-01",
      to: "2027-01-01",
    })
  })

  it("a view switch keeps the anchor", () => {
    expect(viewContext("day", "2026-02-11")).toEqual({
      view: "day",
      month: "2026-02",
      date: "2026-02-11",
      from: "2026-02-11",
      to: "2026-02-11",
    })
    expect(viewContext("week", "2026-03-01")).toMatchObject({
      from: "2026-02-23",
      to: "2026-03-01",
    })
  })

  it("open adds the event id, create adds the date and the slot time", () => {
    expect(openContext(ev("ev-01", "2026-03-02"))).toEqual({ event: "ev-01" })
    expect(openContext(ev(42, "2026-03-02"))).toEqual({ event: 42 })
    expect(createContext("2026-03-15")).toEqual({ date: "2026-03-15" })
    expect(createContext("2026-03-15", "09:00")).toEqual({ date: "2026-03-15", time: "09:00" })
  })
})

describe("Calendar views and ranges", () => {
  it("accepts the three views, anything else is month", () => {
    expect(toView("week")).toBe("week")
    expect(toView("day")).toBe("day")
    expect(toView("month")).toBe("month")
    expect(toView("year")).toBe("month")
    expect(toView(undefined)).toBe("month")
  })

  it("adds days across months and years and finds the Monday", () => {
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01")
    expect(addDays("2026-01-01", -1)).toBe("2025-12-31")
    expect(startOfWeek("2026-02-11")).toBe("2026-02-09")
    expect(startOfWeek("2026-02-09")).toBe("2026-02-09")
    expect(startOfWeek("2026-03-01")).toBe("2026-02-23")
  })

  it("resolves the anchor from date, month and today", () => {
    const today = "2026-02-11"
    expect(resolveAnchor("week", "2026-05", "2026-03-04", today)).toBe("2026-03-04")
    expect(resolveAnchor("week", "2026-05", "2026-02-30", today)).toBe("2026-05-01")
    expect(resolveAnchor("day", "2026-02", undefined, today)).toBe(today)
    expect(resolveAnchor("month", "2026-02", "2026-02-20", today)).toBe("2026-02-20")
    expect(resolveAnchor("month", "2026-03", "2026-02-20", today)).toBe("2026-03-01")
    expect(resolveAnchor("month", "2026-13", "2026-04-20", today)).toBe("2026-04-20")
    expect(resolveAnchor("month", undefined, undefined, today)).toBe(today)
  })

  it("covers the month grid, the Monday–Sunday week or the day", () => {
    expect(visibleRange("month", "2026-02-11")).toEqual({ from: "2026-01-26", to: "2026-03-01" })
    expect(visibleRange("week", "2026-02-15")).toEqual({ from: "2026-02-09", to: "2026-02-15" })
    expect(visibleRange("day", "2026-02-15")).toEqual({ from: "2026-02-15", to: "2026-02-15" })
  })
})

describe("Calendar times", () => {
  it("parses HH:MM and 24:00 only as an end", () => {
    expect(parseTime("09:30")).toBe(570)
    expect(parseTime("00:00")).toBe(0)
    expect(parseTime("23:59")).toBe(1439)
    expect(parseTime("24:00")).toBeNull()
    expect(parseTime("24:00", true)).toBe(1440)
    expect(parseTime("9:30")).toBeNull()
    expect(parseTime("12:60")).toBeNull()
    expect(parseTime(930)).toBeNull()
  })

  it("keeps a valid start and an end after it", () => {
    const [a, b, c, d] = normalizeEvents([
      { id: "a", date: "2026-02-11", title: "A", start: "09:00", end: "10:30" },
      { id: "b", date: "2026-02-11", title: "B", start: "25:00", end: "26:00" },
      { id: "c", date: "2026-02-11", title: "C", start: "11:00", end: "10:00" },
      { id: "d", date: "2026-02-11", title: "D", end: "10:00" },
    ])
    expect(a).toMatchObject({ start: "09:00", end: "10:30" })
    expect(b).not.toHaveProperty("start")
    expect(b).not.toHaveProperty("end")
    expect(c?.start).toBe("11:00")
    expect(c).not.toHaveProperty("end")
    expect(d).not.toHaveProperty("end")
  })

  it("lays out overlapping events in lanes", () => {
    const timed = (id: string, start: string, end?: string): CalendarEvent => ({
      ...ev(id, "2026-02-11"),
      start,
      ...(end === undefined ? {} : { end }),
    })
    const placed = layoutDay([
      timed("late", "13:00", "14:00"),
      timed("a", "09:00", "11:00"),
      timed("b", "10:00"),
      timed("c", "10:30", "10:40"),
      ev("allDay", "2026-02-11"),
    ])
    const byId = new Map(placed.map((p) => [p.event.id, p]))
    expect(placed.map((p) => p.event.id)).toEqual(["a", "b", "c", "late"])
    expect(byId.get("a")).toMatchObject({ start: 540, end: 660, lane: 0, lanes: 3 })
    expect(byId.get("b")).toMatchObject({ start: 600, end: 660, lane: 1, lanes: 3 })
    // Shorter than MIN_BLOCK: drawn 30 minutes long.
    expect(byId.get("c")).toMatchObject({ start: 630, end: 660, lane: 2, lanes: 3 })
    expect(byId.get("late")).toMatchObject({ lane: 0, lanes: 1 })
  })

  it("builds the week columns with all-day and timed events", () => {
    const events = normalizeEvents([
      { id: "x", date: "2026-02-09", title: "All day" },
      { id: "y", date: "2026-02-09", title: "Timed", start: "08:00" },
      { id: "z", date: "2026-02-16", title: "Next week", start: "08:00" },
    ])
    const week = buildTimeGrid("week", "2026-02-11", events, "2026-02-11")
    expect(week.map((d) => d.date)).toEqual([
      "2026-02-09",
      "2026-02-10",
      "2026-02-11",
      "2026-02-12",
      "2026-02-13",
      "2026-02-14",
      "2026-02-15",
    ])
    expect(week.map((d) => d.weekday)).toEqual([0, 1, 2, 3, 4, 5, 6])
    expect(week[0]?.allDay.map((e) => e.id)).toEqual(["x"])
    expect(week[0]?.timed.map((p) => p.event.id)).toEqual(["y"])
    expect(week.filter((d) => d.isToday).map((d) => d.date)).toEqual(["2026-02-11"])
    const day = buildTimeGrid("day", "2026-02-16", events, "")
    expect(day).toHaveLength(1)
    expect(day[0]?.timed[0]?.event.id).toBe("z")
  })

  it("formats titles and times in the locale", () => {
    expect(rangeTitle("month", "2026-02-11", "cs-CZ")).toBe("Únor 2026")
    const week = rangeTitle("week", "2026-02-11", "en-GB")
    expect(week).toContain("9")
    expect(week).toContain("15")
    expect(week).toContain("February 2026")
    expect(rangeTitle("day", "2026-02-11", "cs-CZ")).toBe(
      `S${dayLabel("2026-02-11", "cs-CZ").slice(1)}`
    )
    expect(timeLabel(9 * 60, "cs-CZ")).toBe("9:00")
    // The hour padding depends on the ICU data, so compare with Intl itself.
    expect(timeLabel(9 * 60 + 5, "en-GB")).toBe(
      new Intl.DateTimeFormat("en-GB", {
        hour: "numeric",
        minute: "2-digit",
        timeZone: "UTC",
      }).format(new Date(Date.UTC(2024, 0, 1, 9, 5)))
    )
  })
})

describe("Calendar locale", () => {
  it("names weekdays and months through Intl", () => {
    expect(weekdayNames("en-GB")).toEqual(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"])
    expect(weekdayNames("cs-CZ")[0]).toBe("po")
    expect(weekdayNames("cs-CZ")).toHaveLength(7)
    expect(monthTitle("2026-03", "en-GB")).toBe("March 2026")
    expect(monthTitle("2026-03", "cs-CZ")).toBe("Březen 2026")
    expect(monthTitle("2026-02", "cs-CZ")).toBe("Únor 2026")
  })

  it("labels a day with the full date", () => {
    // The exact punctuation depends on the ICU data, so compare with Intl itself.
    const full = (locale: string) =>
      new Intl.DateTimeFormat(locale, { dateStyle: "full", timeZone: "UTC" }).format(
        new Date(Date.UTC(2026, 2, 15))
      )
    expect(dayLabel("2026-03-15", "en-GB")).toBe(full("en-GB"))
    expect(dayLabel("2026-03-15", "en-GB")).toContain("15 March 2026")
    expect(dayLabel("2026-03-15", "cs-CZ")).toBe(full("cs-CZ"))
    expect(dayLabel("2026-03-15", "cs-CZ")).toContain("neděle")
    expect(dayLabel("soon", "en-GB")).toBe("soon")
  })
})
