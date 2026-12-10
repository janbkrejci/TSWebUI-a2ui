/// <reference types="node" />
import { readFileSync } from "node:fs"
import { act } from "@testing-library/react"
import { expectNoRenderErrors } from "@tswebui/renderer/react/testing"
import { schema } from "@tswebui/schemas/components/Progress/schema"
import { formatPercent } from "@tswebui/schemas/runtime/format"
import { TONES } from "@tswebui/schemas/schema/common"
import { compileComponentSchema } from "@tswebui/schemas/schema/testing"
import { describe, expect, it } from "vitest"
import { axe } from "vitest-axe"
import { setLocale } from "../../runtime/locale"
import { translate } from "../../runtime/strings"
import { examplePath } from "../../testing/examplePath"
import { renderComponent } from "../../testing/renderComponent"
import ProgressDefinition from "./index"
import { clampFraction, PROGRESS_TONE_CLASSES } from "./Progress"

type Message = {
  updateComponents?: { components: { component: string; [prop: string]: unknown }[] }
  [key: string]: unknown
}

// JSON files are outside the tsconfig file list, so the examples are read with fs.
const loadExample = (name: string): Message[] =>
  JSON.parse(readFileSync(examplePath("Progress", name), "utf8")) as Message[]

const minimal = loadExample("minimal")
const full = loadExample("full")

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
const SURFACE = "progress"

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
  surface([{ id: "root", component: "Progress", ...props }], data)

function query(container: HTMLElement, selector: string): HTMLElement {
  const el = container.querySelector<HTMLElement>(selector)
  if (el === null) throw new Error(`nothing matches ${selector}`)
  return el
}

const root = (c: HTMLElement) => query(c, '[data-slot="progress"]')
const bar = (c: HTMLElement) => query(c, '[role="progressbar"]')
const indicator = (c: HTMLElement) => query(c, '[data-slot="progress-indicator"]')
const valueText = (c: HTMLElement) => c.querySelector<HTMLElement>('[data-slot="progress-value"]')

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
  throw new Error("Progress props not found in schema")
}

