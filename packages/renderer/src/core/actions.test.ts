import { BASIC_CATALOG_ID } from "@tswebui/protocol/constants"
import type { JsonValue, RendererActionMessage } from "@tswebui/protocol/types"
import { createValidator } from "@tswebui/protocol/validate"
import { describe, expect, it } from "vitest"
import {
  type ActionContext,
  type ActionError,
  type ActionSource,
  executeAction,
  isEventAction,
  isFunctionCallAction,
  type LocalActionLogEntry,
} from "./actions"
import { normalizeValue } from "./dialect"
import { BASIC_FUNCTIONS } from "./functions/basic/index"
import { type A2uiFunction, type FunctionError, FunctionRegistry } from "./functions/registry"
import type { ResolveError } from "./resolve"
import { Surface } from "./surface"

const validator = createValidator()
const NOW = "2026-10-18T10:00:00.000Z"

interface Harness {
  readonly surface: Surface
  readonly ctx: ActionContext
  readonly recorded: unknown[]
  readonly logs: LocalActionLogEntry[]
  readonly errors: FunctionError[]
  readonly resolveErrors: ResolveError[]
  readonly actionErrors: ActionError[]
}

function setup(model: JsonValue, withClock = true): Harness {
  const surface = new Surface({ id: "s1", catalogId: BASIC_CATALOG_ID })
  surface.data.set("/", model)
  const recorded: unknown[] = []
  const logs: LocalActionLogEntry[] = []
  const errors: FunctionError[] = []
  const resolveErrors: ResolveError[] = []
  const actionErrors: ActionError[] = []
  const recorder: A2uiFunction = {
    name: "record",
    returnType: "void",
    execute(args) {
      recorded.push(args)
      return undefined
    },
  }
  const ctx: ActionContext = {
    registry: new FunctionRegistry([...BASIC_FUNCTIONS, recorder]),
    locale: "en-GB",
    surface,
    ...(withClock ? { now: () => new Date(NOW) } : {}),
    reportError: (error) => {
      errors.push(error)
    },
    reportResolveError: (error) => {
      resolveErrors.push(error)
    },
    reportActionError: (error) => {
      actionErrors.push(error)
    },
    log: (entry) => {
      logs.push(entry)
    },
  }
  return { surface, ctx, recorded, logs, errors, resolveErrors, actionErrors }
}

const source = (surface: Surface, scope = "/", sourceComponentId = "btn"): ActionSource => ({
  surface,
  sourceComponentId,
  scope,
})

function eventMessage(
  h: Harness,
  action: unknown,
  src: ActionSource,
  opts?: Parameters<typeof executeAction>[2]
): RendererActionMessage {
  const outcome = executeAction(action, src, opts, h.ctx)
  if (outcome.kind !== "event") throw new Error(`expected event, got ${outcome.kind}`)
  const result = validator.validateClientMessage(outcome.message)
  expect(result.valid, result.valid ? "" : result.message).toBe(true)
  return outcome.message as RendererActionMessage
}

const ORDERS = {
  orders: {
    title: "Q4",
    rows: [
      { id: "o-0", total: 1, flag: true, tags: [] },
      { id: "o-1", total: 2, flag: true, tags: [] },
      { id: "o-2", total: 3, flag: true, tags: [] },
      { id: "o-3", total: 42, flag: false, tags: ["a"] },
    ],
  },
}

const ROW_ACTION = {
  event: {
    name: "openOrder",
    context: {
      id: { "@path": "id" },
      total: { "@path": "total" },
      title: { "@path": "/orders/title" },
      big: { "@call": "not", args: { value: { "@path": "flag" } } },
    },
  },
}

