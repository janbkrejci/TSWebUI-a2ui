/// <reference types="node" />
import { readFileSync } from "node:fs"
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react"
import { expectNoRenderErrors } from "@tswebui/renderer/react/testing"
import { schema } from "@tswebui/schemas/components/Calendar/schema"
import { compileComponentSchema } from "@tswebui/schemas/schema/testing"
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest"
import { axe } from "vitest-axe"
import { getTimeZone, setTimeZone } from "../../runtime/timeZone"
import { examplePath } from "../../testing/examplePath"
import { renderComponent } from "../../testing/renderComponent"
import CalendarDefinition from "./index"

// architecture.md §10.2 mapping: (1) examples and schema below; (2) bound read of `month` and
// `events`; (3) 2W: prev/next write a bound `month` before the dispatch (D29), a literal month
// is not written; (4) exact payloads of navigateAction ({month}), openAction ({event}) and
// createAction ({date}); (5) checks do not apply (Calendar is not Checkable), the schema rejects
// `checks`; (6) keyboard and ARIA: the calendar group, day groups with full-date labels,
// aria-current="date", the "+N" dialog (aria-haspopup / aria-expanded, first item focused,
// Escape refocuses the button, outside press); (7) vitest-axe for the open dialog and the
// week and day views; (8) cs and en month, weekday, button and "+N" texts.

type Message = {
  updateComponents?: { components: { component: string; [prop: string]: unknown }[] }
  [key: string]: unknown
}

// JSON files are outside the tsconfig file list, so the examples are read with fs.
const loadExample = (name: string): Message[] =>
  JSON.parse(readFileSync(examplePath("Calendar", name), "utf8")) as Message[]

const minimal = loadExample("minimal")
const full = loadExample("full")

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
const SURFACE = "calendar-test"

const dataModel = (path: string, value: unknown) => ({
  version: "1.0",
  updateDataModel: { surfaceId: SURFACE, path, value },
})

const NAV = { event: { name: "nav" } }
const OPEN = { event: { name: "open" } }
const CREATE = { event: { name: "create" } }

const BUSY = [
  { id: "a", date: "2026-02-11", title: "Alpha", tone: "info" },
  { id: "b", date: "2026-02-11", title: "Beta" },
  { id: 3, date: "2026-02-11", title: "Gamma", tone: "danger" },
  { id: "d", date: "2026-02-11", title: "Delta", tone: "success" },
  { id: "e", date: "2026-02-20", title: "Echo", tone: "warning" },
]

/** A Calendar root with `props`; `data` is written to "/" after the components. */
function calendar(props: Record<string, unknown>, data?: unknown): unknown[] {
  const messages: unknown[] = [
    { version: "1.0", createSurface: { surfaceId: SURFACE, catalogId: CATALOG_ID } },
    {
      version: "1.0",
      updateComponents: {
        surfaceId: SURFACE,
        components: [{ id: "root", component: "Calendar", ...props }],
      },
    },
  ]
  if (data !== undefined) messages.push(dataModel("/", data))
  return messages
}

/** A bound calendar: month and events at /cal, all three actions. */
const bound = (extra: Record<string, unknown> = {}, month = "2026-02") =>
  calendar(
    {
      month: { "@path": "/cal/month" },
      events: { "@path": "/cal/events" },
      navigateAction: NAV,
      openAction: OPEN,
      createAction: CREATE,
      ...extra,
    },
    { cal: { month, events: BUSY } }
  )

/** navigateAction context of "previous" from February 2026 in the month view. */
const JANUARY = {
  view: "month",
  month: "2026-01",
  date: "2026-01-01",
  from: "2025-12-29",
  to: "2026-02-01",
}

const actionMessage = (name: string, context: Record<string, unknown>) => ({
  version: "1.0",
  action: {
    name,
    surfaceId: SURFACE,
    sourceComponentId: "root",
    timestamp: expect.any(String),
    context,
  },
})

const cells = (container: HTMLElement): HTMLElement[] => [
  ...container.querySelectorAll<HTMLElement>("[data-date]"),
]

const dayCell = (container: HTMLElement, date: string): HTMLElement => {
  const el = container.querySelector<HTMLElement>(`[data-date="${date}"]`)
  if (el === null) throw new Error(`no day ${date}`)
  return el
}

