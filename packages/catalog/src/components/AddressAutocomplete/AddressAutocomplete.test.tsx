/// <reference types="node" />
import { readFileSync } from "node:fs"
import { act, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { expectNoRenderErrors, type RenderA2UIResult } from "@tswebui/renderer/react/testing"
import type { Address } from "@tswebui/schemas/components/AddressAutocomplete/address"
import { schema } from "@tswebui/schemas/components/AddressAutocomplete/schema"
import { compileComponentSchema } from "@tswebui/schemas/schema/testing"
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest"
import { axe } from "vitest-axe"
import { examplePath } from "../../testing/examplePath"
import { renderComponent } from "../../testing/renderComponent"
import AddressAutocompleteDefinition from "./index"

// AddressAutocomplete (C34). architecture.md §10.2 mapping: (1) schema and the full example;
// (2) bound read of the Address, the input text and showDetail, external updates; (3) 2W write of
// the Address on a pick and of null when typing after a pick, readOnly/disabled write nothing;
// (4) exact changeAction and escapeAction payloads; (5) the implicit required check; (6) keyboard
// (arrows, Enter, Escape keeps text and value, D18) and ARIA (role=combobox, aria-expanded,
// aria-controls, aria-activedescendant, aria-selected, aria-required, aria-invalid); (7)
// vitest-axe closed, open and with the detail; (8) cs and en texts. The C34 ATs (debounce and
// minChars, listbox keyboard, pick writes Address, stale response discarded, error and empty
// states, typing after a pick clears, required check) have their own describe blocks. The
// formatting table test is in address.test.ts.

type Message = Record<string, unknown>

// JSON files are outside the tsconfig file list, so the examples are read with fs.
const loadExample = (name: string): Message[] =>
  JSON.parse(readFileSync(examplePath("AddressAutocomplete", name), "utf8")) as Message[]

const full = loadExample("full")

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
const SURFACE = "address"
const LABEL = "Address"
const UNAVAILABLE = "Adresy teď nejde vyhledat. Pište dál nebo to zkuste za chvíli."
const CHANGE = { event: { name: "addressChanged", context: { field: "address" } } }

const PETRINY: Address = {
  kod: 22282475,
  text: "Na Petřinách 276/10, Veleslavín, 16200 Praha 6",
  line1: "Na Petřinách 276/10",
  line2: "Veleslavín",
  line3: "16200 Praha 6",
  ulice: "Na Petřinách",
  cisloDomovni: "276",
  cisloOrientacni: "10",
  castObce: "Veleslavín",
  obec: "Praha",
  psc: "16200",
  okres: "Hlavní město Praha",
}
const OTHER: Address = {
  kod: 41,
  text: "č.p. 7, 28163 Kostelec",
  line1: "č.p. 7",
  line2: "",
  line3: "28163 Kostelec",
  cisloDomovni: "7",
  obec: "Kostelec",
  psc: "28163",
}
const ITEMS = [
  { kod: PETRINY.kod, text: PETRINY.text },
  { kod: 2, text: "Na Petřinách 278/12, Veleslavín, 16200 Praha 6" },
  { kod: OTHER.kod, text: OTHER.text },
]

const dataModel = (path: string, value: unknown) => ({
  version: "1.0",
  updateDataModel: { surfaceId: SURFACE, path, value },
})

/** An AddressAutocomplete root labelled "Address", bound to /address unless overridden. */
function field(
  props: Record<string, unknown> = {},
  data: Record<string, unknown> = { address: null }
): unknown[] {
  return [
    { version: "1.0", createSurface: { surfaceId: SURFACE, catalogId: CATALOG_ID } },
    {
      version: "1.0",
      updateComponents: {
        surfaceId: SURFACE,
        components: [
          {
            id: "root",
            component: "AddressAutocomplete",
            label: LABEL,
            ...Object.fromEntries(
              Object.entries({ value: { "@path": "/address" }, ...props }).filter(
                ([, v]) => v !== undefined
              )
            ),
          },
        ],
      },
    },
    dataModel("/", data),
  ]
}

// --- fetch mock -------------------------------------------------------------------------------

type Reply = { status: number; body: unknown } | Error
type Route = (url: string) => Reply | Promise<Reply>

const reply = (status: number, body: unknown): Reply => ({ status, body })

/** The default proxy: every query returns ITEMS, details of PETRINY and OTHER resolve. */
const defaultRoute: Route = (url) => {
  if (url.includes("/suggest?q=")) return reply(200, { items: ITEMS, more: false })
  if (url.endsWith(`/address/${PETRINY.kod}`)) return reply(200, PETRINY)
  if (url.endsWith(`/address/${OTHER.kod}`)) return reply(200, OTHER)
  return reply(404, { error: "not found" })
}

let route: Route = defaultRoute
let signals: AbortSignal[] = []
const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
  const url = String(input)
  if (init?.signal) signals.push(init.signal)
  const result = await route(url)
  if (result instanceof Error) throw result
  return {
    ok: result.status >= 200 && result.status < 300,
    status: result.status,
    json: async () => result.body,
  } as Response
})

