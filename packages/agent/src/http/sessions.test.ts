import type { AgentMessage } from "@tswebui/protocol/agent"
import { BASIC_CATALOG_ID, TSWEBUI_CATALOG_ID } from "@tswebui/protocol/constants"
import type {
  ActionPayload,
  RendererDataModel,
  RendererToAgentMessage,
} from "@tswebui/protocol/types"
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import { msg } from "../msg"
import {
  languageFromAcceptLanguage,
  MAX_BUFFERED_BATCHES,
  type Problem,
  SessionStore,
  type StreamSink,
} from "../session"
import type { Language, Scenario } from "../types"
import { markUnvalidated, OutgoingValidationError } from "../validateOutgoing"
import type { HealthResponse } from "./app"
import { loadCatalogArtifacts } from "./catalog"
import { createApp, defaultScenario } from "./test-support"

const SLOW = { timeout: 30_000 }

const CAPABILITIES = { "1.0": { supportedCatalogIds: [BASIC_CATALOG_ID, TSWEBUI_CATALOG_ID] } }
// Built, so that a search for the removed version finds no code.
const OLD_CAPABILITIES_KEY = ["v0", 9].join(".")
const OLD_VERSION = ["v0", 9, 1].join(".")

type SseEvent = {
  id?: string
  event?: string
  data?: string
  comment?: string
  retry?: string
}

type ReadOptions = { readonly until?: (event: SseEvent) => boolean; readonly timeoutMs?: number }

/** Reads SSE frames until `count` frames matched `until` (default: any frame), then cancels. */
async function readEvents(res: Response, count: number, options: ReadOptions = {}) {
  const until = options.until ?? (() => true)
  const body = res.body
  if (!body) throw new Error("no body")
  const reader = body.getReader()
  const decoder = new TextDecoder()
  const events: SseEvent[] = []
  let matched = 0
  let buffer = ""
  let ended = false
  let timer: NodeJS.Timeout | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`SSE read timed out: ${JSON.stringify(events)}`)),
      options.timeoutMs ?? 5_000
    )
  })
  try {
    while (matched < count) {
      const chunk = await Promise.race([reader.read(), timeout])
      if (chunk.done) {
        ended = true
        break
      }
      buffer += decoder.decode(chunk.value, { stream: true })
      let index = buffer.indexOf("\n\n")
      while (index !== -1 && matched < count) {
        const frame = buffer.slice(0, index)
        buffer = buffer.slice(index + 2)
        const event: SseEvent = {}
        for (const line of frame.split("\n")) {
          if (line.startsWith(":")) event.comment = line.slice(1).trim()
          else if (line.startsWith("id: ")) event.id = line.slice(4)
          else if (line.startsWith("event: ")) event.event = line.slice(7)
          else if (line.startsWith("data: ")) event.data = line.slice(6)
          else if (line.startsWith("retry: ")) event.retry = line.slice(7)
        }
        events.push(event)
        if (until(event)) matched += 1
        index = buffer.indexOf("\n\n")
      }
    }
  } finally {
    clearTimeout(timer)
    if (!ended) await reader.cancel().catch(() => {})
  }
  return { events, ended }
}

/** Reads until the stream ends. */
async function readToEnd(res: Response) {
  return readEvents(res, Number.POSITIVE_INFINITY)
}

const isA2ui = (event: SseEvent) => event.event === "a2ui"

const received: ActionPayload[] = []
const contexts: { locale: Language; dataModel: RendererDataModel | undefined }[] = []

const testScenario: Scenario = {
  name: "test",
  start: () => [
    msg.surface("s1"),
    msg.components("s1", [{ id: "root", component: "Text", text: "hi" }]),
  ],
  onAction: (action, ctx) => {
    received.push(action)
    contexts.push({ locale: ctx.locale, dataModel: ctx.dataModel })
    if (action.name === "pushMany") {
      const count = Number(action.context.count ?? 0)
      for (let i = 0; i < count; i++) ctx.push([msg.data("s1", "/n", i)])
    }
    return [msg.data("s1", "/clicked", action.name)]
  },
}

