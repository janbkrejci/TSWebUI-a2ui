import { type Static, Type } from "typebox"
import {
  ActionRef,
  componentSchema,
  DataBinding,
  DynamicString,
  StringEnum,
  Tone,
} from "../../schema/common"
import { CALENDAR_VIEWS } from "./constants"

export * from "./constants"

/** One event (catalog.md C38 `events` entry). */
export const CalendarEventDef = Type.Object(
  {
    id: Type.Union([Type.String(), Type.Number()], {
      description: "Unique event id; openAction receives it as `event`.",
    }),
    date: Type.String({
      pattern: "^\\d{4}-\\d{2}-\\d{2}$",
      description: "Day of the event, YYYY-MM-DD. Entries with an impossible date are not shown.",
    }),
    title: Type.String({
      description: "Title shown on the event chip. Default: the id.",
    }),
    tone: Type.Optional(Tone({ description: "Colour of the event chip." })),
    start: Type.Optional(
      Type.String({
        pattern: "^([01]\\d|2[0-3]):[0-5]\\d$",
        description:
          "Start time HH:MM (client-local wall time, no timezone). Without it the event is an all-day event: the week and day views show it in the all-day row. The month view shows the time before the title.",
      })
    ),
    end: Type.Optional(
      Type.String({
        pattern: "^(([01]\\d|2[0-3]):[0-5]\\d|24:00)$",
        description:
          "End time HH:MM (24:00 = midnight), after `start`; ignored without `start`. Default: one hour after `start`. Blocks shorter than 30 minutes are drawn 30 minutes tall.",
      })
    ),
  },
  {
    additionalProperties: true,
    description:
      "An event on one day, all-day or with a start (and end) time. Any further keys are kept.",
  }
)

/** Props of Calendar (catalog.md C38). */
export const CalendarProps = Type.Object(
  {
    component: Type.Literal("Calendar"),
    month: Type.Optional(
      DynamicString({
        description:
          "Shown month, YYYY-MM, in the month view. Default: the month of a valid `date`, else the current month; an invalid value counts as missing. When bound to a path, navigation and the view switcher write the month of the new range there (two-way).",
      })
    ),
    view: Type.Optional(
      Type.Union([StringEnum(CALENDAR_VIEWS), DataBinding()], {
        description:
          'Shown view: "month" (month grid), "week" (Monday–Sunday time grid) or "day" (one-day time grid). Default "month"; an unknown value shows the month view. When bound to a path, the view switcher writes the chosen view there (two-way). The switcher is shown only when `view` is bound or navigateAction is set.',
      })
    ),
    date: Type.Optional(
      DynamicString({
        description:
          "Anchor day, YYYY-MM-DD, of the week and day views: the shown week is the Monday–Sunday week containing it. Without a valid `date` the anchor is today when it lies in the shown month, else the 1st of that month. When bound to a path, navigation and the view switcher write the new anchor there (two-way); bind it for the week and day views.",
      })
    ),
    events: Type.Optional(
      Type.Union([DataBinding(), Type.Array(CalendarEventDef)], {
        description:
          "Events of the calendar, in array order within each day. A list or a binding to a data path. Invalid entries and duplicate ids (after the first) are not shown. Default [].",
      })
    ),
    navigateAction: Type.Optional(
      ActionRef({
        description:
          'Fired by the previous/next buttons (one month, week or day back or forward) and by the view switcher. The context gets `view` ("month" | "week" | "day"), `date` (the new anchor YYYY-MM-DD; in the month view today when it lies in the target month, else the 1st), `month` (YYYY-MM of the new range), `from` and `to` (first and last shown day YYYY-MM-DD, inclusive; the month view covers the whole grid including the outside days) added, so the server can load the events of that range. Bound `view`, `date` and `month` are written first. Without it the buttons are disabled unless the props they move are bound (`month` in the month view, `date` in the week and day views).',
      })
    ),
    openAction: Type.Optional(
      ActionRef({
        description:
          "Fired on an event click; the context gets `event` (the event id) added. Without it the event chips are disabled.",
      })
    ),
    createAction: Type.Optional(
      ActionRef({
        description:
          "Fired on a click on a day's empty area or its day number (month view), on a day header or the all-day row (week and day views): the context gets `date` (YYYY-MM-DD) added. A click on an hour slot of the time grid also adds `time` (HH:00, the start of the slot).",
      })
    ),
    maxVisible: Type.Optional(
      Type.Number({
        minimum: 1,
        default: 3,
        description:
          'Events shown per day in the month view before a "+N" button opens the full list of that day. Default 3.',
      })
    ),
    dayTotals: Type.Optional(
      Type.Union([DataBinding(), Type.Record(Type.String(), Type.Integer({ minimum: 0 }))], {
        description:
          'Number of events per day (YYYY-MM-DD → n) when the server sends only some of them. In the month view a day whose total exceeds the events it draws gets "+N", N = the total minus the drawn events of that day. Days without an entry count only their events. A list or a binding to a data path.',
      })
    ),
    moreAction: Type.Optional(
      ActionRef({
        description:
          "Fired by a day's \"+N\" button in the month view; the context gets `date` (YYYY-MM-DD) added. When set, it replaces the client's own list of that day, so the server can show every event of the day (for example in a Window).",
      })
    ),
  },
  {
    description:
      "Event calendar with month, week and day views (Monday first). Names and times follow the client locale. Previous/next and the view switcher fire navigateAction with the view and the shown range (and write bound `view`, `date` and `month`); a click on an event fires openAction; a click on a day or an hour slot fires createAction.",
  }
)

export type CalendarDef = Static<typeof CalendarProps>

export const schema = componentSchema(CalendarProps)
