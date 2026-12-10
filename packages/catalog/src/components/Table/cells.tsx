/**
 * Table cell formatting (catalog.md C36 "Formatting"), ported from TSWebUI `ts-table/columns.tsx`
 * (origin/main). Uses the same parsers and formatters as the table-query global search, so the
 * shown text is the text the search matches.
 */
import type { WidgetApi, WidgetProps } from "@tswebui/renderer/react"
import type { AvatarDef } from "@tswebui/schemas/components/Avatar/schema"
import type { ProgressDef } from "@tswebui/schemas/components/Progress/schema"
import {
  type ColumnAlign,
  type ColumnType,
  DEFAULT_COLUMN_WIDTH,
} from "@tswebui/schemas/components/Table/constants"
import { formatCurrency, formatNumber, formatPercent } from "@tswebui/schemas/runtime/format"
import type { ToneT } from "@tswebui/schemas/schema/common"
import {
  cellTimeZone,
  formatCellDate,
  formatCellDateTime,
  parseCellDate,
} from "@tswebui/schemas/table-query/dates"
import {
  cellQueryValue,
  isEmptyCellValue,
  parseBooleanCellValue,
  parseNumberCellValue,
} from "@tswebui/schemas/table-query/values"
import type { ReactNode } from "react"
import { Badge as UiBadge } from "../../ui/badge"
import { Avatar } from "../Avatar/Avatar"
import { BADGE_CLASSES } from "../Badge/Badge"
import { clampFraction, Progress } from "../Progress/Progress"

/** The column options cell formatting reads. */
export interface CellFormat {
  readonly type?: ColumnType | undefined
  readonly decimalPlaces?: number | undefined
  readonly currency?: string | undefined
  /** badge: cell text → tone (only valid tones). */
  readonly toneMap?: Readonly<Record<string, ToneT>> | undefined
  /** badge: tone of values not in toneMap. */
  readonly defaultTone?: ToneT | undefined
  /** datetime: false shows the time without seconds; default true. */
  readonly showSeconds?: boolean | undefined
}

/** Written out literally so Tailwind can scan them. */
export const ALIGN_TEXT: Record<ColumnAlign, string> = {
  left: "",
  center: "text-center",
  right: "text-right",
}

/** Flex alignment of a cell with a copy button (T7); literal for Tailwind. */
export const JUSTIFY: Record<ColumnAlign, string> = {
  left: "",
  center: "justify-center",
  right: "justify-end",
}

function decimalsOf(value: unknown): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 20
    ? value
    : 2
}

/**
 * Display text of a non-boolean cell for `locale`. An instant in a `datetime` column is shown in
 * `timeZone` when given (TZ4); a date-only or wall-time value never moves.
 */
export function formatCellText(
  value: unknown,
  column: CellFormat,
  locale: string,
  timeZone?: string
): string {
  switch (column.type) {
    case "number": {
      const n = parseNumberCellValue(value)
      if (n === null) return String(value ?? "")
      const decimals = decimalsOf(column.decimalPlaces)
      return typeof column.currency === "string" && column.currency !== ""
        ? formatCurrency(n, locale, column.currency, decimals)
        : formatNumber(n, locale, decimals)
    }
    case "date":
    case "datetime": {
      if (isEmptyCellValue(value)) return ""
      const date = parseCellDate(value)
      if (date === null) return String(value)
      return column.type === "date"
        ? formatCellDate(date, locale)
        : formatCellDateTime(
            date,
            locale,
            cellTimeZone(value, timeZone),
            column.showSeconds !== false
          )
    }
    case "progress":
      return isEmptyCellValue(value)
        ? ""
        : formatPercent(clampFraction(parseNumberCellValue(value)), locale, 0)
    default:
      return String(cellQueryValue(value) ?? "")
  }
}

/** Several badges in a wrapping row, each toned by `badgeTone`; nothing for an empty array. */
function renderBadgeList(values: readonly unknown[], column: CellFormat): ReactNode {
  const texts = values.filter((v) => !isEmptyCellValue(v)).map((v) => String(v))
  if (texts.length === 0) return null
  return (
    <span data-slot="table-badges" className="flex flex-wrap gap-1">
      {texts.map((text, i) => {
        const tone = badgeTone(text, column)
        return (
          <UiBadge
            key={`${i}:${text}`}
            className={BADGE_CLASSES[tone].soft}
            data-tone={tone}
            data-variant="soft"
          >
            {text}
          </UiBadge>
        )
      })}
    </span>
  )
}

/** Tone of a badge cell: its toneMap entry, else defaultTone, else neutral. */
export function badgeTone(text: string, column: CellFormat): ToneT {
  const map = column.toneMap
  const mapped = map !== undefined && Object.hasOwn(map, text) ? map[text] : undefined
  return mapped ?? column.defaultTone ?? "neutral"
}

/** An avatar cell value that is an image URL rather than a name (the Avatar src schemes). */
const AVATAR_URL_RE = /^(https?:|blob:|data:image\/|\/|\.\.?\/)/i

// Synthetic defs for the Avatar and Progress widgets rendered in cells; the widgets read only props.
const AVATAR_DEF = { id: "table-cell-avatar", component: "Avatar" }
const PROGRESS_DEF = { id: "table-cell-progress", component: "Progress" }