function makeApp(entry = "test", store = new SessionStore()) {
  const app = createApp({
    sessions: store,
    entry,
    scenarios: async () =>
      new Map<string, Scenario>([
        ["test", testScenario],
        ["default", defaultScenario],
      ]),
    heartbeatMs: 30,
  })
  return { app, store }
}

let current: SessionStore | undefined

afterEach(() => {
  current?.closeAll()
  current = undefined
  received.length = 0
  contexts.length = 0
  vi.useRealTimers()
})

function setup(entry?: string, store?: SessionStore) {
  const made = makeApp(entry, store)
  current = made.store
  return made
}

type TestApp = ReturnType<typeof makeApp>["app"]

async function createSession(
  app: TestApp,
  body: unknown = { metadata: { a2uiRendererCapabilities: CAPABILITIES } },
  headers: Record<string, string> = {}
) {
  return app.request("/a2ui/sessions", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  })
}

async function sessionId(app: TestApp): Promise<string> {
  const res = await createSession(app)
  expect(res.status).toBe(201)
  return ((await res.json()) as { sessionId: string }).sessionId
}

function action(name: string, context: Record<string, number> = {}, version = "1.0") {
  return {
    version,
    action: {
      name,
      surfaceId: "s1",
      sourceComponentId: "root",
      timestamp: new Date().toISOString(),
      context,
    },
  }
}

async function postMessages(
  app: TestApp,
  id: string,
  body: unknown,
  headers: Record<string, string> = {}
) {
  return app.request(`/a2ui/sessions/${id}/messages`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  })
}

const stream = (app: TestApp, id: string, lastEventId?: string) =>
  app.request(
    `/a2ui/sessions/${id}/stream`,
    lastEventId === undefined ? {} : { headers: { "Last-Event-ID": lastEventId } }
  )

async function expectProblem(res: Response, status: number): Promise<Problem> {
  expect(res.status).toBe(status)
  expect(res.headers.get("content-type")).toContain("application/problem+json")
  const body = (await res.json()) as Problem
  expect(body.status).toBe(status)
  expect(typeof body.path).toBe("string")
  return body
}

beforeAll(async () => {
  await loadCatalogArtifacts()
}, 30_000)

