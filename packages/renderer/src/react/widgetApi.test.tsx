import { act, fireEvent, render, screen } from "@testing-library/react"
import { defineBindingMap } from "@tswebui/protocol/bindingMap"
import { BASIC_CATALOG_ID } from "@tswebui/protocol/constants"
import type {
  Action,
  ComponentDef,
  JsonValue,
  Metadata,
  RendererActionMessage,
  RendererToAgentMessage,
} from "@tswebui/protocol/types"
import { createValidator } from "@tswebui/protocol/validate"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { A2UIClient, type SessionLike } from "../core/client"
import { BASIC_FUNCTIONS } from "../core/functions/basic/index"
import { type A2uiFunction, FunctionRegistry } from "../core/functions/registry"
import { Surface } from "../core/surface"
import { RendererProvider } from "./hooks"
import { createRegistry, defineComponent } from "./registry"
import { SurfaceView } from "./SurfaceView"
import type { DispatchOptions, WidgetProps } from "./types"
import {
  type ActionDispatcher,
  boundPathOf,
  checkRulesOf,
  type WidgetActionsConfig,
  WidgetActionsProvider,
} from "./widgetApi"

const FIXED = new Date("2026-01-02T03:04:05.000Z")

/** Promises returned by `api.dispatch`, newest last. */
const dispatched: Promise<void>[] = []

const Input = defineComponent({
  name: "Input",
  impl: ({ api, def }: WidgetProps) => (
    <div data-testid={`${api.componentId}@${api.scope}`} data-bound={String(api.isBound("value"))}>
      <button type="button" onClick={() => api.write("value", def.next as JsonValue)}>
        write {api.componentId}@{api.scope}
      </button>
      <button type="button" onClick={() => api.write("value", undefined)}>
        clear {api.componentId}@{api.scope}
      </button>
    </div>
  ),
})

const Label = defineComponent({
  name: "Label",
  impl: ({ api, props }: WidgetProps<{ text?: unknown }>) => (
    <span data-testid={api.componentId}>{String(props.text ?? "")}</span>
  ),
})

const Btn = defineComponent({
  name: "Btn",
  impl: ({ api, def }: WidgetProps) => {
    const opts: DispatchOptions = {}
    if (typeof def.itemScope === "string") opts.scope = def.itemScope
    if (typeof def.key === "string") opts.coalesceKey = def.key
    if (def.meta !== undefined) opts.metadata = def.meta as Metadata
    if (def.extra !== undefined) opts.context = def.extra as Record<string, JsonValue>
    return (
      <button
        type="button"
        onClick={() => dispatched.push(api.dispatch(def.action as Action | undefined, opts))}
      >
        btn {api.componentId}@{api.scope}
      </button>
    )
  },
})

/** Passes a component key whose value is undefined (a widget without a current value). */
const UndefBtn = defineComponent({
  name: "UndefBtn",
  impl: ({ api, def }: WidgetProps) => (
    <button
      type="button"
      onClick={() =>
        dispatched.push(
          api.dispatch(def.action as Action, {
            context: { a: undefined } as unknown as Record<string, JsonValue>,
          })
        )
      }
    >
      undef {api.componentId}
    </button>
  ),
})

const Checked = defineComponent({
  name: "Checked",
  impl: ({ api }: WidgetProps) => (
    <div
      data-testid={api.componentId}
      data-errors={api.validation.errors.join("|")}
      data-valid={String(api.validation.valid)}
      data-visible={String(api.validation.visible)}
      data-results={JSON.stringify(api.validation.results)}
    >
      <button type="button" onClick={() => api.validation.touch()}>
        touch {api.componentId}
      </button>
    </div>
  ),
})

const Repeater = defineComponent({
  name: "Repeater",
  impl: ({ api, def }: WidgetProps) => <div>{api.renderChildren(def.items as never)}</div>,
})

const registry = createRegistry([Input, Label, Btn, UndefBtn, Checked, Repeater] as never[])

