/// <reference types="node" />
import { readFileSync } from "node:fs"
import { fireEvent, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { expectNoRenderErrors } from "@tswebui/renderer/react/testing"
import { schema } from "@tswebui/schemas/components/Chart/schema"
import { compileComponentSchema } from "@tswebui/schemas/schema/testing"
import { act } from "react"
import { describe, expect, it, onTestFinished, vi } from "vitest"
import { axe } from "vitest-axe"
import { examplePath } from "../../testing/examplePath"
import { renderComponent } from "../../testing/renderComponent"
import ChartDefinition from "./index"

// architecture.md §10.2 mapping: (1) examples and schema below; (2) bound read of `series`,
// `labels`, `series.*.name` and `donutLabel`, re-rendered on a data model update; (3) 2W,
// (4) actions and (5) checks do not apply: Chart writes nothing, has no actions and is not
// Checkable (the schema rejects `checks`); (6) keyboard and ARIA: the svg is role="img" with a
// localized summary and holds no focusable element; the plot wrapper (role="group") takes the
// focus, the arrow keys, Home, End and Escape drive the tooltip, which is linked through
// aria-describedby; an sr-only data table carries every value (B47); (7) vitest-axe for the
// full example, the empty state, the donut with its legend and the open tooltip; (8) cs and en
// kind names, ticks, empty text, series names, tooltip and table.
// Paths per kind, donut angles, stacked sums and formatting details are unit-tested in
// chartModel.test.ts.

type Message = {
  updateComponents?: { components: { component: string; [prop: string]: unknown }[] }
  [key: string]: unknown
}

// JSON files are outside the tsconfig file list, so the examples are read with fs.
const loadExample = (name: string): Message[] =>
  JSON.parse(readFileSync(examplePath("Chart", name), "utf8")) as Message[]

const minimal = loadExample("minimal")
const full = loadExample("full")

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
const SURFACE = "chart-test"
const NBSP = " "

const dataModel = (path: string, value: unknown) => ({
  version: "1.0",
  updateDataModel: { surfaceId: SURFACE, path, value },
})

/** A Chart root with `props`; `data` is written to "/" after the components. */
function chart(props: Record<string, unknown>, data?: unknown): unknown[] {
  const messages: unknown[] = [
    { version: "1.0", createSurface: { surfaceId: SURFACE, catalogId: CATALOG_ID } },
    {
      version: "1.0",
      updateComponents: {
        surfaceId: SURFACE,
        components: [{ id: "root", component: "Chart", ...props }],
      },
    },
  ]
  if (data !== undefined) messages.push(dataModel("/", data))
  return messages
}

const SERIES = [
  { name: "A", data: [10, 20, 30] },
  { name: "B", data: [5, 15, 10] },
]

const q = (container: HTMLElement, slot: string): Element[] => [
  ...container.querySelectorAll(`[data-slot="${slot}"]`),
]
const texts = (container: HTMLElement, slot: string): string[] =>
  q(container, slot).map((el) => el.textContent ?? "")
const svgOf = (container: HTMLElement): SVGSVGElement => {
  const svg = container.querySelector<SVGSVGElement>('[data-slot="chart-svg"]')
  if (svg === null) throw new Error("no chart svg")
  return svg
}

describe("Chart examples and schema", () => {
  it("registers the component", () => {
    expect(ChartDefinition.name).toBe("Chart")
  })

  it("renders the minimal example as one line without errors", async () => {
    const view = await renderComponent(minimal)
    expect(q(view.container, "chart-line")).toHaveLength(1)
    expect(svgOf(view.container)).toHaveAttribute("height", "220")
    expectNoRenderErrors(view)
  })

  it("renders the full example as stacked bars without errors", async () => {
    const view = await renderComponent(full)
    expect(q(view.container, "chart-bar")).toHaveLength(18)
    expect(texts(view.container, "chart-xlabel")).toContain("Jan")
    const names = q(view.container, "chart-series").map((g) => g.getAttribute("data-name"))
    expect(names).toEqual(["Online", "Retail", "Řada 3"])
    expect(svgOf(view.container)).toHaveAttribute("height", "260")
    expect(texts(view.container, "chart-tick").at(-1)).toBe(`5${NBSP}tis.${NBSP}EUR`)
    expectNoRenderErrors(view)
  })

  it("validates the props against catalog.md C39", () => {
    const validate = compileComponentSchema(schema)
    const ok = { id: "c", component: "Chart", series: SERIES }
    expect(validate(ok), JSON.stringify(validate.errors)).toBe(true)
    expect(validate({ ...ok, series: { "@path": "/s" }, labels: { "@path": "/l" } })).toBe(true)
    expect(validate({ id: "c", component: "Chart" })).toBe(false)
    expect(validate({ ...ok, kind: "donut" })).toBe(true)
    expect(validate({ ...ok, kind: "pie" })).toBe(false)
    expect(validate({ ...ok, showLegend: true })).toBe(true)
    expect(validate({ ...ok, showLegend: "yes" })).toBe(false)
    expect(validate({ ...ok, donutLabel: "Total" })).toBe(true)
    expect(validate({ ...ok, donutLabel: { "@path": "/x" } })).toBe(true)
    expect(validate({ ...ok, donutLabel: 3 })).toBe(false)
    expect(validate({ ...ok, yFormat: "eur" })).toBe(false)
    expect(validate({ ...ok, height: "200" })).toBe(false)
    expect(validate({ ...ok, "@checks": [] })).toBe(false)
    expect(validate({ ...ok, series: [{ name: "x" }] })).toBe(false)
    expect(validate({ ...ok, series: [{ data: [1], extra: 1 }] })).toBe(false)
  })
})

describe("Chart kinds", () => {
  it("draws one line per series", async () => {
    const view = await renderComponent(chart({ series: SERIES, labels: ["a", "b", "c"] }))
    const lines = q(view.container, "chart-line")
    expect(lines).toHaveLength(2)
    expect(lines[0]).toHaveAttribute("fill", "none")
    expect(lines[0]).toHaveAttribute("stroke", "var(--chart-1)")
    expect(lines[1]).toHaveAttribute("stroke", "var(--chart-2)")
    expect(lines[0]?.getAttribute("d")).toMatch(/^M [\d.]+ [\d.]+ C /)
    expect(q(view.container, "chart-area")).toHaveLength(0)
    expect(texts(view.container, "chart-xlabel")).toEqual(["a", "b", "c"])
    expectNoRenderErrors(view)
  })

  it("adds a light fill under each area line", async () => {
    const view = await renderComponent(
      chart({ kind: "area", series: [{ data: [1, 2, 3], color: "#123456" }] })
    )
    const area = q(view.container, "chart-area")
    expect(area).toHaveLength(1)
    expect(area[0]).toHaveAttribute("fill-opacity", "0.12")
    expect(area[0]).toHaveAttribute("fill", "#123456")
    expect(area[0]?.getAttribute("d")).toMatch(/ Z$/)
    expect(q(view.container, "chart-line")).toHaveLength(1)
  })

  it("groups bars side by side and stacks them when stacked", async () => {
    const grouped = await renderComponent(chart({ kind: "bar", series: SERIES }))
    expect(q(grouped.container, "chart-bar")).toHaveLength(6)
    expect(texts(grouped.container, "chart-tick").at(-1)).toBe("50")
    grouped.unmount()

    const stacked = await renderComponent(chart({ kind: "bar", stacked: true, series: SERIES }))
    const bars = q(stacked.container, "chart-bar")
    expect(bars).toHaveLength(6)
    // Sums 15, 35, 40 → y max 50; only the top segment (series B) is rounded.
    expect(texts(stacked.container, "chart-tick").at(-1)).toBe("50")
    const tops = bars.map((b) => [
      b.closest("[data-series]")?.getAttribute("data-series"),
      b.getAttribute("d")?.includes("Q"),
    ])
    expect(tops).toEqual([
      ["0", false],
      ["0", false],
      ["0", false],
      ["1", true],
      ["1", true],
      ["1", true],
    ])
  })

  it("shows the grid unless showGrid is false", async () => {
    const on = await renderComponent(chart({ series: SERIES }))
    expect(q(on.container, "chart-grid")).toHaveLength(4)
    expect(q(on.container, "chart-tick")).toHaveLength(5)
    on.unmount()
    const off = await renderComponent(chart({ series: SERIES, showGrid: false }))
    expect(q(off.container, "chart-grid")).toHaveLength(0)
    expect(q(off.container, "chart-tick")).toHaveLength(5)
  })

  it("falls back to 220 px for heights below 100", async () => {
    const low = await renderComponent(chart({ series: SERIES, height: 50 }))
    expect(svgOf(low.container)).toHaveAttribute("height", "220")
    low.unmount()
    const high = await renderComponent(chart({ series: SERIES, height: 300 }))
    expect(svgOf(high.container)).toHaveAttribute("height", "300")
    expect(svgOf(high.container)).toHaveAttribute("viewBox", "0 0 600 300")
  })
})

describe("Chart empty state", () => {
  it.each([
    ["no series", { series: [] }],
    ["series without data", { series: [{ data: [] }], labels: ["a"] }],
    ["an unresolved binding", { series: { "@path": "/missing" } }],
  ])("shows the empty text for %s", async (_, props) => {
    const view = await renderComponent(chart(props))
    expect(screen.getByText("Žádná data")).toBeInTheDocument()
    expect(view.container.querySelector("svg")).toBeNull()
    expectNoRenderErrors(view)
  })

  it("shows the English empty text and has no axe violations", async () => {
    const view = await renderComponent(chart({ series: [] }), { locale: "en" })
    expect(q(view.container, "chart-empty")[0]).toHaveTextContent("No data")
    expect(await axe(view.container)).toHaveNoViolations()
  })
})

describe("Chart bindings", () => {
  it("reads series, labels and series names from the data model and re-renders", async () => {
    const view = await renderComponent(
      chart(
        {
          series: { "@path": "/sales" },
          labels: { "@path": "/months" },
        },
        { sales: [{ data: [1, null, "x", 3] }], months: ["Jan", "Feb", "Mar", "Apr"] }
      )
    )
    expect(q(view.container, "chart-line")).toHaveLength(1)
    expect(texts(view.container, "chart-xlabel")).toEqual(["Jan", "Feb", "Mar", "Apr"])
    expect(texts(view.container, "chart-tick").at(-1)).toBe("5")
    expectNoRenderErrors(view)

    await view.push([dataModel("/sales", [{ data: [10, 20] }, { data: [5, 5] }])])
    await waitFor(() => expect(q(view.container, "chart-line")).toHaveLength(2))
    expect(texts(view.container, "chart-tick").at(-1)).toBe("20")
  })

  it("resolves a bound series name", async () => {
    const view = await renderComponent(
      chart(
        { series: [{ name: { "@path": "/n" }, data: [1, 2] }, { data: [2, 1] }] },
        { n: "Bound" }
      )
    )
    const names = q(view.container, "chart-series").map((g) => g.getAttribute("data-name"))
    expect(names).toEqual(["Bound", "Řada 2"])
    await view.push([dataModel("/n", "Changed")])
    await waitFor(() =>
      expect(q(view.container, "chart-series")[0]).toHaveAttribute("data-name", "Changed")
    )
  })
})

describe("Chart accessibility and locale", () => {
  it("is an image with a localized name and no focusable element (cs)", async () => {
    await renderComponent(full)
    const img = screen.getByRole("img", { name: "Graf (sloupcový)" })
    expect(img.querySelector("[tabindex], a, button")).toBeNull()
  })

  it("names the image and the fallback series in English", async () => {
    const view = await renderComponent(chart({ series: [{ data: [1, 2] }] }), { locale: "en" })
    expect(screen.getByRole("img", { name: "line chart" })).toBeInTheDocument()
    expect(q(view.container, "chart-series")[0]).toHaveAttribute("data-name", "Series 1")
  })

  it.each([
    ["number", {}, "cs", `1,5${NBSP}tis.`, "0"],
    ["number", {}, "en", "1.5k", "0"],
    ["percent", {}, "cs", `25${NBSP}%`, `0${NBSP}%`],
    ["percent", {}, "en", "25%", "0%"],
    ["currency", {}, "cs", `1,5${NBSP}tis.${NBSP}CZK`, `0${NBSP}CZK`],
    ["currency", { currency: "EUR" }, "en", `EUR${NBSP}1.5k`, `EUR${NBSP}0`],
  ] as const)("formats %s y ticks in %s", async (yFormat, extra, locale, top, bottom) => {
    // y max 1 (percent) or 2000: the ticks are 0, 25 %, 50 %, … and 0, 500, 1000, 1500, 2000.
    const data = yFormat === "percent" ? [0.5, 1] : [1000, 2000]
    const view = await renderComponent(chart({ series: [{ data }], yFormat, ...extra }), {
      locale: locale === "en" ? "en" : "cs",
    })
    const ticks = texts(view.container, "chart-tick")
    expect(ticks[0]).toBe(bottom)
    expect(ticks).toContain(top)
  })
})

describe("Chart width", () => {
  it("defaults to 600 px and follows the container through ResizeObserver", async () => {
    const original = globalThis.ResizeObserver
    const callbacks: ResizeObserverCallback[] = []
    const disconnect = vi.fn()
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(cb: ResizeObserverCallback) {
          callbacks.push(cb)
        }
        observe = vi.fn()
        unobserve = vi.fn()
        disconnect = disconnect
      }
    )
    onTestFinished(() => {
      vi.stubGlobal("ResizeObserver", original)
    })
    const view = await renderComponent(chart({ series: SERIES }))
    expect(svgOf(view.container)).toHaveAttribute("width", "600")
    const fire = (width: number) =>
      act(() => {
        for (const cb of callbacks)
          cb([{ contentRect: { width } } as ResizeObserverEntry], {} as ResizeObserver)
      })
    fire(400)
    await waitFor(() => expect(svgOf(view.container)).toHaveAttribute("width", "400"))
    expect(svgOf(view.container)).toHaveAttribute("viewBox", "0 0 400 220")
    fire(400.5)
    expect(svgOf(view.container)).toHaveAttribute("width", "400")
    view.unmount()
    expect(disconnect).toHaveBeenCalled()
  })
})