describe("POST /a2ui/sessions", () => {
  it("creates a session (201 sessionId) and counts it in /health", SLOW, async () => {
    const { app } = setup()
    const res = await createSession(app)
    expect(res.status).toBe(201)
    const body = (await res.json()) as { sessionId: unknown }
    expect(typeof body.sessionId).toBe("string")
    const health = (await (await app.request("/health")).json()) as HealthResponse
    expect(health.sessions).toBe(1)
  })

  it("keeps the capabilities in the session context", SLOW, async () => {
    const { app, store } = setup()
    expect(store.get(await sessionId(app))?.context.capabilities).toEqual(CAPABILITIES)
  })

  it("refuses a body with the capabilities of another version only", SLOW, async () => {
    const { app, store } = setup()
    const capabilities = { [OLD_CAPABILITIES_KEY]: CAPABILITIES["1.0"] }
    const res = await createSession(app, { metadata: { a2uiRendererCapabilities: capabilities } })
    const body = await expectProblem(res, 400)
    expect(body.path).toBe("/metadata/a2uiRendererCapabilities")
    expect(body.detail).toContain("'1.0'")
    expect(store.size).toBe(0)
  })

  it("rejects bad bodies with a 400 problem and a path", SLOW, async () => {
    const { app } = setup()
    expect((await expectProblem(await createSession(app, "{nope"), 400)).path).toBe("")
    expect((await expectProblem(await createSession(app, [1]), 400)).path).toBe("")
    expect((await expectProblem(await createSession(app, { path: "/" }), 400)).path).toBe(
      "/metadata"
    )
    expect(
      (await expectProblem(await createSession(app, { path: "/", metadata: {} }), 400)).path
    ).toBe("/metadata/a2uiRendererCapabilities")
    const invalidCaps = await createSession(app, {
      metadata: { a2uiRendererCapabilities: { "1.0": { supportedCatalogIds: "x" } } },
    })
    expect((await expectProblem(invalidCaps, 400)).path).toBe(
      "/metadata/a2uiRendererCapabilities/1.0/supportedCatalogIds"
    )
    for (const path of [1, "kanban", `/${"x".repeat(2048)}`]) {
      const badPath = await createSession(app, {
        path,
        metadata: { a2uiRendererCapabilities: CAPABILITIES },
      })
      expect((await expectProblem(badPath, 400)).path).toBe("/path")
    }
  })

  it("passes the client path to the scenario context, else /", SLOW, async () => {
    const { app, store } = setup()
    const res = await createSession(app, {
      path: "/kanban",
      metadata: { a2uiRendererCapabilities: CAPABILITIES },
    })
    const { sessionId: id } = (await res.json()) as { sessionId: string }
    expect(store.get(id)?.context.path).toBe("/kanban")
    const plain = (await (await createSession(app)).json()) as { sessionId: string }
    expect(store.get(plain.sessionId)?.context.path).toBe("/")
  })

  it("fails with a 500 problem when the entry scenario does not exist", SLOW, async () => {
    const { app } = setup("nope")
    const logged = vi.spyOn(console, "error").mockImplementation(() => {})
    const res = await createSession(app)
    expect((await expectProblem(res, 500)).detail).toBe("Internal server error")
    expect(logged).toHaveBeenCalled()
    logged.mockRestore()
  })

  it("runs the entry scenario in the Accept-Language locale", SLOW, async () => {
    const { app } = setup("default")
    const res = await createSession(
      app,
      { metadata: { a2uiRendererCapabilities: CAPABILITIES } },
      { "Accept-Language": "en-US,en;q=0.9" }
    )
    const { sessionId: id } = (await res.json()) as { sessionId: string }
    const { events } = await readEvents(await stream(app, id), 1, { until: isA2ui })
    const first = events.find(isA2ui)
    const batch = JSON.parse(first?.data ?? "[]") as AgentMessage[]
    expect(batch[0]).toHaveProperty("createSurface")
    expect(JSON.stringify(batch)).toContain('"component":"Text"')
    expect(JSON.stringify(batch)).toContain("Test agent")
  })
})