const bindingMap = defineBindingMap({
  Input: [{ path: "value", kind: "dynamic" }],
  Label: [{ path: "text", kind: "dynamic" }],
  Btn: [{ path: "action", kind: "action" }],
  UndefBtn: [{ path: "action", kind: "action" }],
  Checked: [{ path: "checks", kind: "checks" }],
  Repeater: [{ path: "items", kind: "childList" }],
})

const recorded: unknown[] = []
const rec: A2uiFunction = {
  name: "rec",
  returnType: "string",
  execute: (args) => {
    recorded.push({ ...args })
    return "done"
  },
}

const functions = new FunctionRegistry([...BASIC_FUNCTIONS, rec])

let surface: Surface
let dispatcher: { dispatch: ReturnType<typeof vi.fn>; logLocal: ReturnType<typeof vi.fn> }
let warn: ReturnType<typeof vi.fn>

const defs = (...list: ComponentDef[]) => surface.upsertComponents(list)
const setData = (path: string, value: JsonValue) => surface.data.set(path, value)
const click = (name: string) => act(() => fireEvent.click(screen.getByText(name)))

function mount(actions?: WidgetActionsConfig, target: Surface = surface) {
  const config: WidgetActionsConfig = actions ?? {
    dispatcher: dispatcher as unknown as ActionDispatcher,
    now: () => FIXED,
    warn: warn as unknown as (message: string) => void,
  }
  return render(
    <RendererProvider config={{ registry, bindingMap, functions }}>
      <WidgetActionsProvider config={config}>
        <SurfaceView surface={target} />
      </WidgetActionsProvider>
    </RendererProvider>
  )
}

const sentMessage = (call = 0): RendererActionMessage =>
  dispatcher.dispatch.mock.calls[call]?.[0] as RendererActionMessage

beforeEach(() => {
  dispatched.length = 0
  recorded.length = 0
  surface = new Surface({ id: "s", catalogId: "test" })
  dispatcher = { dispatch: vi.fn(() => Promise.resolve()), logLocal: vi.fn() }
  warn = vi.fn()
})

describe("A2UIClient as ActionDispatcher", () => {
  it("fits the interface structurally", () => {
    const client = new A2UIClient({
      session: { initial: () => [], send: () => [] },
      validator: createValidator(),
      catalogs: [],
    })
    const asDispatcher: ActionDispatcher = client
    expect(typeof asDispatcher.dispatch).toBe("function")
  })
})

describe("pure helpers", () => {
  it("boundPathOf resolves a single binding and ignores literals and calls", () => {
    const def: ComponentDef = {
      id: "x",
      component: "Input",
      value: { "@path": "name" },
      lit: "a",
      fn: { "@call": "rec", args: {} },
      query: { page: { "@path": "/page" } },
    }
    expect(boundPathOf(def, "value", "/rows/1")).toBe("/rows/1/name")
    expect(boundPathOf(def, "query.page", "")).toBe("/page")
    expect(boundPathOf(def, "lit", "")).toBeUndefined()
    expect(boundPathOf(def, "fn", "")).toBeUndefined()
    expect(boundPathOf(def, "missing", "")).toBeUndefined()
  })

  it("checkRulesOf keeps well-formed rules of Checkable components", () => {
    const def: ComponentDef = {
      id: "c",
      component: "Checked",
      checks: [
        { condition: true, message: "a" },
        { condition: true },
        { condition: true, message: 3 },
        "bad",
        { message: "x" },
      ],
    }
    // A rule without a message is a 1.0 rule (the ValidationResult supplies the message).
    expect(checkRulesOf(def, bindingMap)).toEqual([
      { condition: true, message: "a" },
      { condition: true },
    ])
    expect(checkRulesOf({ ...def, component: "Label" }, bindingMap)).toEqual([])
  })
})

