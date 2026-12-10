import { screen } from "@testing-library/react"
import { expectNoRenderErrors, type RenderA2UIResult } from "@tswebui/renderer/react/testing"
import { schema } from "@tswebui/schemas/components/MoneyField/schema"
import { compileComponentSchema } from "@tswebui/schemas/schema/testing"
import { describe, expect, it } from "vitest"
import { axe } from "vitest-axe"
import { renderComponent } from "../../testing/renderComponent"
import MoneyFieldDefinition from "./index"

// architecture.md §10.2 mapping (the generic suite covers the examples, schema compile, axe and
// cs/en rendering): (1) schema props; (2) bound read, {amount, currency} display in cs and en;
// (3) writes of {amount, currency} and null, currency switch; (4) changeAction payload; (5) exact
// min/max and the invalid amount message after blur; (6) readOnly, disabled, single currency;
// (7) ARIA of the input and the picker; (8) Form submit with the object value.

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
const SURFACE = "moneyField"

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

const BOUND = { "@path": "/price" }
const CURRENCIES = ["CZK", "EUR", "USD"]

/** A MoneyField root labelled "Price", bound to /price, with CZK, EUR and USD. */
const field = (
  props: Record<string, unknown> = {},
  data: Record<string, unknown> = { price: null }
) =>
  surface(
    [
      {
        id: "root",
        component: "MoneyField",
        label: "Price",
        value: BOUND,
        currencies: CURRENCIES,
        ...props,
      },
    ],
    data
  )

const input = (): HTMLInputElement => screen.getByRole("textbox") as HTMLInputElement
const picker = (): HTMLElement => screen.getByRole("combobox")

/** Intl uses NBSP (U+00A0) and NNBSP (U+202F) in cs grouping and currency; compare with spaces. */
const plain = (text: string): string => text.replace(/[  ]/g, " ")
const shownText = (): string => plain(input().value)

async function pick(view: RenderA2UIResult, code: string): Promise<void> {
  await view.user.click(picker())
  await view.user.click(screen.getByRole("option", { name: code }))
}

type PropJson = { description?: string; default?: unknown; type?: unknown; $ref?: string }
type PropsPart = { required?: string[]; properties?: Record<string, PropJson> }

function propsPart(node: unknown): PropsPart {
  const queue: unknown[] = [node]
  while (queue.length > 0) {
    const current = queue.shift()
    if (current === null || typeof current !== "object") continue
    const obj = current as PropsPart & { allOf?: unknown[] }
    if (obj.properties?.label !== undefined) return obj
    if (Array.isArray(obj.allOf)) queue.push(...obj.allOf)
  }
  throw new Error("MoneyField props not found in schema")
}

describe("MoneyField schema", () => {
  it("registers under the name MoneyField with the C49 props", () => {
    expect(MoneyFieldDefinition.name).toBe("MoneyField")
    const part = propsPart(schema)
    const props = part.properties ?? {}
    expect(part.required).toEqual(["component", "label", "value"])
    for (const name of [
      "scale",
      "currencies",
      "defaultCurrency",
      "min",
      "max",
      "readOnly",
      "disabled",
      "required",
      "changeAction",
    ]) {
      expect(props[name]?.description, name).toBeTruthy()
    }
    expect(props.value?.$ref).toMatch(/DataBinding$/)
    expect(props.scale?.default).toBe(2)
  })

  it("validates currency codes, scale and the required value", () => {
    const validate = compileComponentSchema(schema)
    const base = { id: "m", component: "MoneyField", label: "Price", value: BOUND }
    expect(validate(base)).toBe(true)
    expect(
      validate({ ...base, currencies: ["CZK", "EUR"], defaultCurrency: "EUR", scale: 6 })
    ).toBe(true)
    expect(validate({ id: "m", component: "MoneyField", label: "Price" })).toBe(false)
    expect(validate({ ...base, value: { amount: "1", currency: "CZK" } })).toBe(false)
    expect(validate({ ...base, currencies: ["czk"] })).toBe(false)
    expect(validate({ ...base, currencies: [] })).toBe(false)
    expect(validate({ ...base, currencies: ["CZK", "CZK"] })).toBe(false)
    expect(validate({ ...base, defaultCurrency: "EURO" })).toBe(false)
    expect(validate({ ...base, scale: 7 })).toBe(false)
  })
})