function renderAvatarCell(text: string, title: string, api: WidgetApi): ReactNode {
  if (AVATAR_URL_RE.test(text)) {
    // `accessibility` is not in AvatarDef but the widget reads it as the alt text of the image.
    const props = {
      component: "Avatar",
      src: text,
      size: "sm",
      accessibility: { label: title },
    } as WidgetProps<AvatarDef>["props"] & { accessibility: { label: string } }
    return <Avatar props={props} def={AVATAR_DEF} api={api} />
  }
  const props: WidgetProps<AvatarDef>["props"] = { component: "Avatar", name: text, size: "sm" }
  return (
    <span
      data-slot="table-avatar"
      className="inline-flex max-w-full items-center gap-2 align-middle"
    >
      {/* The initials repeat the visible name, so they are hidden from assistive technology. */}
      <span aria-hidden="true" className="contents">
        <Avatar props={props} def={AVATAR_DEF} api={api} />
      </span>
      <span className="min-w-0 truncate">{text}</span>
    </span>
  )
}

function renderProgressCell(
  value: unknown,
  locale: string,
  title: string,
  api: WidgetApi,
  timeZone?: string
): ReactNode {
  const fraction = clampFraction(parseNumberCellValue(value))
  // `accessibility` is not in ProgressDef but the widget reads it as the bar's accessible name.
  const props = {
    component: "Progress",
    value: fraction,
    tone: "info",
    accessibility: { label: title },
  } as WidgetProps<ProgressDef>["props"] & { accessibility: { label: string } }
  return (
    <span data-slot="table-progress" className="flex w-full min-w-0 items-center gap-2">
      <span className="min-w-0 flex-1">
        <Progress props={props} def={PROGRESS_DEF} api={api} />
      </span>
      <span
        data-slot="table-progress-value"
        className="shrink-0 text-muted-foreground tabular-nums"
      >
        {formatPercent(fraction, locale, 0)}
      </span>
    </span>
  )
}

/**
 * Classes of `ui/switch.tsx` (Root and Thumb), so the read-only cell switch looks like the Switch
 * primitive. A static element instead of the Radix Switch: it never takes input, and 1000 Radix
 * roots cost about half a second of render time (R5).
 */
const SWITCH_CLASSES =
  "pointer-events-none inline-flex h-[1.15rem] w-8 shrink-0 items-center rounded-full border border-transparent align-middle shadow-xs data-[state=checked]:bg-primary data-[state=unchecked]:bg-input dark:data-[state=unchecked]:bg-input/80"
const THUMB_CLASSES =
  "pointer-events-none block size-4 rounded-full bg-background ring-0 data-[state=checked]:translate-x-[calc(100%-2px)] data-[state=unchecked]:translate-x-0 dark:data-[state=checked]:bg-primary-foreground dark:data-[state=unchecked]:bg-foreground"

/**
 * Cell body: a read-only switch for booleans, a Badge, `<code>`, Avatar or Progress for those
 * types (G8), the formatted text otherwise. No wrapper element for the text types: the `<td>`
 * carries alignment and truncation, which keeps 1000-row tables cheap (R5). `title` (the column
 * title) is the accessible name of the switch, the progress bar and an avatar image. `api` is the
 * Table's, passed to the Avatar and Progress widgets.
 */
export function renderCellContent(
  value: unknown,
  column: CellFormat,
  locale: string,
  title: string,
  api: WidgetApi,
  timeZone?: string
): ReactNode {
  switch (column.type) {
    case "boolean":
      break
    case "badge":
    case "code":
    case "avatar":
    case "progress": {
      // An array on a badge column is one badge per element (linked records).
      if (column.type === "badge" && Array.isArray(value)) return renderBadgeList(value, column)
      if (isEmptyCellValue(value)) return null
      const text = String(value)
      if (column.type === "badge") {
        const tone = badgeTone(text, column)
        return (
          <UiBadge className={BADGE_CLASSES[tone].soft} data-tone={tone} data-variant="soft">
            {text}
          </UiBadge>
        )
      }
      if (column.type === "code") {
        return (
          <code data-slot="table-code" className="font-mono text-[0.9em]">
            {text}
          </code>
        )
      }
      if (column.type === "avatar") return renderAvatarCell(text, title, api)
      return renderProgressCell(value, locale, title, api)
    }
    default:
      return formatCellText(value, column, locale, timeZone)
  }
  const checked = parseBooleanCellValue(value)
  const state = checked ? "checked" : "unchecked"
  return (
    <span
      role="switch"
      aria-checked={checked}
      aria-readonly="true"
      aria-label={title}
      tabIndex={-1}
      data-slot="switch"
      data-state={state}
      className={SWITCH_CLASSES}
    >
      <span data-slot="switch-thumb" data-state={state} className={THUMB_CLASSES} />
    </span>
  )
}

const PX_RE = /^(\d+(?:\.\d+)?)px$/
const warned = new Set<string>()

/** Column width in px: a number ≥ 0 or `"<n>px"` (B9); anything else is the default 200. */
export function columnWidthPx(width: unknown, where: string): number {
  if (typeof width === "number" && Number.isFinite(width) && width >= 0) return width
  if (typeof width === "string") {
    const match = PX_RE.exec(width.trim())
    if (match) return Number(match[1])
  }
  if (width !== undefined && !warned.has(where)) {
    warned.add(where)
    console.warn(`[${where}] invalid width ${JSON.stringify(width)}, using ${DEFAULT_COLUMN_WIDTH}`)
  }
  return DEFAULT_COLUMN_WIDTH
}
