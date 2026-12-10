/// <reference types="node" />
import { readFileSync } from "node:fs"
import { act } from "@testing-library/react"
import { expectNoRenderErrors } from "@tswebui/renderer/react/testing"
import { STAT_FORMATS, schema } from "@tswebui/schemas/components/Stat/schema"
import { formatCurrency, formatNumber, formatPercent } from "@tswebui/schemas/runtime/format"
import { compileComponentSchema } from "@tswebui/schemas/schema/testing"
import { afterEach, describe, expect, it } from "vitest"
import { setLocale } from "../../runtime/locale"
import { translate } from "../../runtime/strings"
import { examplePath } from "../../testing/examplePath"
import { renderComponent } from "../../testing/renderComponent"
import StatDefinition from "./index"
import {
  DELTA_TONE_CLASSES,
  deltaDirection,
  formatStatValue,
  STAT_EMPTY,
  sparkGeometry,
  sparkValues,
} from "./Stat"

type Message = {
  updateComponents?: { components: { component: string; [prop: string]: unknown }[] }
  [key: string]: unknown
}

// JSON files are outside the tsconfig file list, so the examples are read with fs.
const loadExample = (name: string): Message[] =>
  JSON.parse(readFileSync(examplePath("Stat", name), "utf8")) as Message[]

const minimal = loadExample("minimal")
const full = loadExample("full")

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
const SURFACE = "stat"
const NBSP = " "

const dataModel = (path: string, value: unknown) => ({
  version: "1.0",
  updateDataModel: { surfaceId: SURFACE, path, value },
})

function surface(components: readonly Record<string, unknown>[], data?: Record<string, unknown>) {
  const messages: unknown[] = [
    { version: "1.0", createSurface: { surfaceId: SURFACE, catalogId: CATALOG_ID } },
    { version: "1.0", updateComponents: { surfaceId: SURFACE, components } },
  ]
  if (data !== undefined) messages.push(dataModel("/", data))
  return messages
}

const single = (props: Record<string, unknown>, data?: Record<string, unknown>) =>
  surface([{ id: "root", component: "Stat", label: "Orders", value: 1, ...props }], data)

function query(container: HTMLElement, selector: string): HTMLElement {
  const el = container.querySelector<HTMLElement>(selector)
  if (el === null) throw new Error(`nothing matches ${selector}`)
  return el
}

const valueEl = (c: HTMLElement) => query(c, '[data-slot="stat-value"]')
const deltaEl = (c: HTMLElement) => c.querySelector<HTMLElement>('[data-slot="stat-delta"]')
const sparkEl = (c: HTMLElement) => c.querySelector<SVGElement>('[data-slot="stat-spark"]')
const srText = (c: HTMLElement) => deltaEl(c)?.querySelector(".sr-only")?.textContent?.trim()

type PropJson = { description?: string; default?: unknown; enum?: unknown[] }
type SchemaJson = { required?: string[]; properties?: Record<string, PropJson> }

/** Finds the object part of the component schema that declares `value`. */
function propsPart(node: unknown): SchemaJson {
  const queue: unknown[] = [node]
  while (queue.length > 0) {
    const current = queue.shift()
    if (current === null || typeof current !== "object") continue
    const obj = current as SchemaJson & { allOf?: unknown[] }
    if (obj.properties?.value !== undefined) return obj
    if (Array.isArray(obj.allOf)) queue.push(...obj.allOf)
  }
  throw new Error("Stat props not found in schema")
}