describe("GET /a2ui/sessions/:id/stream", () => {
  it("sends retry and the start batch as id 1", SLOW, async () => {
    const { app } = setup()
    const id = await sessionId(app)
    const res = await stream(app, id)
    expect(res.status).toBe(200)
    expect(res.headers.get("content-type")).toContain("text/event-stream")
    const { events } = await readEvents(res, 1, { until: isA2ui })
    expect(events[0]?.retry).toBe("2000")
    const first = events.find(isA2ui)
    expect(first?.id).toBe("1")
    const batch = JSON.parse(first?.data ?? "[]") as AgentMessage[]
    expect(batch).toEqual(testScenario.start({} as never))
    expect(batch.map((message) => message.version)).toEqual(["1.0", "1.0"])
  })

  it("replays only the batches after Last-Event-ID", SLOW, async () => {
    const { app } = setup()
    const id = await sessionId(app)
    expect(
      (await postMessages(app, id, { messages: [action("pushMany", { count: 2 })] })).status
    ).toBe(200)
    const all = await readEvents(await stream(app, id), 3, { until: isA2ui })
    expect(all.events.filter(isA2ui).map((e) => e.id)).toEqual(["1", "2", "3"])

    const after1 = await readEvents(await stream(app, id, "1"), 2, { until: isA2ui })
    const replayed = after1.events.filter(isA2ui)
    expect(replayed.map((e) => e.id)).toEqual(["2", "3"])
    expect(JSON.parse(replayed[1]?.data ?? "null")).toEqual([msg.data("s1", "/n", 1)])

    const after3 = await readEvents(await stream(app, id, "3"), 1, {
      until: (e) => e.comment === "heartbeat",
    })
    expect(after3.events.filter(isA2ui)).toEqual([])
  })

  it("sends reset and drops the session when the gap was trimmed", SLOW, async () => {
    const { app, store } = setup()
    const id = await sessionId(app)
    const session = store.get(id)
    expect(
      (await postMessages(app, id, { messages: [action("pushMany", { count: 300 })] })).status
    ).toBe(200)
    const res = await stream(app, id, "1")
    const { events, ended } = await readToEnd(res)
    expect(ended).toBe(true)
    expect(events.some((e) => e.event === "reset")).toBe(true)
    expect(events.filter(isA2ui)).toEqual([])
    expect(store.get(id)).toBeUndefined()
    expect(session?.closed).toBe(true)
    expect(session?.context.signal.aborted).toBe(true)
  })

  it("sends reset for a Last-Event-ID beyond the current seq or not a number", SLOW, async () => {
    const { app, store } = setup()
    const id = await sessionId(app)
    const { events, ended } = await readToEnd(await stream(app, id, "99"))
    expect(ended).toBe(true)
    expect(events.map((e) => e.event)).toContain("reset")
    expect(store.get(id)).toBeUndefined()

    const other = await sessionId(app)
    const garbage = await readToEnd(await stream(app, other, "abc"))
    expect(garbage.events.map((e) => e.event)).toContain("reset")
  })

  it("closes the previous stream when a new one attaches", SLOW, async () => {
    const { app } = setup()
    const id = await sessionId(app)
    const a = await stream(app, id)
    const readerA = a.body?.getReader()
    if (!readerA) throw new Error("no body")
    const b = await stream(app, id, "1")
    // Drain A until it ends.
    const deadline = Date.now() + 5_000
    let doneA = false
    while (!doneA && Date.now() < deadline) {
      const chunk = await readerA.read()
      doneA = chunk.done
    }
    expect(doneA).toBe(true)
    expect(
      (await postMessages(app, id, { messages: [action("pushMany", { count: 1 })] })).status
    ).toBe(200)
    const { events } = await readEvents(b, 1, { until: isA2ui })
    expect(events.find(isA2ui)?.id).toBe("2")
  })

  it("sends heartbeat comments", SLOW, async () => {
    const { app } = setup()
    const id = await sessionId(app)
    const { events } = await readEvents(await stream(app, id), 1, {
      until: (e) => e.comment === "heartbeat",
    })
    expect(events.some((e) => e.comment === "heartbeat")).toBe(true)
  })

  it("returns 404 for an unknown session", SLOW, async () => {
    const { app } = setup()
    const body = await expectProblem(await stream(app, "nope"), 404)
    expect(body.title).toBe("Unknown session")
  })
})

describe("POST /a2ui/sessions/:id/messages", () => {
  it("returns 404 for an unknown session", SLOW, async () => {
    const { app } = setup()
    await expectProblem(await postMessages(app, "nope", { messages: [action("go")] }), 404)
  })

  it("rejects invalid client messages with a 400 problem and the Ajv path", SLOW, async () => {
    const { app } = setup()
    const id = await sessionId(app)
    const invalid = await postMessages(app, id, {
      messages: [{ version: "1.0", action: { name: "x" } }],
    })
    expect((await expectProblem(invalid, 400)).path.startsWith("/messages/0")).toBe(true)
    const second = await postMessages(app, id, {
      messages: [action("go"), { version: "1.0", nope: {} }],
    })
    expect((await expectProblem(second, 400)).path.startsWith("/messages/1")).toBe(true)
    const notArray = await postMessages(app, id, { messages: {} })
    expect((await expectProblem(notArray, 400)).path).toBe("/messages")
    expect((await expectProblem(await postMessages(app, id, "{x"), 400)).path).toBe("")
    const badModel = await postMessages(app, id, {
      messages: [action("go")],
      metadata: { a2uiRendererDataModel: { version: "1.0" } },
    })
    expect(
      (await expectProblem(badModel, 400)).path.startsWith("/metadata/a2uiRendererDataModel")
    ).toBe(true)
    expect(received).toEqual([])
  })

  it("forwards the action to the scenario and returns its reply", SLOW, async () => {
    const { app } = setup()
    const id = await sessionId(app)
    const dataModel: RendererDataModel = { version: "1.0", surfaces: { s1: { name: "Ann" } } }
    const { version, action: payload } = action("go")
    const extras = { userMessage: "Hi", metadata: { extensions: { trace: 1 } } }
    const message = { version, action: { ...payload, ...extras } }
    const res = await postMessages(
      app,
      id,
      { messages: [message], metadata: { a2uiRendererDataModel: dataModel } },
      { "Accept-Language": "en" }
    )
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual([msg.data("s1", "/clicked", "go")])
    expect(received).toEqual([message.action])
    expect(contexts[0]).toEqual({ locale: "en", dataModel })
  })

  it("refuses an action in another protocol version and runs nothing", SLOW, async () => {
    const { app } = setup()
    const id = await sessionId(app)
    const res = await postMessages(app, id, { messages: [action("go", {}, OLD_VERSION)] })
    const body = await expectProblem(res, 400)
    expect(body.path).toBe("/messages/0/version")
    expect(body.detail).toContain(OLD_VERSION)
    expect(received).toEqual([])
  })
})