const DONUT = {
  kind: "donut",
  series: [{ data: [30, -5, 20, 0, 50] }],
  labels: ["A", "B", "C", "D", "E"],
}

const plotOf = (container: HTMLElement): HTMLElement => {
  const plot = container.querySelector<HTMLElement>('[data-slot="chart-plot"]')
  if (plot === null) throw new Error("no chart plot")
  return plot
}
const hitOf = (container: HTMLElement): Element => {
  const hit = q(container, "chart-hit")[0]
  if (hit === undefined) throw new Error("no hit rect")
  return hit
}
// The tooltip is in the overlay layer, outside the chart.
const tooltip = (): HTMLElement | null =>
  document.querySelector<HTMLElement>('[data-slot="chart-tooltip"]')
const tipTitle = (): string | undefined => texts(document.body, "chart-tooltip-title")[0]

describe("Chart donut", () => {
  it("draws the positive slices and the total in the centre with a bound caption", async () => {
    const view = await renderComponent(
      chart({ ...DONUT, donutLabel: { "@path": "/cap" } }, { cap: "Celkem" })
    )
    const slices = q(view.container, "chart-slice")
    expect(slices.map((s) => s.getAttribute("data-index"))).toEqual(["0", "2", "4"])
    expect(slices.map((s) => s.getAttribute("fill"))).toEqual([
      "var(--chart-1)",
      "var(--chart-3)",
      "var(--chart-5)",
    ])
    expect(slices[0]?.getAttribute("d")).toMatch(/^M .* A .* A .* Z$/)
    expect(texts(view.container, "chart-donut-total")).toEqual(["100"])
    expect(texts(view.container, "chart-donut-label")).toEqual(["Celkem"])
    expect(q(view.container, "chart-line")).toHaveLength(0)
    expect(q(view.container, "chart-tick")).toHaveLength(0)
    expect(screen.getByRole("img", { name: "Graf (prstencový), celkem 100" })).toBeInTheDocument()
    expectNoRenderErrors(view)

    await view.push([dataModel("/cap", "Součet")])
    await waitFor(() => expect(texts(view.container, "chart-donut-label")).toEqual(["Součet"]))
  })

  it("omits the caption without donutLabel and formats the total compactly", async () => {
    const view = await renderComponent(
      chart({ kind: "donut", series: [{ data: [1000, 500] }], yFormat: "currency" }),
      { locale: "en" }
    )
    expect(q(view.container, "chart-donut-label")).toHaveLength(0)
    expect(texts(view.container, "chart-donut-total")).toEqual([`CZK${NBSP}1.5k`])
    expect(
      screen.getByRole("img", { name: `donut chart, total CZK${NBSP}1,500.00` })
    ).toBeInTheDocument()
  })

  it("shows the empty text when no value is positive", async () => {
    const view = await renderComponent(chart({ kind: "donut", series: [{ data: [0, -2] }] }))
    expect(screen.getByText("Žádná data")).toBeInTheDocument()
    expect(view.container.querySelector("svg")).toBeNull()
    expect(q(view.container, "chart-table")).toHaveLength(0)
    expectNoRenderErrors(view)
  })
})

