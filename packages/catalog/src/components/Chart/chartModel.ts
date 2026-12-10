/**
 * Chart model (catalog.md C39): pure helpers and the SVG geometry of the line, area, bar and
 * donut kinds, plus the hover index helpers. Ported from the Omnibus client's Chart helpers; no React, no DOM,
 * so the paths are unit-tested directly.
 */

import {
  DEFAULT_CURRENCY,
  formatCurrency,
  formatNumber,
  formatPercent,
} from "@tswebui/schemas/runtime/format"

/** The widest a bar gets, in px: one category on a wide plot is no slab across it. */
export const MAX_BAR_W = 48

export type ChartKind = "line" | "area" | "bar" | "donut"
export type CartesianKind = Exclude<ChartKind, "donut">
export type YFormat = "number" | "currency" | "percent"
export type Pt = readonly [number, number]

export interface ResolvedSeries {
  readonly name: string
  readonly color: string
  readonly data: readonly number[]
}

/** The series colour: a CSS colour as is, a `chart-1..6` token, else the token by index. */
export function resolveColor(i: number, c?: unknown): string {
  if (typeof c === "string" && c) {
    if (c.startsWith("#") || c.includes("(")) return c
    if (/^chart-[1-6]$/.test(c)) return `var(--${c})`
  }
  return `var(--chart-${(i % 6) + 1})`
}

/** Round up to 1 / 2 / 5 × 10^k; non-finite or ≤ 0 gives 1. */
export function niceMax(v: number): number {
  if (!Number.isFinite(v) || v <= 0) return 1
  const exp = Math.floor(Math.log10(v))
  const base = 10 ** exp
  const m = v / base
  const nice = m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10
  return nice * base
}

const fmtCache = new Map<string, Intl.NumberFormat>()

function cached(id: string, locale: string, opts: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = `${locale}:${id}`
  let fmt = fmtCache.get(key)
  if (!fmt) {
    fmt = new Intl.NumberFormat(locale, opts)
    fmtCache.set(key, fmt)
  }
  return fmt
}

/** Compact number (`1,5 tis.` / `1.5k`). */
export function formatCompact(v: number, locale: string): string {
  return cached("compact", locale, { notation: "compact", maximumFractionDigits: 1 }).format(v)
}

function compactCurrency(locale: string, currency: string): Intl.NumberFormat {
  return cached(`compact-cur:${currency}`, locale, {
    style: "currency",
    currency,
    currencyDisplay: "code",
    notation: "compact",
    minimumFractionDigits: 0,
    maximumFractionDigits: 1,
  })
}

/** Compact currency with the ISO code (D34): `1,5 tis. CZK` / `CZK 1.5k`. Invalid code → CZK. */
export function formatCompactCurrency(
  v: number,
  locale: string,
  currency: string = DEFAULT_CURRENCY
): string {
  try {
    return compactCurrency(locale, currency).format(v)
  } catch {
    return compactCurrency(locale, DEFAULT_CURRENCY).format(v)
  }
}

/** Compact axis-tick formatting in the app locale. */
export function formatY(
  v: number,
  f: YFormat,
  locale: string,
  currency: string = DEFAULT_CURRENCY
): string {
  if (f === "currency") return formatCompactCurrency(v, locale, currency)
  if (f === "percent") return formatPercent(v, locale, 0)
  return formatCompact(v, locale)
}

/** Full-precision formatting (tooltip, legend) in the app locale. */
export function formatYFull(
  v: number,
  f: YFormat,
  locale: string,
  currency: string = DEFAULT_CURRENCY
): string {
  if (f === "currency") return formatCurrency(v, locale, currency)
  if (f === "percent") return formatPercent(v, locale, 1)
  return formatNumber(v, locale)
}

const f1 = (v: number): string => v.toFixed(1)

/** Cubic smoothing with horizontal control points at 1/3 between neighbours. */
export function smoothPath(pts: readonly Pt[]): string {
  const first = pts[0]
  if (first === undefined) return ""
  let d = `M ${f1(first[0])} ${f1(first[1])}`
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1] ?? first
    const [x1, y1] = pts[i] ?? first
    const dx = (x1 - x0) / 3
    d += ` C ${f1(x0 + dx)} ${f1(y0)}, ${f1(x1 - dx)} ${f1(y1)}, ${f1(x1)} ${f1(y1)}`
  }
  return d
}

/** Bar rect path with only the top corners rounded. */
export function barPath(x: number, y: number, w: number, h: number, r: number): string {
  const rr = Math.max(0, Math.min(r, w / 2, h))
  if (rr === 0) {
    return `M ${f1(x)} ${f1(y)} H ${f1(x + w)} V ${f1(y + h)} H ${f1(x)} Z`
  }
  return (
    `M ${f1(x)} ${f1(y + h)} V ${f1(y + rr)} Q ${f1(x)} ${f1(y)} ${f1(x + rr)} ${f1(y)}` +
    ` H ${f1(x + w - rr)} Q ${f1(x + w)} ${f1(y)} ${f1(x + w)} ${f1(y + rr)} V ${f1(y + h)} Z`
  )
}