describe("write", () => {
  it("writes to the bound path and re-renders another node on the same path", () => {
    defs(
      { id: "root", component: "Repeater", items: ["in", "lbl"] },
      { id: "in", component: "Input", value: { "@path": "/name" }, next: "Ada" },
      { id: "lbl", component: "Label", text: { "@path": "/name" } }
    )
    setData("/name", "Bob")
    mount()
    expect(screen.getByTestId("lbl").textContent).toBe("Bob")
    expect(screen.getByTestId("in@").dataset.bound).toBe("true")
    click("write in@")
    expect(surface.data.get("/name")).toBe("Ada")
    expect(screen.getByTestId("lbl").textContent).toBe("Ada")
  })

  it("removes the value on undefined", () => {
    defs(
      { id: "root", component: "Repeater", items: ["in", "lbl"] },
      { id: "in", component: "Input", value: { "@path": "/name" } },
      { id: "lbl", component: "Label", text: { "@path": "/name" } }
    )
    setData("/name", "Bob")
    mount()
    click("clear in@")
    expect(surface.data.get("/name")).toBeUndefined()
    expect(screen.getByTestId("lbl").textContent).toBe("")
  })

  it("writes a relative binding inside a template item", () => {
    defs(
      { id: "root", component: "Repeater", items: { componentId: "in", path: "/rows" } },
      { id: "in", component: "Input", value: { "@path": "name" }, next: "Z" }
    )
    setData("/rows", [{ name: "a" }, { name: "b" }])
    mount()
    click("write in@/rows/1")
    expect(surface.data.get("/rows")).toEqual([{ name: "a" }, { name: "Z" }])
  })

  it("does not write a literal prop", () => {
    defs({ id: "root", component: "Input", value: "lit", next: "x" })
    setData("/a", 1)
    mount()
    const before = surface.data.get("/")
    const listener = vi.fn()
    surface.data.subscribe("/", listener)
    expect(screen.getByTestId("root@").dataset.bound).toBe("false")
    click("write root@")
    click("clear root@")
    expect(surface.data.get("/")).toBe(before)
    expect(listener).not.toHaveBeenCalled()
  })
})