const titleOf = (container: HTMLElement): string =>
  container.querySelector('[data-slot="calendar-title"]')?.textContent ?? ""

const fullDate = (locale: string, y: number, m: number, d: number) =>
  new Intl.DateTimeFormat(locale, { dateStyle: "full", timeZone: "UTC" }).format(
    new Date(Date.UTC(y, m - 1, d))
  )

beforeEach(() => {
  // Only Date is faked, so waitFor and user-event keep their real timers. Today: 11 Feb 2026.
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date(2026, 1, 11, 12))
})

afterEach(() => {
  vi.useRealTimers()
})

describe("Calendar examples and schema", () => {
  it("registers the component", () => {
    expect(CalendarDefinition.name).toBe("Calendar")
  })

  it("renders the minimal example (the current month) without errors", async () => {
    const view = await renderComponent(minimal)
    expect(screen.getByRole("group", { name: "Únor 2026" })).toBeInTheDocument()
    expect(cells(view.container)).toHaveLength(35)
    expect(screen.getByRole("button", { name: "Předchozí měsíc" })).toBeDisabled()
    expect(screen.getByRole("button", { name: "Další měsíc" })).toBeDisabled()
    expectNoRenderErrors(view)
  })

  it("renders the full example with maxVisible and the +N button", async () => {
    const view = await renderComponent(full)
    expect(titleOf(view.container)).toBe("Únor 2026")
    const busy = dayCell(view.container, "2026-02-11")
    expect(within(busy).getByText("Release")).toBeInTheDocument()
    expect(within(busy).getByText("Retrospective")).toBeInTheDocument()
    expect(within(busy).queryByText("Deadline")).toBeNull()
    expect(within(busy).getByRole("button", { name: "+2 další" })).toBeInTheDocument()
    expect(within(dayCell(view.container, "2026-02-20")).getByText("Team lunch")).toBeVisible()
    // dayTotals: 9 on the 20th, one drawn.
    expect(
      within(dayCell(view.container, "2026-02-20")).getByRole("button", { name: "+8 dalších" })
    ).toBeInTheDocument()
    expectNoRenderErrors(view)
  })

  it("validates the props against catalog.md C38", () => {
    const validate = compileComponentSchema(schema)
    const ok = { id: "c", component: "Calendar", month: "2026-02", events: BUSY, maxVisible: 2 }
    expect(validate(ok), JSON.stringify(validate.errors)).toBe(true)
    expect(validate({ ...ok, maxVisible: 0 })).toBe(false)
    expect(validate({ ...ok, maxVisible: "2" })).toBe(false)
    expect(validate({ ...ok, events: [{ id: "x", date: "2026-2-1", title: "Bad" }] })).toBe(false)
    expect(validate({ ...ok, events: [{ id: "x", date: "2026-02-01", tone: "accent" }] })).toBe(
      false
    )
    expect(validate({ ...ok, events: [{ id: "x", date: "2026-02-01", title: "T", x: 1 }] })).toBe(
      true
    )
    expect(validate({ ...ok, view: "week", date: "2026-02-11" })).toBe(true)
    expect(validate({ ...ok, view: { "@path": "/cal/view" }, date: { "@path": "/d" } })).toBe(true)
    expect(validate({ ...ok, view: "year" })).toBe(false)
    const timed = (start: string, end?: string) => ({
      ...ok,
      events: [{ id: "x", date: "2026-02-01", title: "T", start, ...(end ? { end } : {}) }],
    })
    expect(validate(timed("09:00", "24:00"))).toBe(true)
    expect(validate(timed("24:00"))).toBe(false)
    expect(validate(timed("9:00"))).toBe(false)
    expect(validate(timed("09:00", "25:00"))).toBe(false)
    expect(validate({ ...ok, "@checks": [] })).toBe(false)
    expect(validate({ ...ok, dayTotals: { "2026-02-11": 12 }, moreAction: NAV })).toBe(true)
    expect(validate({ ...ok, dayTotals: { "@path": "/cal/totals" } })).toBe(true)
    expect(validate({ ...ok, dayTotals: { "2026-02-11": -1 } })).toBe(false)
    expect(validate({ ...ok, dayTotals: { "2026-02-11": "12" } })).toBe(false)
  })
})