/** Width-aware label thinning: ~64 px per label, always keep the first and last. */
export function showXLabel(i: number, n: number, plotWidth: number): boolean {
  const maxLabels = Math.max(2, Math.floor(plotWidth / 64))
  const step = Math.max(1, Math.ceil(n / maxLabels))
  if (i === n - 1) return true
  // Skip a stepped label that would collide with the always-shown last one.
  return i % step === 0 && n - 1 - i >= step / 2
}

const toFinite = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0)

/** Resolved series: non-arrays give []; non-finite values become 0; a missing name gets `fallbackName(n)`. */
export function normalizeSeries(
  raw: unknown,
  fallbackName: (n: number) => string
): ResolvedSeries[] {
  if (!Array.isArray(raw)) return []
  return raw.map((item: unknown, i) => {
    const s = (typeof item === "object" && item !== null ? item : {}) as Record<string, unknown>
    return {
      name: typeof s.name === "string" && s.name !== "" ? s.name : fallbackName(i + 1),
      color: resolveColor(i, s.color),
      data: Array.isArray(s.data) ? s.data.map(toFinite) : [],
    }
  })
}

/** X labels as strings; anything but an array gives []. */
export function normalizeLabels(raw: unknown): string[] {
  return Array.isArray(raw) ? raw.map((l) => String(l)) : []
}

/** The chart height: a finite number ≥ 100, else 220. */
export function chartHeight(h: unknown): number {
  return typeof h === "number" && Number.isFinite(h) && h >= 100 ? h : 220
}

/** A chart kind; anything unknown is `line`. */
export function toKind(v: unknown): ChartKind {
  return v === "area" || v === "bar" || v === "donut" ? v : "line"
}

/** A y format; anything unknown is `number`. */
export function toYFormat(v: unknown): YFormat {
  return v === "currency" || v === "percent" ? v : "number"
}

export interface ChartInput {
  readonly kind: CartesianKind
  readonly series: readonly ResolvedSeries[]
  readonly labels: readonly string[]
  readonly width: number
  readonly height: number
  readonly stacked: boolean
  readonly showGrid: boolean
  readonly yFormat: YFormat
  readonly currency: string
  readonly locale: string
}

export interface ChartTick {
  readonly value: number
  readonly y: number
  readonly label: string
}

export interface ChartXLabel {
  readonly i: number
  readonly x: number
  readonly y: number
  readonly text: string
  readonly anchor: "start" | "middle" | "end"
}

export interface ChartLine {
  readonly series: number
  readonly color: string
  readonly d: string
  /** Closed fill path for the area kind. */
  readonly areaD?: string
}

export interface ChartBar {
  readonly key: string
  readonly series: number
  readonly index: number
  readonly value: number
  readonly color: string
  readonly d: string
}

export interface ChartModel {
  readonly empty: boolean
  readonly n: number
  readonly yMax: number
  readonly yMin: number
  readonly plot: {
    readonly ml: number
    readonly mt: number
    readonly pw: number
    readonly ph: number
  }
  readonly ticks: readonly ChartTick[]
  /** Grid lines at ticks 1..4; empty when the grid is off. */
  readonly grid: readonly { readonly y: number }[]
  readonly xLabels: readonly ChartXLabel[]
  readonly lines: readonly ChartLine[]
  readonly bars: readonly ChartBar[]
  /** Per-index sums of the positive values (stacked bars), else []. */
  readonly stackTotals: readonly number[]
  /** Per-index x of the hover guide: the band centre for bars, the point x otherwise. */
  readonly guideXs: readonly number[]
  /** Per-series, per-index y of the data points (hover dots). */
  readonly pointYs: readonly (readonly number[])[]
}

const MT = 8
const MR = 8
const MB = 22