describe("Chart legend", () => {
  const legend = (container: HTMLElement) => texts(container, "chart-legend-item")

  it("is shown by default for several series and hidden for one", async () => {
    const two = await renderComponent(chart({ series: SERIES }))
    expect(legend(two.container)).toEqual(["A", "B"])
    const swatch = q(two.container, "chart-legend-item")[1]?.querySelector("span")
    expect(swatch).toHaveAttribute("aria-hidden", "true")
    expect(swatch?.getAttribute("style")).toContain("var(--chart-2)")
    two.unmount()
    const one = await renderComponent(chart({ series: [SERIES[0]] }))
    expect(q(one.container, "chart-legend")).toHaveLength(0)
  })

  it("follows an explicit showLegend", async () => {
    const on = await renderComponent(chart({ series: [SERIES[0]], showLegend: true }))
    expect(legend(on.container)).toEqual(["A"])
    on.unmount()
    const off = await renderComponent(chart({ series: SERIES, showLegend: false }))
    expect(q(off.container, "chart-legend")).toHaveLength(0)
    off.unmount()
    const donutOff = await renderComponent(chart({ ...DONUT, showLegend: false }))
    expect(q(donutOff.container, "chart-legend")).toHaveLength(0)
  })

  it("lists the positive donut slices with full values", async () => {
    const view = await renderComponent(
      chart({ kind: "donut", series: [{ data: [1500, 0, 250] }], labels: ["Praha"] })
    )
    expect(legend(view.container)).toEqual([`Praha1${NBSP}500`, "Položka 3250"])
  })

  it("names the series of the full example", async () => {
    const view = await renderComponent(full)
    expect(legend(view.container)).toEqual(["Online", "Retail", "Řada 3"])
  })
})