describe("MoneyField writes and display", () => {
  it("cs: typing 1234,5 writes {amount: 1234.50, currency: CZK} and blur shows 1 234,50 Kč", async () => {
    const view = await renderComponent(field())
    await view.user.click(input())
    await view.user.keyboard("1234,5")
    expect(view.data("/price")).toEqual({ amount: "1234.50", currency: "CZK" })
    await view.user.tab()
    expect(shownText()).toBe("1 234,50 Kč")
    await view.user.click(input())
    expect(input()).toHaveValue("1234,50")
    expectNoRenderErrors(view)
  })

  it("en: the bound value shows as CZK 1,234.50 and EUR as €", async () => {
    const view = await renderComponent(
      field({}, { price: { amount: "1234.5", currency: "CZK" } }),
      {
        locale: "en",
      }
    )
    expect(shownText()).toBe("CZK 1,234.50")
    await view.push([dataModel("/price", { amount: "-7", currency: "EUR" })])
    expect(shownText()).toBe("-€7.00")
    expect(picker()).toHaveTextContent("EUR")
    await view.push([dataModel("/price", null)])
    expect(shownText()).toBe("")
  })

  it("an expression 0.1+0.2 with Enter writes exactly 0.30", async () => {
    const view = await renderComponent(field(), { locale: "en" })
    await view.user.click(input())
    await view.user.keyboard("0.1+0.2{Enter}")
    expect(view.data("/price")).toEqual({ amount: "0.30", currency: "CZK" })
  })

  it("scale and defaultCurrency apply to the written value", async () => {
    const view = await renderComponent(field({ scale: 0, defaultCurrency: "EUR" }))
    await view.user.click(input())
    await view.user.keyboard("2,5")
    expect(view.data("/price")).toEqual({ amount: "3", currency: "EUR" })
  })

  it("empty text writes null", async () => {
    const view = await renderComponent(field({}, { price: { amount: "5.00", currency: "EUR" } }))
    await view.user.click(input())
    await view.user.clear(input())
    expect(view.data("/price")).toBeNull()
  })
})

describe("MoneyField currency", () => {
  it("switching with an amount writes the new currency and fires changeAction", async () => {
    const view = await renderComponent(
      field(
        { changeAction: { event: { name: "priceChanged" } } },
        { price: { amount: "10.00", currency: "CZK" } }
      )
    )
    await pick(view, "EUR")
    expect(view.data("/price")).toEqual({ amount: "10.00", currency: "EUR" })
    expect(shownText()).toBe("10,00 €")
    expect(view.dispatched.map((m) => m.action.name)).toEqual(["priceChanged"])
    expect(view.dispatched[0]?.action.context).toEqual({
      value: { amount: "10.00", currency: "EUR" },
    })
  })

  it("switching with an empty amount writes nothing; the next amount carries it", async () => {
    const view = await renderComponent(field())
    await pick(view, "USD")
    expect(view.data("/price")).toBeNull()
    expect(view.dispatched).toHaveLength(0)
    await view.user.click(input())
    await view.user.keyboard("5")
    expect(view.data("/price")).toEqual({ amount: "5.00", currency: "USD" })
  })

  it("one currency shows no picker", async () => {
    await renderComponent(
      field({ currencies: ["EUR"] }, { price: { amount: "1", currency: "EUR" } })
    )
    expect(screen.queryByRole("combobox")).toBeNull()
    expect(shownText()).toBe("1,00 €")
  })

  it("a currency outside currencies is shown and kept", async () => {
    await renderComponent(field({}, { price: { amount: "1", currency: "GBP" } }), { locale: "en" })
    expect(shownText()).toBe("£1.00")
    expect(picker()).toHaveTextContent("GBP")
  })
})

describe("MoneyField readOnly and disabled", () => {
  it("readOnly shows the money, has no picker and writes nothing", async () => {
    const view = await renderComponent(
      field({ readOnly: true }, { price: { amount: "1234.5", currency: "EUR" } })
    )
    expect(shownText()).toBe("1 234,50 €")
    expect(screen.queryByRole("combobox")).toBeNull()
    expect(input()).toHaveAttribute("readonly")
    await view.user.click(input())
    await view.user.keyboard("9")
    expect(view.data("/price")).toEqual({ amount: "1234.5", currency: "EUR" })
    await view.user.tab()
    expect(view.dispatched).toHaveLength(0)
  })

  it("disabled disables the input and the picker", async () => {
    await renderComponent(field({ disabled: true }, { price: { amount: "1", currency: "CZK" } }))
    expect(input()).toBeDisabled()
    expect(picker()).toBeDisabled()
  })
})