describe("dispatch", () => {
  it("resolves an item action context in the template item scope (C2)", () => {
    defs(
      { id: "root", component: "Repeater", items: { componentId: "b", path: "/rows" } },
      {
        id: "b",
        component: "Btn",
        action: {
          event: { name: "open", context: { id: { "@path": "id" }, all: { "@path": "/title" } } },
        },
      }
    )
    setData("/title", "T")
    setData("/rows", [{ id: "r0" }, { id: "r1" }])
    mount()
    click("btn b@/rows/1")
    expect(dispatcher.dispatch).toHaveBeenCalledTimes(1)
    expect(sentMessage().action).toEqual({
      name: "open",
      surfaceId: "s",
      sourceComponentId: "b",
      timestamp: FIXED.toISOString(),
      context: { id: "r1", all: "T" },
    })
    expect(warn).not.toHaveBeenCalled()
  })

  it("resolves the context in an explicit opts.scope", () => {
    defs({
      id: "root",
      component: "Btn",
      itemScope: "/rows/2",
      action: { event: { name: "open", context: { id: { "@path": "id" } } } },
    })
    setData("/rows", [{ id: "r0" }, { id: "r1" }, { id: "r2" }])
    mount()
    click("btn root@")
    expect(sentMessage().action.context).toEqual({ id: "r2" })
    expect(warn).not.toHaveBeenCalled()
  })

  it("passes the coalesceKey to the dispatcher", () => {
    defs({ id: "root", component: "Btn", key: "q", action: { event: { name: "query" } } })
    mount()
    click("btn root@")
    expect(dispatcher.dispatch.mock.calls[0]?.[1]).toEqual({ coalesceKey: "q" })
  })

  it("sends the userMessage and the metadata (VD11)", () => {
    const meta = { extensions: { trace: 1 } }
    setData("/who", "Ann")
    defs({
      id: "root",
      component: "Btn",
      meta,
      action: { event: { name: "go", userMessage: { "@path": "/who" } } },
    })
    mount()
    click("btn root@")
    expect(sentMessage().action).toMatchObject({ userMessage: "Ann", metadata: meta })
  })

  it("reports an action it cannot send and dispatches nothing", async () => {
    const reportError = vi.fn()
    setData("/who", 5)
    defs({
      id: "root",
      component: "Btn",
      action: { event: { name: "go", userMessage: { "@path": "/who" } } },
    })
    mount({ dispatcher: { ...dispatcher, reportError } as unknown as ActionDispatcher })
    click("btn root@")
    await dispatched[0]
    expect(dispatcher.dispatch).not.toHaveBeenCalled()
    expect(reportError).toHaveBeenCalledOnce()
    const message: unknown = reportError.mock.calls[0]?.[0]
    expect(message).toMatchObject({ error: { code: "INVALID_ACTION", surfaceId: "s" } })
    expect(createValidator().validateClientMessage(message)).toEqual({ valid: true })
  })

  it("merges component context keys over author keys (X5)", () => {
    defs({
      id: "root",
      component: "Btn",
      extra: { value: 5 },
      action: { event: { name: "change", context: { a: 1, value: { "@path": "/v" } } } },
    })
    setData("/v", 1)
    mount()
    click("btn root@")
    expect(sentMessage().action.context).toEqual({ a: 1, value: 5 })
  })

  it("keeps an author key when the component key is undefined", () => {
    defs({ id: "root", component: "UndefBtn", action: { event: { name: "c", context: { a: 1 } } } })
    mount()
    click("undef root")
    expect(sentMessage().action.context).toEqual({ a: 1 })
  })

  it("runs a functionCall locally, ignoring component keys and never sending", async () => {
    defs({
      id: "root",
      component: "Btn",
      extra: { value: 5 },
      action: { functionCall: { "@call": "rec", args: { x: { "@path": "/x" } } } },
    })
    setData("/x", 3)
    mount()
    click("btn root@")
    await dispatched[0]
    expect(dispatcher.dispatch).not.toHaveBeenCalled()
    expect(recorded).toEqual([{ x: 3 }])
    expect(dispatcher.logLocal).toHaveBeenCalledWith(
      expect.objectContaining({ dir: "local", label: "function rec" })
    )
  })

  it("resolves dispatch(undefined) without sending", async () => {
    defs({ id: "root", component: "Btn" })
    mount()
    click("btn root@")
    await expect(dispatched[0]).resolves.toBeUndefined()
    expect(dispatcher.dispatch).not.toHaveBeenCalled()
  })

  it("warns about an item action over a missing collection (R13) but still dispatches", () => {
    defs({
      id: "root",
      component: "Btn",
      itemScope: "/missing/0",
      action: { event: { name: "open", context: { id: { "@path": "id" } } } },
    })
    mount()
    click("btn root@")
    expect(warn).toHaveBeenCalledTimes(1)
    expect(String(warn.mock.calls[0]?.[0])).toContain("R13")
    expect(dispatcher.dispatch).toHaveBeenCalledTimes(1)
    expect(sentMessage().action.context).toEqual({})
  })

  it("does not warn about R13 when dev is off", () => {
    defs({
      id: "root",
      component: "Btn",
      itemScope: "/missing/0",
      action: { event: { name: "o" } },
    })
    mount({
      dispatcher: dispatcher as unknown as ActionDispatcher,
      dev: false,
      warn: warn as unknown as (message: string) => void,
    })
    click("btn root@")
    expect(warn).not.toHaveBeenCalled()
    expect(dispatcher.dispatch).toHaveBeenCalledTimes(1)
  })

  it("resolves and warns without a dispatcher", async () => {
    defs({ id: "root", component: "Btn", action: { event: { name: "o" } } })
    mount({ warn: warn as unknown as (message: string) => void })
    click("btn root@")
    await expect(dispatched[0]).resolves.toBeUndefined()
    expect(String(warn.mock.calls[0]?.[0])).toContain("no action dispatcher")
  })
})

