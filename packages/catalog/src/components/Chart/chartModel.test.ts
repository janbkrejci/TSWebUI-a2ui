import { describe, expect, it } from "vitest"
import {
  arcPath,
  barPath,
  buildChart,
  buildDonut,
  type ChartInput,
  chartHeight,
  donutKeyOrder,
  formatCompactCurrency,
  formatY,
  formatYFull,
  hoverIndexAt,
  MAX_BAR_W,
  niceMax,
  normalizeLabels,
  normalizeSeries,
  polar,
  resolveColor,
  showXLabel,
  smoothPath,
  toKind,
  toYFormat,
} from "./chartModel"

const NBSP = " "

const base = (over: Partial<ChartInput>): ChartInput => ({
  kind: "line",
  series: [],
  labels: [],
  width: 600,
  height: 220,
  stacked: false,
  showGrid: true,
  yFormat: "number",
  currency: "CZK",
  locale: "en-GB",
  ...over,
})

const series = (...data: number[][]) =>
  normalizeSeries(
    data.map((d) => ({ data: d })),
    (n) => `S${n}`
  )

describe("niceMax", () => {
  it("rounds up to 1/2/5 × 10^k", () => {
    for (const v of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) expect(niceMax(v)).toBe(1)
    expect(niceMax(1)).toBe(1)
    expect(niceMax(1.2)).toBe(2)
    expect(niceMax(3)).toBe(5)
    expect(niceMax(7)).toBe(10)
    expect(niceMax(0.03)).toBeCloseTo(0.05)
    expect(niceMax(1234)).toBe(2000)
    expect(niceMax(5000)).toBe(5000)
  })
})

describe("showXLabel", () => {
  const shown = (n: number, pw: number) =>
    Array.from({ length: n }, (_, i) => i).filter((i) => showXLabel(i, n, pw))

  it("thins to about one label per 64 px, keeping the first and last", () => {
    expect(shown(12, 600)).toEqual([0, 2, 4, 6, 8, 10, 11])
    expect(shown(30, 200)).toEqual([0, 10, 20, 29])
    expect(shown(1, 600)).toEqual([0])
    expect(shown(5, 600)).toEqual([0, 1, 2, 3, 4])
  })
})

describe("smoothPath and barPath", () => {
  it("builds cubic paths with one decimal", () => {
    expect(smoothPath([])).toBe("")
    expect(smoothPath([[1, 2]])).toBe("M 1.0 2.0")
    expect(
      smoothPath([
        [0, 0],
        [30, 60],
      ])
    ).toBe("M 0.0 0.0 C 10.0 0.0, 20.0 60.0, 30.0 60.0")
  })

  it("rounds only the top corners and clamps the radius", () => {
    expect(barPath(0, 0, 10, 20, 0)).toBe("M 0.0 0.0 H 10.0 V 20.0 H 0.0 Z")
    expect(barPath(0, 0, 4, 20, 5)).toBe(
      "M 0.0 20.0 V 2.0 Q 0.0 0.0 2.0 0.0 H 2.0 Q 4.0 0.0 4.0 2.0 V 20.0 Z"
    )
    expect(barPath(0, 0, 10, 1, 2)).toBe(
      "M 0.0 1.0 V 1.0 Q 0.0 0.0 1.0 0.0 H 9.0 Q 10.0 0.0 10.0 1.0 V 1.0 Z"
    )
  })
})

describe("normalisation", () => {
  it("resolves colours to tokens or CSS colours", () => {
    expect(resolveColor(0)).toBe("var(--chart-1)")
    expect(resolveColor(6)).toBe("var(--chart-1)")
    expect(resolveColor(1, "chart-4")).toBe("var(--chart-4)")
    expect(resolveColor(0, "#fff")).toBe("#fff")
    expect(resolveColor(0, "oklch(0.6 0.1 200)")).toBe("oklch(0.6 0.1 200)")
    expect(resolveColor(2, "chart-9")).toBe("var(--chart-3)")
    expect(resolveColor(2, 5)).toBe("var(--chart-3)")
  })

  it("maps non-finite values to 0 and fills missing names", () => {
    const out = normalizeSeries(
      [{ name: "A", data: [1, null, "x", Number.NaN, 3] }, { data: "no" }, null, { name: "" }],
      (n) => `Series ${n}`
    )
    expect(out.map((s) => s.name)).toEqual(["A", "Series 2", "Series 3", "Series 4"])
    expect(out[0]?.data).toEqual([1, 0, 0, 0, 3])
    expect(out[1]?.data).toEqual([])
    expect(normalizeSeries({ data: [1] }, String)).toEqual([])
    expect(normalizeLabels(["a", 2])).toEqual(["a", "2"])
    expect(normalizeLabels("a")).toEqual([])
  })

  it("falls back for height, kind and yFormat", () => {
    expect(chartHeight(50)).toBe(220)
    expect(chartHeight(100)).toBe(100)
    expect(chartHeight(Number.NaN)).toBe(220)
    expect(chartHeight("300")).toBe(220)
    expect(chartHeight(undefined)).toBe(220)
    expect(toKind("bar")).toBe("bar")
    expect(toKind("donut")).toBe("donut")
    expect(toKind("pie")).toBe("line")
    expect(toYFormat("percent")).toBe("percent")
    expect(toYFormat("eur")).toBe("number")
  })
})