/** The SVG geometry of a line, area or bar chart (Omnibus Chart, 1:1). */
export function buildChart(input: ChartInput): ChartModel {
  const { kind, series, labels, width, height, stacked, yFormat, currency, locale } = input
  const n = Math.max(labels.length, 0, ...series.map((s) => s.data.length))
  const empty = n === 0 || !series.some((s) => s.data.length > 0)
  const isStacked = kind === "bar" && stacked

  const stackTotals: number[] = []
  let dataMax = 0
  let dataMin = 0
  if (isStacked) {
    for (let i = 0; i < n; i++) {
      let sum = 0
      for (const s of series) sum += Math.max(0, s.data[i] ?? 0)
      stackTotals.push(sum)
      dataMax = Math.max(dataMax, sum)
    }
  } else {
    for (const s of series) {
      for (const v of s.data) {
        dataMax = Math.max(dataMax, v)
        dataMin = Math.min(dataMin, v)
      }
    }
  }
  const yMax = niceMax(dataMax <= 0 ? 1 : dataMax)
  const yMin = dataMin < 0 ? -niceMax(-dataMin) : 0

  // Reserve as much gutter as the widest tick label needs: locales differ a lot.
  const tickValues = [0, 1, 2, 3, 4].map((t) => yMin + ((yMax - yMin) * t) / 4)
  const tickLabels = tickValues.map((v) => formatY(v, yFormat, locale, currency))
  const widestTick = tickLabels.reduce((w, l) => Math.max(w, l.length), 0)
  const ml = Math.min(120, Math.max(40, widestTick * 6.2 + 12))
  const pw = Math.max(1, width - ml - MR)
  const ph = Math.max(1, height - MT - MB)
  const yFor = (v: number) => MT + ph - ((v - yMin) / (yMax - yMin)) * ph
  const xFor = (i: number) => (n <= 1 ? ml + pw / 2 : ml + (pw * i) / (n - 1))
  const bandW = pw / Math.max(1, n)
  const xBand = (i: number) => ml + bandW * (i + 0.5)
  const baseY = yFor(0)

  const ticks: ChartTick[] = tickValues.map((value, ti) => ({
    value,
    y: yFor(value),
    label: tickLabels[ti] ?? "",
  }))
  const grid = input.showGrid ? ticks.slice(1).map((t) => ({ y: t.y })) : []

  const xLabels: ChartXLabel[] = []
  labels.forEach((text, i) => {
    if (i >= n || !showXLabel(i, n, pw)) return
    const x = kind === "bar" ? xBand(i) : xFor(i)
    // Anchor edge labels inward so they never clip at the plot bounds.
    const anchor = i === 0 ? "start" : i === n - 1 ? "end" : "middle"
    xLabels.push({ i, x: i === 0 ? Math.max(x - 10, ml - 10) : x, y: height - 6, text, anchor })
  })

  const lines: ChartLine[] = []
  const bars: ChartBar[] = []
  if (kind === "line" || kind === "area") {
    series.forEach((s, si) => {
      const pts: Pt[] = s.data.map((v, i) => [xFor(i), yFor(v)])
      const first = pts[0]
      const last = pts[pts.length - 1]
      if (first === undefined || last === undefined) return
      const d = smoothPath(pts)
      const line: ChartLine = { series: si, color: s.color, d }
      lines.push(
        kind === "area"
          ? {
              ...line,
              areaD: `${d} L ${f1(last[0])} ${f1(baseY)} L ${f1(first[0])} ${f1(baseY)} Z`,
            }
          : line
      )
    })
  } else if (!isStacked) {
    const gap = 2
    const cols = Math.max(1, series.length)
    // A few categories on a wide plot: no bar wider than MAX_BAR_W, centred in its band.
    const innerW = Math.max(2, Math.min(bandW * 0.72, MAX_BAR_W * cols + gap * (cols - 1)))
    const barW = Math.max(1, (innerW - gap * (cols - 1)) / cols)
    series.forEach((s, si) => {
      s.data.forEach((v, i) => {
        if (i >= n || v === 0) return
        const x = ml + i * bandW + (bandW - innerW) / 2 + si * (barW + gap)
        const top = yFor(Math.max(0, v))
        const h = yFor(Math.min(0, v)) - top
        if (h <= 0) return
        bars.push({
          key: `${si}-${i}`,
          series: si,
          index: i,
          value: v,
          color: s.color,
          d: barPath(x, top, barW, h, 2),
        })
      })
    })
  } else {
    const barW = Math.max(2, Math.min(bandW * 0.6, MAX_BAR_W))
    for (let i = 0; i < n; i++) {
      let acc = 0
      const segs = series.map((s) => {
        const v = Math.max(0, s.data[i] ?? 0)
        const seg = { v, from: acc }
        acc += v
        return seg
      })
      let topIdx = -1
      for (let si = segs.length - 1; si >= 0; si--) {
        if ((segs[si]?.v ?? 0) > 0) {
          topIdx = si
          break
        }
      }
      const x = ml + i * bandW + (bandW - barW) / 2
      segs.forEach((seg, si) => {
        if (seg.v <= 0) return
        let top = yFor(seg.from + seg.v)
        let h = yFor(seg.from) - top
        const isTop = si === topIdx
        if (!isTop && h > 2) {
          top += 2
          h -= 2
        }
        bars.push({
          key: `${i}-${si}`,
          series: si,
          index: i,
          value: seg.v,
          color: series[si]?.color ?? resolveColor(si),
          d: barPath(x, top, barW, h, isTop ? 2 : 0),
        })
      })
    }
  }

  return {
    empty,
    n,
    yMax,
    yMin,
    plot: { ml, mt: MT, pw, ph },
    ticks,
    grid,
    xLabels,
    lines,
    bars,
    stackTotals,
    guideXs: Array.from({ length: n }, (_, i) => (kind === "bar" ? xBand(i) : xFor(i))),
    pointYs: series.map((s) => s.data.map((v) => yFor(v))),
  }
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

/** The data index under the plot x `px` (Omnibus `updateHover`), clamped to `0..n-1`. */
export function hoverIndexAt(px: number, kind: CartesianKind, model: ChartModel): number {
  const { n } = model
  const { ml, pw } = model.plot
  let i: number
  if (kind === "bar") i = Math.floor((px - ml) / (pw / Math.max(1, n)))
  else i = n <= 1 ? 0 : Math.round(((px - ml) / pw) * (n - 1))
  return clamp(Number.isFinite(i) ? i : 0, 0, Math.max(0, n - 1))
}

/** Degrees, 0 at 12 o'clock, clockwise. */
export function polar(cx: number, cy: number, r: number, deg: number): Pt {
  const rad = ((deg - 90) * Math.PI) / 180
  return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)]
}