describe("dispatch through A2UIClient", () => {
  function controlledSession() {
    const sent: RendererToAgentMessage[] = []
    const replies: ((batch: readonly unknown[]) => void)[] = []
    const session: SessionLike = {
      initial: () => [],
      send: (message) => {
        sent.push(message as RendererToAgentMessage)
        return new Promise<readonly unknown[]>((resolve) => replies.push(resolve))
      },
    }
    return { session, sent, replies }
  }

  it("coalesces queued actions by key and settles after the reply is applied", async () => {
    const { session, sent, replies } = controlledSession()
    const client = new A2UIClient({
      session,
      validator: createValidator(),
      catalogs: [{ catalogId: BASIC_CATALOG_ID }],
    })
    client.applyBatch([
      { version: "1.0", createSurface: { surfaceId: "main", catalogId: BASIC_CATALOG_ID } },
    ])
    const main = client.store.get("main")
    if (main === undefined) throw new Error("surface not created")
    main.upsertComponents([
      {
        id: "root",
        component: "Btn",
        key: "q",
        action: { event: { name: "query", context: { n: { "@path": "/n" } } } },
      },
    ])
    main.data.set("/n", 1)
    mount({ dispatcher: client, now: () => FIXED }, main)

    click("btn root@")
    act(() => main.data.set("/n", 2))
    click("btn root@")
    act(() => main.data.set("/n", 3))
    click("btn root@")
    expect(sent).toHaveLength(1)

    replies[0]?.([
      {
        version: "1.0",
        updateDataModel: { surfaceId: "main", path: "/done", value: true },
      },
    ])
    await act(async () => {
      await dispatched[0]
    })
    expect(main.data.get("/done")).toBe(true)

    await vi.waitFor(() => expect(sent).toHaveLength(2))
    expect((sent[1] as RendererActionMessage).action.context).toEqual({ n: 3 })
    replies[1]?.([])
    await act(async () => {
      await Promise.all(dispatched)
    })
  })
})

describe("validation", () => {
  it("evaluates checks reactively and shows errors after touch", () => {
    defs({
      id: "root",
      component: "Checked",
      checks: [
        {
          condition: { "@call": "required", args: { value: { "@path": "/n" } } },
          message: "req",
        },
        { condition: { "@path": "/ok" }, message: "ok" },
      ],
    })
    mount()
    const node = () => screen.getByTestId("root").dataset
    expect(node().errors).toBe("req|ok")
    expect(node().valid).toBe("false")
    expect(node().visible).toBe("false")

    act(() => setData("/n", "x"))
    expect(node().errors).toBe("ok")

    click("touch root")
    expect(node().visible).toBe("true")

    act(() => setData("/ok", true))
    expect(node().errors).toBe("")
    expect(node().valid).toBe("true")
    expect(node().visible).toBe("false")
  })

  it("lists every result, warnings included, and blocks only on errors", () => {
    const v1 = new Surface({ id: "s1", catalogId: "test" })
    v1.upsertComponents([
      {
        id: "root",
        component: "Checked",
        checks: [
          { condition: { "@call": "email", args: { value: { "@path": "/mail" } } } },
          { condition: { "@path": "/warn" } },
          { condition: { "@call": "required", args: { value: { "@path": "/n" } } } },
        ],
      },
    ])
    v1.data.set("/", {
      mail: "nope",
      warn: { valid: false, code: "W", message: "careful", severity: "warning" },
    })
    mount(undefined, v1)
    const node = () => screen.getByTestId("root").dataset
    expect(node().errors).toBe("Please enter a valid email address (e.g. user@example.com).|")
    expect(JSON.parse(node().results ?? "[]")).toEqual([
      {
        valid: false,
        code: "INVALID_EMAIL",
        message: "Please enter a valid email address (e.g. user@example.com).",
        severity: "error",
      },
      { valid: false, code: "W", message: "careful", severity: "warning" },
      { valid: false, severity: "error" },
    ])
    act(() => {
      v1.data.set("/mail", "a@b.cz")
      v1.data.set("/n", "x")
    })
    expect(node().errors).toBe("")
    expect(node().valid).toBe("true")
    expect(JSON.parse(node().results ?? "[]")).toEqual([
      { valid: false, code: "W", message: "careful", severity: "warning" },
    ])
  })

  it("is valid for a component without checks", () => {
    defs({ id: "root", component: "Checked" })
    mount()
    const node = screen.getByTestId("root").dataset
    expect(node.errors).toBe("")
    expect(node.valid).toBe("true")
  })
})