describe("formatting cs/en", () => {
  it("formats axis ticks compactly", () => {
    expect(formatY(1500, "number", "cs-CZ")).toBe(`1,5${NBSP}tis.`)
    expect(formatY(1500, "number", "en-GB")).toBe("1.5k")
    expect(formatY(0.25, "percent", "cs-CZ")).toBe(`25${NBSP}%`)
    expect(formatY(0.25, "percent", "en-GB")).toBe("25%")
    expect(formatY(1500, "currency", "cs-CZ")).toBe(`1,5${NBSP}tis.${NBSP}CZK`)
    expect(formatY(1500, "currency", "en-GB")).toBe(`CZK${NBSP}1.5k`)
    expect(formatY(250000, "currency", "cs-CZ", "EUR")).toBe(`250${NBSP}tis.${NBSP}EUR`)
    expect(formatY(250000, "currency", "en-GB", "EUR")).toBe(`EUR${NBSP}250k`)
  })

  it("formats full values and falls back to CZK for an invalid code", () => {
    expect(formatYFull(1234.5, "currency", "cs-CZ")).toBe(`1${NBSP}234,50${NBSP}CZK`)
    expect(formatYFull(1234.5, "currency", "en-GB")).toBe(`CZK${NBSP}1,234.50`)
    expect(formatYFull(0.256, "percent", "en-GB")).toBe("25.6%")
    expect(formatYFull(1234.5, "number", "en-GB")).toBe("1,234.5")
    expect(formatCompactCurrency(1500, "en-GB", "nope")).toBe(`CZK${NBSP}1.5k`)
  })
})

describe("buildChart", () => {
  it("detects empty data", () => {
    expect(buildChart(base({})).empty).toBe(true)
    expect(buildChart(base({ series: series([]) })).empty).toBe(true)
    expect(buildChart(base({ series: series([]), labels: ["a"] })).empty).toBe(true)
    expect(buildChart(base({ series: series([1]) })).empty).toBe(false)
  })

  it("builds one smooth path per line series, plus ticks and grid", () => {
    const m = buildChart(base({ series: series([1, 4, 2], [3, 3, 3]), labels: ["a", "b", "c"] }))
    expect(m.lines).toHaveLength(2)
    for (const l of m.lines) {
      expect(l.d.startsWith("M ")).toBe(true)
      expect(l.d.split(" C ")).toHaveLength(3)
      expect(l.areaD).toBeUndefined()
    }
    expect(m.yMax).toBe(5)
    expect(m.ticks.map((t) => t.label)).toEqual(["0", "1.3", "2.5", "3.8", "5"])
    expect(m.grid).toHaveLength(4)
    expect(m.xLabels.map((x) => [x.text, x.anchor])).toEqual([
      ["a", "start"],
      ["b", "middle"],
      ["c", "end"],
    ])
    expect(buildChart(base({ series: series([1]), showGrid: false })).grid).toEqual([])
  })

  it("closes area paths at the baseline", () => {
    const m = buildChart(base({ kind: "area", series: series([1, 2]) }))
    const l = m.lines[0]
    const baseY = (m.plot.mt + m.plot.ph).toFixed(1)
    expect(l?.areaD?.startsWith(l.d)).toBe(true)
    expect(l?.areaD?.endsWith(`L ${m.plot.ml.toFixed(1)} ${baseY} Z`)).toBe(true)
  })

  it("groups bars and skips zero values", () => {
    const m = buildChart(base({ kind: "bar", series: series([1, 0, 3], [2, 2, 0]) }))
    expect(m.bars).toHaveLength(4)
    expect(m.bars.every((b) => b.d.includes("Q"))).toBe(true)
    expect(m.stackTotals).toEqual([])
  })

  it("draws negative bars below the baseline", () => {
    const m = buildChart(base({ kind: "bar", series: series([3, -4]) }))
    expect(m.yMin).toBe(-5)
    expect(m.yMax).toBe(5)
    const baseY = m.plot.mt + m.plot.ph / 2
    const neg = m.bars.find((b) => b.value === -4)
    // The negative bar starts at the baseline: "M x bottom V top(=baseY+r) ...".
    expect(neg?.d).toMatch(new RegExp(` V ${(baseY + 2).toFixed(1)} Q `))
  })

  it("stacks bars: per-index sums, only the top segment rounded", () => {
    const m = buildChart(
      base({ kind: "bar", stacked: true, series: series([10, 20, 0], [5, -3, 0], [15, 10, 4]) })
    )
    expect(m.stackTotals).toEqual([30, 30, 4])
    expect(m.yMax).toBe(50)
    const at = (i: number) => m.bars.filter((b) => b.index === i)
    expect(at(0)).toHaveLength(3)
    expect(at(1)).toHaveLength(2)
    expect(at(0).map((b) => b.d.includes("Q"))).toEqual([false, false, true])
    expect(at(2)).toHaveLength(1)
    expect(at(2)[0]?.series).toBe(2)
    expect(at(2)[0]?.d).toContain("Q")
    // Grouped: the same data is not stacked.
    expect(buildChart(base({ kind: "bar", series: series([10, 20], [15, 10]) })).yMax).toBe(20)
  })
})