const HARD_CODED_COLOUR =
  /^(bg|text|border|fill|stroke)-(red|blue|green|amber|yellow|orange|emerald|sky|gray|slate|zinc|neutral|stone|lime|teal|cyan|indigo|violet|purple|pink|rose|white|black)(-|\/|$)|\[(#|oklch|rgb|hsl)/

const PROPS = ["label", "value", "format", "currency", "delta", "hint", "spark"]

afterEach(() => {
  setLocale("cs")
})

describe("Stat definition and schema", () => {
  it("is a valid definition named after its folder", () => {
    expect(StatDefinition.name).toBe("Stat")
    expect(typeof StatDefinition.impl).toBe("function")
  })

  it("matches the C40 props table", () => {
    const part = propsPart(JSON.parse(JSON.stringify(schema)))
    const props = part.properties ?? {}
    expect(part.required ?? []).toEqual(expect.arrayContaining(["label", "value"]))
    for (const name of ["format", "currency", "delta", "hint", "spark"])
      expect(part.required ?? []).not.toContain(name)
    expect(props.currency?.default).toBe("CZK")
    expect(props.format?.enum).toEqual([...STAT_FORMATS])
    expect(props.format?.default).toBeUndefined()
    for (const name of PROPS) expect(props[name]?.description, name).toMatch(/\S/)
  })

  it("accepts spark as a list or a binding and rejects bad props", () => {
    const validate = compileComponentSchema(schema)
    const base = { id: "root", component: "Stat", label: "A", value: 1 }
    expect(validate({ ...base, spark: [1, 2, 3] })).toBe(true)
    expect(validate({ ...base, spark: { "@path": "/t" } })).toBe(true)
    expect(validate({ ...base, spark: ["a"] })).toBe(false)
    expect(validate({ ...base, format: "bogus" })).toBe(false)
    expect(validate({ id: "root", component: "Stat", value: 1 })).toBe(false)
    expect(validate({ id: "root", component: "Stat", label: "A" })).toBe(false)
  })

  it("the delta class map contains no hard-coded colours", () => {
    for (const cls of Object.values(DELTA_TONE_CLASSES)) {
      expect(cls.split(" ").filter((c) => HARD_CODED_COLOUR.test(c))).toEqual([])
    }
  })
})

describe("Stat examples", () => {
  it("renders the minimal example", async () => {
    const view = await renderComponent(minimal)
    expect(query(view.container, '[data-slot="stat-label"]')).toHaveTextContent("Orders")
    expect(valueEl(view.container).textContent).toBe(formatNumber(1284, "cs-CZ"))
    expect(deltaEl(view.container)).toBeNull()
    expect(sparkEl(view.container)).toBeNull()
    expect(view.container.querySelector('[data-slot="stat-hint"]')).toBeNull()
    expectNoRenderErrors(view)
  })

  it("renders the full example", async () => {
    const view = await renderComponent(full)
    expect(valueEl(view.container).textContent).toBe(formatCurrency(48290.5, "cs-CZ", "EUR"))
    expect(valueEl(view.container).textContent).toContain("EUR")
    expect(deltaEl(view.container)?.dataset.direction).toBe("up")
    expect(query(view.container, '[data-slot="stat-hint"]')).toHaveTextContent("vs. last month")
    expect(sparkEl(view.container)).not.toBeNull()
    const all = [...view.container.querySelectorAll("*")].flatMap((e) => [...e.classList])
    expect(all.filter((c) => HARD_CODED_COLOUR.test(c))).toEqual([])
    expectNoRenderErrors(view)
  })
})

describe("Stat AT: delta directions and formatting", () => {
  it.each([
    [0.1, "up"],
    [-0.05, "down"],
    [0, "zero"],
    [-0, "zero"],
    [Number.NaN, null],
    [Number.POSITIVE_INFINITY, null],
    ["0.1", null],
    [null, null],
    [undefined, null],
  ] as const)("deltaDirection(%s) is %s", (delta, dir) => {
    expect(deltaDirection(delta)).toBe(dir)
  })

  it("an increase shows the up chip in cs", async () => {
    const view = await renderComponent(single({ delta: 0.124 }))
    const chip = deltaEl(view.container)
    expect(chip?.dataset.direction).toBe("up")
    expect(chip).toHaveClass("text-success")
    expect(chip?.querySelector("svg")).not.toBeNull()
    expect(srText(view.container)).toBe(translate("cs", "stat.increase"))
    expect(chip?.textContent).toContain(formatPercent(0.124, "cs-CZ", 0))
    expect(chip?.textContent).toContain(`12${NBSP}%`)
    expectNoRenderErrors(view)
  })

  it("an increase shows the en percent and string", async () => {
    const view = await renderComponent(single({ delta: 0.124 }), { locale: "en" })
    expect(deltaEl(view.container)?.textContent).toContain("12%")
    expect(srText(view.container)).toBe(translate("en", "stat.increase"))
  })

  it.each(["cs", "en"] as const)("a decrease shows the absolute value in %s", async (locale) => {
    const view = await renderComponent(single({ delta: -0.05 }), { locale })
    const chip = deltaEl(view.container)
    expect(chip?.dataset.direction).toBe("down")
    expect(chip).toHaveClass("text-destructive")
    expect(srText(view.container)).toBe(translate(locale, "stat.decrease"))
    expect(chip?.textContent).toContain(formatPercent(0.05, locale === "cs" ? "cs-CZ" : "en-GB"))
    expect(chip?.textContent).not.toContain("-")
    expect(chip?.textContent).not.toContain("−")
  })

  it("a zero delta is muted without sr-only text", async () => {
    const view = await renderComponent(single({ delta: 0 }))
    const chip = deltaEl(view.container)
    expect(chip?.dataset.direction).toBe("zero")
    expect(chip).toHaveClass("text-muted-foreground")
    expect(chip?.textContent).toBe(`0${NBSP}%`)
    expect(chip?.querySelector(".sr-only")).toBeNull()
    expect(chip?.querySelector("svg")).not.toBeNull()
  })

  it("no delta hides the chip", async () => {
    const view = await renderComponent(single({}))
    expect(deltaEl(view.container)).toBeNull()
  })

  it("a bound delta re-renders after updateDataModel", async () => {
    const view = await renderComponent(single({ delta: { "@path": "/d" } }, { d: 0.2 }))
    expect(deltaEl(view.container)?.dataset.direction).toBe("up")
    await view.push([dataModel("/d", -0.3)])
    expect(deltaEl(view.container)?.dataset.direction).toBe("down")
    await view.push([dataModel("/d", "x")])
    expect(deltaEl(view.container)).toBeNull()
    expectNoRenderErrors(view)
  })
})

describe("Stat AT: sparkline guard", () => {
  it("sparkValues keeps finite numbers only", () => {
    expect(sparkValues([1, "x", null, Number.NaN, Number.POSITIVE_INFINITY, 2])).toEqual([1, 2])
    expect(sparkValues("1,2")).toEqual([])
    expect(sparkValues(undefined)).toEqual([])
    expect(sparkValues({ 0: 1, 1: 2 })).toEqual([])
  })

  it("needs at least two values", () => {
    expect(sparkGeometry([])).toBeNull()
    expect(sparkGeometry([5])).toBeNull()
  })

  it("computes the Omnibus geometry", () => {
    expect(sparkGeometry([0, 10])).toEqual({
      line: "2.0,26.0 98.0,2.0",
      area: "2.0,26.0 2.0,26.0 98.0,2.0 98.0,26.0",
    })
  })

  it("draws a constant series at mid-height", () => {
    const geo = sparkGeometry([3, 3, 3])
    const ys = geo?.line.split(" ").map((p) => p.split(",")[1])
    expect(ys).toEqual(["14.0", "14.0", "14.0"])
  })

  it("does not render with fewer than two finite values", async () => {
    const view = await renderComponent(single({ spark: { "@path": "/s" } }, { s: [1, "a", null] }))
    expect(sparkEl(view.container)).toBeNull()
    expectNoRenderErrors(view)
  })

  it("renders a decorative stretched svg", async () => {
    const view = await renderComponent(single({ spark: [1, 2] }))
    const svg = sparkEl(view.container)
    expect(svg).not.toBeNull()
    expect(svg).toHaveAttribute("viewBox", "0 0 100 28")
    expect(svg).toHaveAttribute("preserveAspectRatio", "none")
    expect(svg).toHaveAttribute("aria-hidden", "true")
    expect(svg?.querySelector("polyline")).toHaveAttribute("vector-effect", "non-scaling-stroke")
    expect(svg?.querySelector("polygon")).not.toBeNull()
    expectNoRenderErrors(view)
  })

  it("a bound spark updates through updateDataModel", async () => {
    const view = await renderComponent(single({ spark: { "@path": "/s" } }, { s: [1] }))
    expect(sparkEl(view.container)).toBeNull()
    await view.push([dataModel("/s", [0, 10])])
    expect(sparkEl(view.container)?.querySelector("polyline")).toHaveAttribute(
      "points",
      "2.0,26.0 98.0,2.0"
    )
    expectNoRenderErrors(view)
  })
})

describe("Stat AT: value formats cs/en", () => {
  it.each(["cs-CZ", "en-GB"] as const)("formatStatValue in %s", (locale) => {
    expect(formatStatValue(1234.5, undefined, undefined, locale)).toBe(formatNumber(1234.5, locale))
    expect(formatStatValue(1234.5, "number", undefined, locale)).toBe(formatNumber(1234.5, locale))
    expect(formatStatValue(10, "currency", undefined, locale)).toContain("CZK")
    expect(formatStatValue(10, "currency", "", locale)).toContain("CZK")
    expect(formatStatValue(10, "currency", "EUR", locale)).toBe(formatCurrency(10, locale, "EUR"))
    expect(formatStatValue(10, "currency", "nope", locale)).toContain("CZK")
    expect(formatStatValue(0.42, "percent", undefined, locale)).toBe(formatPercent(0.42, locale))
    expect(formatStatValue(1234.5, "text", undefined, locale)).toBe("1234.5")
    expect(formatStatValue(1234.5, "bogus", undefined, locale)).toBe(formatNumber(1234.5, locale))
    expect(formatStatValue("N/A", "number", undefined, locale)).toBe("N/A")
    expect(formatStatValue(true, undefined, undefined, locale)).toBe("true")
    for (const empty of [null, undefined, "", Number.NaN, Number.NEGATIVE_INFINITY, {}, [1]]) {
      expect(formatStatValue(empty, "number", undefined, locale)).toBe(STAT_EMPTY)
    }
  })

  it("matches the expected cs and en texts", () => {
    expect(formatStatValue(1234.5, undefined, undefined, "cs-CZ")).toBe(`1${NBSP}234,5`)
    expect(formatStatValue(1234.5, undefined, undefined, "en-GB")).toBe("1,234.5")
    expect(formatStatValue(0.42, "percent", undefined, "cs-CZ")).toBe(`42${NBSP}%`)
    expect(formatStatValue(0.42, "percent", undefined, "en-GB")).toBe("42%")
  })

  it("an empty bound value shows the em dash", async () => {
    const view = await renderComponent(single({ value: { "@path": "/missing" } }, {}))
    expect(valueEl(view.container).textContent).toBe("—")
    expectNoRenderErrors(view)
  })

  it("follows a live locale switch", async () => {
    const view = await renderComponent(single({ value: { "@path": "/v" } }, { v: 1234.5 }))
    expect(valueEl(view.container).textContent).toBe(`1${NBSP}234,5`)
    act(() => setLocale("en"))
    expect(valueEl(view.container).textContent).toBe("1,234.5")
  })
})

// architecture.md §10.2: (2) bound read is covered here and above; (3) two-way write, (4) actions
// and (5) checks do not apply: Stat has no 2W prop, no action and is not Checkable.
describe("Stat §10.2", () => {
  it("bound label, value and hint update after updateDataModel", async () => {
    const view = await renderComponent(
      single(
        { label: { "@path": "/l" }, value: { "@path": "/v" }, hint: { "@path": "/h" } },
        { l: "A", v: 1, h: "H1" }
      ),
      { locale: "en" }
    )
    expect(query(view.container, '[data-slot="stat-label"]')).toHaveTextContent("A")
    expect(valueEl(view.container).textContent).toBe("1")
    expect(query(view.container, '[data-slot="stat-hint"]')).toHaveTextContent("H1")
    await view.push([dataModel("/l", "B"), dataModel("/v", 2000), dataModel("/h", "H2")])
    expect(query(view.container, '[data-slot="stat-label"]')).toHaveTextContent("B")
    expect(valueEl(view.container).textContent).toBe("2,000")
    expect(query(view.container, '[data-slot="stat-hint"]')).toHaveTextContent("H2")
    expectNoRenderErrors(view)
  })

  it("has nothing focusable and dispatches nothing on click", async () => {
    const view = await renderComponent(full)
    const root = query(view.container, '[data-slot="stat"]')
    expect(root.querySelectorAll("[tabindex], button, input, a, select, textarea")).toHaveLength(0)
    await view.user.click(root)
    expect(view.dispatched).toEqual([])
  })
})
