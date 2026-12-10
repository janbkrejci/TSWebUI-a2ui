/// <reference types="node" />
import { readFileSync } from "node:fs"
import { within } from "@testing-library/react"
import { expectNoRenderErrors } from "@tswebui/renderer/react/testing"
import { ALERT_VARIANTS, schema } from "@tswebui/schemas/components/Alert/schema"
import { compileComponentSchema } from "@tswebui/schemas/schema/testing"
import { describe, expect, it } from "vitest"
import { axe } from "vitest-axe"
import { examplePath } from "../../testing/examplePath"
import { renderComponent } from "../../testing/renderComponent"
import { ALERT_CLASSES, ALERT_DEFAULT_ICONS } from "./Alert"
import AlertDefinition from "./index"

type Message = {
  updateComponents?: { components: { component: string; [prop: string]: unknown }[] }
  [key: string]: unknown
}

// JSON files are outside the tsconfig file list, so the examples are read with fs.
const loadExample = (name: string): Message[] =>
  JSON.parse(readFileSync(examplePath("Alert", name), "utf8")) as Message[]

const minimal = loadExample("minimal")
const full = loadExample("full")

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
const SURFACE = "alert"
/** Close label in the default harness locale (cs). */
const CLOSE = "Zavřít"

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
  surface([{ id: "root", component: "Alert", ...props }], data)

/** The root element rendered by Alert, or null when hidden. */
const findAlert = (container: HTMLElement): HTMLElement | null =>
  container.querySelector<HTMLElement>('[data-slot="alert"]')

function alertElement(container: HTMLElement): HTMLElement {
  const el = findAlert(container)
  if (el === null) throw new Error("no Alert element rendered")
  return el
}

/** Lucide svg class emitted for each icon name used below. */
const LUCIDE_CLASS: Record<string, string> = {
  info: "lucide-info",
  warning: "lucide-triangle-alert",
  checkCircle: "lucide-circle-check",
  star: "lucide-star",
}

type PropJson = { description?: string; default?: unknown; enum?: unknown[] }
type SchemaJson = { required?: string[]; properties?: Record<string, PropJson> }

/** Finds the object part of the component schema that declares `variant`. */
function propsPart(node: unknown): SchemaJson {
  const queue: unknown[] = [node]
  while (queue.length > 0) {
    const current = queue.shift()
    if (current === null || typeof current !== "object") continue
    const obj = current as SchemaJson & { allOf?: unknown[] }
    if (obj.properties?.variant !== undefined) return obj
    if (Array.isArray(obj.allOf)) queue.push(...obj.allOf)
  }
  throw new Error("Alert props not found in schema")
}