beforeEach(() => {
  route = defaultRoute
  signals = []
  fetchMock.mockClear()
  vi.stubGlobal("fetch", fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const urls = (): string[] => fetchMock.mock.calls.map(([input]) => String(input))
const suggestUrls = (): string[] => urls().filter((url) => url.includes("/suggest?q="))

function deferred(): { promise: Promise<Reply>; resolve: (value: Reply) => void } {
  let resolve: (value: Reply) => void = () => {}
  const promise = new Promise<Reply>((r) => {
    resolve = r
  })
  return { promise, resolve }
}

// --- clock and DOM helpers --------------------------------------------------------------------

/**
 * Fakes only the timeouts (the debounce). The clock still follows real time, so "not yet"
 * assertions keep a margin of 100 ms below the debounce.
 */
function useFakeClock(): void {
  vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["setTimeout", "clearTimeout"] })
  onTestFinished(() => {
    vi.useRealTimers()
  })
}

/** A user-event instance that drives the fake clock (0 ms between keys). */
const fastUser = () => userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) })

/** Advances the fake clock and lets the mocked fetch promises settle. */
async function advance(ms: number): Promise<void> {
  await act(async () => {
    vi.advanceTimersByTime(ms)
  })
  await flush()
}

async function flush(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve()
  })
}

const input = (): HTMLInputElement => screen.getByRole("combobox") as HTMLInputElement
const listbox = (): HTMLElement | null => screen.queryByRole("listbox")
const optionTexts = (): string[] =>
  screen.queryAllByRole("option").map((option) => option.textContent ?? "")
const statusText = (): string | null => screen.queryByRole("status")?.textContent ?? null
const detail = (): HTMLElement | null => document.querySelector<HTMLElement>("[data-detail]")

/** Focuses the input, types `text` and lets the debounced search settle. */
async function typeAndSearch(text: string, user = fastUser()): Promise<void> {
  await user.click(input())
  await user.keyboard(text)
  await advance(300)
}

