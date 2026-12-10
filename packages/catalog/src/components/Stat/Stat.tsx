import type { WidgetProps } from "@tswebui/renderer/react"
import { STAT_FORMATS, type StatFormat } from "@tswebui/schemas/components/Stat/constants"
import type { StatDef } from "@tswebui/schemas/components/Stat/schema"
import {
  DEFAULT_CURRENCY,
  formatCurrency,
  formatNumber,
  formatPercent,
} from "@tswebui/schemas/runtime/format"
import type { IconNameT } from "@tswebui/schemas/schema/common"
import { type ReactNode, useMemo } from "react"
import { cn } from "../../lib/cn"
import { renderIcon } from "../../runtime/icons"
import { useLocale } from "../../runtime/locale"
import { useT } from "../../runtime/strings"

/** Text shown for an empty value (F11). */
export const STAT_EMPTY = "—"

export type DeltaDirection = "up" | "down" | "zero"

/** Icon per delta direction (X8). */
export const DELTA_ICONS: Readonly<Record<DeltaDirection, IconNameT>> = {
  up: "arrowUp",
  down: "arrowDown",
  zero: "remove",
}

/** Chip token classes per delta direction (X9). Written out literally so Tailwind can scan them. */
export const DELTA_TONE_CLASSES: Readonly<Record<DeltaDirection, string>> = {
  up: "bg-success/10 text-success",
  down: "bg-destructive/10 text-destructive",
  zero: "bg-muted text-muted-foreground",
}

const SPARK_W = 100
const SPARK_H = 28
const SPARK_PAD = 2

function isStatFormat(v: unknown): v is StatFormat {
  return typeof v === "string" && (STAT_FORMATS as readonly string[]).includes(v)
}

/** Display text of the value per format and locale. */
export function formatStatValue(
  value: unknown,
  format: unknown,
  currency: unknown,
  locale: string
): string {
  if (value === null || value === undefined || value === "") return STAT_EMPTY
  if (typeof value === "string") return value
  if (typeof value === "boolean") return String(value)
  if (typeof value !== "number") return STAT_EMPTY
  if (!Number.isFinite(value)) return STAT_EMPTY
  const fmt: StatFormat = isStatFormat(format) ? format : "number"
  switch (fmt) {
    case "number":
      return formatNumber(value, locale)
    case "currency":
      return formatCurrency(
        value,
        locale,
        typeof currency === "string" && currency !== "" ? currency : DEFAULT_CURRENCY
      )
    case "percent":
      return formatPercent(value, locale, 0)
    default:
      return String(value)
  }
}

/** Direction of a finite delta, or null when the delta is absent or non-finite. */
export function deltaDirection(delta: unknown): DeltaDirection | null {
  if (typeof delta !== "number" || !Number.isFinite(delta)) return null
  return delta > 0 ? "up" : delta < 0 ? "down" : "zero"
}

/** Finite numbers from a resolved spark value; anything not an array gives []. */
export function sparkValues(spark: unknown): number[] {
  if (!Array.isArray(spark)) return []
  return spark.filter((v): v is number => typeof v === "number" && Number.isFinite(v))
}

/** Geometry of the sparkline in a 100×28 viewBox with 2 px padding, or null for fewer than 2 values. */
export function sparkGeometry(values: readonly number[]): { line: string; area: string } | null {
  const n = values.length
  if (n < 2) return null
  let min = Number.POSITIVE_INFINITY
  let max = Number.NEGATIVE_INFINITY
  for (const v of values) {
    if (v < min) min = v
    if (v > max) max = v
  }
  const range = max - min
  const pts = values.map((v, i) => {
    const x = SPARK_PAD + (i / (n - 1)) * (SPARK_W - SPARK_PAD * 2)
    const y =
      range === 0 ? SPARK_H / 2 : SPARK_PAD + (1 - (v - min) / range) * (SPARK_H - SPARK_PAD * 2)
    return [x.toFixed(1), y.toFixed(1)] as const
  })
  const line = pts.map(([x, y]) => `${x},${y}`).join(" ")
  const base = (SPARK_H - SPARK_PAD).toFixed(1)
  const first = pts[0]?.[0] ?? ""
  const last = pts[n - 1]?.[0] ?? ""
  return { line, area: `${first},${base} ${line} ${last},${base}` }
}

/** Converts a resolved value to display text: strings as is, numbers and booleans via String. */
function toDisplayString(value: unknown): string {
  if (typeof value === "string") return value
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  return ""
}

/** Stat (C40): a KPI tile with a formatted value, a delta chip, a hint and a sparkline. */
export function Stat({ props }: WidgetProps<StatDef>): ReactNode {
  const locale = useLocale()
  const t = useT()

  const label = toDisplayString(props.label as unknown)
  const hint = toDisplayString(props.hint as unknown)
  const valueText = formatStatValue(
    props.value as unknown,
    props.format as unknown,
    props.currency as unknown,
    locale
  )
  const delta: unknown = props.delta
  const dir = deltaDirection(delta)
  const rawSpark: unknown = props.spark
  const geometry = useMemo(() => sparkGeometry(sparkValues(rawSpark)), [rawSpark])

  return (
    <div data-slot="stat" className="flex min-w-0 flex-col gap-1">
      <span data-slot="stat-label" className="truncate text-sm text-muted-foreground">
        {label}
      </span>
      <div className="flex flex-wrap items-baseline gap-2">
        <span data-slot="stat-value" className="text-2xl font-heading text-foreground tabular-nums">
          {valueText}
        </span>
        {dir !== null ? (
          <span
            data-slot="stat-delta"
            data-direction={dir}
            className={cn(
              "inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-xs font-label tabular-nums",
              DELTA_TONE_CLASSES[dir]
            )}
          >
            {renderIcon(DELTA_ICONS[dir], { size: 12 })}
            {dir !== "zero" ? (
              <span className="sr-only">
                {t(dir === "up" ? "stat.increase" : "stat.decrease")}{" "}
              </span>
            ) : null}
            {formatPercent(Math.abs(delta as number), locale, 0)}
          </span>
        ) : null}
      </div>
      {hint !== "" ? (
        <span data-slot="stat-hint" className="text-xs text-muted-foreground">
          {hint}
        </span>
      ) : null}
      {geometry !== null ? (
        <svg
          data-slot="stat-spark"
          viewBox={`0 0 ${SPARK_W} ${SPARK_H}`}
          preserveAspectRatio="none"
          aria-hidden="true"
          focusable="false"
          className="h-7 w-full text-primary"
        >
          <polygon points={geometry.area} className="fill-current opacity-15" />
          <polyline
            points={geometry.line}
            fill="none"
            stroke="currentColor"
            strokeWidth={1.5}
            vectorEffect="non-scaling-stroke"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        </svg>
      ) : null}
    </div>
  )
}
