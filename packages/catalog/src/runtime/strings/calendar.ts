/** `calendar` strings. New keys, catalog.md §7. `more` is a plural in en too, so both languages declare `n` as a plural argument. */
import { defineStrings } from "./define"

export const calendarStrings = defineStrings(
  {
    prev: "Předchozí měsíc",
    next: "Další měsíc",
    prevWeek: "Předchozí týden",
    nextWeek: "Další týden",
    prevDay: "Předchozí den",
    nextDay: "Další den",
    view: "Zobrazení",
    viewMonth: "Měsíc",
    viewWeek: "Týden",
    viewDay: "Den",
    allDay: "Celý den",
    more: "{n, plural, one {+# další} few {+# další} many {+# dalších} other {+# dalších}}",
    create: "Nová událost {d}",
    allEvents: "Všechny události {d}",
  },
  {
    prev: "Previous month",
    next: "Next month",
    prevWeek: "Previous week",
    nextWeek: "Next week",
    prevDay: "Previous day",
    nextDay: "Next day",
    view: "View",
    viewMonth: "Month",
    viewWeek: "Week",
    viewDay: "Day",
    allDay: "All day",
    more: "{n, plural, other {+# more}}",
    create: "New event on {d}",
    allEvents: "All events on {d}",
  }
)