const HARD_CODED_COLOUR =
  /^(bg|text|border)-(red|blue|green|amber|yellow|orange|emerald|sky|gray|slate|zinc|neutral|stone|lime|teal|cyan|indigo|violet|purple|pink|rose|white|black)(-|\/|$)|\[(#|oklch|rgb|hsl)/

const PROPS = ["value", "indeterminate", "label", "tone", "showValue"]

describe("Progress definition and schema", () => {
  it("is a valid definition named after its folder", () => {
    expect(ProgressDefinition.name).toBe("Progress")
    expect(typeof ProgressDefinition.impl).toBe("function")
  })

  it("matches the C48 props table", () => {
    const part = propsPart(JSON.parse(JSON.stringify(schema)))
    const props = part.properties ?? {}
    for (const name of PROPS) expect(part.required ?? []).not.toContain(name)
    expect(props.value?.default).toBe(0)
    expect(props.indeterminate?.default).toBe(false)
    expect(props.label?.default).toBeUndefined()
    expect(props.tone?.default).toBe("info")
    expect(props.tone?.enum).toEqual([...TONES])
    expect(props.showValue?.default).toBe(false)
    for (const name of PROPS) expect(props[name]?.description, name).toMatch(/\S/)
  })

  it("rejects the OB accent tone, a non-boolean showValue and unknown props", () => {
    const validate = compileComponentSchema(schema)
    expect(validate({ id: "root", component: "Progress", tone: "accent" })).toBe(false)
    expect(validate({ id: "root", component: "Progress", showValue: "yes" })).toBe(false)
    expect(validate({ id: "root", component: "Progress", max: 10 })).toBe(false)
  })
})

describe("Progress examples", () => {
  it("renders the minimal example with the fallback name", async () => {
    const view = await renderComponent(minimal)
    const el = bar(view.container)
    expect(el).toHaveAttribute("aria-valuenow", "40")
    expect(el).toHaveAttribute("aria-label", translate("cs", "common.loading"))
    expect(view.container.querySelector('[data-slot="progress-label"]')).toBeNull()
    expect(indicator(view.container)).toHaveClass("bg-info")
    expectNoRenderErrors(view)
  })

  it("renders the full example with label, percent and tone", async () => {
    const view = await renderComponent(full)
    const el = bar(view.container)
    expect(el).toHaveAttribute("aria-valuenow", "42")
    const label = query(view.container, '[data-slot="progress-label"]')
    expect(label).toHaveTextContent("Uploading files")
    expect(el).toHaveAttribute("aria-labelledby", label.id)
    expect(el).not.toHaveAttribute("aria-label")
    expect(valueText(view.container)?.textContent).toBe(formatPercent(0.42, "cs-CZ", 0))
    expect(indicator(view.container)).toHaveClass("bg-success")
    expectNoRenderErrors(view)
  })
})

describe("Progress behaviour (C48 AT)", () => {
  it.each([
    [-0.5, "0", "0%"],
    [0, "0", "0%"],
    [0.426, "43", "42.6%"],
    [1, "100", "100%"],
    [1.7, "100", "100%"],
    ["0.5", "0", "0%"],
    [null, "0", "0%"],
  ] as const)("AT clamps bound value %j", async (value, now, width) => {
    const view = await renderComponent(single({ value: { "@path": "/p" } }, { p: value }))
    expect(bar(view.container)).toHaveAttribute("aria-valuenow", now)
    expect(indicator(view.container).style.width).toBe(width)
    expectNoRenderErrors(view)
  })

  it("AT clamps literal values", async () => {
    const view = await renderComponent(single({ value: 2.5 }))
    expect(bar(view.container)).toHaveAttribute("aria-valuenow", "100")
    expectNoRenderErrors(view)
  })

  it("AT a missing bound path counts as 0", async () => {
    const view = await renderComponent(single({ value: { "@path": "/missing" } }, {}))
    expect(bar(view.container)).toHaveAttribute("aria-valuenow", "0")
    expect(indicator(view.container).style.width).toBe("0%")
    expectNoRenderErrors(view)
  })

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, undefined, {}, "1"])(
    "AT clampFraction(%s) is 0",
    (value) => {
      expect(clampFraction(value)).toBe(0)
    }
  )

  it("clampFraction keeps fractions and clamps the range", () => {
    expect(clampFraction(0.3)).toBe(0.3)
    expect(clampFraction(-1)).toBe(0)
    expect(clampFraction(5)).toBe(1)
  })

  it.each([
    ["cs", "42 %"],
    ["en", "42%"],
  ] as const)("AT percent text in %s", async (locale, text) => {
    const view = await renderComponent(single({ value: 0.42, showValue: true }), { locale })
    expect(valueText(view.container)?.textContent).toBe(text)
    expectNoRenderErrors(view)
  })

  it("AT percent text rounds like formatPercent", async () => {
    const view = await renderComponent(single({ value: 0.425, showValue: true }), {
      locale: "en",
    })
    expect(valueText(view.container)?.textContent).toBe(formatPercent(0.425, "en-GB", 0))
  })

  it("AT percent text follows a live locale switch", async () => {
    const view = await renderComponent(single({ value: 0.42, showValue: true }), { locale: "cs" })
    expect(valueText(view.container)?.textContent).toBe("42 %")
    act(() => setLocale("en"))
    expect(valueText(view.container)?.textContent).toBe("42%")
  })

  it.each([{ showValue: false }, {}])("AT no percent text for %j", async (props) => {
    const view = await renderComponent(single({ value: 0.42, ...props }))
    expect(valueText(view.container)).toBeNull()
  })

  it("AT indeterminate omits aria-valuenow, percent and width", async () => {
    const view = await renderComponent(
      single({ indeterminate: true, value: 0.5, showValue: true, label: "Working" })
    )
    const el = bar(view.container)
    expect(el).not.toHaveAttribute("aria-valuenow")
    expect(el).toHaveAttribute("aria-valuemin", "0")
    expect(el).toHaveAttribute("aria-valuemax", "100")
    expect(valueText(view.container)).toBeNull()
    const ind = indicator(view.container)
    expect(ind.style.width).toBe("")
    expect(ind).toHaveClass("animate-pulse", "motion-reduce:animate-none")
    expect(root(view.container).dataset.indeterminate).toBe("true")
    expectNoRenderErrors(view)
  })

  it("AT a bound indeterminate toggles back to a determinate bar", async () => {
    const view = await renderComponent(
      single({ indeterminate: { "@path": "/busy" }, value: 0.3 }, { busy: true })
    )
    expect(bar(view.container)).not.toHaveAttribute("aria-valuenow")
    await view.push([dataModel("/busy", false)])
    expect(bar(view.container)).toHaveAttribute("aria-valuenow", "30")
    expect(indicator(view.container)).not.toHaveClass("animate-pulse")
    expect(root(view.container).dataset.indeterminate).toBeUndefined()
    expectNoRenderErrors(view)
  })

  it.each(TONES)("AT tone %s uses token classes", async (tone) => {
    const view = await renderComponent(single({ value: 0.5, tone }))
    const ind = indicator(view.container)
    expect(ind).toHaveClass(PROGRESS_TONE_CLASSES[tone])
    expect(root(view.container).dataset.tone).toBe(tone)
    const all = [...view.container.querySelectorAll("*")].flatMap((e) => [...e.classList])
    expect(all.filter((c) => HARD_CODED_COLOUR.test(c))).toEqual([])
    expectNoRenderErrors(view)
  })

  it("AT the default tone is info", async () => {
    const view = await renderComponent(single({ value: 0.5 }))
    expect(root(view.container).dataset.tone).toBe("info")
    expect(indicator(view.container)).toHaveClass("bg-info")
  })

  it("AT the tone class map contains no hard-coded colours", () => {
    for (const tone of TONES) {
      const bad = PROGRESS_TONE_CLASSES[tone].split(" ").filter((c) => HARD_CODED_COLOUR.test(c))
      expect(bad, tone).toEqual([])
    }
  })

  it("AT a bound value and label update after updateDataModel", async () => {
    const view = await renderComponent(
      single(
        { value: { "@path": "/p" }, label: { "@path": "/l" }, showValue: true },
        { p: 0.2, l: "A" }
      ),
      { locale: "en" }
    )
    expect(bar(view.container)).toHaveAttribute("aria-valuenow", "20")
    expect(indicator(view.container).style.width).toBe("20%")
    expect(valueText(view.container)?.textContent).toBe("20%")
    expect(query(view.container, '[data-slot="progress-label"]')).toHaveTextContent("A")
    await view.push([dataModel("/p", 0.7), dataModel("/l", "B")])
    expect(bar(view.container)).toHaveAttribute("aria-valuenow", "70")
    expect(indicator(view.container).style.width).toBe("70%")
    expect(valueText(view.container)?.textContent).toBe("70%")
    expect(query(view.container, '[data-slot="progress-label"]')).toHaveTextContent("B")
    expectNoRenderErrors(view)
  })
})

