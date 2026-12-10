import type { Action } from "@tswebui/protocol/types"
import type { WidgetProps } from "@tswebui/renderer/react"
import {
  buildMonth,
  buildTimeGrid,
  CALENDAR_VIEWS,
  type CalendarEvent,
  type CalendarView,
  createContext,
  DEFAULT_DURATION,
  dayLabel,
  MINUTES_PER_DAY,
  type NavigateContext,
  navigateContext,
  normalizeEvents,
  openContext,
  type PlacedEvent,
  parseTime,
  rangeTitle,
  resolveAnchor,
  type TimeGridDay,
  timeKey,
  timeLabel,
  todayKey,
  toMaxVisible,
  toView,
  viewContext,
  visibleRange,
  weekdayNames,
} from "@tswebui/schemas/components/Calendar/calendarModel"
import type { CalendarDef } from "@tswebui/schemas/components/Calendar/schema"
import type { ToneT } from "@tswebui/schemas/schema/common"
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { cn } from "../../lib/cn"
import { renderIcon } from "../../runtime/icons"
import { useLocale } from "../../runtime/locale"
import { type StringKey, useT } from "../../runtime/strings"
import { useTimeZone } from "../../runtime/timeZone"
import { Popover, PopoverAnchor, PopoverContent } from "../../ui/popover"

/** Event chip colour per tone (tokens only, catalog.md X9); no tone uses the primary colour. */
const CHIP: Readonly<Record<ToneT | "default", string>> = {
  default: "bg-primary/10 text-primary",
  neutral: "bg-muted text-foreground",
  info: "bg-info/15 text-info",
  success: "bg-success/15 text-success",
  warning: "bg-warning/15 text-warning",
  danger: "bg-destructive/15 text-destructive",
}

const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring"

/** Height of one hour in the time grid, px. */
const HOUR_PX = 48
/** Height of one all-day chip plus its gap, px. */
const ALL_DAY_ROW_PX = 22
/** The time grid opens scrolled to this hour. */
const SCROLL_HOUR = 7
const HOURS = Array.from({ length: 24 }, (_, h) => h)

const VIEW_KEYS: Readonly<Record<CalendarView, StringKey>> = {
  month: "calendar.viewMonth",
  week: "calendar.viewWeek",
  day: "calendar.viewDay",
}