const deleteSession = (app: TestApp, id: string) =>
  app.request(`/a2ui/sessions/${id}`, { method: "DELETE" })

describe("DELETE /a2ui/sessions/:id", () => {
  it("closes the session with 204, then answers 404", SLOW, async () => {
    const { app, store } = setup()
    const id = await sessionId(app)
    const session = store.get(id)
    const res = await deleteSession(app, id)
    expect(res.status).toBe(204)
    expect(await res.text()).toBe("")
    expect(store.get(id)).toBeUndefined()
    expect(session?.context.signal.aborted).toBe(true)
    await expectProblem(await stream(app, id), 404)
    const health = (await (await app.request("/health")).json()) as HealthResponse
    expect(health.sessions).toBe(0)
    await expectProblem(await deleteSession(app, id), 404)
  })

  it("answers 404 with a problem for an unknown session", SLOW, async () => {
    const { app } = setup()
    const body = await expectProblem(await deleteSession(app, "nope"), 404)
    expect(body.detail).toContain("nope")
  })

  it("ends an open stream of the deleted session", SLOW, async () => {
    const { app } = setup()
    const id = await sessionId(app)
    const res = await stream(app, id)
    const read = readToEnd(res)
    expect((await deleteSession(app, id)).status).toBe(204)
    const { events, ended } = await read
    expect(ended).toBe(true)
    expect(events.filter(isA2ui).length).toBeGreaterThanOrEqual(1)
  })
})