describe("executeAction: event", () => {
  it("resolves a template item context against /orders/rows/3 (C2)", () => {
    const h = setup(ORDERS)
    const msg = eventMessage(h, ROW_ACTION, source(h.surface, "/", "row-btn"), {
      scope: "/orders/rows/3",
    })
    expect(msg.action.context).toEqual({ id: "o-3", total: 42, title: "Q4", big: true })
    const other = eventMessage(h, ROW_ACTION, source(h.surface, "/", "row-btn"), {
      scope: "/orders/rows/0",
    })
    expect(other.action.sourceComponentId).toBe("row-btn")
    expect(other.action.context).toEqual({ id: "o-0", total: 1, title: "Q4", big: false })
  })

  it("uses the node scope unless opts.scope overrides it", () => {
    const h = setup(ORDERS)
    const action = { event: { name: "pick", context: { id: { "@path": "id" } } } }
    expect(eventMessage(h, action, source(h.surface, "/orders/rows/1")).action.context).toEqual({
      id: "o-1",
    })
    expect(
      eventMessage(h, action, source(h.surface, "/orders/rows/1"), { scope: "/orders/rows/2" })
        .action.context
    ).toEqual({ id: "o-2" })
  })

  it("keeps path/call keys inside literals literal and copies them", () => {
    const h = setup({ x: 1, y: 2, custom: { "file.txt": "nope" } })
    const list = [{ "@path": "/x" }, { "@call": "f" }]
    const obj = { path: "/y", other: 1 }
    const context = { path: "/custom/file.txt", call: "external", list, obj }
    const msg = eventMessage(h, { event: { name: "save", context } }, source(h.surface))
    expect(msg.action.context).toEqual({
      path: "/custom/file.txt",
      call: "external",
      list: [{ "@path": "/x" }, { "@call": "f" }],
      obj: { path: "/y", other: 1 },
    })
    expect(msg.action.context.list).not.toBe(list)
    expect(msg.action.context.obj).not.toBe(obj)
  })

  it("omits a missing binding and puts no undefined on the wire", () => {
    const h = setup({ a: 1 })
    const msg = eventMessage(
      h,
      { event: { name: "go", context: { a: { "@path": "/a" }, gone: { "@path": "/missing" } } } },
      source(h.surface)
    )
    expect(msg.action.context).toEqual({ a: 1 })
    expect(Object.hasOwn(msg.action.context, "gone")).toBe(false)
    expect(JSON.parse(JSON.stringify(msg))).toEqual(msg)
  })

  it("lets extraContext win and drops undefined extra values", () => {
    const h = setup({ v: "author" })
    const msg = eventMessage(
      h,
      { event: { name: "change", context: { value: { "@path": "/v" }, keep: 1 } } },
      source(h.surface),
      { extraContext: { value: "component", skip: undefined, row: { id: 1 } } }
    )
    expect(msg.action.context).toEqual({ value: "component", keep: 1, row: { id: 1 } })
    expect(Object.hasOwn(msg.action.context, "skip")).toBe(false)
  })

  it("builds the 1.0 envelope", () => {
    const h = setup({})
    const msg = eventMessage(h, { event: { name: "submit" } }, source(h.surface, "/", "send"))
    expect(msg).toEqual({
      version: "1.0",
      action: {
        name: "submit",
        surfaceId: "s1",
        sourceComponentId: "send",
        timestamp: NOW,
        context: {},
      },
    })
  })

  it("defaults to the real clock", () => {
    const h = setup({}, false)
    const msg = eventMessage(h, { event: { name: "submit" } }, source(h.surface))
    expect(Number.isNaN(Date.parse(msg.action.timestamp))).toBe(false)
    expect(msg.action.timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
  })

  it("resolves at interaction time", () => {
    const h = setup({ q: "first" })
    const action = { event: { name: "search", context: { q: { "@path": "/q" } } } }
    expect(eventMessage(h, action, source(h.surface)).action.context).toEqual({ q: "first" })
    h.surface.data.set("/q", "second")
    expect(eventMessage(h, action, source(h.surface)).action.context).toEqual({ q: "second" })
  })

  it("omits a key whose binding fails and reports the error", () => {
    const h = setup(ORDERS)
    const msg = eventMessage(
      h,
      { event: { name: "bad", context: { row: { "@path": "/orders/rows/x" }, ok: true } } },
      source(h.surface)
    )
    expect(msg.action.context).toEqual({ ok: true })
    expect(h.resolveErrors).toHaveLength(1)
  })
})

describe("executeAction: userMessage and metadata (VD11)", () => {
  const go = (userMessage: unknown) => ({ event: { name: "go", userMessage } })

  it.each([
    ["a literal", "Hello", "Hello"],
    ["a binding in the item scope", { "@path": "id" }, "o-3"],
    [
      "a function call",
      { "@call": "formatString", args: { value: "Open ${id} of ${/orders/title}" } },
      "Open o-3 of Q4",
    ],
  ])("sends %s as the userMessage", (_label, userMessage, expected) => {
    const h = setup(ORDERS)
    const msg = eventMessage(h, go(userMessage), source(h.surface), { scope: "/orders/rows/3" })
    expect(msg.action.userMessage).toBe(expected)
  })

  it.each(["/missing", "/empty"])("sends no userMessage for a binding to %s", (path) => {
    const h = setup({ empty: null })
    const msg = eventMessage(h, go({ "@path": path }), source(h.surface))
    expect(Object.hasOwn(msg.action, "userMessage")).toBe(false)
    expect(h.actionErrors).toEqual([])
  })

  it("refuses a userMessage that is not a string", () => {
    const h = setup({ n: 5 })
    const outcome = executeAction(go({ "@path": "/n" }), source(h.surface), undefined, h.ctx)
    expect(outcome.kind).toBe("ignored")
    expect(h.actionErrors.map((e) => e.code)).toEqual(["INVALID_ACTION"])
  })

  it("attaches a copy of the metadata, and none when there is none", () => {
    const h = setup({})
    const metadata = { extensions: { com_example_trace: { id: 7 } } }
    const msg = eventMessage(h, go("Hi"), source(h.surface), { metadata })
    metadata.extensions.com_example_trace.id = 8
    expect(msg.action.metadata).toEqual({ extensions: { com_example_trace: { id: 7 } } })
    const plain = eventMessage(h, go("Hi"), source(h.surface))
    expect(Object.hasOwn(plain.action, "metadata")).toBe(false)
  })

  it("refuses a metadata extension key that is not an identifier", () => {
    const h = setup({})
    const metadata = { extensions: { "com-example": 1 } }
    const outcome = executeAction(go("Hi"), source(h.surface), { metadata }, h.ctx)
    expect(outcome.kind).toBe("ignored")
    expect(h.actionErrors.map((e) => e.code)).toEqual(["INVALID_ACTION"])
  })

  it("reports a malformed event, but not an object that is no Action (D1)", () => {
    const h = setup({})
    executeAction({ name: "click", context: {} }, source(h.surface), undefined, h.ctx)
    expect(h.actionErrors).toEqual([])
    executeAction({ event: { context: {} } }, source(h.surface), undefined, h.ctx)
    expect(h.actionErrors).toHaveLength(1)
  })
})

describe("executeAction: functionCall", () => {
  it("runs locally in scope and logs a local entry", () => {
    const h = setup({ items: [{ v: "zero" }, { v: "one" }] })
    const outcome = executeAction(
      { functionCall: { "@call": "record", args: { v: { "@path": "v" } } } },
      source(h.surface, "/items/1", "fn-btn"),
      undefined,
      h.ctx
    )
    expect(outcome).toEqual({ kind: "local", call: "record", result: undefined })
    expect(h.recorded).toEqual([{ v: "one" }])
    expect(h.logs).toEqual([
      {
        dir: "local",
        label: "function record",
        payload: { surfaceId: "s1", sourceComponentId: "fn-btn", call: "record", result: null },
        detail: "local functionCall (never sent)",
      },
    ])
  })

  it("returns the function result", () => {
    const h = setup({ flag: false })
    const outcome = executeAction(
      { functionCall: { "@call": "not", args: { value: { "@path": "/flag" } } } },
      source(h.surface),
      undefined,
      h.ctx
    )
    expect(outcome).toEqual({ kind: "local", call: "not", result: true })
    expect(h.logs[0]?.payload.result).toBe(true)
  })

  it("reports an unknown function and logs a null result", () => {
    const h = setup({})
    const outcome = executeAction(
      { functionCall: { "@call": "nope" } },
      source(h.surface),
      undefined,
      h.ctx
    )
    expect(outcome).toEqual({ kind: "local", call: "nope", result: undefined })
    expect(h.errors).toHaveLength(1)
    expect(h.logs).toHaveLength(1)
    expect(h.logs[0]?.payload.result).toBeNull()
  })
})

describe("executeAction: ignored", () => {
  it.each([
    ["the D1 shorthand", { name: "click", context: {} }],
    ["an empty object", {}],
    ["null", null],
    ["an event without a name", { event: {} }],
    ["both variants", { event: { name: "x" }, functionCall: { "@call": "record" } }],
    ["a non-object context", { event: { name: "x", context: [] } }],
  ])("ignores %s", (_label, action) => {
    const h = setup({})
    const outcome = executeAction(action, source(h.surface), undefined, h.ctx)
    expect(outcome.kind).toBe("ignored")
    expect(h.logs).toEqual([])
    expect(h.recorded).toEqual([])
  })

  it("type guards accept only the two Action shapes", () => {
    expect(isEventAction({ event: { name: "a", context: { b: 1 } } })).toBe(true)
    expect(isEventAction({ functionCall: { "@call": "a" } })).toBe(false)
    expect(isFunctionCallAction({ functionCall: { "@call": "a", args: {} } })).toBe(true)
    expect(isFunctionCallAction({ functionCall: { "@path": "/a" } })).toBe(false)
  })
})

describe("executeAction: wire values", () => {
  function harness(model: JsonValue): Harness {
    const h = setup(model)
    const surface = new Surface({ id: "s1", catalogId: "basic" })
    surface.data.set("/", model)
    return { ...h, surface, ctx: { ...h.ctx, surface } }
  }

  it("copies literal objects that look like bindings unchanged", () => {
    const h1 = harness({ n: 1 })
    const event = normalizeValue({
      event: {
        name: "go",
        context: { lit: { path: "/n" }, deep: { a: { call: "x" } }, esc: { "@@path": "/n" } },
      },
    })
    const out = executeAction(event, source(h1.surface), undefined, h1.ctx)
    if (out.kind !== "event") throw new Error("expected event")
    expect(out.message.action.context).toEqual({
      lit: { path: "/n" },
      deep: { a: { call: "x" } },
      esc: { "@path": "/n" },
    })
  })

  it("resolves the userMessage", () => {
    const h1 = harness({ who: "Ann" })
    const event = normalizeValue({
      event: { name: "go", userMessage: { "@path": "/who" } },
    })
    const out = executeAction(event, source(h1.surface), undefined, h1.ctx)
    if (out.kind !== "event") throw new Error("expected event")
    expect(out.message.action).toMatchObject({ name: "go", userMessage: "Ann" })
  })
})