/** Annular sector between radii r0 (inner) and r1 (outer), angles a0..a1. */
export function arcPath(
  cx: number,
  cy: number,
  r0: number,
  r1: number,
  a0: number,
  a1: number
): string {
  const f = (v: number) => v.toFixed(2)
  const large = a1 - a0 > 180 ? 1 : 0
  const [ox0, oy0] = polar(cx, cy, r1, a0)
  const [ox1, oy1] = polar(cx, cy, r1, a1)
  const [ix1, iy1] = polar(cx, cy, r0, a1)
  const [ix0, iy0] = polar(cx, cy, r0, a0)
  return (
    `M ${f(ox0)} ${f(oy0)} A ${f(r1)} ${f(r1)} 0 ${large} 1 ${f(ox1)} ${f(oy1)}` +
    ` L ${f(ix1)} ${f(iy1)} A ${f(r0)} ${f(r0)} 0 ${large} 0 ${f(ix0)} ${f(iy0)} Z`
  )
}

export interface DonutSlice {
  /** Index into the values (and labels). */
  readonly index: number
  readonly value: number
  /** Share of the total, 0..1. */
  readonly share: number
  readonly color: string
  readonly a0: number
  readonly a1: number
  readonly d: string
  /** Point on the outer radius at the mid angle (tooltip anchor). */
  readonly mid: Pt
  /** 4 px outward translate for the active slice. */
  readonly offset: Pt
}

export interface DonutModel {
  readonly empty: boolean
  /** All values of `series[0]`, negatives as 0. */
  readonly values: readonly number[]
  readonly total: number
  /** The positive slices, in order. */
  readonly slices: readonly DonutSlice[]
  readonly cx: number
  readonly cy: number
  readonly rIn: number
  readonly rOut: number
}

export interface DonutInput {
  readonly series: readonly ResolvedSeries[]
  readonly width: number
  readonly height: number
}

/** The SVG geometry of a donut from `series[0]` (Omnibus Chart, 1:1). */
export function buildDonut({ series, width, height }: DonutInput): DonutModel {
  const values = (series[0]?.data ?? []).map((v) => Math.max(0, v))
  const total = values.reduce((a, b) => a + b, 0)
  const cx = width / 2
  const cy = height / 2
  const rOut = Math.max(20, Math.min(width - 32, height - 16) / 2)
  const rIn = rOut * 0.78
  const positive = values.filter((v) => v > 0).length
  const gapDeg = positive > 1 ? 2 : 0
  const available = 360 - gapDeg * positive
  const slices: DonutSlice[] = []
  let cursor = 0
  if (total > 0) {
    values.forEach((value, index) => {
      if (value <= 0) return
      const sweep = (value / total) * available
      const a0 = cursor + gapDeg / 2
      const a1 = Math.min(a0 + 359.9, Math.max(a0 + 0.4, a0 + sweep))
      cursor += sweep + gapDeg
      const midDeg = (a0 + a1) / 2
      const rad = ((midDeg - 90) * Math.PI) / 180
      slices.push({
        index,
        value,
        share: value / total,
        color: resolveColor(index),
        a0,
        a1,
        d: arcPath(cx, cy, rIn, rOut, a0, a1),
        mid: polar(cx, cy, rOut, midDeg),
        offset: [Math.cos(rad) * 4, Math.sin(rad) * 4],
      })
    })
  }
  return { empty: total <= 0, values, total, slices, cx, cy, rIn, rOut }
}

/** The indices keyboard navigation steps through on a donut: the positive slices. */
export function donutKeyOrder(model: DonutModel): number[] {
  return model.slices.map((s) => s.index)
}
