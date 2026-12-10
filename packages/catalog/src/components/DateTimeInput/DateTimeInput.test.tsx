import { fireEvent, screen, waitFor } from "@testing-library/react"
import {
  createRegistry,
  defineComponent,
  FormProvider,
  type RendererConfig,
  RendererProvider,
  type WidgetProps,
} from "@tswebui/renderer/react"
import {
  expectNoRenderErrors,
  type RenderA2UIResult,
  renderA2UI,
} from "@tswebui/renderer/react/testing"
import { buildBindingMap, buildCatalog } from "@tswebui/schemas/build/browser"
import { schema } from "@tswebui/schemas/components/DateTimeInput/schema"
import { ComponentId, componentSchema } from "@tswebui/schemas/schema/common"
import { compileComponentSchema } from "@tswebui/schemas/schema/testing"
import type { ReactNode } from "react"
import { type Static, Type } from "typebox"
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest"
import { axe } from "vitest-axe"
import { createCatalogClientState } from "../../functions/clientState"
import { createCatalogFunctionRegistry } from "../../functions/impl"
import {
  getLanguage,
  type Language,
  LOCALE_STORAGE_KEY,
  setLocale,
  toLocaleTag,
} from "../../runtime/locale"
import { OverlayProvider } from "../../runtime/overlay"
import { getTimeZone, setTimeZone } from "../../runtime/timeZone"
import { componentHarness, renderComponent } from "../../testing/renderComponent"
import DateTimeInputDefinition from "./index"

// architecture.md §10.2 mapping: (1) schema; (2) bound read, external
// updates while blurred and focused, literal value, readOnly and disabled; (3) 2W write on blur,
// Enter, calendar pick, Today and Clear, "" on empty, reverts out of range; (4) exact changeAction,
// enterAction and escapeAction payloads with `value`; (5) required and explicit checks after blur,
// bounds from bindings; (6) keyboard (Enter consumes a typed value, the second Enter submits,
// Escape) and ARIA (label, aria-label, aria-required, aria-invalid, aria-describedby, calendar
// button name); (7) vitest-axe closed, open and en; (8) cs and en display, placeholder and parsing.
// Date-time mode: D17 write with the offset of the date, a Z instant read in local time, a pick
// keeps the time, the time field (aria-label from form.time, cs and en), Now within bounds, Close,
// Enter and axe. Time-only mode: HH:mm and HH:mm:ss writes, time-of-day bounds, "" and axe.

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
const SURFACE = "dateTimeInput"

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

const BOUND = { "@path": "/date" }

/** A DateTimeInput root labelled "Date", bound to /date unless `value` is overridden. */
const field = (props: Record<string, unknown> = {}, data: Record<string, unknown> = { date: "" }) =>
  surface([{ id: "root", component: "DateTimeInput", label: "Date", value: BOUND, ...props }], data)

const input = (): HTMLInputElement => screen.getByRole("textbox") as HTMLInputElement
const calendarButton = (name = "Otevřít kalendář"): HTMLElement =>
  screen.getByRole("button", { name })

/** Replaces the text of the input with `text` (the input gets focus). */
async function typeText(view: RenderA2UIResult, text: string): Promise<void> {
  await view.user.clear(input())
  if (text !== "") await view.user.keyboard(text)
}

/** The day cell of the open calendar (react-day-picker sets `data-day` = ISO date on the cell). */
const dayCell = (iso: string): HTMLElement => {
  const cell = document.querySelector<HTMLElement>(`td[data-day="${iso}"]`)
  if (cell === null) throw new Error(`day ${iso} not rendered`)
  return cell
}
const dayButton = (iso: string): HTMLButtonElement => {
  const button = dayCell(iso).querySelector("button")
  if (button === null) throw new Error(`day ${iso} has no button`)
  return button
}
const isDayDisabled = (iso: string): boolean => dayCell(iso).hasAttribute("data-disabled")

/** The weekday header names (react-day-picker hides the header row from AT, the cells keep the full name). */
const weekdayNames = (grid: HTMLElement): (string | null)[] =>
  Array.from(grid.querySelectorAll("th")).map((th) => th.getAttribute("aria-label"))

async function openCalendar(view: RenderA2UIResult, name?: string): Promise<HTMLElement> {
  await view.user.click(calendarButton(name))
  return screen.findByRole("grid")
}

/** Pins "today" to 2026-10-22 10:00 local time; only Date is faked, timers stay real. */
function pinToday(): void {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 9, 22, 10) })
  onTestFinished(() => {
    vi.useRealTimers()
  })
}

beforeEach(() => {
  vi.stubEnv("TZ", "Europe/Prague")
})

afterEach(() => {
  vi.unstubAllEnvs()
})

// --- Test-local Form stub (RF4) ---------------------------------------------------------------
// The Form component (C35) does not exist yet; the stub lives only in this file, so folder
// discovery never picks it up.

const FORM = "_DateTimeInputTestForm"

const FormStubProps = Type.Object({
  component: Type.Literal(FORM),
  child: ComponentId({ description: "Form body." }),
})
type FormStubDef = Static<typeof FormStubProps>
const formStubSchema = componentSchema(FormStubProps)

function FormStub({ props, api }: WidgetProps<FormStubDef>): ReactNode {
  const child: unknown = props.child
  return (
    <FormProvider componentId={api.componentId}>
      <div data-a2ui-form={api.componentId}>
        {typeof child === "string" ? api.renderChild(child) : null}
      </div>
    </FormProvider>
  )
}

type StubHarness = {
  readonly registry: ReturnType<typeof createRegistry>
  readonly catalog: ReturnType<typeof buildCatalog>
  readonly bindingMap: ReturnType<typeof buildBindingMap>
}
let stubHarness: StubHarness | undefined

