/// <reference types="node" />
/**
 * Stepper (catalog.md C41) tests, architecture.md §10.2.
 *
 * Not applicable to this read-only component: two-way writes (point 3), actions (point 4) and
 * checks (point 5) — the schema has none. Keyboard: there is nothing focusable (asserted below).
 * Library strings: none (the done step's screen-reader text is only its number), so the cs/en
 * test asserts that the output does not depend on the locale.
 */
import { readFileSync } from "node:fs"
import { within } from "@testing-library/react"
import { expectNoRenderErrors } from "@tswebui/renderer/react/testing"
import { schema } from "@tswebui/schemas/components/Stepper/schema"
import { compileComponentSchema } from "@tswebui/schemas/schema/testing"
import { afterEach, describe, expect } from "vitest"
import { axe } from "vitest-axe"
import { setLocale } from "../../runtime/locale"
import { examplePath } from "../../testing/examplePath"
import { renderComponent } from "../../testing/renderComponent"
import { guardTestBodies, it } from "../../testing/testGuard"
import StepperDefinition from "./index"
import {
  normalizeActive,
  STATE_CIRCLE_CLASSES,
  STATE_TITLE_CLASSES,
  type StepState,
  stepState,
} from "./Stepper"

type Message = {
  updateComponents?: { components: { component: string; [prop: string]: unknown }[] }
  [key: string]: unknown
}

// JSON files are outside the tsconfig file list, so the examples are read with fs.
const loadExample = (name: string): Message[] =>
  JSON.parse(readFileSync(examplePath("Stepper", name), "utf8")) as Message[]

const minimal = loadExample("minimal")
const full = loadExample("full")

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
const SURFACE = "stepper"
const THREE = [{ title: "A" }, { title: "B" }, { title: "C" }]

const dataModel = (path: string, value: unknown) => ({
  version: "1.0",
  updateDataModel: { surfaceId: SURFACE, path, value },
})

function surface(props: Record<string, unknown>, data?: Record<string, unknown>) {
  const messages: unknown[] = [
    { version: "1.0", createSurface: { surfaceId: SURFACE, catalogId: CATALOG_ID } },
    {
      version: "1.0",
      updateComponents: {
        surfaceId: SURFACE,
        components: [{ id: "root", component: "Stepper", steps: THREE, ...props }],
      },
    },
  ]
  if (data !== undefined) messages.push(dataModel("/", data))
  return messages
}

const stepEls = (c: HTMLElement) => [
  ...c.querySelectorAll<HTMLElement>('[data-slot="stepper-step"]'),
]
const states = (c: HTMLElement) => stepEls(c).map((e) => e.dataset.state)
const circles = (c: HTMLElement) => [
  ...c.querySelectorAll<HTMLElement>('[data-slot="stepper-circle"]'),
]
const titles = (c: HTMLElement) =>
  [...c.querySelectorAll('[data-slot="stepper-title"]')].map((e) => e.textContent)
const current = (c: HTMLElement) => [...c.querySelectorAll('[aria-current="step"]')]
const lines = (step: HTMLElement) => [
  ...step.querySelectorAll<HTMLElement>('[data-slot="stepper-line"]'),
]

type PropJson = { description?: string; default?: unknown; items?: SchemaJson }
type SchemaJson = { required?: string[]; properties?: Record<string, PropJson> }

/** Finds the object part of the component schema that declares `steps`. */
function propsPart(node: unknown): SchemaJson {
  const queue: unknown[] = [node]
  while (queue.length > 0) {
    const cur = queue.shift()
    if (cur === null || typeof cur !== "object") continue
    const obj = cur as SchemaJson & { allOf?: unknown[] }
    if (obj.properties?.steps !== undefined) return obj
    if (Array.isArray(obj.allOf)) queue.push(...obj.allOf)
  }
  throw new Error("Stepper props not found in schema")
}