describe("Calendar grid", () => {
  it("lays out February 2026 from 26 January to 1 March", async () => {
    const view = await renderComponent(calendar({ month: "2026-02" }))
    const grid = view.container.querySelector('[data-slot="calendar-grid"]')
    expect(grid?.getAttribute("data-weeks")).toBe("5")
    const all = cells(view.container)
    expect(all).toHaveLength(35)
    expect(all[0]?.dataset.date).toBe("2026-01-26")
    expect(all[0]?.dataset.outside).toBe("true")
    expect(all[6]?.dataset.date).toBe("2026-02-01")
    expect(all[6]?.dataset.outside).toBeUndefined()
    expect(all[34]?.dataset.date).toBe("2026-03-01")
    expect(all[34]?.dataset.outside).toBe("true")
    expect(all.filter((c) => c.dataset.outside === undefined)).toHaveLength(28)
    expect(all.filter((c) => c.dataset.outside === "true")).toHaveLength(7)
  })

  it("moves from December to January (bound month)", async () => {
    const view = await renderComponent(bound({}, "2026-12"))
    expect(cells(view.container)[0]?.dataset.date).toBe("2026-11-30")
    await view.user.click(screen.getByRole("button", { name: "Další měsíc" }))
    expect(view.data("/cal/month")).toBe("2027-01")
    await waitFor(() => expect(titleOf(view.container)).toBe("Leden 2027"))
    expect(cells(view.container)[0]?.dataset.date).toBe("2026-12-28")
    await waitFor(() => expect(view.dispatched).toHaveLength(1))
    expect(view.dispatched).toEqual([
      actionMessage("nav", {
        view: "month",
        month: "2027-01",
        date: "2027-01-01",
        from: "2026-12-28",
        to: "2027-01-31",
      }),
    ])
  })

  it("marks outside days and exactly one today", async () => {
    const view = await renderComponent(calendar({ month: "2026-02" }))
    const today = view.container.querySelectorAll('[aria-current="date"]')
    expect(today).toHaveLength(1)
    expect((today[0] as HTMLElement).dataset.date).toBe("2026-02-11")
    const number = within(today[0] as HTMLElement).getByText("11")
    expect(number.className).toContain("bg-primary")
    expect(dayCell(view.container, "2026-01-26").className).toContain("text-muted-foreground")
    expect(dayCell(view.container, "2026-02-12").className).not.toContain("text-muted-foreground")
  })

  it("marks today in the client time zone (TZ8)", async () => {
    // 2026-02-11 20:00 UTC is already 12 Feb in Tokyo and still 11 Feb in New York.
    vi.setSystemTime(new Date(Date.UTC(2026, 1, 11, 20)))
    const zoneBefore = getTimeZone()
    onTestFinished(() => setTimeZone(zoneBefore))
    setTimeZone("Asia/Tokyo")
    const view = await renderComponent(calendar({ month: "2026-02" }))
    const marked = () =>
      [...view.container.querySelectorAll<HTMLElement>('[aria-current="date"]')].map(
        (el) => el.dataset.date
      )
    expect(marked()).toEqual(["2026-02-12"])
    await act(async () => setTimeZone("America/New_York"))
    expect(marked()).toEqual(["2026-02-11"])
  })

  it("shows no today marker in another month", async () => {
    const view = await renderComponent(calendar({ month: "1999-01" }))
    expect(view.container.querySelector("[aria-current]")).toBeNull()
  })

  it("falls back to the current month for an invalid month", async () => {
    const view = await renderComponent(calendar({ month: "2026-13" }))
    expect(titleOf(view.container)).toBe("Únor 2026")
    expect(view.container.querySelectorAll('[aria-current="date"]')).toHaveLength(1)
    expectNoRenderErrors(view)
  })
})