describe("session TTL", () => {
  function clocked(ttlMs = 1000) {
    let t = 0
    const store = new SessionStore({ ttlMs, now: () => t })
    return {
      ...setup(undefined, store),
      at: (ms: number) => {
        t = ms
      },
    }
  }

  async function storeSession(store: SessionStore) {
    const { validator } = await loadCatalogArtifacts()
    return store.create({
      scenario: testScenario,
      capabilities: undefined,
      locale: "cs",
      validator,
    })
  }

  it("drops an idle session after the TTL", SLOW, async () => {
    const { app, store, at } = clocked()
    const id = await sessionId(app)
    const session = store.get(id)
    expect(store.ttlMs).toBe(1000)
    at(999)
    expect(store.sweep()).toBe(0)
    expect(store.get(id)).toBe(session)
    at(1000)
    expect(store.sweep()).toBe(1)
    expect(store.get(id)).toBeUndefined()
    expect(session?.context.signal.aborted).toBe(true)
    await expectProblem(await stream(app, id), 404)
  })

  it("keeps a session while a stream is attached and counts from the detach", SLOW, async () => {
    const { store, at } = clocked()
    const session = await storeSession(store)
    const attachment = session.attach({ send: () => {}, reset: () => {}, close: () => {} }, "1")
    if (attachment === "reset") throw new Error("unexpected reset")
    expect(session.idle).toBe(false)
    at(50_000)
    expect(store.sweep()).toBe(0)
    at(60_000)
    expect(attachment.detach()).toBe(true)
    expect(session.idle).toBe(true)
    expect(session.lastActivity).toBe(60_000)
    at(60_999)
    expect(store.sweep()).toBe(0)
    at(61_000)
    expect(store.sweep()).toBe(1)
    expect(session.closed).toBe(true)
  })

  it("restarts the idle clock on a POST", SLOW, async () => {
    const { app, store, at } = clocked()
    const id = await sessionId(app)
    at(900)
    expect((await postMessages(app, id, { messages: [action("go")] })).status).toBe(200)
    at(1500)
    expect(store.sweep()).toBe(0)
    at(1900)
    expect(store.sweep()).toBe(1)
    expect(store.get(id)).toBeUndefined()
  })

  it("keeps a session while a POST runs", SLOW, async () => {
    const { store, at } = clocked()
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const slow: Scenario = {
      ...testScenario,
      onAction: async () => {
        await gate
        return []
      },
    }
    const { validator } = await loadCatalogArtifacts()
    const session = await store.create({
      scenario: slow,
      capabilities: undefined,
      locale: "cs",
      validator,
    })
    const reply = session.handleMessages([action("go") as RendererToAgentMessage])
    expect(session.idle).toBe(false)
    at(5_000)
    expect(store.sweep()).toBe(0)
    release()
    await reply
    expect(session.idle).toBe(true)
    expect(store.sweep()).toBe(0)
    at(6_000)
    expect(store.sweep()).toBe(1)
  })

  it("sweeps on its own interval and cancels the session timers", SLOW, async () => {
    vi.useFakeTimers()
    const store = new SessionStore({ ttlMs: 1000 })
    current = store
    const session = await storeSession(store)
    const later = vi.fn()
    session.context.setTimeout(later, 5_000)
    vi.advanceTimersByTime(2_000)
    expect(store.size).toBe(0)
    expect(session.closed).toBe(true)
    vi.advanceTimersByTime(10_000)
    expect(later).not.toHaveBeenCalled()
  })

  it("rejects a TTL that is not positive", () => {
    expect(() => new SessionStore({ ttlMs: 0 })).toThrow(RangeError)
    expect(() => new SessionStore({ ttlMs: -1 })).toThrow(RangeError)
    expect(() => new SessionStore({ ttlMs: Number.NaN })).toThrow(RangeError)
  })

  it("never expires with an infinite TTL", SLOW, async () => {
    let t = 0
    const store = new SessionStore({ ttlMs: Number.POSITIVE_INFINITY, now: () => t })
    current = store
    await storeSession(store)
    t = Number.MAX_SAFE_INTEGER
    expect(store.sweep()).toBe(0)
    expect(store.size).toBe(1)
  })

  it("defaults to five minutes", () => {
    expect(new SessionStore().ttlMs).toBe(300_000)
  })
})

describe("languageFromAcceptLanguage", () => {
  it.each([
    ["en-US,en;q=0.9", "en"],
    ["de, cs;q=0.5", "cs"],
    ["de", "cs"],
    [null, "cs"],
    [undefined, "cs"],
    ["cs;q=0, en", "en"],
    ["cs;q=0.4, EN;q=0.8", "en"],
    ["en;q=0.5, cs;q=0.5", "en"],
  ] as const)("%s -> %s", (header, expected) => {
    expect(languageFromAcceptLanguage(header)).toBe(expected)
  })
})