describe("MoneyField checks", () => {
  it.each([
    ["cs", "Zadejte platnou částku"],
    ["en", "Enter a valid amount"],
  ] as const)(
    "an invalid amount keeps the text, writes null and shows the message (%s)",
    async (locale, message) => {
      const view = await renderComponent(
        field({}, { price: { amount: "1.00", currency: "CZK" } }),
        {
          locale,
        }
      )
      await view.user.click(input())
      await view.user.clear(input())
      await view.user.keyboard("1,23,4")
      expect(screen.queryByText(message)).not.toBeInTheDocument()
      await view.user.tab()
      expect(view.data("/price")).toBeNull()
      expect(input()).toHaveValue("1,23,4")
      const shown = screen.getByText(message)
      expect(input()).toHaveAttribute("aria-invalid", "true")
      expect(input()).toHaveAttribute("aria-describedby", shown.id)
      // The next valid edit clears it.
      await view.user.click(input())
      await view.user.clear(input())
      await view.user.keyboard("2")
      await view.user.tab()
      expect(screen.queryByText(message)).not.toBeInTheDocument()
      expect(view.data("/price")).toEqual({ amount: "2.00", currency: "CZK" })
    }
  )

  it.each([
    ["cs", { min: 0.01 }, "0,001", "Minimální hodnota je 0,010"],
    ["en", { max: 100 }, "100.001", "Maximum value is 100.000"],
    ["en", { min: 0, max: 10 }, "-0.01", "Enter a value from 0.000 to 10.000"],
  ] as const)("%s %o is checked exactly after blur", async (locale, bounds, typed, message) => {
    const view = await renderComponent(field({ ...bounds, scale: 3 }), { locale })
    await view.user.click(input())
    await view.user.keyboard(typed)
    expect(screen.queryByText(plainMatcher(message))).not.toBeInTheDocument()
    await view.user.tab()
    expect(screen.getByText(plainMatcher(message))).toBeInTheDocument()
    expect(input()).toHaveAttribute("aria-invalid", "true")
  })

  it("an amount on the bound passes", async () => {
    const view = await renderComponent(field({ min: 0.01, max: 10 }), { locale: "en" })
    await view.user.click(input())
    await view.user.keyboard("0.01")
    await view.user.tab()
    expect(input()).not.toHaveAttribute("aria-invalid")
  })

  it.each([
    ["cs", "(povinné)", "Toto pole je povinné"],
    ["en", "(required)", "This field is required"],
  ] as const)("required shows the marker and message (%s)", async (locale, sr, message) => {
    const view = await renderComponent(field({ required: true }), { locale })
    expect(screen.getByText(sr)).toHaveClass("sr-only")
    expect(input()).toHaveAttribute("aria-required", "true")
    await view.user.click(input())
    await view.user.tab()
    expect(screen.getByText(message)).toBeInTheDocument()
  })
})

/** Matches text whose NBSPs are plain spaces. */
function plainMatcher(text: string) {
  return (_: string, element: Element | null): boolean =>
    element !== null && element.children.length === 0 && plain(element.textContent ?? "") === text
}

describe("MoneyField accessibility and Form", () => {
  it.each([
    ["cs", "Měna – Price"],
    ["en", "Currency – Price"],
  ] as const)("labels the input and the picker (%s)", async (locale, pickerName) => {
    const view = await renderComponent(field(), { locale })
    expect(screen.getByRole("textbox", { name: "Price" })).toBe(input())
    expect(screen.getByRole("combobox", { name: pickerName })).toBe(picker())
    expect(await axe(view.container)).toHaveNoViolations()
  })

  it("names the picker by the namespace string without a label", async () => {
    await renderComponent(field({ label: "" }), { locale: "en" })
    expect(screen.getByRole("combobox", { name: "Currency" })).toBeInTheDocument()
  })

  it("a Form submit carries the {amount, currency} object", async () => {
    const view = await renderComponent(
      surface(
        [
          {
            id: "root",
            component: "Form",
            rows: [{ items: [{ child: "price" }] }],
            footer: [{ child: "send" }],
            dataPath: "/form",
          },
          {
            id: "price",
            component: "MoneyField",
            label: "Price",
            value: { "@path": "/form/price" },
            currencies: CURRENCIES,
            required: true,
          },
          {
            id: "send",
            component: "Button",
            formRole: "submit",
            child: "sendLabel",
            action: { event: { name: "send" } },
          },
          { id: "sendLabel", component: "Text", text: "Send" },
        ],
        { form: { price: null } }
      )
    )
    await view.user.click(screen.getByRole("button", { name: "Send" }))
    expect(view.dispatched).toHaveLength(0)
    await view.user.click(input())
    await view.user.keyboard("99,9")
    await view.user.tab()
    await view.user.click(screen.getByRole("button", { name: "Send" }))
    expect(view.dispatched.map((m) => m.action.name)).toEqual(["send"])
    expect(view.dispatched[0]?.action.context).toEqual({
      data: { price: { amount: "99.90", currency: "CZK" } },
    })
  })
})