describe("Chart tooltip with the mouse", () => {
  it("shows every series at the hovered point with a guide and dots", async () => {
    const view = await renderComponent(
      chart({
        series: [
          { name: "A", data: [10, 20, 1500] },
          { name: "B", data: [5, 15] },
        ],
        labels: ["a", "b", "c"],
      })
    )
    expect(tooltip()).toBeNull()
    // jsdom rects are at 0, so clientX is the plot x: 599 is the right edge, the last point.
    fireEvent.mouseMove(hitOf(view.container), { clientX: 599, clientY: 50 })
    const tip = tooltip()
    expect(tip).toHaveAttribute("role", "tooltip")
    expect(tipTitle()).toBe("c")
    expect(texts(document.body, "chart-tooltip-row")).toEqual([`A1${NBSP}500`])
    expect(q(view.container, "chart-guide")).toHaveLength(1)
    expect(q(view.container, "chart-dot")).toHaveLength(1)

    fireEvent.mouseMove(hitOf(view.container), { clientX: 0, clientY: 50 })
    expect(tipTitle()).toBe("a")
    expect(texts(document.body, "chart-tooltip-row")).toEqual(["A10", "B5"])
    expect(q(view.container, "chart-dot")).toHaveLength(2)

    fireEvent.mouseLeave(plotOf(view.container))
    expect(tooltip()).toBeNull()
    expect(q(view.container, "chart-guide")).toHaveLength(0)
  })

  it("uses the band index for bars and draws no dots", async () => {
    const view = await renderComponent(chart({ kind: "bar", series: SERIES }))
    fireEvent.mouseMove(hitOf(view.container), { clientX: 590, clientY: 50 })
    expect(tipTitle()).toBe("Položka 3")
    expect(texts(document.body, "chart-tooltip-row")).toEqual(["A30", "B10"])
    expect(q(view.container, "chart-guide")).toHaveLength(1)
    expect(q(view.container, "chart-dot")).toHaveLength(0)
  })

  it("shows the slice label, value and share on a donut (cs and en)", async () => {
    const cs = await renderComponent(chart(DONUT))
    const slice = q(cs.container, "chart-slice")[0]
    if (slice === undefined) throw new Error("no slice")
    fireEvent.mouseMove(slice, { clientX: 300, clientY: 20 })
    expect(tipTitle()).toBe("A")
    expect(texts(document.body, "chart-tooltip-row")).toEqual([`3030${NBSP}%`])
    expect(slice.getAttribute("transform")).toMatch(/^translate\(/)
    cs.unmount()

    const en = await renderComponent(chart(DONUT), { locale: "en" })
    const last = q(en.container, "chart-slice")[2]
    if (last === undefined) throw new Error("no slice")
    fireEvent.mouseMove(last, { clientX: 300, clientY: 200 })
    expect(tipTitle()).toBe("E")
    expect(texts(document.body, "chart-tooltip-row")).toEqual(["5050%"])
  })
})

describe("Chart tooltip with the keyboard", () => {
  it("opens on focus and follows the arrow keys, Home, End and Escape", async () => {
    const user = userEvent.setup()
    const view = await renderComponent(chart({ series: SERIES, labels: ["a", "b", "c"] }))
    await user.tab()
    const plot = plotOf(view.container)
    expect(plot).toHaveFocus()
    expect(plot).toHaveAttribute("role", "group")
    expect(plot).toHaveAccessibleName("Graf (spojnicový). Hodnoty procházejte šipkami.")
    const tip = tooltip()
    expect(tipTitle()).toBe("a")
    expect(plot).toHaveAttribute("aria-describedby", tip?.id)
    expect(plot).toHaveAccessibleDescription("a A10 B5")
    expect(q(view.container, "chart-guide")).toHaveLength(1)

    await user.keyboard("{ArrowRight}")
    expect(tipTitle()).toBe("b")
    await user.keyboard("{End}")
    expect(tipTitle()).toBe("c")
    await user.keyboard("{ArrowRight}")
    expect(tipTitle()).toBe("c")
    await user.keyboard("{ArrowUp}")
    expect(tipTitle()).toBe("b")
    await user.keyboard("{Home}")
    expect(tipTitle()).toBe("a")
    await user.keyboard("{ArrowLeft}")
    expect(tipTitle()).toBe("a")
    await user.keyboard("{ArrowDown}")
    expect(tipTitle()).toBe("b")

    await user.keyboard("{Escape}")
    expect(tooltip()).toBeNull()
    expect(plot).not.toHaveAttribute("aria-describedby")
    await user.keyboard("{ArrowRight}")
    expect(tipTitle()).toBe("a")

    await user.tab()
    expect(plot).not.toHaveFocus()
    expect(tooltip()).toBeNull()
  })

  it("steps over the positive donut slices only", async () => {
    const user = userEvent.setup()
    const view = await renderComponent(chart(DONUT), { locale: "en" })
    await user.tab()
    expect(plotOf(view.container)).toHaveAccessibleName(
      "donut chart. Use the arrow keys to browse the values."
    )
    expect(tipTitle()).toBe("A")
    await user.keyboard("{ArrowRight}")
    expect(tipTitle()).toBe("C")
    await user.keyboard("{ArrowRight}")
    expect(tipTitle()).toBe("E")
    await user.keyboard("{ArrowRight}")
    expect(tipTitle()).toBe("E")
    await user.keyboard("{Home}")
    expect(tipTitle()).toBe("A")
    const active = q(view.container, "chart-slice").filter((s) => s.hasAttribute("transform"))
    expect(active.map((s) => s.getAttribute("data-index"))).toEqual(["0"])
  })

  it("has no axe violations with the tooltip open", async () => {
    const user = userEvent.setup()
    const view = await renderComponent(full)
    await user.tab()
    expect(tooltip()).not.toBeNull()
    expect(await axe(view.container)).toHaveNoViolations()
  })
})

describe("Chart sr-only data table", () => {
  const rows = (container: HTMLElement): string[][] =>
    [...container.querySelectorAll('[data-slot="chart-table"] tr')].map((tr) =>
      [...tr.children].map((c) => c.textContent ?? "")
    )

  it("lists every value of every series in cs", async () => {
    const view = await renderComponent(
      chart({
        series: [
          { name: "A", data: [1500, 20, 30] },
          { name: "B", data: [5] },
        ],
        labels: ["a"],
      })
    )
    const table = q(view.container, "chart-table")[0]
    expect(table).toHaveClass("sr-only")
    expect(table?.querySelector("caption")).toHaveTextContent("Graf (spojnicový)")
    expect(rows(view.container)).toEqual([
      ["Popisek", "A", "B"],
      ["a", `1${NBSP}500`, "5"],
      ["Položka 2", "20", ""],
      ["Položka 3", "30", ""],
    ])
    const headers = [...(table?.querySelectorAll("th") ?? [])].map((th) => th.getAttribute("scope"))
    expect(headers).toEqual(["col", "col", "col", "row", "row", "row"])
  })

  it("uses English headers and full-precision currency", async () => {
    const view = await renderComponent(
      chart({ kind: "bar", series: [{ data: [1234.5] }], yFormat: "currency", currency: "EUR" }),
      { locale: "en" }
    )
    expect(q(view.container, "chart-table")[0]?.querySelector("caption")).toHaveTextContent(
      "bar chart"
    )
    expect(rows(view.container)).toEqual([
      ["Label", "Series 1"],
      ["Item 1", `EUR${NBSP}1,234.50`],
    ])
  })

  it("lists every donut value with its share, zeros included", async () => {
    const cs = await renderComponent(chart(DONUT))
    expect(q(cs.container, "chart-table")[0]?.querySelector("caption")).toHaveTextContent(
      "Graf (prstencový), celkem 100"
    )
    expect(rows(cs.container)).toEqual([
      ["Popisek", "Hodnota", "Podíl"],
      ["A", "30", `30${NBSP}%`],
      ["B", "0", `0${NBSP}%`],
      ["C", "20", `20${NBSP}%`],
      ["D", "0", `0${NBSP}%`],
      ["E", "50", `50${NBSP}%`],
    ])
    cs.unmount()
    const en = await renderComponent(chart({ kind: "donut", series: [{ data: [1, 2] }] }), {
      locale: "en",
    })
    expect(rows(en.container)).toEqual([
      ["Label", "Value", "Share"],
      ["Item 1", "1", "33.3%"],
      ["Item 2", "2", "66.7%"],
    ])
  })

  it("has no axe violations for the donut with its legend and table", async () => {
    const view = await renderComponent(chart({ ...DONUT, donutLabel: "Celkem" }))
    expect(q(view.container, "chart-legend")).toHaveLength(1)
    expect(await axe(view.container)).toHaveNoViolations()
  })
})