// architecture.md §10.2: (2) bound read is covered by the AT above; (3) two-way write, (4) actions
// and (5) checks do not apply (Progress has no 2W prop, no action and is not Checkable).
describe("Progress §10.2", () => {
  it("dispatches nothing on click (no actions)", async () => {
    const view = await renderComponent(single({ value: 0.5 }))
    await view.user.click(bar(view.container))
    expect(view.dispatched).toEqual([])
  })

  it("is a non-focusable progressbar named by its label", async () => {
    const view = await renderComponent(single({ value: 0.5, label: "Upload" }))
    const el = bar(view.container)
    expect(el).not.toHaveAttribute("tabindex")
    expect(el).toHaveAccessibleName("Upload")
  })

  it("accessibility.label overrides the visible label", async () => {
    const view = await renderComponent(
      single({ value: 0.5, label: "Upload", "@accessibility": { label: "File upload" } })
    )
    const el = bar(view.container)
    expect(el).toHaveAttribute("aria-label", "File upload")
    expect(el).not.toHaveAttribute("aria-labelledby")
  })

  it.each(["cs", "en"] as const)("falls back to common.loading in %s", async (locale) => {
    const view = await renderComponent(single({}), { locale })
    expect(bar(view.container)).toHaveAccessibleName(translate(locale, "common.loading"))
  })

  it.each([
    ["minimal", {}],
    ["full", { value: 0.42, label: "Uploading files", tone: "success", showValue: true }],
    ["indeterminate", { indeterminate: true, label: "Working" }],
  ] as const)("has no axe violations (%s)", async (_name, props) => {
    const view = await renderComponent(single(props))
    expect(await axe(view.container)).toHaveNoViolations()
    expectNoRenderErrors(view)
  })
})
