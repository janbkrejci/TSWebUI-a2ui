import { act, screen } from "@testing-library/react"
import { afterEach, describe, expect } from "vitest"
import { getTimeZone, setTimeZone } from "../../runtime/timeZone"
import {
  columnTexts,
  filterBy,
  guardTestBodies,
  it,
  renderTable,
  table,
  useFakeClock,
} from "./test-support"

// Datetime cells holding an instant follow the client time zone; wall times
// and date-only values never move.

const initialZone = getTimeZone()

afterEach(() => {
  act(() => setTimeZone(initialZone))
})

guardTestBodies()

const instant = Date.UTC(2026, 10, 20, 15, 0, 0) // 2026-11-20T15:00:00Z

const columns = [
  { key: "name", title: "Name" },
  { key: "at", title: "At", type: "datetime" },
  { key: "day", title: "Day", type: "date" },
]
const rows = [
  { id: 1, name: "ms", at: instant, day: "2026-11-20" },
  { id: 2, name: "iso", at: "2026-11-20T15:00:00Z", day: "2026-11-20" },
  { id: 3, name: "wall", at: "2026-11-20T10:00:00", day: "2026-11-20" },
]

const hours = (texts: string[]) => texts.map((t) => /(\d{2}):\d{2}:\d{2}/.exec(t)?.[1] ?? t)

describe("Table datetime cells in the client time zone", () => {
  it("shows an epoch ms and an ISO instant in America/New_York, then Europe/Prague", async () => {
    act(() => setTimeZone("America/New_York"))
    await renderTable(table({ columns }, { rows }))
    expect(hours(columnTexts(1))).toEqual(["10", "10", "10"])
    expect(columnTexts(1)[0]).toMatch(/20/)
    act(() => setTimeZone("Europe/Prague"))
    expect(hours(columnTexts(1))).toEqual(["16", "16", "10"])
    act(() => setTimeZone("Asia/Tokyo"))
    // Tokyo is already on the 21st; the wall time and the date-only column stay.
    expect(hours(columnTexts(1))).toEqual(["00", "00", "10"])
    expect(columnTexts(1)[0]).toMatch(/21/)
    expect(new Set(columnTexts(2)).size).toBe(1)
    expect(columnTexts(2)[0]).toMatch(/20/)
  })

  it("filters a datetime column by the zone's calendar day", async () => {
    useFakeClock()
    act(() => setTimeZone("Asia/Tokyo"))
    await renderTable(table({ columns }, { rows }))
    await filterBy("At", "21.11.2026")
    expect(columnTexts(0)).toEqual(["ms", "iso"])
    expect(screen.queryByText("wall")).toBeNull()
  })
})