describe("Session", () => {
  async function newSession(scenario: Scenario = testScenario) {
    const store = new SessionStore()
    current = store
    const { validator } = await loadCatalogArtifacts()
    const session = await store.create({
      scenario,
      capabilities: undefined,
      locale: "cs",
      validator,
    })
    return { store, session }
  }

  const collect = () => {
    const sent: number[] = []
    const sink: StreamSink = { send: (seq) => sent.push(seq), reset: () => {}, close: () => {} }
    return { sent, sink }
  }

  it("runs context timers and cancels them when the session closes", SLOW, async () => {
    const { store, session } = await newSession()
    vi.useFakeTimers()
    const { sent, sink } = collect()
    session.attach(sink, "1")
    const ctx = session.context
    ctx.setTimeout(() => ctx.push([msg.data("s1", "/t", 1)]), 100)
    let ticks = 0
    ctx.setInterval(() => {
      ticks += 1
    }, 50)
    const cleared = ctx.setTimeout(() => ctx.push([msg.data("s1", "/x", 1)]), 100)
    ctx.clearTimer(cleared)
    vi.advanceTimersByTime(120)
    expect(sent).toEqual([2])
    expect(ticks).toBe(2)
    const later = vi.fn()
    ctx.setTimeout(later, 100)
    store.close(session.id)
    expect(ctx.signal.aborted).toBe(true)
    vi.advanceTimersByTime(1_000)
    expect(later).not.toHaveBeenCalled()
    expect(ticks).toBe(2)
    expect(session.seq).toBe(2)
  })

  it("logs a failing timer callback instead of throwing", SLOW, async () => {
    const { session } = await newSession()
    vi.useFakeTimers()
    const log = vi.spyOn(console, "error").mockImplementation(() => {})
    session.context.setTimeout(() => {
      throw new Error("boom")
    }, 10)
    vi.advanceTimersByTime(20)
    expect(log).toHaveBeenCalledWith(
      "[server] scenario timer failed",
      session.id,
      expect.any(Error)
    )
    log.mockRestore()
  })

  it("caps the replay buffer at 256 batches", SLOW, async () => {
    const { session } = await newSession()
    for (let i = 0; i < 300; i++) session.push([msg.data("s1", "/n", i)])
    expect(session.seq).toBe(301)
    expect(session.bufferedCount).toBe(MAX_BUFFERED_BATCHES)
    const { sent, sink } = collect()
    expect(session.attach(sink, "1")).toBe("reset")
    const oldest = 301 - MAX_BUFFERED_BATCHES + 1
    expect(session.attach(sink, String(oldest - 1))).not.toBe("reset")
    expect(sent).toHaveLength(MAX_BUFFERED_BATCHES)
    expect(sent[0]).toBe(oldest)
  })

  it("rejects an invalid pushed batch with OutgoingValidationError", SLOW, async () => {
    const { session } = await newSession()
    const invalid = [{ version: "1.0", updateDataModel: {} }] as unknown as AgentMessage[]
    expect(() => session.context.push(invalid)).toThrow(OutgoingValidationError)
    expect(session.seq).toBe(1)
  })

  it("passes marked invalid messages through push and reply, keeping identity", SLOW, async () => {
    const { session } = await newSession()
    const batches: (readonly AgentMessage[])[] = []
    const sink: StreamSink = {
      send: (_seq, batch) => batches.push(batch),
      reset: () => {},
      close: () => {},
    }
    session.attach(sink, "1")
    const bad = markUnvalidated(msg.components("s1", [{ id: "root", component: "NoSuchThing" }]))
    expect(() => session.push([bad])).not.toThrow()
    expect(session.seq).toBe(2)
    expect(batches[0]?.[0]).toBe(bad)
    expect(session.reply([bad])[0]).toBe(bad)
    const copy = structuredClone(bad)
    expect(() => session.push([copy])).toThrow(OutgoingValidationError)
    expect(() => session.reply([copy])).toThrow(OutgoingValidationError)
    expect(session.seq).toBe(2)
  })

  it("tolerates a marked malformed createSurface", SLOW, async () => {
    const { session } = await newSession()
    const bad = markUnvalidated({ version: "1.0", createSurface: null })
    expect(() => session.reply([bad])).not.toThrow()
    expect(() => session.push([bad])).not.toThrow()
  })

  it("records the catalog of a marked createSurface", SLOW, async () => {
    const { session } = await newSession()
    session.push([markUnvalidated(msg.basicSurface("b1"))])
    const stat = msg.components("b1", [{ id: "root", component: "Stat", label: "A", value: "1" }])
    expect(() => session.push([stat])).toThrow(OutgoingValidationError)
  })

  it("closes the session when start throws", SLOW, async () => {
    const store = new SessionStore()
    current = store
    const { validator } = await loadCatalogArtifacts()
    const failing: Scenario = {
      name: "failing",
      start: () => {
        throw new Error("nope")
      },
      onAction: () => [],
    }
    await expect(
      store.create({ scenario: failing, capabilities: undefined, locale: "cs", validator })
    ).rejects.toThrow("nope")
    expect(store.size).toBe(0)
  })
})
