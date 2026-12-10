/// <reference types="node" />
/**
 * Toaster (C42) tests: architecture.md §10.2 points 2–8 and the C42 AT.
 * Not applicable: checks and validation (C42 has none) and action payloads (C42 has no actions;
 * the tests assert that nothing is dispatched).
 */
import { readFileSync } from "node:fs"
import { act, fireEvent, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { RenderA2UIResult } from "@tswebui/renderer/react/testing"
import { expectNoRenderErrors } from "@tswebui/renderer/react/testing"
import {
  DEFAULT_TOAST_DURATION,
  schema,
  TOAST_POSITIONS,
} from "@tswebui/schemas/components/Toaster/schema"
import { compileComponentSchema } from "@tswebui/schemas/schema/testing"
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest"
import { axe } from "vitest-axe"
import { type Language, setLocale } from "../../runtime/locale"
import { translate } from "../../runtime/strings"
import { examplePath } from "../../testing/examplePath"
import { renderComponent } from "../../testing/renderComponent"
import ToasterDefinition from "./index"

type Message = {
  updateComponents?: { components: { component: string; [prop: string]: unknown }[] }
  [key: string]: unknown
}

// JSON files are outside the tsconfig file list, so the examples are read with fs.
const loadExample = (name: string): Message[] =>
  JSON.parse(readFileSync(examplePath("Toaster", name), "utf8")) as Message[]

const minimal = loadExample("minimal")
const full = loadExample("full")

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
const SURFACE = "toaster"

const dataModel = (path: string, value: unknown) => ({
  version: "1.0",
  updateDataModel: { surfaceId: SURFACE, path, value },
})

function surface(components: readonly Record<string, unknown>[], data: Record<string, unknown>) {
  return [
    { version: "1.0", createSurface: { surfaceId: SURFACE, catalogId: CATALOG_ID } },
    { version: "1.0", updateComponents: { surfaceId: SURFACE, components } },
    dataModel("/", data),
  ]
}

const toasterDef = (props: Record<string, unknown> = {}) => ({
  id: "root",
  component: "Toaster",
  items: { "@path": "/toasts" },
  ...props,
})

/** Advances the fake clock inside act, running timers and the microtasks between them. */
async function advance(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

/**
 * Runs a user-event call under fake timers. Testing Library's async wrapper ends with a
 * setTimeout(0) that only jest timers advance, so the fake clock is ticked by 0 ms until the
 * call settles. Fake time does not move.
 */
async function underFakeTimers(run: () => Promise<void>): Promise<void> {
  let settled = false
  const pending = run().finally(() => {
    settled = true
  })
  for (let i = 0; i < 20 && !settled; i++) await advance(0)
  if (!settled) throw new Error("the user-event call did not settle under fake timers")
  await pending
}

/**
 * Mounts a Toaster with real timers (the harness waits on a macrotask), then switches to fake
 * timers so each step is deterministic. Toasts are pushed afterwards with `pushToasts`. Before
 * mounting it waits one real animation frame, so that sonner dismissals left pending by earlier
 * real-timer tests fire before a toast with the same id exists.
 */
async function mount(
  props: Record<string, unknown> = {},
  locale: Language = "en",
  components?: readonly Record<string, unknown>[]
): Promise<RenderA2UIResult> {
  // Sonner's ToastState is shared by every test of the worker (isolate: false). An earlier
  // real-timer test that unmounted a Toaster on this surface (the full example renders
  // `toaster/root/number:2`, the id of B below) left `toast.dismiss(id)` pending on a real
  // animation frame. Created again under fake timers, the same id would be "cancelled" with the
  // fake cancelAnimationFrame (a no-op), and the real frame would dismiss the new toast mid-test.
  // jsdom runs queued frame callbacks in order, so one real frame flushes them all.
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
  const view = await renderComponent(surface(components ?? [toasterDef(props)], { toasts: [] }), {
    locale,
  })
  vi.useFakeTimers({
    toFake: [
      "setTimeout",
      "clearTimeout",
      "setInterval",
      "clearInterval",
      "requestAnimationFrame",
      "cancelAnimationFrame",
    ],
  })
  onTestFinished(() => {
    vi.useRealTimers()
  })
  return view
}

/** A server push of `/toasts` (or another path) applied under fake timers. */
async function pushData(view: RenderA2UIResult, value: unknown, path = "/toasts"): Promise<void> {
  await act(async () => {
    view.session.push([dataModel(path, value)])
    await vi.advanceTimersByTimeAsync(0)
  })
  // Sonner applies its store updates in a timeout.
  await advance(0)
}

const cards = (): HTMLElement[] => [
  ...document.body.querySelectorAll<HTMLElement>('[data-slot="toast"]'),
]
const cardTexts = (): string[] =>
  cards().map((c) => c.querySelector('[data-slot="toast-text"]')?.textContent ?? "")
/** Longer than sonner's exit animation (200 ms) before it unmounts a dismissed toast. */
const EXIT = 500

/**
 * Advances EXIT ms in steps: sonner removes a toast through a chain of animation frames and
 * timeouts, and each step needs its own act so React commits before the next stage is scheduled.
 */
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await advance(EXIT / 5)
}

/**
 * Waits until the rendered cards read `expected` (TEST-TODO-T06). Under load the DOM can lag one
 * real event-loop turn behind settle(): React's scheduler and sonner also use MessageChannel and
 * setImmediate, which are not faked. Each round ticks fake time by 0 ms only (a toast still
 * running must not expire) and yields one real macrotask. The final expect shows the diff.
 */
async function untilCards(expected: string[]): Promise<void> {
  for (let i = 0; i < 20; i++) {
    if (JSON.stringify(cardTexts()) === JSON.stringify(expected)) return
    await advance(0)
    await act(() => new Promise<void>((resolve) => setImmediate(resolve)))
  }
  expect(cardTexts()).toEqual(expected)
}

afterEach(() => {
  setLocale("cs")
})

type PropJson = { description?: string; default?: unknown; enum?: unknown[] }
type SchemaJson = { required?: string[]; properties?: Record<string, PropJson> }

function propsPart(node: unknown): SchemaJson {
  const queue: unknown[] = [node]
  while (queue.length > 0) {
    const current = queue.shift()
    if (current === null || typeof current !== "object") continue
    const obj = current as SchemaJson & { allOf?: unknown[] }
    if (obj.properties?.items !== undefined) return obj
    if (Array.isArray(obj.allOf)) queue.push(...obj.allOf)
  }
  throw new Error("Toaster props not found in schema")
}

describe("Toaster definition and schema", () => {
  it("is a valid definition named after its folder", () => {
    expect(ToasterDefinition.name).toBe("Toaster")
  })

  it("matches the C42 props table", () => {
    const part = propsPart(JSON.parse(JSON.stringify(schema)))
    const props = part.properties ?? {}
    expect(part.required ?? []).toContain("items")
    expect(part.required ?? []).not.toContain("duration")
    expect(part.required ?? []).not.toContain("position")
    expect(props.duration?.default).toBe(DEFAULT_TOAST_DURATION)
    expect(DEFAULT_TOAST_DURATION).toBe(4000)
    expect(props.position?.default).toBe("bottom-right")
    expect(props.position?.enum).toEqual([...TOAST_POSITIONS])
    expect(TOAST_POSITIONS).toEqual(["top-right", "top-center", "bottom-right", "bottom-center"])
    for (const name of ["items", "duration", "position"])
      expect(props[name]?.description, name).toMatch(/\S/)
  })

  it("rejects bad props", () => {
    const validate = compileComponentSchema(schema)
    expect(validate({ id: "root", component: "Toaster" })).toBe(false)
    expect(validate({ id: "root", component: "Toaster", items: [{ id: 1, text: "x" }] })).toBe(
      false
    )
    expect(validate({ ...toasterDef(), position: "top-left" })).toBe(false)
    expect(validate({ ...toasterDef(), duration: "long" })).toBe(false)
  })
})

describe("Toaster examples", () => {
  it("renders the minimal example", async () => {
    const view = await renderComponent(minimal, { locale: "en" })
    await vi.waitFor(() => expect(cardTexts()).toEqual(["Changes saved."]))
    expectNoRenderErrors(view)
  })

  it("renders the full example", async () => {
    const view = await renderComponent(full, { locale: "en" })
    await vi.waitFor(() => expect(cards()).toHaveLength(4))
    expect(cards().map((c) => c.dataset.tone)).toEqual(
      expect.arrayContaining(["info", "success", "warning", "danger"])
    )
    expect(
      view.container.querySelector('[data-slot="toaster"]')?.getAttribute("data-position")
    ).toBe("top-center")
    expectNoRenderErrors(view)
  })
})

describe("Toaster AT", () => {
  it("a server push shows a toast", async () => {
    const view = await mount()
    expect(cards()).toEqual([])
    await pushData(view, [{ id: "a", text: "Hello", title: "Hi", tone: "success" }])
    expect(screen.getByText("Hello")).toBeInTheDocument()
    expect(screen.getByText("Hi")).toBeInTheDocument()
    const [card] = cards()
    expect(card?.dataset.tone).toBe("success")
    expect(card?.dataset.toastId).toBe("a")
    const icon = card?.querySelector('[data-slot="toast-icon"]')
    expect(icon?.querySelector("svg")).not.toBeNull()
    expect(icon?.className).toContain("text-success")
    expectNoRenderErrors(view)
  })

  it("auto-dismiss writes the array without the expired id", async () => {
    const view = await mount()
    await pushData(view, [{ id: 1, text: "A" }])
    await advance(1000)
    await pushData(view, [
      { id: 1, text: "A" },
      { id: 2, text: "B" },
    ])
    await advance(2999)
    expect(view.data("/toasts")).toEqual([
      { id: 1, text: "A" },
      { id: 2, text: "B" },
    ])
    await advance(1)
    expect(view.data("/toasts")).toEqual([{ id: 2, text: "B" }])
    await settle()
    await untilCards(["B"])
    await advance(500)
    expect(view.data("/toasts")).toEqual([])
    await settle()
    await untilCards([])
    expect(view.dispatched).toHaveLength(0)
    expectNoRenderErrors(view)
  })

  it("the timer survives re-renders and content updates", async () => {
    const view = await mount()
    await pushData(view, [{ id: 1, text: "A" }])
    await advance(2000)
    await pushData(view, "unrelated", "/other")
    await pushData(view, [{ id: 1, text: "A2" }])
    expect(cardTexts()).toEqual(["A2"])
    await advance(1999)
    expect(view.data("/toasts")).toEqual([{ id: 1, text: "A2" }])
    await advance(1)
    expect(view.data("/toasts")).toEqual([])
  })

  it("uses a custom duration", async () => {
    const view = await mount({ duration: 1000 })
    await pushData(view, [{ id: 1, text: "A" }])
    await advance(999)
    expect(view.data("/toasts")).toHaveLength(1)
    await advance(1)
    expect(view.data("/toasts")).toEqual([])
  })

  it("manual dismiss writes the array at once and cancels the timer", async () => {
    const view = await mount({ duration: 1000 })
    await pushData(view, [
      { id: 1, text: "A" },
      { id: 2, text: "B" },
    ])
    const model = view.client.store.get(SURFACE)?.data
    if (model === undefined) throw new Error("no surface")
    const write = vi.spyOn(model, "set")
    const button = cards()
      .find((c) => c.dataset.toastId === "1")
      ?.querySelector("button")
    if (button === null || button === undefined) throw new Error("no dismiss button")
    expect(button).toHaveAccessibleName("Dismiss notification")
    fireEvent.click(button)
    expect(view.data("/toasts")).toEqual([{ id: 2, text: "B" }])
    expect(write).toHaveBeenCalledTimes(1)
    // t = 500: sonner has unmounted the dismissed card.
    await settle()
    await untilCards(["B"])
    // t = 999: toast 1's cancelled timer would have fired at 1000 like toast 2's.
    await advance(499)
    expect(write).toHaveBeenCalledTimes(1)
    expect(view.data("/toasts")).toEqual([{ id: 2, text: "B" }])
    // t = 1000: only toast 2's own timer writes.
    await advance(1)
    expect(view.data("/toasts")).toEqual([])
    expect(write).toHaveBeenCalledTimes(2)
    expect(view.dispatched).toHaveLength(0)
    expectNoRenderErrors(view)
  })

  it("dismisses with the keyboard (Enter and Space) and the timer never writes again", async () => {
    const view = await mount({ duration: 1000 })
    await pushData(view, [
      { id: 1, text: "A" },
      { id: 2, text: "B" },
    ])
    // delay: null skips user-event's own waits, so it needs no advanceTimers option. The press
    // still settles through underFakeTimers, without moving fake time.
    const user = userEvent.setup({ delay: null })
    const press = (key: string) => underFakeTimers(() => user.keyboard(key))
    const buttonOf = (id: string) =>
      cards()
        .find((c) => c.dataset.toastId === id)
        ?.querySelector("button") ?? null
    const model = view.client.store.get(SURFACE)?.data
    if (model === undefined) throw new Error("no surface")
    const write = vi.spyOn(model, "set")
    act(() => buttonOf("1")?.focus())
    expect(buttonOf("1")).toHaveFocus()
    await press("{Enter}")
    expect(view.data("/toasts")).toEqual([{ id: 2, text: "B" }])
    expect(write).toHaveBeenCalledTimes(1)
    act(() => buttonOf("2")?.focus())
    expect(buttonOf("2")).toHaveFocus()
    await press(" ")
    expect(view.data("/toasts")).toEqual([])
    expect(write).toHaveBeenCalledTimes(2)
    // t = 999: both timers were cancelled, so nothing has been written since the presses.
    await advance(999)
    expect(write).toHaveBeenCalledTimes(2)
    // t = 1000: the cancelled timers would have fired here; they write nothing.
    await advance(1)
    expect(write).toHaveBeenCalledTimes(2)
    expect(view.data("/toasts")).toEqual([])
    await settle()
    await untilCards([])
    expect(view.dispatched).toHaveLength(0)
    expectNoRenderErrors(view)
  })

  it("an id removed by the server clears its timer", async () => {
    const view = await mount()
    await pushData(view, [{ id: 1, text: "A" }])
    await advance(1000)
    await pushData(view, [])
    await settle()
    await untilCards([])
    await pushData(view, [{ id: 1, text: "A again" }])
    expect(cardTexts()).toEqual(["A again"])
    await advance(3500)
    expect(view.data("/toasts")).toEqual([{ id: 1, text: "A again" }])
    expect(cardTexts()).toEqual(["A again"])
    await advance(500 - EXIT)
    await settle()
    expect(view.data("/toasts")).toEqual([])
  })

  it("an id removed while the timer runs never writes", async () => {
    const view = await mount()
    await pushData(view, [{ id: 1, text: "A" }])
    await pushData(view, [{ id: 9, text: "other" }])
    await advance(3999)
    // Only toast 9 runs, started at the second push.
    expect(view.data("/toasts")).toEqual([{ id: 9, text: "other" }])
    await advance(1)
    expect(view.data("/toasts")).toEqual([])
  })

  it("duplicate ids: the first entry is shown and dismissing removes all of them", async () => {
    const view = await mount()
    await pushData(view, [
      { id: 1, text: "A" },
      { id: 1, text: "B" },
    ])
    expect(cardTexts()).toEqual(["A"])
    expect(screen.queryByText("B")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Dismiss notification" }))
    expect(view.data("/toasts")).toEqual([])
  })

  it("1 and '1' are distinct ids", async () => {
    const view = await mount()
    await pushData(view, [
      { id: 1, text: "number" },
      { id: "1", text: "string" },
    ])
    expect(cardTexts().sort()).toEqual(["number", "string"])
    await advance(DEFAULT_TOAST_DURATION)
    expect(view.data("/toasts")).toEqual([])
  })

  it("ignores invalid entries and keeps them in the written array", async () => {
    const view = await mount()
    await pushData(view, [null, { text: "x" }, { id: true, text: "y" }, { id: 3, text: "ok" }])
    expect(cardTexts()).toEqual(["ok"])
    await advance(DEFAULT_TOAST_DURATION)
    expect(view.data("/toasts")).toEqual([null, { text: "x" }, { id: true, text: "y" }])
    expectNoRenderErrors(view)
  })

  it.each([
    [undefined, "bottom", "right"],
    ["top-center", "top", "center"],
    ["top-right", "top", "right"],
    ["bottom-center", "bottom", "center"],
  ] as const)("position %s stacks at %s %s", async (position, y, x) => {
    const view = await mount(position === undefined ? {} : { position })
    await pushData(view, [{ id: 1, text: "A" }])
    const list = view.container.querySelector<HTMLElement>("[data-sonner-toaster]")
    expect(list?.dataset.yPosition).toBe(y)
    expect(list?.dataset.xPosition).toBe(x)
  })

  it("a second Toaster in the surface warns once and renders nothing", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    onTestFinished(() => warn.mockRestore())
    const view = await mount({}, "en", [
      { id: "root", component: "Column", children: ["t1", "t2"] },
      { ...toasterDef(), id: "t1" },
      { ...toasterDef(), id: "t2" },
    ])
    await pushData(view, [
      { id: 1, text: "A" },
      { id: 2, text: "B" },
    ])
    const warnings = warn.mock.calls.filter((c) => String(c[0]).includes("Toaster"))
    expect(warnings).toHaveLength(1)
    expect(String(warnings[0]?.[0])).toContain(`surface "${SURFACE}"`)
    expect(String(warnings[0]?.[0])).toContain("#t2")
    expect(view.container.querySelectorAll('[data-slot="toaster"]')).toHaveLength(1)
    expect(view.container.querySelectorAll("[data-sonner-toaster]")).toHaveLength(1)
    expect(cardTexts().sort()).toEqual(["A", "B"])
    await advance(DEFAULT_TOAST_DURATION)
    expect(view.data("/toasts")).toEqual([])
    expectNoRenderErrors(view)
  })

  it("unmount clears all timers and writes nothing", async () => {
    const view = await mount()
    await pushData(view, [
      { id: 1, text: "A" },
      { id: 2, text: "B" },
    ])
    const store = view.client.store.get(SURFACE)
    if (store === undefined) throw new Error("no surface")
    const before = store.data.get("/toasts")
    view.unmount()
    await settle()
    expect(vi.getTimerCount()).toBe(0)
    await advance(DEFAULT_TOAST_DURATION * 3)
    expect(store.data.get("/toasts")).toEqual(before)
    expect(vi.getTimerCount()).toBe(0)
    await untilCards([])
  })

  it.each(["cs", "en"] as const)("labels the dismiss button and region in %s", async (locale) => {
    const view = await mount({}, locale)
    await pushData(view, [{ id: 1, text: "A" }])
    expect(
      screen.getByRole("button", { name: translate(locale, "toast.dismiss") })
    ).toBeInTheDocument()
    const region = view.container.querySelector("section[aria-live]")
    expect(region?.getAttribute("aria-label")).toContain(translate(locale, "toast.region"))
  })

  it("names the region with accessibility.label when it is set", async () => {
    const view = await mount({ "@accessibility": { label: "Sync notifications" } }, "en")
    await pushData(view, [{ id: 1, text: "A" }])
    const region = view.container.querySelector("section[aria-live]")
    expect(region?.getAttribute("aria-label")).toContain("Sync notifications")
    expect(region?.getAttribute("aria-label")).not.toContain(translate("en", "toast.region"))
  })

  it("follows a live locale change", async () => {
    const view = await mount({}, "en")
    await pushData(view, [{ id: 1, text: "A" }])
    expect(screen.getByRole("button", { name: translate("en", "toast.dismiss") })).toBeVisible()
    act(() => setLocale("cs"))
    expect(screen.getByRole("button", { name: translate("cs", "toast.dismiss") })).toBeVisible()
  })

  it("has no axe violations with toasts of different tones", async () => {
    const view = await mount()
    await pushData(view, [
      { id: 1, text: "Info", tone: "info" },
      { id: 2, title: "Done", text: "Saved", tone: "success" },
      { id: 3, text: "Failed", tone: "danger" },
    ])
    expect(cards()).toHaveLength(3)
    vi.useRealTimers()
    expect(await axe(view.container)).toHaveNoViolations()
  })
})
