import type { WidgetProps } from "@tswebui/renderer/react"
import type { DateTimeInputDef } from "@tswebui/schemas/components/DateTimeInput/schema"
import {
  type ChangeEvent,
  type FocusEvent,
  lazy,
  type MouseEvent,
  type ReactNode,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import type { Matcher } from "react-day-picker"
import { FieldShell } from "../../field/FieldShell"
import { useFieldKeys } from "../../field/keys"
import { useField } from "../../field/useField"
import { cn } from "../../lib/cn"
import { renderIcon } from "../../runtime/icons"
import { useLanguage, useLocale } from "../../runtime/locale"
import { useT } from "../../runtime/strings"
import { useTimeZone } from "../../runtime/timeZone"
import { Button } from "../../ui/button"
import { Input } from "../../ui/input"
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "../../ui/popover"
import {
  DEFAULT_DATE_PATTERNS,
  datePlaceholder,
  displayText,
  isValidPattern,
  resolveMode,
  TIME_PLACEHOLDER,
} from "./date-display"
import {
  hasWireSeconds,
  isDateWithinBounds,
  nowIn,
  parseInputText,
  parseTimeOfDay,
  parseWireValue,
  resolveMaxDateBound,
  resolveMinDateBound,
  resolveTimeBound,
  serializeTime,
  serializeValue,
  withTimeOf,
} from "./date-parse"

// react-day-picker is loaded on demand so it stays out of the entry chunk (bundle:check).
const loadDateCalendar = () => import("./DateCalendar")
const DateCalendar = lazy(loadDateCalendar)

/** Typed text that ends with a seconds part, such as `14:30:15`. */
const TYPED_SECONDS_RE = /\d[:.]\d{2}[:.]\d{2}\s*$/

/** Read-only look (TS `getFieldClasses`); no `select-none`, so the value can still be copied. */
const READ_ONLY_CLASSES = "focus-visible:ring-0 shadow-none cursor-default"

const warned = new Set<string>()

function warnOnce(key: string, message: string): void {
  if (warned.has(key)) return
  warned.add(key)
  console.warn(message)
}

function toText(value: unknown): string {
  if (typeof value === "string") return value
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  return ""
}

function stringOrUndefined(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined
}

type TextResult =
  | { kind: "empty" }
  | { kind: "valid"; wire: string }
  | { kind: "out" }
  | { kind: "invalid" }

/**
 * DateTimeInput (C30): a text input with a calendar popover. A port of TSWebUI
 * `ts-form/widgets/date-widget.tsx` and `ui/calendar.tsx`, with the TSWebUI `datetime-widget.tsx`
 * time controls and the DateTimeInput wiring of the Omnibus client.
 *
 * Modes (S17): date (default), date-time (`enableDate` and `enableTime`) and time-only
 * (`enableTime` without `enableDate`). Wire values (D17): date `YYYY-MM-DD`, date-time ISO 8601
 * with the browser's offset for that date (`YYYY-MM-DDTHH:mm:ss+02:00`), time `HH:mm`, or
 * `HH:mm:ss` when the value or the typed text has seconds; empty is `""`. TZ4: the date-time mode
 * shows, parses and writes in the client time zone (`useTimeZone`, the browser's until the server
 * sets one): `2026-11-20T15:00:00Z` shows as 10:00 in America/New_York and typing 10:00 there
 * writes `2026-11-20T10:00:00-05:00`.
 *
 * The text follows the value only while the field is not focused and the popover is closed.
 * Typing writes nothing; blur parses the typed text with the smart parser: empty writes `""`, a
 * valid value within min/max writes the wire value and reformats, anything else reverts to the last
 * valid value. Enter after a new typed value writes it and consumes the key; Enter on an unchanged
 * value runs K1 (submit, next or `enterAction`); an out-of-range or unparseable text reverts and
 * stops (unparseable text is treated like out-of-range on purpose). The calendar starts on
 * Monday and disables the days outside min/max (`disableFuture` combines with max); the footer
 * has Clear and Today (Today is disabled when today is out of range). In date mode a pick closes
 * the popover. In date-time mode a pick keeps the current time (midnight when empty) and the
 * popover stays open; it adds a 24h time field named by `form.time`, a Now button in place of
 * Today and a Close button. Time-only mode has just the text input; its min/max are times of day.
 *
 * Fixes against TSWebUI: overflow dates such as `31.2.2024` are rejected (B18); the value is
 * always a string, `""` when empty, never `null` or a `Date` (B8); the time field label comes from
 * the library strings instead of a hard-coded `Time` (B19); the calendar button has an accessible name (`form.openCalendar`); no locale-dependent
 * `new Date(text)` fallback. A readOnly field stays focusable (no `tabIndex -1`).
 */
export function DateTimeInput({ props, def, api }: WidgetProps<DateTimeInputDef>): ReactNode {
  const t = useT()
  const locale = useLocale()
  const lang = useLanguage()
  const where = `${api.surfaceId}/${api.componentId}`
  const mode = resolveMode(props.enableDate, props.enableTime)
  const clientZone = useTimeZone()
  // TZ4: only the date-time mode moves with the zone; a date or a time of day never does.
  const zone = mode === "datetime" ? clientZone : undefined

  // Fetch the lazy calendar chunk as soon as a date field mounts, so the grid is ready on open.
  useEffect(() => {
    if (mode !== "time") void loadDateCalendar()
  }, [mode])

  const f = useField<HTMLInputElement>({
    api,
    def,
    props: {
      label: toText(props.label),
      required: props.required === true,
      disabled: props.disabled === true,
      readOnly: props.readOnly === true,
      hint: typeof props.hint === "string" ? props.hint : undefined,
      error: typeof props.error === "string" ? props.error : undefined,
      hideLabel: props.hideLabel === true,
      autofocus: props.autofocus === true,
      excludeFromSubmit: props.excludeFromSubmit === true,
      visible: (props as { visible?: unknown }).visible !== false,
      changeAction: props.changeAction,
    },
  })
  const inert = f.readOnly || f.disabled

  const min = stringOrUndefined(props.min)
  const max = stringOrUndefined(props.max)
  const disableFuture = props.disableFuture === true
  const minBound = useMemo(
    () => (mode === "time" ? resolveTimeBound(min) : resolveMinDateBound(min, zone)),
    [mode, min, zone]
  )
  const maxBound = useMemo(
    () =>
      mode === "time"
        ? resolveTimeBound(max)
        : resolveMaxDateBound({ disableFuture, max, ...(zone ? { timeZone: zone } : {}) }),
    [mode, disableFuture, max, zone]
  )
  const allowed = (date: Date): boolean => isDateWithinBounds(date, minBound, maxBound)

  const customFormat = stringOrUndefined(props.displayFormat)
  const patternValid = customFormat === undefined || isValidPattern(customFormat)
  useEffect(() => {
    if (!patternValid) {
      warnOnce(
        `${where}/displayFormat`,
        `[a2ui] DateTimeInput #${where}: displayFormat "${String(customFormat)}" is not a valid date-fns pattern; the locale format is used`
      )
    }
  }, [patternValid, customFormat, where])
  const pattern =
    customFormat !== undefined && patternValid ? customFormat : DEFAULT_DATE_PATTERNS[lang]
  const show = (wire: string): string => displayText(wire, mode, pattern, locale, zone)
  const readWire = (wire: string): Date | undefined => parseWireValue(wire, mode, undefined, zone)

  // Mirror state: `current` is the last valid value (also for a literal, unbound value);
  // `draft` is the edited text, null while the text simply shows `current`.
  const external = typeof props.value === "string" ? props.value : ""
  const [current, setCurrent] = useState(external)
  const [seenExternal, setSeenExternal] = useState(external)
  const [draft, setDraftState] = useState<string | null>(null)
  const [open, setOpenState] = useState(false)
  const currentRef = useRef(current)
  const draftRef = useRef(draft)
  const focusedRef = useRef(false)
  const openRef = useRef(false)
  /** The user typed since the field gained focus. */
  const dirtyRef = useRef(false)
  if (external !== seenExternal) {
    setSeenExternal(external)
    currentRef.current = external
    setCurrent(external)
  }

  const setDraft = (next: string | null): void => {
    draftRef.current = next
    setDraftState(next)
  }

  /** Text after a write or revert: reformatted while focused, otherwise it follows the value. */
  const syncText = (): void => {
    dirtyRef.current = false
    setDraft(focusedRef.current ? show(currentRef.current) : null)
  }

  /** Writes a valid wire value; changeAction fires once per real change. */
  const writeValue = (wire: string): void => {
    if (wire !== currentRef.current) {
      currentRef.current = wire
      setCurrent(wire)
      api.write("value", wire)
      f.onEdit()
      void f.commit(wire)
    }
    syncText()
  }

  const serialize = (date: Date, withSeconds = false): string =>
    serializeValue(date, mode, { withSeconds, ...(zone ? { timeZone: zone } : {}) })

  const tryText = (): TextResult => {
    const text = (draftRef.current ?? "").trim()
    if (text === "") return { kind: "empty" }
    const date = parseInputText(text, mode, nowIn(zone))
    if (!date) return { kind: "invalid" }
    if (!allowed(date)) return { kind: "out" }
    const withSeconds =
      mode === "time" && (hasWireSeconds(currentRef.current) || TYPED_SECONDS_RE.test(text))
    return { kind: "valid", wire: serialize(date, withSeconds) }
  }

  const keys = useFieldKeys(f, api, {
    enterAction: props.enterAction,
    enterBehavior: props.enterBehavior,
    escapeAction: props.escapeAction,
    getValue: () => currentRef.current,
    consumeEnter: () => {
      if (inert || !dirtyRef.current) return false
      const result = tryText()
      if (result.kind === "valid") {
        const changed = result.wire !== currentRef.current
        writeValue(result.wire)
        return changed
      }
      if (result.kind === "empty") {
        const changed = currentRef.current !== ""
        writeValue("")
        return changed
      }
      syncText()
      return true
    },
  })

  const selectAll = !f.readOnly && props.selectAllOnFocus !== false

  const onChange = (event: ChangeEvent<HTMLInputElement>): void => {
    if (inert) return
    setDraft(event.target.value)
    dirtyRef.current = true
    f.onEdit()
  }

  const onFocus = (event: FocusEvent<HTMLInputElement>): void => {
    focusedRef.current = true
    dirtyRef.current = false
    if (draftRef.current === null) setDraft(show(currentRef.current))
    if (selectAll) {
      const el = event.currentTarget
      setTimeout(() => el.select(), 0)
    }
  }

  const onBlur = (): void => {
    focusedRef.current = false
    if (!inert && dirtyRef.current) {
      const result = tryText()
      if (result.kind === "valid") writeValue(result.wire)
      else if (result.kind === "empty") writeValue("")
      else syncText()
    }
    dirtyRef.current = false
    if (!openRef.current) setDraft(null)
    f.onBlur()
  }

  const onClick = (event: MouseEvent<HTMLInputElement>): void => {
    if (selectAll && document.activeElement !== event.currentTarget) event.currentTarget.select()
  }

  const setOpen = (next: boolean): void => {
    if (next && inert) return
    openRef.current = next
    setOpenState(next)
    if (next) {
      // The text stays as it is while the popover is open.
      if (draftRef.current === null) setDraft(show(currentRef.current))
    } else if (!focusedRef.current) {
      setDraft(null)
    }
  }

  const onPick = (date: Date | undefined): void => {
    if (mode === "datetime") {
      // A pick keeps the current time; the popover stays open (Close closes it). Clicking the
      // selected day again (deselect) keeps the value.
      if (date === undefined) return
      const next = withTimeOf(date, readWire(currentRef.current))
      if (allowed(next)) writeValue(serialize(next))
      return
    }
    if (date !== undefined && allowed(date)) writeValue(serialize(date))
    setOpen(false)
  }

  /** Date-time popover time field: keeps the day (today when empty), writes when in range. */
  const onTimeChange = (event: ChangeEvent<HTMLInputElement>): void => {
    if (inert) return
    const time = parseTimeOfDay(event.target.value)
    if (!time) return
    const next = new Date((readWire(currentRef.current) ?? nowIn(zone)).getTime())
    next.setHours(time.hours, time.minutes, 0, 0)
    if (allowed(next)) writeValue(serialize(next))
  }

  const onClear = (): void => {
    writeValue("")
    setOpen(false)
  }

  const today = nowIn(zone)
  const todayAllowed = allowed(today)
  const onToday = (): void => {
    const now = nowIn(zone)
    if (!allowed(now)) return
    writeValue(serialize(now))
    // Date-time keeps the popover open, so the time can still be adjusted.
    if (mode !== "datetime") setOpen(false)
  }

  const text = draft ?? show(current)
  const calendarDate =
    (draft !== null ? parseInputText(draft, mode, today) : undefined) ?? readWire(current)
  const currentDate = readWire(current)
  const timeValue = currentDate ? serializeTime(currentDate) : ""
  const matchers: Matcher[] = []
  if (maxBound) matchers.push({ after: maxBound })
  if (minBound) matchers.push({ before: minBound })

  const placeholder =
    typeof props.placeholder === "string" && props.placeholder !== ""
      ? props.placeholder
      : mode === "date"
        ? datePlaceholder(lang, customFormat)
        : mode === "time"
          ? TIME_PLACEHOLDER
          : undefined
  const showToday = props.showTodayButton !== false
  const showClear = props.showClearButton !== false
  const todayText =
    stringOrUndefined(props.todayButtonText) ?? (mode === "date" ? t("form.today") : t("form.now"))
  const clearText = stringOrUndefined(props.clearButtonText) ?? t("form.clear")
  const openLabel = t("form.openCalendar")
  const timeLabel = t("form.time")

  return (
    <FieldShell field={f}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverAnchor asChild>
          <div className="relative">
            <Input
              ref={f.elementRef}
              {...f.controlProps}
              type="text"
              autoComplete="off"
              value={text}
              placeholder={placeholder}
              disabled={f.disabled}
              readOnly={f.readOnly}
              onChange={onChange}
              onFocus={onFocus}
              onBlur={onBlur}
              onClick={onClick}
              onKeyDown={keys.onKeyDown}
              className={cn(
                "text-right tabular-nums",
                mode !== "time" && "pr-10",
                f.readOnly && READ_ONLY_CLASSES
              )}
            />
            {mode !== "time" ? (
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={openLabel}
                  disabled={inert}
                  className="absolute top-0 right-0 h-full w-9 rounded-l-none text-muted-foreground hover:text-foreground"
                >
                  {renderIcon("calendarToday", { size: 16 })}
                </Button>
              </PopoverTrigger>
            ) : null}
          </div>
        </PopoverAnchor>
        <PopoverContent
          className="w-auto p-0"
          align="end"
          aria-label={f.label || openLabel}
          onCloseAutoFocus={(e) => {
            // Return focus to the text input, so Enter can submit right after a pick.
            e.preventDefault()
            f.elementRef.current?.focus()
          }}
        >
          <Suspense fallback={null}>
            <DateCalendar
              selected={calendarDate}
              today={zone ? today : undefined}
              language={lang}
              disabled={matchers.length > 0 ? matchers : undefined}
              onSelect={onPick}
            />
          </Suspense>
          {showToday || showClear ? (
            <div className="flex items-center justify-between gap-2 border-t p-2">
              {showClear ? (
                <Button type="button" variant="ghost" size="sm" onClick={onClear}>
                  {clearText}
                </Button>
              ) : (
                <span />
              )}
              {showToday ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={!todayAllowed}
                  onClick={onToday}
                >
                  {todayText}
                </Button>
              ) : null}
            </div>
          ) : null}
          {mode === "datetime" ? (
            <div className="space-y-3 border-t p-3">
              <div className="flex items-center gap-2">
                <span aria-hidden="true" className="w-10 text-muted-foreground text-sm">
                  {timeLabel}
                </span>
                <Input
                  type="time"
                  step={60}
                  value={timeValue}
                  onChange={onTimeChange}
                  aria-label={timeLabel}
                  disabled={inert}
                  className="h-control-sm text-right text-sm tabular-nums"
                />
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-control-sm w-full text-xs"
                onClick={() => setOpen(false)}
              >
                {t("form.close")}
              </Button>
            </div>
          ) : null}
        </PopoverContent>
      </Popover>
    </FieldShell>
  )
}