describe("Calendar bindings", () => {
  it("reads month and events from the data model", async () => {
    const view = await renderComponent(bound())
    expect(titleOf(view.container)).toBe("Únor 2026")
    await view.push([dataModel("/cal/month", "2026-03")])
    expect(titleOf(view.container)).toBe("Březen 2026")
    expect(screen.queryByText("Alpha")).toBeNull()
    await view.push([
      dataModel("/cal/events", [{ id: "n", date: "2026-03-05", title: "New one", tone: "info" }]),
    ])
    const chip = within(dayCell(view.container, "2026-03-05")).getByRole("button", {
      name: "New one",
    })
    expect(chip).toHaveAttribute("title", "New one")
    expect(chip.className).toContain("bg-info/15")
  })

  it("prev writes a bound month before the dispatch (D29)", async () => {
    const view = await renderComponent(
      bound({
        navigateAction: { event: { name: "nav", context: { seen: { "@path": "/cal/month" } } } },
      })
    )
    await view.user.click(screen.getByRole("button", { name: "Předchozí měsíc" }))
    expect(view.data("/cal/month")).toBe("2026-01")
    await waitFor(() => expect(view.dispatched).toHaveLength(1))
    expect(view.dispatched).toEqual([actionMessage("nav", { seen: "2026-01", ...JANUARY })])
    expect(titleOf(view.container)).toBe("Leden 2026")
  })

  it("writes a bound month without a navigateAction", async () => {
    const view = await renderComponent(bound({ navigateAction: undefined }))
    await view.user.click(screen.getByRole("button", { name: "Další měsíc" }))
    expect(view.data("/cal/month")).toBe("2026-03")
    expect(titleOf(view.container)).toBe("Březen 2026")
    expect(view.dispatched).toEqual([])
  })

  it("does not move a literal month; the server decides", async () => {
    const view = await renderComponent(calendar({ month: "2026-02", navigateAction: NAV }))
    await view.user.click(screen.getByRole("button", { name: "Předchozí měsíc" }))
    await waitFor(() => expect(view.dispatched).toHaveLength(1))
    expect(view.dispatched).toEqual([actionMessage("nav", JANUARY)])
    expect(titleOf(view.container)).toBe("Únor 2026")
  })

  it("disables navigation for a literal month without an action", async () => {
    await renderComponent(calendar({ month: "2026-02" }))
    expect(screen.getByRole("button", { name: "Předchozí měsíc" })).toBeDisabled()
    expect(screen.getByRole("button", { name: "Další měsíc" })).toBeDisabled()
  })
})

describe("Calendar actions", () => {
  it("open sends the event id, numbers stay numbers", async () => {
    const view = await renderComponent(bound({ maxVisible: 5 }))
    await view.user.click(screen.getByRole("button", { name: "Alpha" }))
    await view.user.click(screen.getByRole("button", { name: "Gamma" }))
    await waitFor(() => expect(view.dispatched).toHaveLength(2))
    expect(view.dispatched).toEqual([
      actionMessage("open", { event: "a" }),
      actionMessage("open", { event: 3 }),
    ])
  })

  it("create sends the date from the day number and from the empty area", async () => {
    const view = await renderComponent(bound())
    const label = fullDate("cs-CZ", 2026, 2, 11)
    await view.user.click(screen.getByRole("button", { name: `Nová událost ${label}` }))
    await view.user.click(dayCell(view.container, "2026-02-11"))
    await waitFor(() => expect(view.dispatched).toHaveLength(2))
    expect(view.dispatched).toEqual([
      actionMessage("create", { date: "2026-02-11" }),
      actionMessage("create", { date: "2026-02-11" }),
    ])
  })

  it("a chip or the +N button does not also fire create", async () => {
    const view = await renderComponent(bound({ maxVisible: 2 }))
    await view.user.click(screen.getByRole("button", { name: "Alpha" }))
    await view.user.click(screen.getByRole("button", { name: "+2 další" }))
    await waitFor(() => expect(view.dispatched).toHaveLength(1))
    expect(view.dispatched).toEqual([actionMessage("open", { event: "a" })])
  })

  it("disables chips without openAction and fires no create without createAction", async () => {
    const view = await renderComponent(
      calendar({ month: "2026-02", events: BUSY, navigateAction: NAV })
    )
    expect(screen.getByRole("button", { name: "Alpha" })).toBeDisabled()
    const cell = dayCell(view.container, "2026-02-11")
    const number = within(cell).getByText("11")
    expect(number.tagName).toBe("SPAN")
    expect(within(cell).queryByRole("button", { name: /Nová událost/ })).toBeNull()
    await view.user.click(cell)
    await view.user.click(number)
    expect(view.dispatched).toEqual([])
  })
})

