import { WEEK_STARTS_ON } from "@tswebui/schemas/runtime/dates"
import type { ReactNode } from "react"
import type { Matcher } from "react-day-picker"
import { cs as dayPickerCs, enGB as dayPickerEnGB } from "react-day-picker/locale"
import type { Language } from "../../runtime/locale"
import { Calendar } from "../../ui/calendar"

export type DateCalendarProps = {
  readonly selected: Date | undefined
  /** The day marked as today (a wall Date of the client zone in date-time mode, TZ4). */
  readonly today?: Date | undefined
  readonly language: Language
  readonly disabled: Matcher[] | undefined
  readonly onSelect: (date: Date | undefined) => void
}

/**
 * The day grid of the DateTimeInput popover. Loaded lazily by DateTimeInput so react-day-picker
 * stays out of the entry chunk (bundle:check).
 */
export default function DateCalendar({
  selected,
  today,
  language,
  disabled,
  onSelect,
}: DateCalendarProps): ReactNode {
  return (
    <Calendar
      mode="single"
      selected={selected}
      defaultMonth={selected ?? today}
      {...(today ? { today } : {})}
      locale={language === "cs" ? dayPickerCs : dayPickerEnGB}
      weekStartsOn={WEEK_STARTS_ON}
      disabled={disabled}
      onSelect={onSelect}
      autoFocus
    />
  )
}