const NAV_KEYS: Readonly<Record<CalendarView, readonly [StringKey, StringKey]>> = {
  month: ["calendar.prev", "calendar.next"],
  week: ["calendar.prevWeek", "calendar.nextWeek"],
  day: ["calendar.prevDay", "calendar.nextDay"],
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

const isAction = (value: unknown): value is Action =>
  isRecord(value) && (isRecord(value.event) || isRecord(value.functionCall))

/**
 * Calendar (C38): month, week and day views with events. The month view is ported from Omnibus
 * `catalog/calendar.tsx`; the week and day views (time grid) are an extension.
 *
 * The widget holds no range of its own: it shows `view` around the anchor resolved from `month`
 * and `date` (calendarModel `resolveAnchor`). Prev/next and the view switcher write bound `view`,
 * `month` and `date` first (D29) and then fire `navigateAction` with `{view, month, date, from,
 * to}`; with literal props the range moves only when the server answers. A click on an event
 * fires `openAction` with `{event}`, a click on a day fires `createAction` with `{date}` and a
 * click on an hour slot with `{date, time}`. A day's "+N" counts `dayTotals` too and, with
 * `moreAction`, fires it with `{date}` instead of opening its own list. Names follow the client locale (B46), texts come
 * from the library strings (B45).
 */
export function Calendar({ props, api }: WidgetProps<CalendarDef>): ReactNode {
  const t = useT()
  const locale = useLocale()
  const timeZone = useTimeZone()
  // TZ8: "today" is the day in the client time zone.
  const today = todayKey(new Date(), timeZone)
  const view = toView(props.view)
  const anchor = resolveAnchor(view, props.month, props.date, today)
  const events = normalizeEvents(props.events)
  const range = visibleRange(view, anchor)
  const title = useMemo(() => rangeTitle(view, anchor, locale), [view, anchor, locale])
  const weekdays = useMemo(() => weekdayNames(locale), [locale])

  const navigateAction = isAction(props.navigateAction) ? props.navigateAction : undefined
  const openAction = isAction(props.openAction) ? props.openAction : undefined
  const createAction = isAction(props.createAction) ? props.createAction : undefined
  const moreAction = isAction(props.moreAction) ? props.moreAction : undefined
  const viewBound = api.isBound("view")
  const monthBound = api.isBound("month")
  const dateBound = api.isBound("date")
  const canNavigate = navigateAction !== undefined || (view === "month" ? monthBound : dateBound)
  const canSwitch = navigateAction !== undefined || viewBound
  const rangeKey = `${view}:${range.from}`

  // Presentation only: the date whose "+N" list is open.
  const [popover, setPopover] = useState<string | null>(null)
  const moreBtnRefs = useRef(new Map<string, HTMLButtonElement>())

  // A different range closes the list.
  const [shownRange, setShownRange] = useState(rangeKey)
  if (shownRange !== rangeKey) {
    setShownRange(rangeKey)
    setPopover(null)
  }

  // The time grid opens at SCROLL_HOUR whenever its range changes.
  const scrollRef = useRef<HTMLDivElement | null>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: rangeKey is the trigger, not a value read inside.
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = SCROLL_HOUR * HOUR_PX
  }, [rangeKey])

  const apply = (ctx: NavigateContext) => {
    // Write before dispatch, so a context bound to the same paths sees the new range.
    if (viewBound) api.write("view", ctx.view)
    if (monthBound) api.write("month", ctx.month)
    if (dateBound) api.write("date", ctx.date)
    if (navigateAction !== undefined) void api.dispatch(navigateAction, { context: ctx })
  }

  const navigate = (delta: -1 | 1) => apply(navigateContext(view, anchor, delta, today))

  const switchView = (next: CalendarView) => {
    if (next !== view) apply(viewContext(next, anchor))
  }

  const create = (date: string, time?: string) => {
    if (createAction !== undefined)
      void api.dispatch(createAction, { context: createContext(date, time) })
  }

  const onSwitcherKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const buttons = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("button")]
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
    if (at === -1) return
    const last = buttons.length - 1
    const target =
      e.key === "ArrowRight"
        ? at === last
          ? 0
          : at + 1
        : e.key === "ArrowLeft"
          ? at === 0
            ? last
            : at - 1
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? last
              : -1
    if (target === -1) return
    e.preventDefault()
    buttons[target]?.focus()
  }

  const onDayClick = (e: ReactMouseEvent<HTMLDivElement>, date: string) => {
    if (createAction === undefined) return
    if ((e.target as Element).closest?.("[data-calendar-item]")) return
    create(date)
  }

  const eventButton = (ev: CalendarEvent, after?: () => void) => (
    <button
      key={String(ev.id)}
      type="button"
      data-calendar-item=""
      data-slot="calendar-event"
      className={cn(
        "block w-full truncate rounded-sm px-1.5 py-0.5 text-left text-xs font-label disabled:cursor-default",
        CHIP[ev.tone ?? "default"],
        openAction !== undefined && "hover:opacity-80",
        FOCUS_RING
      )}
      title={ev.start === undefined ? ev.title : `${chipTime(ev)} ${ev.title}`}
      disabled={openAction === undefined}
      onClick={(e) => {
        e.stopPropagation()
        if (openAction !== undefined) {
          void api.dispatch(openAction, { context: openContext(ev) })
        }
        after?.()
      }}
    >
      {ev.start !== undefined && (
        <>
          <span className="tabular-nums">{chipTime(ev)}</span>{" "}
        </>
      )}
      {ev.title}
    </button>
  )

  const chipTime = (ev: CalendarEvent): string => timeLabel(parseTime(ev.start) ?? 0, locale)

  const blockRange = (p: PlacedEvent): string => {
    const end = Math.min(
      MINUTES_PER_DAY,
      parseTime(p.event.end, true) ?? p.start + DEFAULT_DURATION
    )
    return `${timeLabel(p.start, locale)}–${timeLabel(end, locale)}`
  }

  const eventBlock = (p: PlacedEvent) => {
    const ev = p.event
    const when = blockRange(p)
    return (
      <button
        key={String(ev.id)}
        type="button"
        data-calendar-item=""
        data-slot="calendar-event"
        data-start={timeKey(p.start)}
        className={cn(
          "absolute overflow-hidden rounded-sm border border-background px-1 py-0.5 text-left text-xs leading-tight disabled:cursor-default",
          CHIP[ev.tone ?? "default"],
          openAction !== undefined && "hover:opacity-80",
          FOCUS_RING
        )}
        style={{
          top: (p.start / 60) * HOUR_PX,
          height: ((p.end - p.start) / 60) * HOUR_PX,
          left: `${(p.lane / p.lanes) * 100}%`,
          width: `${100 / p.lanes}%`,
        }}
        title={`${when} ${ev.title}`}
        disabled={openAction === undefined}
        onClick={(e) => {
          e.stopPropagation()
          if (openAction !== undefined) {
            void api.dispatch(openAction, { context: openContext(ev) })
          }
        }}
      >
        <span className="block truncate font-label">{ev.title}</span>{" "}
        <span className="block truncate tabular-nums">{when}</span>
      </button>
    )
  }

  const navButton = (delta: -1 | 1) => (
    <button
      type="button"
      data-slot={delta < 0 ? "calendar-prev" : "calendar-next"}
      aria-label={t(NAV_KEYS[view][delta < 0 ? 0 : 1])}
      disabled={!canNavigate}
      className={cn(
        "hover:bg-accent hover:text-accent-foreground flex size-control-sm items-center justify-center rounded-md disabled:pointer-events-none disabled:opacity-50",
        FOCUS_RING
      )}
      onClick={() => navigate(delta)}
    >
      {renderIcon(delta < 0 ? "chevronLeft" : "chevronRight", { size: 16 })}
    </button>
  )

  const renderMonth = () => {
    const grid = buildMonth(
      anchor.slice(0, 7),
      events,
      today,
      toMaxVisible(props.maxVisible),
      props.dayTotals
    )
    return (
      <>
        <div
          aria-hidden="true"
          data-slot="calendar-weekdays"
          className="text-muted-foreground grid grid-cols-7 gap-1 text-center text-xs font-label"
        >
          {weekdays.map((name, i) => (
            <span key={i}>{name}</span>
          ))}
        </div>
        <div
          data-slot="calendar-grid"
          data-weeks={grid.weeks.length}
          className="grid grid-cols-7 gap-1"
        >
          {grid.weeks.flat().map((day) => {
            const label = dayLabel(day.date, locale)
            return (
              <div
                key={day.date}
                role="group"
                aria-label={label}
                aria-current={day.isToday ? "date" : undefined}
                data-date={day.date}
                data-outside={day.inMonth ? undefined : "true"}
                className={cn(
                  "relative flex min-h-24 min-w-0 flex-col gap-1 rounded-md border p-1",
                  day.inMonth ? "bg-background" : "bg-muted/40 text-muted-foreground",
                  createAction !== undefined && "cursor-pointer"
                )}
                onClick={(e) => onDayClick(e, day.date)}
              >
                {createAction !== undefined ? (
                  <button
                    type="button"
                    data-slot="calendar-day-number"
                    aria-label={t("calendar.create", { d: label })}
                    className={cn(
                      "flex size-6 items-center justify-center rounded-full text-xs",
                      day.isToday ? "bg-primary text-primary-foreground" : "hover:bg-accent",
                      FOCUS_RING
                    )}
                    onClick={(e) => {
                      e.stopPropagation()
                      create(day.date)
                    }}
                  >
                    {day.day}
                  </button>
                ) : (
                  <span
                    data-slot="calendar-day-number"
                    className={cn(
                      "flex size-6 items-center justify-center rounded-full text-xs",
                      day.isToday && "bg-primary text-primary-foreground"
                    )}
                  >
                    {day.day}
                  </span>
                )}
                <div className="flex min-w-0 flex-col gap-0.5">
                  {day.visible.map((ev) => eventButton(ev))}
                  {day.more > 0 && (
                    <button
                      type="button"
                      data-calendar-item=""
                      data-slot="calendar-more"
                      aria-haspopup={moreAction === undefined ? "dialog" : undefined}
                      aria-expanded={moreAction === undefined ? popover === day.date : undefined}
                      ref={(el) => {
                        if (el) moreBtnRefs.current.set(day.date, el)
                        else moreBtnRefs.current.delete(day.date)
                      }}
                      className={cn(
                        "text-muted-foreground hover:text-foreground rounded-sm px-1.5 text-left text-xs",
                        FOCUS_RING
                      )}
                      onClick={(e) => {
                        e.stopPropagation()
                        // The server lists the day (moreAction), else the client's own list.
                        if (moreAction !== undefined)
                          void api.dispatch(moreAction, { context: { date: day.date } })
                        else setPopover((d) => (d === day.date ? null : day.date))
                      }}
                    >
                      {t("calendar.more", { n: day.more })}
                    </button>
                  )}
                </div>
                {popover === day.date && (
                  <Popover
                    open
                    onOpenChange={(open) => {
                      if (!open) setPopover(null)
                    }}
                  >
                    <PopoverAnchor
                      virtualRef={{ current: moreBtnRefs.current.get(day.date) ?? null }}
                    />
                    <PopoverContent
                      aria-label={t("calendar.allEvents", { d: label })}
                      align="start"
                      data-calendar-item=""
                      data-slot="calendar-popover"
                      className="flex w-56 flex-col gap-0.5 p-1"
                      onClick={(e) => e.stopPropagation()}
                      onEscapeKeyDown={() => moreBtnRefs.current.get(day.date)?.focus()}
                      onInteractOutside={(e) => {
                        // The button's own click closes the list.
                        const target = e.target as Node | null
                        if (moreBtnRefs.current.get(day.date)?.contains(target)) e.preventDefault()
                      }}
                    >
                      {day.events.map((ev) => eventButton(ev, () => setPopover(null)))}
                    </PopoverContent>
                  </Popover>
                )}
              </div>
            )
          })}
        </div>
      </>
    )
  }

  /**
   * Header of a time-grid day: the weekday and the day number; the number is a create button with
   * createAction (like the month view, so its visible text stays part of its name).
   */
  const dayHeader = (day: TimeGridDay, label: string) => {
    const numberClass = cn(
      "flex size-6 items-center justify-center rounded-full text-xs font-label",
      day.isToday && "bg-primary text-primary-foreground"
    )
    return (
      <div className="flex h-10 items-center justify-center gap-1 text-xs">
        <span aria-hidden="true" className="text-muted-foreground">
          {weekdays[day.weekday]}
        </span>
        {createAction !== undefined ? (
          <button
            type="button"
            data-slot="calendar-day-number"
            aria-label={t("calendar.create", { d: label })}
            className={cn(numberClass, !day.isToday && "hover:bg-accent", FOCUS_RING)}
            onClick={() => create(day.date)}
          >
            {day.day}
          </button>
        ) : (
          <span data-slot="calendar-day-number" className={numberClass}>
            {day.day}
          </span>
        )}
      </div>
    )
  }

  const renderTimeGrid = (gridView: "week" | "day") => {
    const days = buildTimeGrid(gridView, anchor, events, today)
    const allDayRows = Math.max(1, ...days.map((d) => d.allDay.length))
    const allDayHeight = 4 + allDayRows * ALL_DAY_ROW_PX
    return (
      <div
        ref={scrollRef}
        data-slot="calendar-timegrid"
        data-days={days.length}
        className="relative max-h-[32rem] overflow-y-auto rounded-md border"
      >
        <div className="flex min-w-0">
          <div aria-hidden="true" className="w-14 shrink-0">
            <div className="bg-card sticky top-0 z-20 border-b">
              <div className="h-10" />
              <div
                className="text-muted-foreground flex items-center justify-end pr-2 text-[11px]"
                style={{ height: allDayHeight }}
              >
                {t("calendar.allDay")}
              </div>
            </div>
            {HOURS.map((h) => (
              <div
                key={h}
                className="text-muted-foreground relative text-[11px]"
                style={{ height: HOUR_PX }}
              >
                {h > 0 && (
                  <span className="absolute top-0 right-2 -translate-y-1/2">
                    {timeLabel(h * 60, locale)}
                  </span>
                )}
              </div>
            ))}
          </div>
          {days.map((day) => {
            const label = dayLabel(day.date, locale)
            return (
              <div
                key={day.date}
                role="group"
                aria-label={label}
                aria-current={day.isToday ? "date" : undefined}
                data-date={day.date}
                className="min-w-0 flex-1 border-l"
              >
                <div className="bg-card sticky top-0 z-10 border-b">
                  {dayHeader(day, label)}
                  <div
                    role="group"
                    aria-label={t("calendar.allDay")}
                    data-slot="calendar-allday"
                    className={cn(
                      "flex min-w-0 flex-col gap-0.5 overflow-hidden p-0.5",
                      createAction !== undefined && "cursor-pointer"
                    )}
                    style={{ height: allDayHeight }}
                    onClick={(e) => {
                      if ((e.target as Element).closest?.("[data-calendar-item]")) return
                      create(day.date)
                    }}
                  >
                    {day.allDay.map((ev) => eventButton(ev))}
                  </div>
                </div>
                <div className="relative" style={{ height: 24 * HOUR_PX }}>
                  {HOURS.map((h) => (
                    <div
                      key={h}
                      data-slot="calendar-slot"
                      data-time={timeKey(h * 60)}
                      className={cn(
                        "border-t first:border-t-0",
                        createAction !== undefined && "hover:bg-accent/40 cursor-pointer"
                      )}
                      style={{ height: HOUR_PX }}
                      onClick={() => create(day.date, timeKey(h * 60))}
                    />
                  ))}
                  {day.timed.map((p) => eventBlock(p))}
                </div>
              </div>
            )
          })}
        </div>
      </div>
    )
  }

  return (
    <div
      role="group"
      aria-label={title}
      data-slot="calendar"
      data-view={view}
      className="bg-surface text-surface-foreground flex w-full flex-col gap-2 rounded-lg p-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        {navButton(-1)}
        <div
          data-slot="calendar-title"
          aria-live="polite"
          className="flex-1 text-center text-base font-heading"
        >
          {title}
        </div>
        {navButton(1)}
        {canSwitch && (
          <div
            role="group"
            aria-label={t("calendar.view")}
            data-slot="calendar-views"
            className="bg-muted inline-flex rounded-md p-0.5"
            onKeyDown={onSwitcherKeyDown}
          >
            {CALENDAR_VIEWS.map((v) => (
              <button
                key={v}
                type="button"
                data-view={v}
                aria-pressed={v === view}
                className={cn(
                  "rounded-sm px-2.5 py-1 text-xs font-label",
                  v === view
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                  FOCUS_RING
                )}
                onClick={() => switchView(v)}
              >
                {t(VIEW_KEYS[v])}
              </button>
            ))}
          </div>
        )}
      </div>
      {view === "month" ? renderMonth() : renderTimeGrid(view)}
    </div>
  )
}
