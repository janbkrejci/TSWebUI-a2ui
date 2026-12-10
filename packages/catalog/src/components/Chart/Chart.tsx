import type { WidgetProps } from "@tswebui/renderer/react"
import type { ChartDef } from "@tswebui/schemas/components/Chart/schema"
import { DEFAULT_CURRENCY, formatPercent } from "@tswebui/schemas/runtime/format"
import {
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { useLocale } from "../../runtime/locale"
import { type StringKey, useT } from "../../runtime/strings"
import { FloatingTip } from "../../ui/floating-tip"
import {
  buildChart,
  buildDonut,
  type CartesianKind,
  type ChartKind,
  chartHeight,
  donutKeyOrder,
  formatY,
  formatYFull,
  hoverIndexAt,
  normalizeLabels,
  normalizeSeries,
  toKind,
  toYFormat,
} from "./chartModel"

/** Default width until the container is measured (jsdom never measures). */
const DEFAULT_WIDTH = 600

const TICK = "fill-muted-foreground text-[11px]"

const KIND_KEYS: Record<ChartKind, StringKey> = {
  line: "chart.kindLine",
  area: "chart.kindArea",
  bar: "chart.kindBar",
  donut: "chart.kindDonut",
}

/** The active data index and the tooltip anchor in plot coordinates. */
interface Hover {
  readonly index: number
  readonly px: number
  readonly py: number
}

function Swatch({ color, className }: { color: string; className: string }): ReactNode {
  return <span aria-hidden="true" className={className} style={{ background: color }} />
}

/**
 * Chart (catalog.md C39): pure SVG line, area, bar and donut charts with a legend, a tooltip
 * with a guide line on mouse hover and keyboard focus, and an sr-only data table (B47).
 */
export function Chart({ props }: WidgetProps<ChartDef>): ReactNode {
  const t = useT()
  const locale = useLocale()
  const kind = toKind(props.kind)
  const isDonut = kind === "donut"
  const cartesianKind: CartesianKind = kind === "donut" ? "line" : kind
  const height = chartHeight(props.height)
  const yFormat = toYFormat(props.yFormat)
  const currency =
    typeof props.currency === "string" && props.currency ? props.currency : DEFAULT_CURRENCY
  const rawSeries: unknown = props.series
  const rawLabels: unknown = props.labels
  const donutLabel: unknown = props.donutLabel

  const series = useMemo(
    () => normalizeSeries(rawSeries, (n) => t("chart.series", { n })),
    [rawSeries, t]
  )
  const labels = useMemo(() => normalizeLabels(rawLabels), [rawLabels])

  const wrapRef = useRef<HTMLDivElement | null>(null)
  const plotRef = useRef<HTMLDivElement | null>(null)
  const tipId = useId()
  const [width, setWidth] = useState(DEFAULT_WIDTH)
  const [hover, setHover] = useState<Hover | null>(null)

  useLayoutEffect(() => {
    const el = wrapRef.current
    if (!el) return
    if (el.clientWidth > 0) setWidth(el.clientWidth)
    if (typeof ResizeObserver === "undefined") return
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width ?? 0
      if (w > 0) setWidth((prev) => (Math.abs(prev - w) < 1 ? prev : w))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // The tooltip stands beside the hovered point; a new point is a new anchor.
  const tipAnchor = useMemo(
    () => ({
      current: {
        getBoundingClientRect: () => {
          const plot = plotRef.current?.getBoundingClientRect()
          return new DOMRect(
            (plot?.left ?? 0) + (hover?.px ?? 0),
            (plot?.top ?? 0) + (hover?.py ?? 0)
          )
        },
      },
    }),
    [hover]
  )

  const model = useMemo(
    () =>
      buildChart({
        kind: cartesianKind,
        series,
        labels,
        width,
        height,
        stacked: props.stacked === true,
        showGrid: props.showGrid !== false,
        yFormat,
        currency,
        locale,
      }),
    [
      cartesianKind,
      series,
      labels,
      width,
      height,
      props.stacked,
      props.showGrid,
      yFormat,
      currency,
      locale,
    ]
  )
  const donut = useMemo(() => buildDonut({ series, width, height }), [series, width, height])

  const { ml, mt, pw, ph } = model.plot
  const empty = isDonut ? donut.empty : model.empty
  const full = (v: number) => formatYFull(v, yFormat, locale, currency)
  const pct = (v: number) => formatPercent(v, locale, 1)
  const labelAt = (i: number) => {
    const l = labels[i]
    return l !== undefined && l !== "" ? l : t("chart.item", { n: i + 1 })
  }

  const summary = t("chart.summary", { kind: t(KIND_KEYS[kind]) })
  const accessibleName = isDonut
    ? t("chart.summaryTotal", { summary, total: full(donut.total) })
    : summary

  // Indices the keyboard steps through: every x position, or the positive donut slices.
  const keyOrder = isDonut ? donutKeyOrder(donut) : Array.from({ length: model.n }, (_, i) => i)
  // An index that no longer exists after a data update closes the tooltip.
  const active = hover !== null && keyOrder.includes(hover.index) ? hover : null

  const anchorFor = (index: number): Hover => {
    if (isDonut) {
      const slice = donut.slices.find((s) => s.index === index)
      return { index, px: slice?.mid[0] ?? donut.cx, py: slice?.mid[1] ?? donut.cy }
    }
    return { index, px: model.guideXs[index] ?? ml, py: mt }
  }

  const pointer = (e: MouseEvent): { px: number; py: number } => {
    const rect = plotRef.current?.getBoundingClientRect()
    return { px: e.clientX - (rect?.left ?? 0), py: e.clientY - (rect?.top ?? 0) }
  }

  const onPlotMove = (e: MouseEvent) => {
    const { px, py } = pointer(e)
    setHover({ index: hoverIndexAt(px, cartesianKind, model), px, py })
  }

  const onSliceMove = (e: MouseEvent, index: number) => {
    setHover({ index, ...pointer(e) })
  }

  const onFocus = () => {
    const first = keyOrder[0]
    if (active === null && first !== undefined) setHover(anchorFor(first))
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (keyOrder.length === 0) return
    const pos = active === null ? -1 : keyOrder.indexOf(active.index)
    let next: number
    switch (e.key) {
      case "ArrowRight":
      case "ArrowDown":
        next = pos < 0 ? 0 : Math.min(keyOrder.length - 1, pos + 1)
        break
      case "ArrowLeft":
      case "ArrowUp":
        next = Math.max(0, pos - 1)
        break
      case "Home":
        next = 0
        break
      case "End":
        next = keyOrder.length - 1
        break
      case "Escape":
        e.preventDefault()
        setHover(null)
        return
      default:
        return
    }
    e.preventDefault()
    const index = keyOrder[next]
    if (index !== undefined) setHover(anchorFor(index))
  }

  const legendOn = props.showLegend ?? (isDonut || series.length > 1)

  let tipContent: ReactNode = null
  if (active !== null) {
    const i = active.index
    if (isDonut) {
      const slice = donut.slices.find((s) => s.index === i)
      tipContent = (
        <>
          <div data-slot="chart-tooltip-title" className="mb-1 font-label">
            {labelAt(i)}
          </div>
          {slice !== undefined && (
            <div data-slot="chart-tooltip-row" className="flex items-center gap-2">
              <Swatch color={slice.color} className="size-2.5 shrink-0 rounded-sm" />
              <span className="tabular-nums">{full(slice.value)}</span>
              <span className="ml-auto pl-2 tabular-nums text-muted-foreground">
                {pct(slice.share)}
              </span>
            </div>
          )}
        </>
      )
    } else {
      tipContent = (
        <>
          <div data-slot="chart-tooltip-title" className="mb-1 font-label">
            {labelAt(i)}
          </div>
          {series.map((s, si) => {
            const v = s.data[i]
            if (v === undefined) return null
            return (
              <div key={si} data-slot="chart-tooltip-row" className="flex items-center gap-2">
                <Swatch color={s.color} className="size-2.5 shrink-0 rounded-sm" />
                <span className="text-muted-foreground">{s.name}</span>
                <span className="ml-auto pl-2 font-label tabular-nums">{full(v)}</span>
              </div>
            )
          })}
        </>
      )
    }
  }

  const cartesianMarks = (
    <>
      <g>
        {model.grid.map((g) => (
          <line
            key={g.y}
            data-slot="chart-grid"
            className="stroke-border"
            strokeDasharray="3 3"
            x1={ml}
            x2={ml + pw}
            y1={g.y}
            y2={g.y}
          />
        ))}
        {model.ticks.map((tick) => (
          <text
            key={tick.value}
            data-slot="chart-tick"
            className={TICK}
            x={ml - 8}
            y={tick.y + 3.5}
            textAnchor="end"
          >
            {tick.label}
          </text>
        ))}
        {model.xLabels.map((lb) => (
          <text
            key={lb.i}
            data-slot="chart-xlabel"
            className={TICK}
            x={lb.x}
            y={lb.y}
            textAnchor={lb.anchor}
          >
            {lb.text}
          </text>
        ))}
      </g>
      {series.map((s, si) => (
        <g key={si} data-slot="chart-series" data-series={si} data-name={s.name}>
          {model.lines
            .filter((l) => l.series === si)
            .map((l) => (
              <g key={l.series}>
                {l.areaD !== undefined && (
                  <path
                    data-slot="chart-area"
                    d={l.areaD}
                    fill={l.color}
                    fillOpacity={0.12}
                    stroke="none"
                  />
                )}
                <path
                  data-slot="chart-line"
                  d={l.d}
                  fill="none"
                  stroke={l.color}
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </g>
            ))}
          {model.bars
            .filter((b) => b.series === si)
            .map((b) => (
              <path key={b.key} data-slot="chart-bar" data-index={b.index} d={b.d} fill={b.color} />
            ))}
        </g>
      ))}
      {active !== null && (
        <g pointerEvents="none">
          <line
            data-slot="chart-guide"
            className="stroke-muted-foreground"
            strokeDasharray="3 3"
            x1={model.guideXs[active.index] ?? ml}
            x2={model.guideXs[active.index] ?? ml}
            y1={mt}
            y2={mt + ph}
          />
          {(kind === "line" || kind === "area") &&
            series.map((s, si) => {
              const y = model.pointYs[si]?.[active.index]
              if (y === undefined) return null
              return (
                <circle
                  key={si}
                  data-slot="chart-dot"
                  className="stroke-background"
                  cx={model.guideXs[active.index] ?? ml}
                  cy={y}
                  r={3}
                  fill={s.color}
                  strokeWidth={1.5}
                />
              )
            })}
        </g>
      )}
      <rect
        data-slot="chart-hit"
        x={ml}
        y={mt}
        width={pw}
        height={ph}
        fill="transparent"
        onMouseMove={onPlotMove}
      />
    </>
  )

  const hasDonutLabel = typeof donutLabel === "string" && donutLabel !== ""
  const donutMarks = (
    <g>
      {donut.slices.map((s) => (
        <path
          key={s.index}
          data-slot="chart-slice"
          data-index={s.index}
          d={s.d}
          fill={s.color}
          transform={
            active?.index === s.index
              ? `translate(${s.offset[0].toFixed(2)} ${s.offset[1].toFixed(2)})`
              : undefined
          }
          onMouseMove={(e) => onSliceMove(e, s.index)}
        />
      ))}
      {hasDonutLabel && (
        <text
          data-slot="chart-donut-label"
          className="fill-muted-foreground text-xs"
          x={donut.cx}
          y={donut.cy - 12}
          textAnchor="middle"
        >
          {donutLabel}
        </text>
      )}
      <text
        data-slot="chart-donut-total"
        className="fill-foreground text-xl font-heading"
        x={donut.cx}
        y={hasDonutLabel ? donut.cy + 12 : donut.cy + 7}
        textAnchor="middle"
      >
        {formatY(donut.total, yFormat, locale, currency)}
      </text>
    </g>
  )

  const legend = !legendOn ? null : (
    <ul
      data-slot="chart-legend"
      className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground"
    >
      {isDonut
        ? donut.slices.map((s) => (
            <li key={s.index} data-slot="chart-legend-item" className="flex items-center gap-1.5">
              <Swatch color={s.color} className="size-2.5 rounded-sm" />
              <span>{labelAt(s.index)}</span>
              <span className="font-label tabular-nums text-foreground">{full(s.value)}</span>
            </li>
          ))
        : series.map((s, si) => (
            <li key={si} data-slot="chart-legend-item" className="flex items-center gap-1.5">
              <Swatch color={s.color} className="size-2.5 rounded-sm" />
              <span>{s.name}</span>
            </li>
          ))}
    </ul>
  )

  const table = isDonut ? (
    <table data-slot="chart-table" className="sr-only">
      <caption>{accessibleName}</caption>
      <thead>
        <tr>
          <th scope="col">{t("chart.label")}</th>
          <th scope="col">{t("chart.value")}</th>
          <th scope="col">{t("chart.share")}</th>
        </tr>
      </thead>
      <tbody>
        {donut.values.map((v, i) => (
          <tr key={i}>
            <th scope="row">{labelAt(i)}</th>
            <td>{full(v)}</td>
            <td>{pct(v / donut.total)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  ) : (
    <table data-slot="chart-table" className="sr-only">
      <caption>{accessibleName}</caption>
      <thead>
        <tr>
          <th scope="col">{t("chart.label")}</th>
          {series.map((s, si) => (
            <th key={si} scope="col">
              {s.name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {keyOrder.map((i) => (
          <tr key={i}>
            <th scope="row">{labelAt(i)}</th>
            {series.map((s, si) => {
              const v = s.data[i]
              return <td key={si}>{v === undefined ? "" : full(v)}</td>
            })}
          </tr>
        ))}
      </tbody>
    </table>
  )

  return (
    <div ref={wrapRef} data-slot="chart" className="w-full min-w-0">
      {empty ? (
        <div
          data-slot="chart-empty"
          className="flex items-center justify-center text-sm text-muted-foreground"
          style={{ height }}
        >
          {t("chart.empty")}
        </div>
      ) : (
        <>
          <div
            ref={plotRef}
            data-slot="chart-plot"
            className="relative rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
            tabIndex={0}
            role="group"
            aria-label={t("chart.explore", { summary })}
            aria-describedby={active !== null ? tipId : undefined}
            onKeyDown={onKeyDown}
            onFocus={onFocus}
            onBlur={() => setHover(null)}
            onMouseLeave={() => setHover(null)}
          >
            <svg
              data-slot="chart-svg"
              className="block overflow-visible"
              width={width}
              height={height}
              viewBox={`0 0 ${width} ${height}`}
              role="img"
              aria-label={accessibleName}
            >
              {isDonut ? donutMarks : cartesianMarks}
            </svg>
            {active !== null && (
              <FloatingTip
                anchor={tipAnchor}
                side="right"
                sideOffset={14}
                align="end"
                id={tipId}
                role="tooltip"
                data-slot="chart-tooltip"
                className="min-w-32 px-2.5 py-1.5"
              >
                {tipContent}
              </FloatingTip>
            )}
          </div>
          {legend}
          {table}
        </>
      )}
    </div>
  )
}