describe("polar and arcPath", () => {
  it("measures degrees clockwise from 12 o'clock", () => {
    const [tx, ty] = polar(50, 50, 10, 0)
    expect(tx).toBeCloseTo(50)
    expect(ty).toBeCloseTo(40)
    const [rx, ry] = polar(50, 50, 10, 90)
    expect(rx).toBeCloseTo(60)
    expect(ry).toBeCloseTo(50)
  })

  it("draws an annular sector with the large-arc flag over 180°", () => {
    const small = arcPath(50, 50, 8, 10, 0, 90)
    expect(small).toMatch(/^M 50\.00 40\.00 A 10\.00 10\.00 0 0 1 60\.00 50\.00 L /)
    expect(small.split(" A ")).toHaveLength(3)
    expect(small).toMatch(/ A 8\.00 8\.00 0 0 0 50\.00 42\.00 Z$/)
    expect(arcPath(50, 50, 8, 10, 0, 270)).toContain("A 10.00 10.00 0 1 1")
    expect(arcPath(50, 50, 8, 10, 0, 180)).toContain("A 10.00 10.00 0 0 1")
  })
})

describe("buildDonut", () => {
  it("drops negative values, keeps zero rows and spaces the slices by 2°", () => {
    const m = buildDonut({ series: series([30, -5, 20, 0, 50]), width: 600, height: 220 })
    expect(m.empty).toBe(false)
    expect(m.values).toEqual([30, 0, 20, 0, 50])
    expect(m.total).toBe(100)
    expect(m.slices.map((s) => s.index)).toEqual([0, 2, 4])
    expect(m.slices.map((s) => s.share)).toEqual([0.3, 0.2, 0.5])
    expect(m.slices.map((s) => s.color)).toEqual([
      "var(--chart-1)",
      "var(--chart-3)",
      "var(--chart-5)",
    ])
    const sweeps = m.slices.reduce((sum, s) => sum + (s.a1 - s.a0), 0)
    expect(sweeps + 3 * 2).toBeCloseTo(360)
    expect(m.slices[0]?.a0).toBeCloseTo(1)
    expect(m.slices[1]?.a0).toBeCloseTo((m.slices[0]?.a1 ?? 0) + 2)
    expect(m.cx).toBe(300)
    expect(m.cy).toBe(110)
    expect(m.rOut).toBe(102)
    expect(m.rIn).toBeCloseTo(102 * 0.78)
    expect(m.slices[0]?.d).toMatch(/^M .* Z$/)
    expect(donutKeyOrder(m)).toEqual([0, 2, 4])
  })

  it("draws a single positive value without a gap and below a full turn", () => {
    const m = buildDonut({ series: series([0, 7]), width: 300, height: 200 })
    expect(m.slices).toHaveLength(1)
    const s = m.slices[0]
    expect(s?.a0).toBe(0)
    expect((s?.a1 ?? 0) - (s?.a0 ?? 0)).toBeLessThanOrEqual(359.9)
    expect(s?.share).toBe(1)
  })

  it("moves the active slice outward along its mid angle", () => {
    const m = buildDonut({ series: series([1, 1]), width: 300, height: 200 })
    const [ox, oy] = m.slices[0]?.offset ?? [0, 0]
    expect(Math.hypot(ox, oy)).toBeCloseTo(4)
    // First half lies on the right: the mid angle is ~90°, so the offset points right.
    expect(ox).toBeCloseTo(4)
    expect(m.slices[0]?.mid[0]).toBeCloseTo(150 + m.rOut)
  })

  it("is empty when nothing is positive or there is no series", () => {
    expect(buildDonut({ series: series([0, -3]), width: 300, height: 200 }).empty).toBe(true)
    const none = buildDonut({ series: [], width: 300, height: 200 })
    expect(none.empty).toBe(true)
    expect(none.slices).toEqual([])
    expect(donutKeyOrder(none)).toEqual([])
  })
})