function getStubHarness(): StubHarness {
  if (stubHarness !== undefined) return stubHarness
  const h = componentHarness()
  const schemas = [...h.schemas, { name: FORM, schema: formStubSchema }]
  stubHarness = {
    registry: createRegistry([...h.components, defineComponent({ name: FORM, impl: FormStub })]),
    catalog: buildCatalog(schemas),
    bindingMap: buildBindingMap(schemas),
  }
  return stubHarness
}

/** Like `renderComponent`, with the Form stub registered. */
async function renderWithForm(
  messages: readonly unknown[],
  locale: Language = "cs"
): Promise<RenderA2UIResult> {
  const { registry, catalog, bindingMap } = getStubHarness()
  const previous = getLanguage()
  setLocale(locale)
  onTestFinished(() => {
    setLocale(previous)
    localStorage.removeItem(LOCALE_STORAGE_KEY)
  })
  const functions = createCatalogFunctionRegistry()
  const config: RendererConfig = {
    registry,
    bindingMap,
    functions,
    clientState: createCatalogClientState(),
  }
  const wrapper = ({ children }: { children?: ReactNode }) => (
    <RendererProvider config={config}>
      <OverlayProvider>{children}</OverlayProvider>
    </RendererProvider>
  )
  return renderA2UI(messages, {
    registry,
    catalog,
    bindingMap,
    functions,
    locale: toLocaleTag(locale),
    wrapper,
  })
}

/** A Form stub with a DateTimeInput "Date" and a submit Button "Send". */
function formDef(fieldProps: Record<string, unknown> = {}, data: Record<string, unknown> = {}) {
  return surface(
    [
      { id: "root", component: FORM, child: "body" },
      { id: "body", component: "Column", children: ["date", "send"] },
      {
        id: "date",
        component: "DateTimeInput",
        label: "Date",
        value: { "@path": "/form/date" },
        ...fieldProps,
      },
      {
        id: "send",
        component: "Button",
        child: "sendLabel",
        formRole: "submit",
        action: { event: { name: "send", context: { date: { "@path": "/form/date" } } } },
      },
      { id: "sendLabel", component: "Text", text: "Send" },
    ],
    { form: { date: "" }, ...data }
  )
}

const dispatchedNames = (view: RenderA2UIResult): string[] =>
  view.dispatched.map((message) => message.action.name)

type PropJson = {
  description?: string
  default?: unknown
  type?: unknown
  $ref?: string
  then?: { oneOf?: unknown[] }
}
type PropsPart = { required?: string[]; properties?: Record<string, PropJson> }

/** Finds the object part of a component schema that declares `value`. */
function propsPart(node: unknown): PropsPart {
  const queue: unknown[] = [node]
  while (queue.length > 0) {
    const current = queue.shift()
    if (current === null || typeof current !== "object") continue
    const obj = current as PropsPart & { allOf?: unknown[] }
    if (obj.properties?.value !== undefined) return obj
    if (Array.isArray(obj.allOf)) queue.push(...obj.allOf)
  }
  throw new Error("DateTimeInput props not found in schema")
}

const FIELD_BASE_PROPS = [
  "required",
  "disabled",
  "readOnly",
  "placeholder",
  "hint",
  "error",
  "hideLabel",
  "autofocus",
  "changeAction",
  "enterBehavior",
  "enterAction",
  "escapeAction",
  "excludeFromSubmit",
]

describe("DateTimeInput schema and examples", () => {
  it("registers under the name DateTimeInput", () => {
    expect(DateTimeInputDefinition.name).toBe("DateTimeInput")
  })

  it("matches the C30 props table", () => {
    const part = propsPart(schema)
    const props = part.properties ?? {}
    expect(part.required).toEqual(["component", "value"])
    expect(Object.keys(props).sort()).toEqual(
      [
        "component",
        "value",
        "enableDate",
        "enableTime",
        "min",
        "max",
        "label",
        "disableFuture",
        "showTodayButton",
        "showClearButton",
        "todayButtonText",
        "clearButtonText",
        "displayFormat",
        "selectAllOnFocus",
        ...FIELD_BASE_PROPS,
      ].sort()
    )
    for (const name of ["value", "label", "todayButtonText", "clearButtonText", "min", "max"]) {
      expect(props[name]?.$ref, name).toMatch(/DynamicString$/)
    }
    for (const name of ["min", "max"]) {
      expect(props[name]?.then?.oneOf, name).toEqual([
        { format: "date" },
        { format: "time" },
        { format: "date-time" },
      ])
    }
    expect(props.enableDate?.type).toBe("boolean")
    expect(props.enableDate?.default).toBe(false)
    expect(props.enableTime?.default).toBe(false)
    expect(props.disableFuture?.default).toBe(false)
    expect(props.showTodayButton?.default).toBe(true)
    expect(props.showClearButton?.default).toBe(true)
    expect(props.selectAllOnFocus?.default).toBe(true)
    expect(props.displayFormat?.type).toBe("string")
    for (const [name, prop] of Object.entries(props)) {
      if (name === "component") continue
      expect(prop.description, name).toBeTruthy()
    }
  })

  it("validates props", () => {
    const validate = compileComponentSchema(schema)
    const base = { id: "d", component: "DateTimeInput", value: "" }
    expect(validate(base)).toBe(true)
    expect(validate({ id: "d", component: "DateTimeInput" })).toBe(false)
    expect(
      validate({
        ...base,
        value: { "@path": "/d" },
        label: "Date",
        enableDate: true,
        enableTime: false,
        min: "2026-01-01",
        max: { "@path": "/max" },
        disableFuture: true,
        showTodayButton: false,
        showClearButton: false,
        todayButtonText: "Now",
        clearButtonText: { "@path": "/clear" },
        displayFormat: "dd.MM.yyyy",
        selectAllOnFocus: false,
        required: true,
        "@checks": [{ condition: { "@path": "/ok" }, message: "m" }],
        enterBehavior: "next",
      })
    ).toBe(true)
    expect(validate({ ...base, unknown: 1 })).toBe(false)
    expect(validate({ ...base, min: "nope" })).toBe(false)
    expect(validate({ ...base, min: { "@path": "/limits/min" } })).toBe(true)
    expect(validate({ ...base, max: "2026-10-16T12:00:00Z" })).toBe(true)
  })

  it("the catalog validator accepts a bound field", () => {
    const { validator } = componentHarness()
    expect(validator.validateServerBatch(field(), CATALOG_ID).valid).toBe(true)
    expect(validator.validateServerBatch(field({ step: 1 }), CATALOG_ID).valid).toBe(false)
  })
})