const HARD_CODED_COLOUR =
  /^(bg|text|border)-(red|blue|green|amber|yellow|orange|emerald|sky|gray|slate|zinc|neutral|stone|lime|teal|cyan|indigo|violet|purple|pink|rose|white|black)(-|\/|$)|\[(#|oklch|rgb|hsl)/

const PROP_NAMES = ["title", "text", "child", "variant", "icon", "closable", "dismissAction"]

describe("Alert definition and schema", () => {
  it("is a valid definition named after its folder", () => {
    expect(AlertDefinition.name).toBe("Alert")
    expect(typeof AlertDefinition.impl).toBe("function")
  })

  it("full example uses every prop", () => {
    const root = full
      .flatMap((m) => m.updateComponents?.components ?? [])
      .find((d) => d.component === "Alert")
    for (const name of PROP_NAMES) expect(root, name).toHaveProperty(name)
  })

  it("matches the C08 props table", () => {
    const part = propsPart(JSON.parse(JSON.stringify(schema)))
    const props = part.properties ?? {}
    for (const name of PROP_NAMES) {
      expect(part.required ?? []).not.toContain(name)
      expect(props[name]?.description, name).toMatch(/\S/)
    }
    expect(props.variant?.enum).toEqual([...ALERT_VARIANTS])
    expect(props.variant?.default).toBe("default")
    expect(props.closable?.default).toBe(false)
    expect(props.text?.default).toBe("")
    expect(props.icon?.enum).toContain("checkCircle")
    expect(props.icon?.default).toBeUndefined()
  })

  it("rejects an unknown variant, icon or prop", () => {
    const validate = compileComponentSchema(schema)
    expect(validate({ id: "root", component: "Alert" })).toBe(true)
    expect(validate({ id: "root", component: "Alert", variant: "info" })).toBe(false)
    expect(validate({ id: "root", component: "Alert", icon: "nope" })).toBe(false)
    expect(validate({ id: "root", component: "Alert", bogus: 1 })).toBe(false)
  })
})

describe("Alert examples", () => {
  it("renders the minimal example as a status alert with the info icon", async () => {
    const view = await renderComponent(minimal)
    const el = alertElement(view.container)
    expect(el).toHaveAttribute("role", "status")
    expect(el.dataset.variant).toBe("default")
    expect(el.querySelector(":scope > svg")).toHaveClass(LUCIDE_CLASS.info as string)
    expect(el.querySelector("button")).toBeNull()
    expectNoRenderErrors(view)
  })

  it("renders the full example with title, bound text, child and close button", async () => {
    const view = await renderComponent(full)
    const el = alertElement(view.container)
    expect(el.querySelector('[data-slot="alert-title"]')).toHaveTextContent("Payment overdue")
    expect(el).toHaveTextContent("Invoice INV-42 is 3 days overdue.")
    expect(el).toHaveTextContent("Pay within 7 days to avoid a fee.")
    expect(el.querySelector(":scope > svg")).toHaveClass("lucide-clock")
    expect(within(view.container).getByRole("button", { name: CLOSE })).toBeInTheDocument()
    expectNoRenderErrors(view)
  })
})

describe("Alert behaviour (C08 AT)", () => {
  it.each(ALERT_VARIANTS)("AT role per variant: %s", async (variant) => {
    const view = await renderComponent(single({ text: "x", variant }))
    const el = alertElement(view.container)
    expect(el).toHaveAttribute("role", variant === "destructive" ? "alert" : "status")
    expect(el.dataset.variant).toBe(variant)
    const expected = ALERT_CLASSES[variant].split(" ").filter((c) => c !== "")
    if (expected.length > 0) expect(el).toHaveClass(...expected)
    expect([...el.classList].filter((c) => HARD_CODED_COLOUR.test(c))).toEqual([])
    expectNoRenderErrors(view)
  })

  it("the class map itself contains no hard-coded colours", () => {
    for (const variant of ALERT_VARIANTS) {
      const bad = ALERT_CLASSES[variant].split(" ").filter((c) => HARD_CODED_COLOUR.test(c))
      expect(bad, variant).toEqual([])
    }
  })

  it.each(ALERT_VARIANTS)("AT default icon per variant: %s", async (variant) => {
    const view = await renderComponent(single({ text: "x", variant }))
    const svg = alertElement(view.container).querySelector(":scope > svg")
    expect(svg).toHaveClass(LUCIDE_CLASS[ALERT_DEFAULT_ICONS[variant]] as string)
    expect(svg).toHaveAttribute("aria-hidden", "true")
    expectNoRenderErrors(view)
  })

  it("AT icon override replaces the default icon", async () => {
    const view = await renderComponent(single({ text: "x", variant: "success", icon: "star" }))
    const svgs = alertElement(view.container).querySelectorAll(":scope > svg")
    expect(svgs).toHaveLength(1)
    expect(svgs[0]).toHaveClass(LUCIDE_CLASS.star as string)
    expect(svgs[0]).not.toHaveClass(LUCIDE_CLASS.checkCircle as string)
    expectNoRenderErrors(view)
  })

  it("AT close hides and fires dismissAction with the exact payload", async () => {
    const view = await renderComponent(
      single({
        text: "Saved",
        closable: true,
        dismissAction: { event: { name: "dismissAlert", context: { id: "a1" } } },
      })
    )
    await view.user.click(within(view.container).getByRole("button", { name: CLOSE }))
    expect(findAlert(view.container)).toBeNull()
    expect(view.dispatched).toHaveLength(1)
    const action = view.dispatched[0]?.action
    expect(action?.name).toBe("dismissAlert")
    expect(action?.sourceComponentId).toBe("root")
    expect(action?.context).toEqual({ id: "a1" })
    expectNoRenderErrors(view)
  })

  it("closing without dismissAction hides and dispatches nothing", async () => {
    const view = await renderComponent(single({ text: "x", closable: true }, { other: 1 }))
    const before = view.data("/")
    await view.user.click(within(view.container).getByRole("button", { name: CLOSE }))
    expect(findAlert(view.container)).toBeNull()
    expect(view.dispatched).toEqual([])
    // A literal (unbound) visible is never written to the data model.
    expect(view.data("/")).toEqual(before)
    expectNoRenderErrors(view)
  })

  it("renders no close button without closable", async () => {
    const view = await renderComponent(single({ text: "x", closable: false }))
    expect(alertElement(view.container).querySelector("button")).toBeNull()
  })

  it("AT close writes false to a bound visible before dispatching", async () => {
    const view = await renderComponent(
      single(
        {
          text: "x",
          closable: true,
          visible: { "@path": "/ui/show" },
          dismissAction: { event: { name: "closed", context: { shown: { "@path": "/ui/show" } } } },
        },
        { ui: { show: true } }
      )
    )
    await view.user.click(within(view.container).getByRole("button", { name: CLOSE }))
    expect(view.data("/ui/show")).toBe(false)
    expect(findAlert(view.container)).toBeNull()
    expect(view.dispatched).toHaveLength(1)
    expect(view.dispatched[0]?.action.context).toEqual({ shown: false })
    await view.push([dataModel("/ui/show", true)])
    expect(findAlert(view.container)).not.toBeNull()
    expectNoRenderErrors(view)
  })

  it("AT child renders inside the description after the text", async () => {
    const view = await renderComponent(
      surface([
        { id: "root", component: "Alert", text: "Lead", child: "body" },
        { id: "body", component: "Text", text: "Rich body" },
      ])
    )
    const desc = alertElement(view.container).querySelector('[data-slot="alert-description"]')
    expect(desc).toHaveTextContent("LeadRich body")
    expect(desc?.firstElementChild).toHaveTextContent(/^Lead$/)
    expectNoRenderErrors(view)
  })

  it("§10.2 bound title and text update after updateDataModel", async () => {
    const view = await renderComponent(
      single({ title: { "@path": "/t" }, text: { "@path": "/m" } }, { t: "One", m: "first" })
    )
    const el = alertElement(view.container)
    expect(el.querySelector('[data-slot="alert-title"]')).toHaveTextContent("One")
    expect(el).toHaveTextContent("first")
    await view.push([dataModel("/t", "Two"), dataModel("/m", "second")])
    expect(
      alertElement(view.container).querySelector('[data-slot="alert-title"]')
    ).toHaveTextContent("Two")
    expect(alertElement(view.container)).toHaveTextContent("second")
    expectNoRenderErrors(view)
  })

  it("renders no title element when the title is empty", async () => {
    const view = await renderComponent(single({ text: "x" }))
    expect(alertElement(view.container).querySelector('[data-slot="alert-title"]')).toBeNull()
  })
})

// architecture.md §10.2: (2) bound read and (3) the 2W write of `visible` and (4) the exact action
// payload are covered above; (5) checks do not apply (Alert is not Checkable); (6)–(8) below.
describe("Alert §10.2", () => {
  it("keyboard: Tab focuses the close button and Enter closes and dispatches", async () => {
    const view = await renderComponent(
      single({
        text: "x",
        closable: true,
        dismissAction: { event: { name: "dismissAlert" } },
      })
    )
    await view.user.tab()
    expect(within(view.container).getByRole("button", { name: CLOSE })).toHaveFocus()
    await view.user.keyboard("{Enter}")
    expect(findAlert(view.container)).toBeNull()
    expect(view.dispatched).toHaveLength(1)
    expect(view.dispatched[0]?.action.name).toBe("dismissAlert")
    expectNoRenderErrors(view)
  })

  it("icons are decorative", async () => {
    const view = await renderComponent(single({ text: "x", closable: true }))
    for (const svg of alertElement(view.container).querySelectorAll("svg")) {
      expect(svg).toHaveAttribute("aria-hidden", "true")
    }
  })

  it.each([
    [
      "destructive closable",
      single({ title: "Error", text: "Failed", variant: "destructive", closable: true }),
    ],
  ] as const)("has no axe violations (%s)", async (_name, messages) => {
    const view = await renderComponent(messages)
    expect(await axe(view.container)).toHaveNoViolations()
    expectNoRenderErrors(view)
  })

  it.each([
    ["cs", "Zavřít"],
    ["en", "Close"],
  ] as const)("close button label in %s is %s", async (locale, label) => {
    const view = await renderComponent(single({ text: "x", closable: true }), { locale })
    expect(within(view.container).getByRole("button", { name: label })).toBeInTheDocument()
    expectNoRenderErrors(view)
  })
})