const HARD_CODED_COLOUR =
  /^(bg|text|border|fill|stroke|ring)-(red|blue|green|amber|yellow|orange|emerald|sky|gray|slate|zinc|neutral|stone|lime|teal|cyan|indigo|violet|purple|pink|rose|white|black)(-|\/|$)|\[(#|oklch|rgb|hsl)/

afterEach(() => {
  setLocale("cs")
})

describe("Stepper definition and schema", () => {
  it("is a valid definition named after its folder", () => {
    expect(StepperDefinition.name).toBe("Stepper")
    expect(typeof StepperDefinition.impl).toBe("function")
  })

  it("matches the C41 props table", () => {
    const part = propsPart(JSON.parse(JSON.stringify(schema)))
    const props = part.properties ?? {}
    expect(part.required ?? []).toContain("steps")
    expect(part.required ?? []).not.toContain("active")
    expect(props.active?.default).toBe(0)
    for (const name of ["steps", "active"]) expect(props[name]?.description, name).toMatch(/\S/)
    const item = props.steps?.items
    expect(item?.required).toEqual(["title"])
    for (const name of ["title", "description"])
      expect(item?.properties?.[name]?.description, name).toMatch(/\S/)
  })

  it("accepts empty steps and rejects bad props", () => {
    const validate = compileComponentSchema(schema)
    const base = { id: "root", component: "Stepper" }
    expect(validate({ ...base, steps: [] })).toBe(true)
    expect(validate({ ...base, steps: THREE, active: { "@path": "/a" } })).toBe(true)
    expect(validate(base)).toBe(false)
    expect(validate({ ...base, steps: [{ description: "x" }] })).toBe(false)
    expect(validate({ ...base, steps: [{ title: "A", extra: 1 }] })).toBe(false)
    expect(validate({ ...base, steps: THREE, active: "1" })).toBe(false)
  })

  it("the class maps contain no hard-coded colours", () => {
    for (const cls of [
      ...Object.values(STATE_CIRCLE_CLASSES),
      ...Object.values(STATE_TITLE_CLASSES),
    ]) {
      expect(cls.split(" ").filter((c) => HARD_CODED_COLOUR.test(c))).toEqual([])
    }
  })
})

describe("Stepper helpers", () => {
  it.each([
    [0, ["active", "todo", "todo"]],
    [1, ["done", "active", "todo"]],
    [2, ["done", "done", "active"]],
    [3, ["done", "done", "done"]],
    [7, ["done", "done", "done"]],
    [-1, ["todo", "todo", "todo"]],
  ] as const)("stepState with active %d", (active, expected) => {
    expect([0, 1, 2].map((i) => stepState(i, active, 3))).toEqual(expected)
  })

  it("normalizeActive maps non-finite and non-number values to 0", () => {
    for (const v of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, "2", null])
      expect(normalizeActive(v)).toBe(0)
    expect(normalizeActive(undefined)).toBe(0)
    expect(normalizeActive(2)).toBe(2)
    expect(normalizeActive(1.7)).toBe(1)
  })
})

describe("Stepper examples", () => {
  it("renders the minimal example", async () => {
    const view = await renderComponent(minimal)
    expect(titles(view.container)).toEqual(["Cart", "Shipping", "Payment"])
    expect(states(view.container)).toEqual(["active", "todo", "todo"])
    expect(view.container.querySelector('[data-slot="stepper-description"]')).toBeNull()
    expectNoRenderErrors(view)
  })

  it("renders the full example with bound title and active", async () => {
    const view = await renderComponent(full)
    expect(titles(view.container)).toEqual(["Cart", "Shipping", "Payment", "Done"])
    expect(states(view.container)).toEqual(["done", "done", "active", "todo"])
    expect(
      [...view.container.querySelectorAll('[data-slot="stepper-description"]')].map(
        (e) => e.textContent
      )
    ).toEqual(["3 items", "Address and carrier", "Card or transfer", "Order confirmation"])
    const all = [...view.container.querySelectorAll("*")].flatMap((e) => [...e.classList])
    expect(all.filter((c) => HARD_CODED_COLOUR.test(c))).toEqual([])
    expectNoRenderErrors(view)
  })
})

describe("Stepper states (C41 AT)", () => {
  it("active 0: first active, numbers everywhere", async () => {
    const view = await renderComponent(surface({ active: 0 }))
    expect(states(view.container)).toEqual(["active", "todo", "todo"])
    expect(circles(view.container).map((c) => c.textContent)).toEqual(["1", "2", "3"])
    expect(circles(view.container).some((c) => c.querySelector("svg") !== null)).toBe(false)
    expectNoRenderErrors(view)
  })

  it("active in the middle: check icon on done steps, numbers otherwise", async () => {
    const view = await renderComponent(surface({ active: 1 }))
    expect(states(view.container)).toEqual(["done", "active", "todo"])
    const [first, second, third] = circles(view.container) as [
      HTMLElement,
      HTMLElement,
      HTMLElement,
    ]
    expect(first.querySelector("svg")).not.toBeNull()
    expect(first.querySelector(".sr-only")?.textContent).toBe("1")
    expect(second.querySelector("svg")).toBeNull()
    expect(second.textContent).toBe("2")
    expect(third.textContent).toBe("3")
  })

  it.each([3, 10])("active %d (≥ length): all done, no aria-current", async (active) => {
    const view = await renderComponent(surface({ active }))
    expect(states(view.container)).toEqual(["done", "done", "done"])
    expect(current(view.container)).toEqual([])
    for (const c of circles(view.container)) expect(c.querySelector("svg")).not.toBeNull()
    for (const step of stepEls(view.container))
      for (const line of lines(step))
        if (!line.classList.contains("invisible")) expect(line.dataset.done).toBe("true")
  })

  it.each([
    ["omitted", {}, undefined],
    ["bound to a string", { active: { "@path": "/a" } }, { a: "x" }],
    ["bound to a missing path", { active: { "@path": "/missing" } }, {}],
  ] as const)("active %s counts as 0", async (_name, props, data) => {
    const view = await renderComponent(surface(props, data))
    expect(states(view.container)).toEqual(["active", "todo", "todo"])
    expectNoRenderErrors(view)
  })

  it("connector lines are hidden at the ends and done up to active", async () => {
    const view = await renderComponent(surface({ active: 1 }))
    const [s0, s1, s2] = stepEls(view.container).map(lines) as [
      HTMLElement[],
      HTMLElement[],
      HTMLElement[],
    ]
    expect(s0[0]?.classList.contains("invisible")).toBe(true)
    expect(s2[1]?.classList.contains("invisible")).toBe(true)
    expect(s0[1]?.dataset.done).toBe("true")
    expect(s1[0]?.dataset.done).toBe("true")
    expect(s1[1]?.dataset.done).toBe("false")
    expect(s2[0]?.dataset.done).toBe("false")
    for (const line of [...s0, ...s1, ...s2]) expect(line.getAttribute("aria-hidden")).toBe("true")
  })

  it("empty steps render nothing", async () => {
    const view = await renderComponent(surface({ steps: [] }))
    expect(view.container.querySelector('[data-slot="stepper"]')).toBeNull()
    expectNoRenderErrors(view)
  })
})

describe("Stepper binding", () => {
  it("follows bound active and step titles", async () => {
    const view = await renderComponent(
      surface(
        {
          steps: [{ title: { "@path": "/t" } }, { title: "B" }, { title: "C" }],
          active: { "@path": "/p" },
        },
        { p: 0, t: "First" }
      )
    )
    expect(states(view.container)).toEqual(["active", "todo", "todo"])
    expect(titles(view.container)[0]).toBe("First")
    await view.push([dataModel("/p", 2), dataModel("/t", "Renamed")])
    expect(states(view.container)).toEqual(["done", "done", "active"])
    expect(titles(view.container)[0]).toBe("Renamed")
  })
})

describe("Stepper ARIA and keyboard", () => {
  it("exposes a list of listitems with aria-current on the active step", async () => {
    const view = await renderComponent(surface({ active: { "@path": "/p" } }, { p: 1 }))
    expect(within(view.container).getByRole("list")).toBeInTheDocument()
    const items = within(view.container).getAllByRole("listitem")
    expect(items).toHaveLength(3)
    expect(current(view.container)).toEqual([items[1]])
    await view.push([dataModel("/p", 2)])
    expect(current(view.container)).toEqual([within(view.container).getAllByRole("listitem")[2]])
  })

  it("uses accessibility.label as the list label", async () => {
    const view = await renderComponent(full)
    expect(within(view.container).getByRole("list", { name: "Order progress" })).toBeInTheDocument()
  })

  it("has nothing focusable", async () => {
    const view = await renderComponent(full)
    expect(view.container.querySelector("button, a, input, [tabindex]")).toBeNull()
  })

  it("has no axe violations (all done, en)", async () => {
    const view = await renderComponent(surface({ active: 5 }), { locale: "en" })
    expect(await axe(view.container)).toHaveNoViolations()
    expectNoRenderErrors(view)
  })
})

describe("Stepper locale", () => {
  it("renders the same in cs and en", async () => {
    const out: { states: (string | undefined)[]; text: string }[] = []
    for (const locale of ["cs", "en"] as const) {
      const view = await renderComponent(surface({ active: 1 }), { locale })
      out.push({ states: states(view.container), text: view.container.textContent ?? "" })
      view.unmount()
    }
    expect(out[0]).toEqual(out[1])
    const expected: StepState[] = ["done", "active", "todo"]
    expect(out[0]?.states).toEqual(expected)
  })
})

guardTestBodies()