describe("Calendar +N popover", () => {
  it("opens a dialog with all events, focuses the first and closes on Escape", async () => {
    const view = await renderComponent(bound({ maxVisible: 2 }))
    const more = screen.getByRole("button", { name: "+2 další" })
    expect(more).toHaveAttribute("aria-haspopup", "dialog")
    expect(more).toHaveAttribute("aria-expanded", "false")
    await view.user.click(more)
    expect(more).toHaveAttribute("aria-expanded", "true")
    const label = fullDate("cs-CZ", 2026, 2, 11)
    const dialog = screen.getByRole("dialog", { name: `Všechny události ${label}` })
    const items = within(dialog).getAllByRole("button")
    expect(items.map((b) => b.textContent)).toEqual(["Alpha", "Beta", "Gamma", "Delta"])
    await waitFor(() => expect(items[0]).toHaveFocus())
    await view.user.keyboard("{Escape}")
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(more).toHaveFocus()
    expect(more).toHaveAttribute("aria-expanded", "false")
    expect(view.dispatched).toEqual([])
  })

  it("toggles on the button and closes on an outside press", async () => {
    const view = await renderComponent(bound({ maxVisible: 2 }))
    const more = screen.getByRole("button", { name: "+2 další" })
    await view.user.click(more)
    expect(screen.getByRole("dialog")).toBeInTheDocument()
    await view.user.click(more)
    expect(screen.queryByRole("dialog")).toBeNull()
    await view.user.click(more)
    fireEvent.pointerDown(screen.getByRole("dialog"))
    expect(screen.getByRole("dialog")).toBeInTheDocument()
    await view.user.click(document.body)
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  })

  it("a chip in the dialog fires open and closes it", async () => {
    const view = await renderComponent(bound({ maxVisible: 2 }))
    await view.user.click(screen.getByRole("button", { name: "+2 další" }))
    await view.user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delta" }))
    expect(screen.queryByRole("dialog")).toBeNull()
    await waitFor(() => expect(view.dispatched).toHaveLength(1))
    expect(view.dispatched).toEqual([actionMessage("open", { event: "d" })])
  })

  it("focuses the dialog itself when every chip is disabled", async () => {
    const view = await renderComponent(calendar({ month: "2026-02", events: BUSY, maxVisible: 1 }))
    await view.user.click(screen.getByRole("button", { name: "+3 další" }))
    await waitFor(() => expect(screen.getByRole("dialog")).toHaveFocus())
  })

  it("closes when the month changes", async () => {
    const view = await renderComponent(bound({ maxVisible: 2 }))
    await view.user.click(screen.getByRole("button", { name: "+2 další" }))
    expect(screen.getByRole("dialog")).toBeInTheDocument()
    await view.push([dataModel("/cal/month", "2026-03")])
    await view.push([dataModel("/cal/month", "2026-02")])
    expect(screen.queryByRole("dialog")).toBeNull()
  })
})

describe("Calendar server totals and moreAction", () => {
  const MORE = { event: { name: "day", context: { calendar: "c" } } }

  it("counts +N from dayTotals beyond the drawn events", async () => {
    const view = await renderComponent(
      bound({ maxVisible: 5, dayTotals: { "@path": "/cal/totals" } }, "2026-02"),
      {}
    )
    await view.push([dataModel("/cal/totals", { "2026-02-11": 12, "2026-02-20": 1 })])
    // 4 events sent and drawn, total 12: +8; the 20th draws its one event, no +N.
    expect(
      within(dayCell(view.container, "2026-02-11")).getByRole("button", { name: "+8 dalších" })
    ).toBeInTheDocument()
    expect(
      dayCell(view.container, "2026-02-20").querySelector('[data-slot="calendar-more"]')
    ).toBeNull()
  })

  it("+N fires moreAction with the date instead of the client's list", async () => {
    const view = await renderComponent(bound({ maxVisible: 2, moreAction: MORE }))
    const more = screen.getByRole("button", { name: "+2 další" })
    expect(more).not.toHaveAttribute("aria-haspopup")
    expect(more).not.toHaveAttribute("aria-expanded")
    await view.user.click(more)
    await waitFor(() => expect(view.dispatched).toHaveLength(1))
    expect(view.dispatched).toEqual([actionMessage("day", { calendar: "c", date: "2026-02-11" })])
    expect(screen.queryByRole("dialog")).toBeNull()
  })
})