describe("AddressAutocomplete schema and examples", () => {
  it("registers under the name AddressAutocomplete", () => {
    expect(AddressAutocompleteDefinition.name).toBe("AddressAutocomplete")
  })

  it("the full example shows the bound address and its detail without fetching", async () => {
    await renderComponent(full)
    expect(input()).toHaveValue(PETRINY.text)
    expect(detail()?.textContent).toBe(`${PETRINY.line1}${PETRINY.line2}${PETRINY.line3}`)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("matches the C34 props table, every prop has a description", () => {
    type PropJson = { description?: string; default?: unknown; type?: unknown; $ref?: string }
    const queue: unknown[] = [schema]
    let props: Record<string, PropJson> | undefined
    let required: string[] | undefined
    while (queue.length > 0 && props === undefined) {
      const node = queue.shift() as {
        properties?: Record<string, PropJson>
        required?: string[]
        allOf?: unknown[]
      }
      if (node?.properties?.minChars !== undefined) {
        props = node.properties
        required = node.required
      } else if (Array.isArray(node?.allOf)) queue.push(...node.allOf)
    }
    if (props === undefined) throw new Error("props not found")
    expect(required).toEqual(["component"])
    expect(props.value?.$ref).toContain("DataBinding")
    expect(props.value?.default).toBeNull()
    expect(props.placeholder?.$ref).toContain("DynamicString")
    expect(props.minChars).toMatchObject({ type: "number", default: 3 })
    expect(props.debounceMs).toMatchObject({ type: "number", default: 300 })
    expect(props.showDetail).toMatchObject({ type: "boolean", default: false })
    for (const name of [
      "label",
      "required",
      "disabled",
      "readOnly",
      "hint",
      "error",
      "hideLabel",
      "autofocus",
      "changeAction",
      "enterBehavior",
      "enterAction",
      "escapeAction",
      "excludeFromSubmit",
    ]) {
      expect(props[name], name).toBeDefined()
    }
    for (const [name, prop] of Object.entries(props)) {
      if (name === "component") continue
      expect(prop.description, name).toBeTruthy()
    }
  })

  it("validates props", () => {
    const validate = compileComponentSchema(schema)
    const base = { id: "a", component: "AddressAutocomplete" }
    expect(validate(base)).toBe(true)
    expect(validate({ ...base, value: { "@path": "/a" } })).toBe(true)
    expect(validate({ ...base, value: PETRINY })).toBe(false)
    expect(validate({ ...base, minChars: 0 })).toBe(false)
    expect(validate({ ...base, debounceMs: -1 })).toBe(false)
    expect(validate({ ...base, showDetail: "yes" })).toBe(false)
    expect(validate({ ...base, unknownProp: 1 })).toBe(false)
  })
})

describe("AddressAutocomplete binding", () => {
  it("reads the bound Address and follows external updates while not focused", async () => {
    const view = await renderComponent(field({ showDetail: true }, { address: PETRINY }))
    expect(input()).toHaveValue(PETRINY.text)
    expect(detail()?.children).toHaveLength(3)
    await view.push([dataModel("/address", OTHER)])
    expect(input()).toHaveValue(OTHER.text)
    // An empty line2 is skipped.
    expect([...(detail()?.children ?? [])].map((el) => el.textContent)).toEqual([
      OTHER.line1,
      OTHER.line3,
    ])
    await view.push([dataModel("/address", null)])
    expect(input()).toHaveValue("")
    expect(detail()).toBeNull()
    expectNoRenderErrors(view)
  })

  it("treats a value that is not an Address as null, with one warning", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    onTestFinished(() => warn.mockRestore())
    await renderComponent(field({ showDetail: true }, { address: { kod: "x" } }))
    expect(input()).toHaveValue("")
    expect(detail()).toBeNull()
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it("keeps the typed draft when the value changes while focused (X6)", async () => {
    const view = await renderComponent(field())
    await view.user.click(input())
    await view.user.keyboard("Na")
    await view.push([dataModel("/address", OTHER)])
    expect(input()).toHaveValue("Na")
  })
})

describe("AddressAutocomplete debounce and minChars", () => {
  it("fetches nothing below minChars", async () => {
    useFakeClock()
    await renderComponent(field())
    await typeAndSearch("Na")
    await advance(1000)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(listbox()).toBeNull()
    expect(statusText()).toBeNull()
  })

  it("fetches once, after the debounce, with the latest encoded query", async () => {
    useFakeClock()
    await renderComponent(field())
    const user = fastUser()
    await user.click(input())
    await user.keyboard("Na P")
    await advance(200)
    expect(fetchMock).not.toHaveBeenCalled()
    await advance(100)
    expect(suggestUrls()).toEqual(["/api/ruian/suggest?q=Na%20P"])
    expect(optionTexts()).toEqual(ITEMS.map((item) => item.text))
    await advance(1000)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("honours custom minChars and debounceMs", async () => {
    useFakeClock()
    await renderComponent(field({ minChars: 5, debounceMs: 50 }))
    const user = fastUser()
    await user.click(input())
    await user.keyboard("Na P")
    await advance(500)
    expect(fetchMock).not.toHaveBeenCalled()
    await user.keyboard("e")
    await advance(50)
    expect(suggestUrls()).toEqual(["/api/ruian/suggest?q=Na%20Pe"])
  })

  it("going below minChars cancels the pending search and closes the list", async () => {
    useFakeClock()
    await renderComponent(field())
    const user = fastUser()
    await typeAndSearch("Na P", user)
    expect(listbox()).not.toBeNull()
    await user.keyboard("{Backspace}{Backspace}{Backspace}")
    await advance(1000)
    expect(listbox()).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

describe("AddressAutocomplete listbox keyboard and ARIA", () => {
  it("arrows move the active option, Enter picks it", async () => {
    useFakeClock()
    const view = await renderComponent(field())
    const user = fastUser()
    expect(input()).toHaveAttribute("aria-expanded", "false")
    expect(input()).toHaveAttribute("aria-autocomplete", "list")
    expect(input()).not.toHaveAttribute("aria-controls")
    await typeAndSearch("Na P", user)
    expect(input()).toHaveAttribute("aria-expanded", "true")
    expect(input()).toHaveAttribute("aria-controls", listbox()?.id)
    expect(input()).not.toHaveAttribute("aria-activedescendant")
    const options = screen.getAllByRole("option")
    expect(options).toHaveLength(3)

    await user.keyboard("{ArrowDown}")
    expect(input()).toHaveAttribute("aria-activedescendant", options[0]?.id)
    expect(options[0]).toHaveAttribute("aria-selected", "true")
    expect(options[1]).toHaveAttribute("aria-selected", "false")
    await user.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}")
    // Wraps from the last option to the first.
    expect(input()).toHaveAttribute("aria-activedescendant", options[0]?.id)
    await user.keyboard("{ArrowUp}")
    expect(input()).toHaveAttribute("aria-activedescendant", options[2]?.id)
    await user.keyboard("{ArrowUp}{ArrowUp}")
    expect(input()).toHaveAttribute("aria-activedescendant", options[0]?.id)

    await user.keyboard("{Enter}")
    await flush()
    expect(listbox()).toBeNull()
    expect(input()).toHaveAttribute("aria-expanded", "false")
    expect(input()).not.toHaveAttribute("aria-activedescendant")
    expect(urls()).toContain(`/api/ruian/address/${PETRINY.kod}`)
    expect(view.data("/address")).toEqual(PETRINY)
    expect(input()).toHaveFocus()
  })

  it("Enter without an active option picks nothing and is not passed on", async () => {
    useFakeClock()
    const view = await renderComponent(field({ enterAction: { event: { name: "enter" } } }))
    const user = fastUser()
    await typeAndSearch("Na P", user)
    await user.keyboard("{Enter}")
    await flush()
    expect(view.dispatched).toHaveLength(0)
    expect(view.data("/address")).toBeNull()
  })

  it("Escape closes the list and keeps the text and the value (D18)", async () => {
    useFakeClock()
    const escape = { event: { name: "addressEscape" } }
    const view = await renderComponent(field({ escapeAction: escape }, { address: OTHER }))
    const user = fastUser()
    await user.click(input())
    await user.clear(input())
    await user.keyboard("Na P")
    await advance(300)
    expect(view.data("/address")).toBeNull()
    expect(listbox()).not.toBeNull()
    await user.keyboard("{ArrowDown}{Escape}")
    expect(listbox()).toBeNull()
    expect(input()).toHaveAttribute("aria-expanded", "false")
    expect(input()).toHaveValue("Na P")
    // The first Escape only closed the list.
    expect(view.dispatched.map((m) => m.action.name)).not.toContain("addressEscape")
  })

  it("ArrowDown reopens a closed list with the last suggestions", async () => {
    useFakeClock()
    await renderComponent(field())
    const user = fastUser()
    await typeAndSearch("Na P", user)
    await user.keyboard("{Escape}")
    expect(listbox()).toBeNull()
    await user.keyboard("{ArrowDown}")
    expect(listbox()).not.toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

describe("AddressAutocomplete selection", () => {
  it("a click fetches the detail, writes the Address and fires changeAction", async () => {
    useFakeClock()
    const view = await renderComponent(field({ changeAction: CHANGE, showDetail: true }))
    const user = fastUser()
    await typeAndSearch("Na P", user)
    await user.click(screen.getByRole("option", { name: OTHER.text }))
    await flush()
    expect(urls()).toEqual(["/api/ruian/suggest?q=Na%20P", `/api/ruian/address/${OTHER.kod}`])
    expect(view.data("/address")).toEqual(OTHER)
    expect(input()).toHaveValue(OTHER.text)
    expect(input()).toHaveFocus()
    expect(detail()).not.toBeNull()
    expect(view.dispatched).toHaveLength(1)
    const message = view.dispatched[0]
    expect(message?.action.name).toBe("addressChanged")
    expect(message?.action.sourceComponentId).toBe("root")
    expect(message?.action.surfaceId).toBe(SURFACE)
    expect(message?.action.context).toEqual({ field: "address", value: OTHER })
  })

  it("a literal value is not written back but still changes locally", async () => {
    useFakeClock()
    const messages = field({ value: undefined, showDetail: true })
    const view = await renderComponent(messages)
    await typeAndSearch("Na P")
    await fastUser().click(screen.getByRole("option", { name: OTHER.text }))
    await flush()
    expect(input()).toHaveValue(OTHER.text)
    expect(detail()).not.toBeNull()
    expect(view.data("/address")).toBeNull()
  })
})

describe("AddressAutocomplete ruianUrl", () => {
  it.each([
    ["a relative path", "/proxy/ruian/", "/proxy/ruian"],
    ["an absolute URL", "https://ruian.test/api", "https://ruian.test/api"],
    ["a blank value (default)", "  ", "/api/ruian"],
  ])("calls the proxy at %s", async (_label, ruianUrl, base) => {
    useFakeClock()
    const view = await renderComponent(field({ ruianUrl }))
    const user = fastUser()
    await typeAndSearch("Na P", user)
    await user.click(screen.getByRole("option", { name: OTHER.text }))
    await flush()
    expect(urls()).toEqual([`${base}/suggest?q=Na%20P`, `${base}/address/${OTHER.kod}`])
    expect(view.data("/address")).toEqual(OTHER)
  })
})

describe("AddressAutocomplete stale responses", () => {
  it("a late suggestion response of an older query is discarded", async () => {
    useFakeClock()
    const first = deferred()
    route = (url) => {
      if (url.endsWith("q=Na%20P")) return first.promise
      if (url.endsWith("q=Na%20Pe")) return reply(200, { items: [ITEMS[2]] })
      return defaultRoute(url)
    }
    await renderComponent(field())
    const user = fastUser()
    await typeAndSearch("Na P", user)
    expect(statusText()).toBe("Načítání…")
    await user.keyboard("e")
    // Typing again aborted the request in flight.
    expect(signals[0]?.aborted).toBe(true)
    await advance(300)
    expect(optionTexts()).toEqual([OTHER.text])
    first.resolve(reply(200, { items: ITEMS }))
    await flush()
    expect(optionTexts()).toEqual([OTHER.text])
    expect(signals[1]?.aborted).toBe(false)
  })

  it("a detail response that arrives after typing resumed is not written", async () => {
    useFakeClock()
    const detailReply = deferred()
    route = (url) => (url.includes("/address/") ? detailReply.promise : defaultRoute(url))
    const view = await renderComponent(field({ changeAction: CHANGE }))
    const user = fastUser()
    await typeAndSearch("Na P", user)
    await user.click(screen.getByRole("option", { name: PETRINY.text }))
    await user.keyboard("x")
    expect(signals[1]?.aborted).toBe(true)
    detailReply.resolve(reply(200, PETRINY))
    await flush()
    expect(view.data("/address")).toBeNull()
    expect(view.dispatched).toHaveLength(0)
  })
})

describe("AddressAutocomplete error and empty states", () => {
  it.each([
    ["an empty list", reply(200, { items: [], more: false }), "Adresa nenalezena"],
    ["a 404", reply(404, { error: "x" }), "Adresa nenalezena"],
    ["a 500", reply(500, { error: "x" }), UNAVAILABLE],
    ["a network error", new TypeError("Failed to fetch"), UNAVAILABLE],
  ])("%s shows its status", async (_name, result, message) => {
    useFakeClock()
    route = () => result
    await renderComponent(field())
    await typeAndSearch("Na P")
    expect(listbox()).toBeNull()
    expect(screen.getByRole("status")).toHaveTextContent(message)
    expect(input()).toHaveAttribute("aria-expanded", "false")
  })

  it("typing continues after a failed search, and the next search shows its options", async () => {
    useFakeClock()
    route = () => reply(502, {})
    await renderComponent(field())
    const user = fastUser()
    await typeAndSearch("Na P", user)
    expect(statusText()).toBe(UNAVAILABLE)
    expect(input()).toHaveFocus()
    expect(input()).toHaveValue("Na P")
    route = defaultRoute
    await user.keyboard("etř")
    expect(input()).toHaveValue("Na Petř")
    await advance(300)
    expect(statusText()).toBeNull()
    expect(optionTexts()).toEqual(ITEMS.map((item) => item.text))
  })

  it("a failed detail shows unavailable and leaves the value null", async () => {
    useFakeClock()
    route = (url) => (url.includes("/address/") ? reply(502, {}) : defaultRoute(url))
    const view = await renderComponent(field({ changeAction: CHANGE }))
    const user = fastUser()
    await typeAndSearch("Na P", user)
    await user.click(screen.getByRole("option", { name: PETRINY.text }))
    await flush()
    expect(statusText()).toBe(UNAVAILABLE)
    expect(view.data("/address")).toBeNull()
    expect(view.dispatched).toHaveLength(0)
    await user.keyboard("{Escape}")
    expect(statusText()).toBeNull()
    expect(input()).toHaveValue(PETRINY.text)
  })

  it.each([
    ["cs", "Adresa nenalezena", "Začněte psát adresu…"],
    ["en", "No address found", "Start typing an address…"],
  ] as const)("texts in %s", async (locale, noResults, placeholder) => {
    useFakeClock()
    route = () => reply(200, { items: [] })
    await renderComponent(field(), { locale })
    expect(input()).toHaveAttribute("placeholder", placeholder)
    await typeAndSearch("Na P")
    expect(statusText()).toBe(noResults)
  })

  it("a placeholder prop wins over the library text", async () => {
    await renderComponent(field({ placeholder: "Street…" }))
    expect(input()).toHaveAttribute("placeholder", "Street…")
  })
})

describe("AddressAutocomplete typing after a selection", () => {
  it("one keystroke writes null and commits once", async () => {
    useFakeClock()
    const view = await renderComponent(
      field({ changeAction: CHANGE, showDetail: true }, { address: PETRINY })
    )
    const user = fastUser()
    await user.click(input())
    await user.keyboard("{End}x")
    expect(view.data("/address")).toBeNull()
    expect(input()).toHaveValue(`${PETRINY.text}x`)
    expect(detail()).toBeNull()
    await user.keyboard("yz")
    expect(view.dispatched).toHaveLength(1)
    expect(view.dispatched[0]?.action.context).toEqual({ field: "address", value: null })
  })

  it("readOnly and disabled write nothing and fetch nothing", async () => {
    useFakeClock()
    for (const props of [{ readOnly: true }, { disabled: true }]) {
      const view = await renderComponent(
        field({ ...props, changeAction: CHANGE }, { address: PETRINY })
      )
      const user = fastUser()
      await user.type(input(), "Na Pe", { skipClick: !("readOnly" in props) })
      await advance(1000)
      expect(view.data("/address")).toEqual(PETRINY)
      expect(input()).toHaveValue(PETRINY.text)
      view.unmount()
    }
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe("AddressAutocomplete checks and actions", () => {
  it.each([
    ["cs", "Toto pole je povinné"],
    ["en", "This field is required"],
  ] as const)(
    "required with no value shows its message after blur (%s)",
    async (locale, message) => {
      useFakeClock()
      const view = await renderComponent(field({ required: true }), { locale })
      expect(input()).toHaveAttribute("aria-required", "true")
      const user = fastUser()
      await user.click(input())
      expect(screen.queryByText(message)).toBeNull()
      await user.tab()
      expect(screen.getByText(message)).toBeInTheDocument()
      expect(input()).toHaveAttribute("aria-invalid", "true")

      await typeAndSearch("Na P", user)
      await user.click(screen.getByRole("option", { name: PETRINY.text }))
      await flush()
      expect(view.data("/address")).toEqual(PETRINY)
      expect(screen.queryByText(message)).toBeNull()
      expect(input()).not.toHaveAttribute("aria-invalid")
    }
  )

  it("Escape with the list closed fires escapeAction with the value and keeps it", async () => {
    const view = await renderComponent(
      field({ escapeAction: { event: { name: "addressEscape" } } }, { address: PETRINY })
    )
    await view.user.click(input())
    await view.user.keyboard("{Escape}")
    expect(view.dispatched.map((m) => m.action.name)).toEqual(["addressEscape"])
    expect(view.dispatched[0]?.action.context).toEqual({ value: PETRINY })
    expect(view.data("/address")).toEqual(PETRINY)
    expect(input()).toHaveValue(PETRINY.text)
  })

  it("Enter with the list closed fires enterAction with the value", async () => {
    const view = await renderComponent(
      field({ enterAction: { event: { name: "addressEnter" } } }, { address: PETRINY })
    )
    await view.user.click(input())
    await view.user.keyboard("{Enter}")
    expect(view.dispatched.map((m) => m.action.name)).toEqual(["addressEnter"])
    expect(view.dispatched[0]?.action.context).toEqual({ value: PETRINY })
  })
})

describe("AddressAutocomplete accessibility", () => {
  it("has no axe violations closed, with the detail, open and with a status", async () => {
    useFakeClock()
    const view: RenderA2UIResult = await renderComponent(
      field({ showDetail: true }, { address: PETRINY })
    )
    expect(await axe(view.container)).toHaveNoViolations()
    const user = fastUser()
    await user.click(input())
    await user.clear(input())
    await user.keyboard("Na P")
    await advance(300)
    await user.keyboard("{ArrowDown}")
    expect(listbox()).not.toBeNull()
    expect(await axe(view.container)).toHaveNoViolations()
    route = () => reply(500, {})
    await user.keyboard("e")
    await advance(300)
    expect(statusText()).toBe(UNAVAILABLE)
    expect(await axe(view.container)).toHaveNoViolations()
  })
})