describe("DateTimeInput binding and writes", () => {
  it("reads the bound value and follows external updates while blurred", async () => {
    const view = await renderComponent(field({}, { date: "2026-10-16" }))
    expect(input()).toHaveValue("16.10.2026")
    await view.push([dataModel("/date", "2026-01-05")])
    expect(input()).toHaveValue("5.1.2026")
    await view.push([dataModel("/date", "")])
    expect(input()).toHaveValue("")
    expectNoRenderErrors(view)
  })

  it("an external change while focused keeps the typed text, after blur it is shown", async () => {
    const view = await renderComponent(field({}, { date: "2026-10-16" }))
    await view.user.click(input())
    await view.push([dataModel("/date", "2026-11-01")])
    expect(input()).toHaveValue("16.10.2026")
    await view.user.tab()
    expect(input()).toHaveValue("1.11.2026")
    expect(view.data("/date")).toBe("2026-11-01")
  })

  it("typing does not write; blur writes YYYY-MM-DD and reformats", async () => {
    const view = await renderComponent(field())
    await typeText(view, "16. 10. 2026")
    expect(view.data("/date")).toBe("")
    await view.user.tab()
    expect(view.data("/date")).toBe("2026-10-16")
    expect(input()).toHaveValue("16.10.2026")
  })

  it("compact 161026 writes 2026-10-16", async () => {
    const view = await renderComponent(field())
    await typeText(view, "161026")
    await view.user.tab()
    expect(view.data("/date")).toBe("2026-10-16")
  })

  it("an overflow date 31.2.2024 reverts to the last valid value", async () => {
    const view = await renderComponent(field({}, { date: "2026-10-16" }))
    await typeText(view, "31.2.2024")
    await view.user.tab()
    expect(view.data("/date")).toBe("2026-10-16")
    expect(input()).toHaveValue("16.10.2026")
  })

  it('empty text + blur writes ""', async () => {
    const view = await renderComponent(field({}, { date: "2026-10-16" }))
    await typeText(view, "")
    await view.user.tab()
    expect(view.data("/date")).toBe("")
    expect(input()).toHaveValue("")
  })

  it("a literal value is shown and the typed value is kept locally", async () => {
    const view = await renderComponent(field({ value: "2026-10-16" }, { other: 1 }))
    expect(input()).toHaveValue("16.10.2026")
    await typeText(view, "1.2.2026")
    await view.user.tab()
    expect(input()).toHaveValue("1.2.2026")
    expect(view.data("/")).toEqual({ other: 1 })
  })

  it("re-formats when the displayFormat is set", async () => {
    const view = await renderComponent(
      field({ displayFormat: "dd.MM.yyyy" }, { date: "2026-04-05" })
    )
    expect(input()).toHaveValue("05.04.2026")
    expect(input()).toHaveAttribute("placeholder", "dd.mm.yyyy")
    await typeText(view, "6.4.2026")
    await view.user.tab()
    expect(input()).toHaveValue("06.04.2026")
    expect(view.data("/date")).toBe("2026-04-06")
  })

  it("an explicit placeholder wins over the mask", async () => {
    await renderComponent(field({ placeholder: "Pick a day" }))
    expect(input()).toHaveAttribute("placeholder", "Pick a day")
  })
})

describe("DateTimeInput bounds", () => {
  const bounds = { min: "2026-04-10", max: "2026-04-20" }

  it("an out-of-range typed value reverts on blur", async () => {
    const view = await renderComponent(field(bounds, { date: "2026-04-15" }))
    await typeText(view, "9.4.2026")
    await view.user.tab()
    expect(view.data("/date")).toBe("2026-04-15")
    expect(input()).toHaveValue("15.4.2026")
    await typeText(view, "21.4.2026")
    await view.user.tab()
    expect(view.data("/date")).toBe("2026-04-15")
    await typeText(view, "20.4.2026")
    await view.user.tab()
    expect(view.data("/date")).toBe("2026-04-20")
  })

  it("an out-of-range value on Enter reverts and stops (no write, no submit)", async () => {
    const view = await renderWithForm(formDef(bounds, { form: { date: "2026-04-15" } }))
    await typeText(view, "9.4.2026{Enter}")
    expect(view.data("/form/date")).toBe("2026-04-15")
    expect(input()).toHaveValue("15.4.2026")
    expect(view.dispatched).toHaveLength(0)
  })

  it("min/max from bindings follow data model updates", async () => {
    const view = await renderComponent(
      field(
        { min: { "@path": "/limits/min" }, max: { "@path": "/limits/max" } },
        { date: "2026-04-15", limits: { min: "2026-04-10", max: "2026-04-20" } }
      )
    )
    await typeText(view, "12.4.2026")
    await view.user.tab()
    expect(view.data("/date")).toBe("2026-04-12")

    await view.push([dataModel("/limits/min", "2026-04-14")])
    await typeText(view, "13.4.2026")
    await view.user.tab()
    expect(view.data("/date")).toBe("2026-04-12")
    expect(input()).toHaveValue("12.4.2026")

    await view.push([dataModel("/limits/max", "2026-04-18")])
    await openCalendar(view)
    expect(isDayDisabled("2026-04-13")).toBe(true)
    expect(isDayDisabled("2026-04-14")).toBe(false)
    expect(isDayDisabled("2026-04-18")).toBe(false)
    expect(isDayDisabled("2026-04-19")).toBe(true)
  })
})