describe("Calendar accessibility", () => {
  it("has no axe violations with the dialog open", async () => {
    const view = await renderComponent(bound({ maxVisible: 2 }))
    await view.user.click(screen.getByRole("button", { name: "+2 další" }))
    expect(screen.getByRole("dialog")).toBeInTheDocument()
    expect(await axe(view.container)).toHaveNoViolations()
  })

  it("labels each day with the full date", async () => {
    await renderComponent(calendar({ month: "2026-02" }), { locale: "en" })
    expect(screen.getByRole("group", { name: fullDate("en-GB", 2026, 2, 11) })).toHaveAttribute(
      "aria-current",
      "date"
    )
  })
})

describe("Calendar locale", () => {
  it("uses Czech names and texts", async () => {
    const view = await renderComponent(bound({ maxVisible: 2 }), { locale: "cs" })
    expect(titleOf(view.container)).toBe("Únor 2026")
    const weekdays = view.container.querySelector('[data-slot="calendar-weekdays"]')
    expect(weekdays?.firstElementChild?.textContent).toBe("po")
    expect(weekdays?.children).toHaveLength(7)
    expect(screen.getByRole("button", { name: "Předchozí měsíc" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Další měsíc" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "+2 další" })).toBeInTheDocument()
    expect(dayCell(view.container, "2026-02-11").getAttribute("aria-label")).toBe(
      fullDate("cs-CZ", 2026, 2, 11)
    )
  })

  it("uses English names and texts", async () => {
    const view = await renderComponent(bound({ maxVisible: 2 }), { locale: "en" })
    expect(titleOf(view.container)).toBe("February 2026")
    expect(screen.getByRole("group", { name: "February 2026" })).toBeInTheDocument()
    const weekdays = view.container.querySelector('[data-slot="calendar-weekdays"]')
    expect([...(weekdays?.children ?? [])].map((c) => c.textContent)).toEqual([
      "Mon",
      "Tue",
      "Wed",
      "Thu",
      "Fri",
      "Sat",
      "Sun",
    ])
    expect(screen.getByRole("button", { name: "Previous month" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Next month" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "+2 more" })).toBeInTheDocument()
    const label = fullDate("en-GB", 2026, 2, 11)
    expect(dayCell(view.container, "2026-02-11").getAttribute("aria-label")).toBe(label)
    expect(screen.getByRole("button", { name: `New event on ${label}` })).toBeInTheDocument()
    await view.user.click(screen.getByRole("button", { name: "+2 more" }))
    expect(screen.getByRole("dialog", { name: `All events on ${label}` })).toBeInTheDocument()
  })
})

const TIMED = [
  { id: "all", date: "2026-02-10", title: "Holiday" },
  { id: "t1", date: "2026-02-11", title: "Standup", start: "09:00", end: "09:30", tone: "info" },
  { id: "t2", date: "2026-02-11", title: "Workshop", start: "09:00", end: "12:00" },
  { id: "t3", date: "2026-02-13", title: "Demo", start: "15:00" },
  { id: "out", date: "2026-02-16", title: "Next week", start: "10:00" },
]

/** A fully bound calendar (view, date, month, events) with all three actions. */
const viewed = (viewName: string, date = "2026-02-11", extra: Record<string, unknown> = {}) =>
  calendar(
    {
      view: { "@path": "/cal/view" },
      date: { "@path": "/cal/date" },
      month: { "@path": "/cal/month" },
      events: { "@path": "/cal/events" },
      navigateAction: NAV,
      openAction: OPEN,
      createAction: CREATE,
      ...extra,
    },
    { cal: { view: viewName, date, month: date.slice(0, 7), events: TIMED } }
  )

const block = (container: HTMLElement, date: string, name: string): HTMLElement =>
  within(dayCell(container, date)).getByRole("button", { name: new RegExp(`^${name}`) })

describe("Calendar week and day views", () => {
  it("shows the Monday–Sunday week with all-day and timed events", async () => {
    const view = await renderComponent(viewed("week"))
    expect(view.container.querySelector('[data-slot="calendar"]')).toHaveAttribute(
      "data-view",
      "week"
    )
    expect(cells(view.container).map((c) => c.dataset.date)).toEqual([
      "2026-02-09",
      "2026-02-10",
      "2026-02-11",
      "2026-02-12",
      "2026-02-13",
      "2026-02-14",
      "2026-02-15",
    ])
    expect(titleOf(view.container)).toContain("2026")
    expect(titleOf(view.container)).toContain("15")
    const holiday = within(dayCell(view.container, "2026-02-10")).getByRole("group", {
      name: "Celý den",
    })
    expect(within(holiday).getByRole("button", { name: "Holiday" })).toBeInTheDocument()
    const standup = block(view.container, "2026-02-11", "Standup")
    expect(standup.style.top).toBe("432px")
    expect(standup.style.height).toBe("24px")
    const workshop = block(view.container, "2026-02-11", "Workshop")
    expect(workshop.style.height).toBe("144px")
    // The two overlapping events share the column.
    expect([standup.style.width, workshop.style.width]).toEqual(["50%", "50%"])
    expect(block(view.container, "2026-02-13", "Demo").style.height).toBe("48px")
    expect(screen.queryByText("Next week")).toBeNull()
    expect(view.container.querySelectorAll('[aria-current="date"]')).toHaveLength(1)
    expect(dayCell(view.container, "2026-02-11")).toHaveAttribute("aria-current", "date")
    expectNoRenderErrors(view)
  })

  it("shows one day in the day view", async () => {
    const view = await renderComponent(viewed("day", "2026-02-13"))
    expect(cells(view.container).map((c) => c.dataset.date)).toEqual(["2026-02-13"])
    expect(titleOf(view.container)).toBe(`P${fullDate("cs-CZ", 2026, 2, 13).slice(1)}`)
    expect(block(view.container, "2026-02-13", "Demo")).toBeInTheDocument()
  })

  it("the switcher writes the view and anchor before the dispatch", async () => {
    const view = await renderComponent(viewed("month"))
    const group = screen.getByRole("group", { name: "Zobrazení" })
    const month = within(group).getByRole("button", { name: "Měsíc" })
    expect(month).toHaveAttribute("aria-pressed", "true")
    await view.user.click(month)
    expect(view.dispatched).toEqual([])
    await view.user.click(within(group).getByRole("button", { name: "Týden" }))
    expect(view.data("/cal/view")).toBe("week")
    expect(view.data("/cal/date")).toBe("2026-02-11")
    expect(view.data("/cal/month")).toBe("2026-02")
    await waitFor(() => expect(view.dispatched).toHaveLength(1))
    expect(view.dispatched).toEqual([
      actionMessage("nav", {
        view: "week",
        month: "2026-02",
        date: "2026-02-11",
        from: "2026-02-09",
        to: "2026-02-15",
      }),
    ])
    await waitFor(() => expect(cells(view.container)).toHaveLength(7))
    expect(within(group).getByRole("button", { name: "Týden" })).toHaveAttribute(
      "aria-pressed",
      "true"
    )
  })

  it("prev/next move by a week and by a day", async () => {
    const view = await renderComponent(viewed("week", "2026-02-27"))
    await view.user.click(screen.getByRole("button", { name: "Další týden" }))
    expect(view.data("/cal/date")).toBe("2026-03-06")
    expect(view.data("/cal/month")).toBe("2026-03")
    await waitFor(() => expect(view.dispatched).toHaveLength(1))
    expect(view.dispatched).toEqual([
      actionMessage("nav", {
        view: "week",
        month: "2026-03",
        date: "2026-03-06",
        from: "2026-03-02",
        to: "2026-03-08",
      }),
    ])
    expect(cells(view.container)[0]?.dataset.date).toBe("2026-03-02")

    await view.user.click(screen.getByRole("button", { name: "Den" }))
    await waitFor(() => expect(cells(view.container)).toHaveLength(1))
    await view.user.click(screen.getByRole("button", { name: "Předchozí den" }))
    expect(view.data("/cal/date")).toBe("2026-03-05")
    await waitFor(() => expect(view.dispatched).toHaveLength(3))
    expect(view.dispatched[2]).toEqual(
      actionMessage("nav", {
        view: "day",
        month: "2026-03",
        date: "2026-03-05",
        from: "2026-03-05",
        to: "2026-03-05",
      })
    )
  })

  it("slots, the all-day row and the day header fire create; blocks fire open", async () => {
    const view = await renderComponent(viewed("week"))
    const day = dayCell(view.container, "2026-02-12")
    const slot = day.querySelector<HTMLElement>('[data-slot="calendar-slot"][data-time="10:00"]')
    if (slot === null) throw new Error("no slot")
    await view.user.click(slot)
    await view.user.click(within(day).getByRole("group", { name: "Celý den" }))
    const label = fullDate("cs-CZ", 2026, 2, 12)
    await view.user.click(within(day).getByRole("button", { name: `Nová událost ${label}` }))
    await view.user.click(block(view.container, "2026-02-11", "Workshop"))
    await view.user.click(screen.getByRole("button", { name: "Holiday" }))
    await waitFor(() => expect(view.dispatched).toHaveLength(5))
    expect(view.dispatched).toEqual([
      actionMessage("create", { date: "2026-02-12", time: "10:00" }),
      actionMessage("create", { date: "2026-02-12" }),
      actionMessage("create", { date: "2026-02-12" }),
      actionMessage("open", { event: "t2" }),
      actionMessage("open", { event: "all" }),
    ])
  })

  it("disables week navigation without a bound date or an action", async () => {
    await renderComponent(calendar({ view: "week", date: "2026-02-11", events: TIMED }))
    expect(screen.getByRole("button", { name: "Předchozí týden" })).toBeDisabled()
    expect(screen.getByRole("button", { name: "Další týden" })).toBeDisabled()
    // Without a bound view and without navigateAction there is no switcher.
    expect(screen.queryByRole("group", { name: "Zobrazení" })).toBeNull()
    expect(screen.getByRole("button", { name: /^Standup/ })).toBeDisabled()
  })

  it("moves the switcher focus with the arrow keys", async () => {
    const view = await renderComponent(viewed("month"))
    const group = screen.getByRole("group", { name: "Zobrazení" })
    const [month, week, day] = within(group).getAllByRole("button")
    month?.focus()
    await view.user.keyboard("{ArrowRight}")
    expect(week).toHaveFocus()
    await view.user.keyboard("{End}")
    expect(day).toHaveFocus()
    await view.user.keyboard("{ArrowRight}")
    expect(month).toHaveFocus()
    await view.user.keyboard("{ArrowLeft}")
    expect(day).toHaveFocus()
    await view.user.keyboard("{Enter}")
    expect(view.data("/cal/view")).toBe("day")
  })

  it("shows the start time on month chips", async () => {
    const view = await renderComponent(viewed("month"))
    const chip = within(dayCell(view.container, "2026-02-13")).getByRole("button", {
      name: "15:00 Demo",
    })
    expect(chip).toHaveAttribute("title", "15:00 Demo")
  })

  it("uses English texts", async () => {
    await renderComponent(viewed("week"), { locale: "en" })
    const group = screen.getByRole("group", { name: "View" })
    expect(
      within(group)
        .getAllByRole("button")
        .map((b) => b.textContent)
    ).toEqual(["Month", "Week", "Day"])
    expect(screen.getByRole("button", { name: "Previous week" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Next week" })).toBeInTheDocument()
    expect(screen.getAllByRole("group", { name: "All day" })).toHaveLength(7)
  })

  it("has no axe violations in the week and day views", async () => {
    const week = await renderComponent(viewed("week"))
    expect(await axe(week.container)).toHaveNoViolations()
    week.unmount()
    const day = await renderComponent(viewed("day"))
    expect(await axe(day.container)).toHaveNoViolations()
  })
})