describe("hoverIndexAt and the hover geometry", () => {
  it("maps x to the band for bars and to the nearest point otherwise, clamped", () => {
    const bar = buildChart(base({ kind: "bar", series: series([1, 2, 3, 4]) }))
    const { ml, pw } = bar.plot
    const band = pw / 4
    expect(hoverIndexAt(ml + band * 0.1, "bar", bar)).toBe(0)
    expect(hoverIndexAt(ml + band * 2.9, "bar", bar)).toBe(2)
    expect(hoverIndexAt(ml + pw + 50, "bar", bar)).toBe(3)
    expect(hoverIndexAt(ml - 50, "bar", bar)).toBe(0)
    expect(bar.guideXs[1]).toBeCloseTo(ml + band * 1.5)

    const line = buildChart(base({ series: series([1, 2, 3, 4, 5]) }))
    const lp = line.plot
    expect(hoverIndexAt(lp.ml + lp.pw * 0.3, "line", line)).toBe(1)
    expect(hoverIndexAt(lp.ml + lp.pw * 0.4, "line", line)).toBe(2)
    expect(hoverIndexAt(lp.ml + lp.pw * 2, "line", line)).toBe(4)
    expect(line.guideXs[4]).toBeCloseTo(lp.ml + lp.pw)
    expect(line.pointYs[0]?.[4]).toBeCloseTo(lp.mt)
  })

  it("uses index 0 for a single point", () => {
    const one = buildChart(base({ series: series([3]) }))
    expect(hoverIndexAt(one.plot.ml + 999, "line", one)).toBe(0)
    expect(one.guideXs[0]).toBeCloseTo(one.plot.ml + one.plot.pw / 2)
  })
})

describe("bar width", () => {
  /** The left and right x of a bar path (its `M x` and the largest x it reaches). */
  const xs = (d: string): [number, number] => {
    const x: number[] = []
    let cmd = ""
    let k = 0
    for (const tok of d.trim().split(/\s+/)) {
      if (/^[A-Z]$/.test(tok)) {
        cmd = tok
        k = 0
        continue
      }
      // H takes x only, V y only; M, L and Q take x y pairs.
      if (cmd === "H" || ((cmd === "M" || cmd === "L" || cmd === "Q") && k % 2 === 0))
        x.push(Number(tok))
      k++
    }
    return [Math.min(...x), Math.max(...x)]
  }

  it("caps one category's bar on a wide plot and centres it", () => {
    const m = buildChart(base({ kind: "bar", width: 800, series: series([5]), labels: ["only"] }))
    expect(m.bars).toHaveLength(1)
    const [left, right] = xs(m.bars[0]!.d)
    expect(right - left).toBeLessThanOrEqual(MAX_BAR_W + 0.1)
    const centre = m.plot.ml + m.plot.pw / 2
    expect(Math.abs((left + right) / 2 - centre)).toBeLessThan(0.2)
  })

  it("caps grouped and stacked bars alike, and leaves many narrow categories as they were", () => {
    const grouped = buildChart(
      base({ kind: "bar", width: 800, series: series([5], [3]), labels: ["a"] })
    )
    for (const b of grouped.bars)
      expect(xs(b.d)[1] - xs(b.d)[0]).toBeLessThanOrEqual(MAX_BAR_W + 0.1)
    const stacked = buildChart(
      base({ kind: "bar", stacked: true, width: 800, series: series([5], [3]), labels: ["a"] })
    )
    for (const b of stacked.bars)
      expect(xs(b.d)[1] - xs(b.d)[0]).toBeLessThanOrEqual(MAX_BAR_W + 0.1)
    const labels = Array.from({ length: 20 }, (_, i) => `L${i}`)
    const many = buildChart(
      base({ kind: "bar", stacked: true, width: 600, series: series(labels.map(() => 1)), labels })
    )
    const bandW = many.plot.pw / 20
    expect(xs(many.bars[0]!.d)[1] - xs(many.bars[0]!.d)[0]).toBeCloseTo(bandW * 0.6, 0)
  })

  it("colours series without a colour from the skin's chart tokens, in order", () => {
    const m = buildChart(base({ kind: "bar", series: series([1], [2]), labels: ["a"] }))
    expect(m.bars.map((b) => b.color)).toEqual(["var(--chart-1)", "var(--chart-2)"])
  })
})