describe("DateTimeInput calendar", () => {
  const bounds = { min: "2026-04-10", max: "2026-04-20" }

  it("disables the days outside min/max and starts the week on Monday", async () => {
    const view = await renderComponent(field(bounds, { date: "2026-04-15" }))
    const grid = await openCalendar(view)
    expect(isDayDisabled("2026-04-09")).toBe(true)
    expect(isDayDisabled("2026-04-21")).toBe(true)
    expect(isDayDisabled("2026-04-10")).toBe(false)
    expect(isDayDisabled("2026-04-20")).toBe(false)
    expect(dayButton("2026-04-09")).toBeDisabled()
    expect(dayCell("2026-04-15")).toHaveAttribute("aria-selected", "true")
    const headers = weekdayNames(grid)
    expect(headers[0]).toBe("pondělí")
    expect(headers[6]).toBe("neděle")
  })

  it("a pick writes the day and closes the popover", async () => {
    const view = await renderComponent(
      field({ ...bounds, changeAction: { event: { name: "changed" } } }, { date: "2026-04-15" })
    )
    await openCalendar(view)
    await view.user.click(dayButton("2026-04-12"))
    expect(view.data("/date")).toBe("2026-04-12")
    await waitFor(() => expect(screen.queryByRole("grid")).not.toBeInTheDocument())
    expect(input()).toHaveValue("12.4.2026")
    expect(dispatchedNames(view)).toEqual(["changed"])
    expect(view.dispatched[0]?.action.context).toEqual({ value: "2026-04-12" })
  })

  it("the footer shows at once; the lazily loaded day grid follows", async () => {
    const view = await renderComponent(field())
    await view.user.click(calendarButton())
    // The calendar panel (react-day-picker) is a lazy chunk; the footer is not part of it.
    expect(screen.getByRole("button", { name: "Dnes" })).toBeInTheDocument()
    const grid = await screen.findByRole("grid")
    expect(weekdayNames(grid)[0]).toBe("pondělí")
  })

  it("Today is disabled when today is outside min/max", async () => {
    pinToday()
    const view = await renderComponent(field(bounds, { date: "2026-04-15" }))
    await openCalendar(view)
    expect(screen.getByRole("button", { name: "Dnes" })).toBeDisabled()
  })

  it("Today writes today's date when it is allowed", async () => {
    pinToday()
    const view = await renderComponent(
      field({ changeAction: { event: { name: "changed" } } }, { date: "2026-10-15" })
    )
    await openCalendar(view)
    const today = screen.getByRole("button", { name: "Dnes" })
    expect(today).toBeEnabled()
    await view.user.click(today)
    expect(view.data("/date")).toBe("2026-10-22")
    await waitFor(() => expect(screen.queryByRole("grid")).not.toBeInTheDocument())
    expect(input()).toHaveValue("22.10.2026")
    expect(dispatchedNames(view)).toEqual(["changed"])
  })

  it("disableFuture disables the days after today", async () => {
    pinToday()
    const view = await renderComponent(field({ disableFuture: true }, { date: "2026-10-15" }))
    await openCalendar(view)
    expect(isDayDisabled("2026-10-22")).toBe(false)
    expect(isDayDisabled("2026-10-23")).toBe(true)
    await view.user.keyboard("{Escape}")
    await typeText(view, "23.10.2026")
    await view.user.tab()
    expect(view.data("/date")).toBe("2026-10-15")
  })

  // Under machine load the worker can stall (measured worst case 1.7 s); 30 s is headroom, not a wait.
  it('Clear writes "" and empties the input', async () => {
    const view = await renderComponent(
      field({ changeAction: { event: { name: "changed" } } }, { date: "2026-10-15" })
    )
    await openCalendar(view)
    await view.user.click(screen.getByRole("button", { name: "Vymazat" }))
    expect(view.data("/date")).toBe("")
    expect(input()).toHaveValue("")
    expect(dispatchedNames(view)).toEqual(["changed"])
    expect(view.dispatched[0]?.action.context).toEqual({ value: "" })
  }, 30_000)

  it("the footer buttons can be hidden and relabelled", async () => {
    const view = await renderComponent(
      field({ todayButtonText: "Now", clearButtonText: "Reset" }, { date: "2026-10-15" })
    )
    await openCalendar(view)
    expect(screen.getByRole("button", { name: "Now" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Reset" })).toBeInTheDocument()
    view.unmount()

    const hidden = await renderComponent(
      field({ showTodayButton: false, showClearButton: false }, { date: "2026-10-15" })
    )
    await openCalendar(hidden)
    expect(screen.queryByRole("button", { name: "Dnes" })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Vymazat" })).not.toBeInTheDocument()
  })

  it("readOnly cannot open the calendar and writes nothing; it stays focusable", async () => {
    const view = await renderComponent(
      field(
        { readOnly: true, changeAction: { event: { name: "changed" } } },
        { date: "2026-10-15" }
      )
    )
    expect(calendarButton()).toBeDisabled()
    await view.user.click(calendarButton())
    expect(screen.queryByRole("grid")).not.toBeInTheDocument()
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    expect(input()).toHaveAttribute("readonly")
    expect(input()).not.toHaveAttribute("tabindex", "-1")
    await view.user.tab()
    expect(input()).toHaveFocus()
    await view.user.keyboard("1.1.2026{Enter}")
    await view.user.tab()
    expect(view.data("/date")).toBe("2026-10-15")
    expect(input()).toHaveValue("15.10.2026")
    expect(view.dispatched).toHaveLength(0)
  })

  it("disabled renders a native disabled input and button", async () => {
    await renderComponent(field({ disabled: true }, { date: "2026-10-15" }))
    expect(input()).toBeDisabled()
    expect(calendarButton()).toBeDisabled()
  })

  it("time-only mode renders no calendar button", async () => {
    await renderComponent(field({ enableTime: true }, { date: "" }))
    expect(screen.queryByRole("button")).not.toBeInTheDocument()
  })
})

describe("DateTimeInput keyboard", () => {
  it("Enter after a typed value writes without submitting, the second Enter submits", async () => {
    const view = await renderWithForm(formDef())
    await typeText(view, "16.10.2026{Enter}")
    expect(view.data("/form/date")).toBe("2026-10-16")
    expect(input()).toHaveValue("16.10.2026")
    expect(input()).toHaveFocus()
    expect(view.dispatched).toHaveLength(0)
    await view.user.keyboard("{Enter}")
    expect(dispatchedNames(view)).toEqual(["send"])
    expect(view.dispatched[0]?.action.context).toEqual({ date: "2026-10-16" })
  })

  it("the consuming Enter does not fire enterAction, the second Enter does", async () => {
    const view = await renderWithForm(formDef({ enterAction: { event: { name: "lookup" } } }))
    await typeText(view, "16.10.2026{Enter}")
    expect(view.dispatched).toHaveLength(0)
    await view.user.keyboard("{Enter}")
    expect(dispatchedNames(view)).toEqual(["lookup"])
    expect(view.dispatched[0]?.action.context).toEqual({ value: "2026-10-16" })
  })

  it("Enter on an unchanged value submits at once", async () => {
    const view = await renderWithForm(formDef({}, { form: { date: "2026-10-16" } }))
    await view.user.click(input())
    await view.user.keyboard("{Enter}")
    expect(dispatchedNames(view)).toEqual(["send"])
  })

  it("escapeAction dispatches with the value and keeps it", async () => {
    const view = await renderComponent(
      field({ escapeAction: { event: { name: "close" } } }, { date: "2026-10-16" })
    )
    await view.user.click(input())
    await view.user.keyboard("{Escape}")
    expect(input()).toHaveValue("16.10.2026")
    expect(view.data("/date")).toBe("2026-10-16")
    expect(dispatchedNames(view)).toEqual(["close"])
    expect(view.dispatched[0]?.action.context).toEqual({ value: "2026-10-16" })
  })
})

describe("DateTimeInput actions", () => {
  const CHANGE = { event: { name: "changed", context: { field: "date" } } }

  it("changeAction fires once after blur with a change, not without one", async () => {
    const view = await renderComponent(field({ changeAction: CHANGE }, { date: "2026-10-01" }))
    await view.user.click(input())
    await view.user.tab()
    expect(view.dispatched).toHaveLength(0)

    await typeText(view, "16.10.2026")
    expect(view.dispatched).toHaveLength(0)
    await view.user.tab()
    expect(view.dispatched).toHaveLength(1)
    const action = view.dispatched[0]?.action
    expect(action?.name).toBe("changed")
    expect(action?.sourceComponentId).toBe("root")
    expect(action?.context).toEqual({ field: "date", value: "2026-10-16" })

    await typeText(view, "16.10.2026")
    await view.user.tab()
    expect(view.dispatched).toHaveLength(1)
  })
})

describe("DateTimeInput checks", () => {
  it.each([
    ["cs", "Toto pole je povinné"],
    ["en", "This field is required"],
  ] as const)('required with "" shows the message after blur (%s)', async (locale, message) => {
    const view = await renderComponent(field({ required: true }), { locale })
    expect(input()).toHaveAttribute("aria-required", "true")
    await view.user.click(input())
    await view.user.tab()
    const shown = screen.getByText(message)
    expect(input()).toHaveAttribute("aria-invalid", "true")
    expect(input()).toHaveAttribute("aria-describedby", shown.id)
  })

  it("explicit checks show their message after blur", async () => {
    const view = await renderComponent(
      field({
        "@checks": [
          {
            condition: { "@call": "required", args: { value: BOUND } },
            message: "Pick a day",
          },
        ],
      })
    )
    await view.user.click(input())
    await view.user.tab()
    expect(screen.getByText("Pick a day")).toBeInTheDocument()
  })
})

describe("DateTimeInput selectAllOnFocus", () => {
  const selectedAll = (el: HTMLInputElement): boolean =>
    el.selectionStart === 0 && el.selectionEnd === el.value.length

  it("selects the text on focus by default", async () => {
    await renderComponent(field({}, { date: "2026-10-16" }))
    input().focus()
    await waitFor(() => expect(selectedAll(input())).toBe(true))
  })

  it("does not select when false", async () => {
    await renderComponent(field({ selectAllOnFocus: false }, { date: "2026-10-16" }))
    input().focus()
    await new Promise((resolve) => setTimeout(resolve, 10))
    input().setSelectionRange(4, 4)
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(selectedAll(input())).toBe(false)
  })
})

describe("DateTimeInput locale", () => {
  it("cs placeholder is d.m.rrrr", async () => {
    await renderComponent(field())
    expect(input()).toHaveAttribute("placeholder", "d.m.rrrr")
  })

  it("en-GB: display, placeholder, parsing and the calendar button name", async () => {
    const view = await renderComponent(field({}, { date: "2026-10-16" }), { locale: "en" })
    expect(input()).toHaveValue("16/10/2026")
    expect(input()).toHaveAttribute("placeholder", "dd/mm/yyyy")
    expect(calendarButton("Open calendar")).toBeInTheDocument()
    await typeText(view, "05/04/2026")
    await view.user.tab()
    expect(view.data("/date")).toBe("2026-04-05")
    expect(input()).toHaveValue("05/04/2026")
    const grid = await openCalendar(view, "Open calendar")
    expect(weekdayNames(grid)[0]).toBe("Monday")
    expect(screen.getByRole("button", { name: "Today" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Clear" })).toBeInTheDocument()
  })
})

describe("DateTimeInput accessibility", () => {
  it("the open popover has no axe violations", async () => {
    const view = await renderComponent(field({}, { date: "2026-10-16" }))
    await openCalendar(view)
    // The popover is portalled; check it and the field (the page-level region rule is not ours).
    expect(await axe(screen.getByRole("dialog"))).toHaveNoViolations()
    expect(await axe(view.container)).toHaveNoViolations()
  })

  it("en has no axe violations", async () => {
    const view = await renderComponent(field({ hint: "Help" }, { date: "2026-10-16" }), {
      locale: "en",
    })
    expect(await axe(view.container)).toHaveNoViolations()
  })

  it("label is associated with the control; hideLabel moves it to aria-label", async () => {
    const view = await renderComponent(field({ hint: "Help" }))
    expect(screen.getByRole("textbox", { name: "Date" })).toBe(input())
    expect(input()).toHaveAttribute("aria-describedby", screen.getByText("Help").id)
    view.unmount()
    await renderComponent(field({ hideLabel: true }))
    expect(screen.queryByText("Date")).not.toBeInTheDocument()
    expect(input()).toHaveAttribute("aria-label", "Date")
  })
})

/** A date-time field (enableDate and enableTime). */
const dt = (props: Record<string, unknown> = {}, data: Record<string, unknown> = { date: "" }) =>
  field({ enableDate: true, enableTime: true, ...props }, data)
/** A time-only field. */
const timeOnly = (
  props: Record<string, unknown> = {},
  data: Record<string, unknown> = { date: "" }
) => field({ enableDate: false, enableTime: true, ...props }, data)
/** The 24h time field of the date-time popover. */
const timeField = (name = "Čas"): HTMLInputElement =>
  screen.getByLabelText(name) as HTMLInputElement

describe("DateTimeInput date-time mode", () => {
  it("writes YYYY-MM-DDTHH:mm:ss with the local offset of that date (D17)", async () => {
    const view = await renderComponent(dt())
    await typeText(view, "16.10.2026 14:30")
    await view.user.tab()
    expect(view.data("/date")).toBe("2026-10-16T14:30:00+02:00")
    expect(input()).toHaveValue("16. 10. 2026 14:30")
    await typeText(view, "16.12.2026 9:05")
    await view.user.tab()
    expect(view.data("/date")).toBe("2026-12-16T09:05:00+01:00")
  })

  it("reads a Z instant in local time", async () => {
    const view = await renderComponent(dt({}, { date: "2026-10-16T12:00:00Z" }))
    expect(input()).toHaveValue("16. 10. 2026 14:00")
    await openCalendar(view)
    expect(timeField()).toHaveValue("14:00")
    expect(timeField()).toHaveAttribute("type", "time")
  })

  it("a pick keeps the time and the popover open; Close closes it", async () => {
    const view = await renderComponent(
      dt({ changeAction: { event: { name: "changed" } } }, { date: "2026-10-16T14:30:00+02:00" })
    )
    await openCalendar(view)
    await view.user.click(dayButton("2026-10-20"))
    expect(view.data("/date")).toBe("2026-10-20T14:30:00+02:00")
    expect(screen.getByRole("grid")).toBeInTheDocument()
    expect(input()).toHaveValue("20. 10. 2026 14:30")
    await view.user.click(dayButton("2026-10-27"))
    expect(view.data("/date")).toBe("2026-10-27T14:30:00+01:00")
    expect(view.dispatched.map((m) => m.action.context)).toEqual([
      { value: "2026-10-20T14:30:00+02:00" },
      { value: "2026-10-27T14:30:00+01:00" },
    ])
    await view.user.click(screen.getByRole("button", { name: "Zavřít" }))
    await waitFor(() => expect(screen.queryByRole("grid")).not.toBeInTheDocument())
    expect(input()).toHaveFocus()
  })

  it("a pick on an empty value writes local midnight", async () => {
    pinToday()
    const view = await renderComponent(dt())
    await openCalendar(view)
    await view.user.click(dayButton("2026-10-20"))
    expect(view.data("/date")).toBe("2026-10-20T00:00:00+02:00")
  })

  it("a time change keeps the day and fires changeAction once", async () => {
    const view = await renderComponent(
      dt({ changeAction: { event: { name: "changed" } } }, { date: "2026-10-16T14:30:00+02:00" })
    )
    await openCalendar(view)
    fireEvent.change(timeField(), { target: { value: "09:15" } })
    expect(view.data("/date")).toBe("2026-10-16T09:15:00+02:00")
    expect(timeField()).toHaveValue("09:15")
    expect(input()).toHaveValue("16. 10. 2026 09:15")
    expect(dispatchedNames(view)).toEqual(["changed"])
    expect(view.dispatched[0]?.action.context).toEqual({ value: "2026-10-16T09:15:00+02:00" })
  })

  it("a time change on an empty value uses today", async () => {
    pinToday()
    const view = await renderComponent(dt())
    await openCalendar(view)
    expect(timeField()).toHaveValue("")
    fireEvent.change(timeField(), { target: { value: "09:15" } })
    expect(view.data("/date")).toBe("2026-10-22T09:15:00+02:00")
  })

  it("an out-of-range time writes nothing", async () => {
    const view = await renderComponent(
      dt(
        { max: "2026-10-16T12:00:00+02:00", changeAction: { event: { name: "changed" } } },
        { date: "2026-10-16T10:00:00+02:00" }
      )
    )
    await openCalendar(view)
    fireEvent.change(timeField(), { target: { value: "13:00" } })
    expect(view.data("/date")).toBe("2026-10-16T10:00:00+02:00")
    expect(timeField()).toHaveValue("10:00")
    expect(view.dispatched).toHaveLength(0)
  })

  it.each([
    ["max", { max: "2026-10-22T09:00:00+02:00" }],
    ["min", { min: "2026-10-22T11:00:00+02:00" }],
  ])("Now is disabled when now is outside %s", async (_name, bounds) => {
    pinToday()
    const view = await renderComponent(dt(bounds, { date: "2026-10-16T14:30:00+02:00" }))
    await openCalendar(view)
    expect(screen.getByRole("button", { name: "Nyní" })).toBeDisabled()
  })

  it("Now writes the current instant and keeps the popover open", async () => {
    pinToday()
    const view = await renderComponent(dt({}, { date: "2026-10-16T14:30:00+02:00" }))
    await openCalendar(view)
    expect(screen.queryByRole("button", { name: "Dnes" })).not.toBeInTheDocument()
    const now = screen.getByRole("button", { name: "Nyní" })
    expect(now).toBeEnabled()
    await view.user.click(now)
    expect(view.data("/date")).toBe("2026-10-22T10:00:00+02:00")
    expect(screen.getByRole("grid")).toBeInTheDocument()
    expect(timeField()).toHaveValue("10:00")
  })

  it("todayButtonText overrides the Now label; Close stays without the footer", async () => {
    const view = await renderComponent(dt({ todayButtonText: "Teď" }))
    await openCalendar(view)
    expect(screen.getByRole("button", { name: "Teď" })).toBeInTheDocument()
    view.unmount()
    const hidden = await renderComponent(dt({ showTodayButton: false, showClearButton: false }))
    await openCalendar(hidden)
    expect(screen.queryByRole("button", { name: "Nyní" })).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Zavřít" })).toBeInTheDocument()
  })

  it("cs: the time field is named Čas, buttons Nyní and Zavřít; no hard-coded Time", async () => {
    const view = await renderComponent(dt({}, { date: "2026-10-16T14:30:00+02:00" }))
    await openCalendar(view)
    expect(timeField("Čas")).toHaveAttribute("aria-label", "Čas")
    expect(screen.getByRole("button", { name: "Nyní" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Zavřít" })).toBeInTheDocument()
    expect(screen.queryByLabelText("Time")).not.toBeInTheDocument()
    expect(screen.queryByText("Time")).not.toBeInTheDocument()
  })

  it("en: the time field is named Time, buttons Now and Close; the text round-trips", async () => {
    const view = await renderComponent(dt({}, { date: "2026-10-16T14:30:00+02:00" }), {
      locale: "en",
    })
    expect(input()).toHaveValue("16/10/2026, 14:30")
    await typeText(view, "16/10/2026, 15:45")
    await view.user.tab()
    expect(view.data("/date")).toBe("2026-10-16T15:45:00+02:00")
    expect(input()).toHaveValue("16/10/2026, 15:45")
    await openCalendar(view, "Open calendar")
    expect(timeField("Time")).toHaveAttribute("aria-label", "Time")
    expect(screen.getByRole("button", { name: "Now" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Close" })).toBeInTheDocument()
  })

  it("readOnly cannot open the popover", async () => {
    const view = await renderComponent(
      dt({ readOnly: true }, { date: "2026-10-16T14:30:00+02:00" })
    )
    expect(calendarButton()).toBeDisabled()
    await view.user.click(calendarButton())
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    expect(screen.queryByLabelText("Čas")).not.toBeInTheDocument()
  })

  it("Enter after a typed value writes without submitting, the second Enter submits", async () => {
    const view = await renderWithForm(formDef({ enableDate: true, enableTime: true }))
    await typeText(view, "16.10.2026 14:30{Enter}")
    expect(view.data("/form/date")).toBe("2026-10-16T14:30:00+02:00")
    expect(view.dispatched).toHaveLength(0)
    await view.user.keyboard("{Enter}")
    expect(dispatchedNames(view)).toEqual(["send"])
    expect(view.dispatched[0]?.action.context).toEqual({ date: "2026-10-16T14:30:00+02:00" })
  })

  it.each(["cs", "en"] as const)("the open popover has no axe violations (%s)", async (locale) => {
    const view = await renderComponent(dt({}, { date: "2026-10-16T14:30:00+02:00" }), { locale })
    await openCalendar(view, locale === "cs" ? undefined : "Open calendar")
    expect(await axe(screen.getByRole("dialog"))).toHaveNoViolations()
    expect(await axe(view.container)).toHaveNoViolations()
  })
})

describe("DateTimeInput date-time mode in the client time zone (TZ4)", () => {
  const zoneBefore = getTimeZone()
  const useZone = (zone: string) => {
    setTimeZone(zone)
    onTestFinished(() => setTimeZone(zoneBefore))
  }

  it("shows a Z instant in America/New_York (cs and en)", async () => {
    useZone("America/New_York")
    const view = await renderComponent(dt({}, { date: "2026-11-20T15:00:00Z" }))
    expect(input()).toHaveValue("20. 11. 2026 10:00")
    await openCalendar(view)
    expect(timeField()).toHaveValue("10:00")
    view.unmount()
    await renderComponent(dt({}, { date: "2026-11-20T15:00:00Z" }), { locale: "en" })
    expect(input()).toHaveValue("20/11/2026, 10:00")
  })

  it("typing writes the zone's offset", async () => {
    useZone("America/New_York")
    const view = await renderComponent(dt())
    await typeText(view, "20.11.2026 10:00")
    await view.user.tab()
    expect(view.data("/date")).toBe("2026-11-20T10:00:00-05:00")
    expect(input()).toHaveValue("20. 11. 2026 10:00")
  })

  it("the same instant shows 16:00 in Europe/Prague and 00:00 the next day in Asia/Tokyo", async () => {
    useZone("Europe/Prague")
    const view = await renderComponent(dt({}, { date: "2026-11-20T15:00:00Z" }))
    expect(input()).toHaveValue("20. 11. 2026 16:00")
    view.unmount()
    setTimeZone("Asia/Tokyo")
    await renderComponent(dt({}, { date: "2026-11-20T15:00:00Z" }))
    expect(input()).toHaveValue("21. 11. 2026 00:00")
  })

  it("a Prague spring-gap wall time resolves forward", async () => {
    useZone("Europe/Prague")
    const view = await renderComponent(dt())
    await typeText(view, "29.3.2026 2:30")
    await view.user.tab()
    const written = String(view.data("/date"))
    expect(written).toMatch(/^2026-03-29T03:[03]0:00\+02:00$/)
    expect(Date.parse(written)).toBeGreaterThanOrEqual(Date.UTC(2026, 2, 29, 1, 0))
  })

  it("a Prague gap typed under another browser zone goes to the gap's end", async () => {
    vi.stubEnv("TZ", "Asia/Tokyo")
    useZone("Europe/Prague")
    const view = await renderComponent(dt())
    await typeText(view, "29.3.2026 2:30")
    await view.user.tab()
    expect(view.data("/date")).toBe("2026-03-29T03:00:00+02:00")
  })

  it("an instant max is compared in the zone", async () => {
    useZone("America/New_York")
    const view = await renderComponent(dt({ max: "2026-11-20T15:00:00Z" }))
    await typeText(view, "20.11.2026 10:00")
    await view.user.tab()
    expect(view.data("/date")).toBe("2026-11-20T10:00:00-05:00")
    await typeText(view, "20.11.2026 10:01")
    await view.user.tab()
    expect(view.data("/date")).toBe("2026-11-20T10:00:00-05:00")
  })

  it("date and time modes never move with the zone", async () => {
    useZone("Asia/Tokyo")
    const view = await renderComponent(field({}, { date: "2026-11-20" }))
    expect(input()).toHaveValue("20.11.2026")
    view.unmount()
    const time = await renderComponent(timeOnly({}, { date: "10:00" }))
    expect(input()).toHaveValue("10:00")
    await typeText(time, "11:15")
    await time.user.tab()
    expect(time.data("/date")).toBe("11:15")
  })
})

describe("DateTimeInput time-only mode", () => {
  it("writes HH:mm", async () => {
    const view = await renderComponent(timeOnly({ changeAction: { event: { name: "changed" } } }))
    await typeText(view, "14:30")
    await view.user.tab()
    expect(view.data("/date")).toBe("14:30")
    expect(input()).toHaveValue("14:30")
    expect(view.dispatched[0]?.action.context).toEqual({ value: "14:30" })
    await typeText(view, "9.05")
    await view.user.tab()
    expect(view.data("/date")).toBe("09:05")
  })

  it("enableTime alone is time-only", async () => {
    const view = await renderComponent(field({ enableTime: true }))
    await typeText(view, "7:45")
    await view.user.tab()
    expect(view.data("/date")).toBe("07:45")
  })

  it("keeps seconds when typed or when the value has them", async () => {
    const view = await renderComponent(timeOnly())
    await typeText(view, "14:30:15")
    await view.user.tab()
    expect(view.data("/date")).toBe("14:30:15")
    view.unmount()
    const withSeconds = await renderComponent(timeOnly({}, { date: "08:00:00" }))
    expect(input()).toHaveValue("08:00:00")
    await typeText(withSeconds, "9:00")
    await withSeconds.user.tab()
    expect(withSeconds.data("/date")).toBe("09:00:00")
    expect(input()).toHaveValue("09:00:00")
  })

  it("time-of-day bounds are inclusive; out of range reverts", async () => {
    // The format "time" of a literal bound needs a zone (RFC 3339), so HH:mm bounds are bound.
    const view = await renderComponent(
      timeOnly(
        {
          min: { "@path": "/min" },
          max: { "@path": "/max" },
          changeAction: { event: { name: "changed" } },
        },
        { date: "10:00", min: "08:00", max: "17:00" }
      )
    )
    await typeText(view, "18:00")
    await view.user.tab()
    expect(view.data("/date")).toBe("10:00")
    expect(input()).toHaveValue("10:00")
    await typeText(view, "7:59")
    await view.user.tab()
    expect(view.data("/date")).toBe("10:00")
    expect(view.dispatched).toHaveLength(0)
    await typeText(view, "17:00")
    await view.user.tab()
    expect(view.data("/date")).toBe("17:00")
  })

  it('empty writes "", the placeholder is hh:mm and there is no popover field', async () => {
    const view = await renderComponent(timeOnly({}, { date: "10:00" }))
    expect(input()).toHaveAttribute("placeholder", "hh:mm")
    expect(screen.queryByRole("button")).not.toBeInTheDocument()
    expect(screen.queryByLabelText("Čas")).not.toBeInTheDocument()
    await typeText(view, "")
    await view.user.tab()
    expect(view.data("/date")).toBe("")
  })

  it("has no axe violations", async () => {
    const view = await renderComponent(timeOnly({ hint: "Help" }, { date: "10:00" }))
    expect(await axe(view.container)).toHaveNoViolations()
  })
})
