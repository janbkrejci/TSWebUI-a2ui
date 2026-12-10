import { BASIC_CATALOG_ID } from "@tswebui/protocol/constants"
import type { RendererActionMessage, RendererCapabilities } from "@tswebui/protocol/types"
import { createValidator } from "@tswebui/protocol/validate"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { A2UIClient, type ClientMessageMetadata } from "../client"
import { ALWAYS_ONLINE, type ConnectionState, ConnectionStatus, hasConnection } from "../connection"
import { LocalSession } from "./local"
import {
  BACKOFF_MAX_MS,
  backoffDelay,
  createSseTransport,
  type EventSourceLike,
  type FetchLike,
  type SseTransport,
  type SseTransportError,
  type SseTransportOptions,
} from "./sse"

// -- fakes ---------------------------------------------------------------------

type MessageListener = (ev: MessageEvent) => void

class FakeEventSource implements EventSourceLike {
  static instances: FakeEventSource[] = []

  readonly url: string
  readyState = 0
  onopen: ((ev: Event) => void) | null = null
  onerror: ((ev: Event) => void) | null = null
  closed = false
  /** Last event id this instance saw; the browser resends it as `Last-Event-ID`. */
  seenLastEventId = ""
  /** `Last-Event-ID` sent by the last native reconnect. */
  sentLastEventId: string | undefined
  readonly #listeners = new Map<string, MessageListener[]>()

  constructor(url: string) {
    this.url = url
    FakeEventSource.instances.push(this)
  }

  static latest(): FakeEventSource {
    const last = FakeEventSource.instances.at(-1)
    if (last === undefined) throw new Error("no EventSource opened")
    return last
  }

  addEventListener(type: string, listener: MessageListener): void {
    this.#listeners.set(type, [...(this.#listeners.get(type) ?? []), listener])
  }

  close(): void {
    this.closed = true
    this.readyState = 2
  }

  open(): void {
    this.readyState = 1
    this.onopen?.(new Event("open"))
  }

  emit(type: string, data: unknown, id?: string): void {
    this.emitRaw(type, JSON.stringify(data), id)
  }

  emitRaw(type: string, data: string, id?: string): void {
    if (id !== undefined) this.seenLastEventId = id
    const ev = new MessageEvent(type, { data, lastEventId: id ?? "" })
    for (const listener of this.#listeners.get(type) ?? []) listener(ev)
  }

  /** Transient network drop: the browser will reconnect by itself. */
  drop(): void {
    this.readyState = 0
    this.onerror?.(new Event("error"))
  }

  /** The browser gave up (404 or wrong content type). */
  fail(): void {
    this.readyState = 2
    this.onerror?.(new Event("error"))
  }

  /** Native auto-reconnect: resends the last seen event id. */
  reconnect(): void {
    this.sentLastEventId = this.seenLastEventId
    this.open()
  }
}

const respond = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

type Reply = Response | Error | (() => Promise<Response>)

interface Harness {
  readonly transport: SseTransport
  readonly fetchMock: ReturnType<typeof vi.fn<FetchLike>>
  readonly sessionReplies: Reply[]
  readonly messageReplies: Reply[]
  readonly errors: SseTransportError[]
  readonly onReset: ReturnType<typeof vi.fn<() => void>>
  sessionCalls(): Parameters<FetchLike>[]
  messageCalls(): Parameters<FetchLike>[]
  deleteCalls(): string[]
}

const capabilities: RendererCapabilities = { "1.0": { supportedCatalogIds: [BASIC_CATALOG_ID] } }

let transport: SseTransport | undefined

const setup = (options: Partial<SseTransportOptions> = {}): Harness => {
  const sessionReplies: Reply[] = []
  const messageReplies: Reply[] = []
  const errors: SseTransportError[] = []
  let sessionCount = 0
  const take = async (queue: Reply[], fallback: () => Response): Promise<Response> => {
    const next = queue.shift()
    if (next === undefined) return fallback()
    if (next instanceof Error) throw next
    if (typeof next === "function") return next()
    return next
  }
  const fetchMock = vi.fn<FetchLike>(async (url, init) => {
    if (init?.method === "DELETE") return new Response(null, { status: 204 })
    return url.endsWith("/messages")
      ? take(messageReplies, () => respond([]))
      : take(sessionReplies, () => respond({ sessionId: `s${++sessionCount}` }, 201))
  })
  const onReset = vi.fn<() => void>()
  const created = createSseTransport({
    getPath: () => "/demo",
    getCapabilities: () => capabilities,
    onReset,
    onError: (error) => errors.push(error),
    fetch: fetchMock,
    eventSource: (url) => new FakeEventSource(url),
    pageLifecycle: null,
    ...options,
  })
  transport = created
  const calls = (messages: boolean) =>
    fetchMock.mock.calls.filter(
      ([url, init]) => init?.method !== "DELETE" && url.endsWith("/messages") === messages
    )
  return {
    transport: created,
    fetchMock,
    sessionReplies,
    messageReplies,
    errors,
    onReset,
    sessionCalls: () => calls(false),
    messageCalls: () => calls(true),
    deleteCalls: () =>
      fetchMock.mock.calls.filter(([, init]) => init?.method === "DELETE").map(([url]) => url),
  }
}

/** Settles pending promises, including `Response.json()`; `setImmediate` is never faked. */
const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise<void>((resolve) => setImmediate(resolve))
}

const useFakeTimers = () => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })

const advance = async (ms: number) => {
  await vi.advanceTimersByTimeAsync(ms)
  await flush()
}

const bodyOf = (init: RequestInit | undefined): unknown => JSON.parse(String(init?.body))
const languageOf = (init: RequestInit | undefined) =>
  new Headers(init?.headers).get("accept-language")

const validator = createValidator()
const makeClient = (session: SseTransport) =>
  new A2UIClient({ session, validator, catalogs: [{ catalogId: BASIC_CATALOG_ID }] })

const create = (surfaceId = "main") => ({
  version: "1.0",
  createSurface: { surfaceId, catalogId: BASIC_CATALOG_ID },
})
const components = (surfaceId = "main") => ({
  version: "1.0",
  updateComponents: { surfaceId, components: [{ id: "root", component: "Text", text: "hi" }] },
})
const action = (name = "save"): RendererActionMessage => ({
  version: "1.0",
  action: {
    name,
    surfaceId: "main",
    sourceComponentId: "btn",
    timestamp: "2026-01-01T00:00:00.000Z",
    context: {},
  },
})

const take = async (iterator: AsyncIterator<readonly unknown[]>) => (await iterator.next()).value

beforeEach(() => {
  FakeEventSource.instances = []
  vi.spyOn(console, "error").mockImplementation(() => {})
  vi.spyOn(console, "warn").mockImplementation(() => {})
})

afterEach(() => {
  transport?.close()
  transport = undefined
  vi.useRealTimers()
  vi.restoreAllMocks()
})

// -- tests ---------------------------------------------------------------------

describe("SseTransport handshake", () => {
  it("creates the session with capabilities, path and Accept-Language, then opens the stream", async () => {
    const harness = setup({ getLocale: () => "cs" })
    harness.sessionReplies.push(respond({ sessionId: "a b" }, 201))

    await expect(harness.transport.initial()).resolves.toEqual([])
    await harness.transport.initial()

    expect(harness.sessionCalls()).toHaveLength(1)
    const [url, init] = harness.sessionCalls()[0] ?? []
    expect(url).toBe("/a2ui/sessions")
    expect(init?.method).toBe("POST")
    expect(bodyOf(init)).toEqual({
      path: "/demo",
      metadata: { a2uiRendererCapabilities: capabilities },
    })
    expect(languageOf(init)).toBe("cs")
    expect(new Headers(init?.headers).get("content-type")).toBe("application/json")
    expect(FakeEventSource.instances).toHaveLength(1)
    expect(FakeEventSource.latest().url).toBe("/a2ui/sessions/a%20b/stream")
    expect(harness.transport.sessionId).toBe("a b")
  })

  it("uses the endpoint and leaves path out when undefined", async () => {
    const h = setup({ endpoint: "http://agent/ui/", getPath: () => undefined })
    await h.transport.initial()
    expect(h.sessionCalls()[0]?.[0]).toBe("http://agent/ui/sessions")
    expect(bodyOf(h.sessionCalls()[0]?.[1])).toEqual({
      metadata: { a2uiRendererCapabilities: capabilities },
    })
    expect(FakeEventSource.latest().url).toBe("http://agent/ui/sessions/s1/stream")
  })

  it("throws a clear error without any EventSource", () => {
    expect(() =>
      createSseTransport({ getCapabilities: () => capabilities, fetch: vi.fn<FetchLike>() })
    ).toThrow(/EventSource/)
  })
})

describe("SseTransport messages (D27)", () => {
  it("POSTs messages without capabilities and forwards metadata", async () => {
    const h = setup()
    await h.transport.initial()
    h.messageReplies.push(respond([create()]))

    const metadata: ClientMessageMetadata = {
      a2uiRendererDataModel: { version: "1.0", surfaces: { main: { name: "x" } } },
    }
    await expect(h.transport.send(action(), metadata)).resolves.toEqual([create()])
    await h.transport.send(action("other"))

    const [first, second] = h.messageCalls()
    expect(first?.[0]).toBe("/a2ui/sessions/s1/messages")
    expect(first?.[1]?.method).toBe("POST")
    expect(bodyOf(first?.[1])).toEqual({ messages: [action()], metadata })
    expect(JSON.stringify(bodyOf(first?.[1]))).not.toContain("a2uiRendererCapabilities")
    expect(bodyOf(second?.[1])).toEqual({ messages: [action("other")] })
  })
})

describe("SseTransport batch receive", () => {
  it("yields a2ui batches, buffers early batches and drops malformed payloads", async () => {
    const h = setup()
    await h.transport.initial()
    const es = FakeEventSource.latest()
    es.open()
    es.emit("a2ui", [create()], "1")
    es.emitRaw("a2ui", "{not json", "2")
    es.emit("a2ui", { not: "an array" }, "3")
    es.emit("a2ui", [components()], "4")

    const iterator = h.transport.stream()[Symbol.asyncIterator]()
    expect(await take(iterator)).toEqual([create()])
    expect(await take(iterator)).toEqual([components()])
    es.emit("a2ui", ["late"], "5")
    expect(await take(iterator)).toEqual(["late"])
    expect(console.warn).toHaveBeenCalledTimes(2)
    expect(h.transport.lastEventId).toBe("5")
  })

  it("applies streamed batches through a real A2UIClient", async () => {
    const h = setup()
    const client = makeClient(h.transport)
    await client.init()
    const es = FakeEventSource.latest()
    es.open()
    es.emit("a2ui", [create(), components()], "1")
    await vi.waitFor(() => expect(client.store.get("main")).toBeDefined())
    client.dispose()
  })
})

describe("SseTransport reconnect", () => {
  it("leaves a transient drop to the native reconnect with Last-Event-ID and dedupes replays", async () => {
    const h = setup()
    await h.transport.initial()
    const es = FakeEventSource.latest()
    es.open()
    es.emit("a2ui", ["one"], "1")
    es.emit("a2ui", ["two"], "2")

    es.drop()
    expect(h.transport.connection.getState()).toBe("reconnecting")
    expect(h.sessionCalls()).toHaveLength(1)
    expect(FakeEventSource.instances).toHaveLength(1)

    es.reconnect()
    expect(es.sentLastEventId).toBe("2")
    expect(h.transport.connection.getState()).toBe("online")
    expect(h.transport.lastEventId).toBe("2")

    es.emit("a2ui", ["two"], "2")
    es.emit("a2ui", ["three"], "3")
    const iterator = h.transport.stream()[Symbol.asyncIterator]()
    expect(await take(iterator)).toEqual(["one"])
    expect(await take(iterator)).toEqual(["two"])
    expect(await take(iterator)).toEqual(["three"])
    expect(h.transport.lastEventId).toBe("3")
  })

  it("on a closed stream (404) resets, clears the channel and creates a new session", async () => {
    useFakeTimers()
    let client: A2UIClient | undefined
    const h = setup({ onReset: () => client?.store.reset() })
    await h.transport.initial()
    const iterator = h.transport.stream()[Symbol.asyncIterator]()
    const first = FakeEventSource.latest()
    first.open()
    first.emit("a2ui", ["stale"], "1")

    first.fail()
    expect(first.closed).toBe(true)
    expect(h.transport.connection.getState()).toBe("reconnecting")
    expect(h.transport.sessionId).toBeUndefined()
    expect(h.sessionCalls()).toHaveLength(1)

    await advance(999)
    expect(h.sessionCalls()).toHaveLength(1)
    await advance(1)
    expect(h.sessionCalls()).toHaveLength(2)
    expect(h.transport.sessionId).toBe("s2")
    const second = FakeEventSource.latest()
    expect(second.url).toBe("/a2ui/sessions/s2/stream")
    second.open()
    second.emit("a2ui", ["fresh"], "1")
    expect(await take(iterator)).toEqual(["fresh"])

    // Store is cleared by onReset.
    vi.useRealTimers()
    client = makeClient(h.transport)
    client.applyBatch([create(), components()])
    expect(client.store.get("main")).toBeDefined()
    second.fail()
    expect(client.store.get("main")).toBeUndefined()
  })

  it("calls onReset exactly once per lost session", async () => {
    const h = setup()
    await h.transport.initial()
    FakeEventSource.latest().fail()
    expect(h.onReset).toHaveBeenCalledTimes(1)
  })

  it("a 404 on /messages resets and creates a new session", async () => {
    useFakeTimers()
    const h = setup()
    void h.transport.initial()
    await flush()
    FakeEventSource.latest().open()
    h.messageReplies.push(respond({ error: "gone" }, 404))

    await expect(h.transport.send(action())).resolves.toEqual([])
    expect(h.onReset).toHaveBeenCalledTimes(1)
    expect(FakeEventSource.latest().closed).toBe(true)
    expect(h.errors.at(-1)?.kind).toBe("send")

    await advance(1000)
    expect(h.transport.sessionId).toBe("s2")
  })

  it("a reset event behaves like a lost session", async () => {
    useFakeTimers()
    const h = setup()
    void h.transport.initial()
    await flush()
    const first = FakeEventSource.latest()
    first.open()
    first.emit("reset", {})
    expect(h.onReset).toHaveBeenCalledTimes(1)
    expect(first.closed).toBe(true)
    expect(h.transport.connection.getState()).toBe("reconnecting")
    // Late events of the dead stream are ignored.
    first.emit("a2ui", ["ghost"], "9")
    first.emit("reset", {})
    expect(h.onReset).toHaveBeenCalledTimes(1)

    await advance(1000)
    expect(h.sessionCalls()).toHaveLength(2)
    expect(FakeEventSource.latest().url).toBe("/a2ui/sessions/s2/stream")
  })

  it("survives a throwing onReset", async () => {
    const h = setup({
      onReset: () => {
        throw new Error("boom")
      },
    })
    await h.transport.initial()
    expect(() => FakeEventSource.latest().fail()).not.toThrow()
    expect(h.errors.at(-1)?.kind).toBe("stream")
    expect(h.transport.connection.getState()).toBe("reconnecting")
  })
})

describe("SseTransport backoff", () => {
  it("computes 1, 2, 4, 8, 16, 30, 30 s", () => {
    expect([0, 1, 2, 3, 4, 5, 6, 10].map((n) => backoffDelay(n))).toEqual([
      1000, 2000, 4000, 8000, 16000, 30000, 30000, 30000,
    ])
    expect(backoffDelay(3, 100, 500)).toBe(500)
    expect(BACKOFF_MAX_MS).toBe(30000)
  })

  it("retries a failing handshake with the backoff sequence and resets it after open", async () => {
    useFakeTimers()
    const h = setup()
    for (let i = 0; i < 8; i++) h.sessionReplies.push(new TypeError("fetch failed"))

    await expect(h.transport.initial()).resolves.toEqual([])
    expect(h.sessionCalls()).toHaveLength(1)
    expect(h.errors[0]?.kind).toBe("handshake")

    for (const delay of [1000, 2000, 4000, 8000, 16000, 30000, 30000]) {
      const before = h.sessionCalls().length
      await advance(delay - 1)
      expect(h.sessionCalls()).toHaveLength(before)
      await advance(1)
      expect(h.sessionCalls()).toHaveLength(before + 1)
    }

    // Eighth failure is queued, then the handshake succeeds.
    await advance(30000)
    await advance(30000)
    expect(h.transport.sessionId).toBe("s1")
    const es = FakeEventSource.latest()
    es.open()
    es.fail()
    const before = h.sessionCalls().length
    await advance(999)
    expect(h.sessionCalls()).toHaveLength(before)
    await advance(1)
    expect(h.sessionCalls()).toHaveLength(before + 1)
  })
})

describe("connection state", () => {
  it("walks connecting → online → reconnecting → online → reconnecting → online → offline", async () => {
    useFakeTimers()
    const h = setup()
    const states: ConnectionState[] = []
    h.transport.connection.subscribe(() => states.push(h.transport.connection.getState()))
    expect(h.transport.connection.getState()).toBe("connecting")

    void h.transport.initial()
    await flush()
    const first = FakeEventSource.latest()
    first.open()
    first.drop()
    first.reconnect()
    first.fail()
    await advance(1000)
    FakeEventSource.latest().open()
    h.transport.close()

    expect(states).toEqual([
      "online",
      "reconnecting",
      "online",
      "reconnecting",
      "online",
      "offline",
    ])
  })

  it("is offline while retrying a failed first handshake, reconnecting after a session was online", async () => {
    useFakeTimers()
    const h = setup()
    h.sessionReplies.push(new TypeError("fetch failed"))
    await h.transport.initial()
    expect(h.transport.connection.getState()).toBe("offline")

    await advance(1000)
    FakeEventSource.latest().open()
    expect(h.transport.connection.getState()).toBe("online")

    h.sessionReplies.push(respond({}, 500))
    FakeEventSource.latest().fail()
    await advance(1000)
    expect(h.errors.at(-1)?.kind).toBe("handshake")
    expect(h.transport.connection.getState()).toBe("reconnecting")
  })

  it("goes online when a batch arrives before onopen", async () => {
    const h = setup()
    await h.transport.initial()
    FakeEventSource.latest().emit("a2ui", [], "1")
    expect(h.transport.connection.getState()).toBe("online")
  })

  it("ConnectionStatus notifies only on change and stops after unsubscribe", () => {
    const status = new ConnectionStatus()
    const listener = vi.fn()
    const unsubscribe = status.subscribe(listener)
    expect(status.set("connecting")).toBe(false)
    expect(status.set("online")).toBe(true)
    expect(status.set("online")).toBe(false)
    expect(listener).toHaveBeenCalledTimes(1)
    unsubscribe()
    unsubscribe()
    status.set("offline")
    expect(listener).toHaveBeenCalledTimes(1)
    expect(status.getState()).toBe("offline")
  })

  it("hasConnection and ALWAYS_ONLINE", () => {
    const h = setup()
    expect(hasConnection(h.transport)).toBe(true)
    expect(hasConnection(new LocalSession())).toBe(false)
    expect(hasConnection(null)).toBe(false)
    expect(hasConnection({ connection: {} })).toBe(false)
    expect(ALWAYS_ONLINE.getState()).toBe("online")
    const unsubscribe = ALWAYS_ONLINE.subscribe(() => {})
    expect(unsubscribe).toBeTypeOf("function")
    unsubscribe()
  })
})

describe("SseTransport send never throws", () => {
  it("resolves [] on a network error, logs and reports", async () => {
    const h = setup()
    await h.transport.initial()
    h.messageReplies.push(new TypeError("fetch failed"))
    await expect(h.transport.send(action())).resolves.toEqual([])
    expect(console.error).toHaveBeenCalled()
    expect(h.errors.at(-1)).toMatchObject({ kind: "send", detail: "action save" })
  })

  it("resolves [] on a 500 and on a non-array body", async () => {
    const h = setup()
    await h.transport.initial()
    h.messageReplies.push(respond({ error: "x" }, 500), respond({ not: "array" }))
    await expect(h.transport.send(action())).resolves.toEqual([])
    await expect(h.transport.send(action())).resolves.toEqual([])
    expect(h.errors.filter((e) => e.kind === "send")).toHaveLength(2)
  })

  it("resolves [] when onError throws", async () => {
    const h = setup({
      onError: () => {
        throw new Error("toast failed")
      },
    })
    await h.transport.initial()
    h.messageReplies.push(new TypeError("fetch failed"))
    await expect(h.transport.send(action())).resolves.toEqual([])
  })

  it("resolves [] before a session exists without fetching", async () => {
    const h = setup()
    await expect(h.transport.send(action())).resolves.toEqual([])
    expect(h.fetchMock).not.toHaveBeenCalled()
    expect(h.errors.at(-1)?.kind).toBe("send")
  })

  it("A2UIClient.dispatch resolves when the POST fails", async () => {
    const h = setup()
    const client = makeClient(h.transport)
    await client.init()
    h.messageReplies.push(new TypeError("fetch failed"))
    await expect(client.dispatch(action())).resolves.toBeUndefined()
    client.dispose()
  })
})

describe("Accept-Language (D28)", () => {
  it("follows the locale getter on every POST", async () => {
    useFakeTimers()
    let locale = "cs"
    const h = setup({ getLocale: () => locale })
    void h.transport.initial()
    await flush()
    await h.transport.send(action())
    locale = "en"
    await h.transport.send(action())
    expect(h.messageCalls().map(([, init]) => languageOf(init))).toEqual(["cs", "en"])

    locale = "de"
    FakeEventSource.latest().emit("reset", {})
    await advance(1000)
    expect(h.sessionCalls().map(([, init]) => languageOf(init))).toEqual(["cs", "de"])
  })

  it("sends no header without a getter or with an empty value", async () => {
    const h = setup({ getLocale: () => "" })
    await h.transport.initial()
    await h.transport.send(action())
    expect(languageOf(h.sessionCalls()[0]?.[1])).toBeNull()
    expect(languageOf(h.messageCalls()[0]?.[1])).toBeNull()
    h.transport.close()

    const plain = setup()
    await plain.transport.initial()
    expect(languageOf(plain.sessionCalls()[0]?.[1])).toBeNull()
  })
})

describe("SseTransport close", () => {
  it("ends the stream, closes the EventSource and ignores late events", async () => {
    const h = setup()
    await h.transport.initial()
    const es = FakeEventSource.latest()
    es.open()
    const iterator = h.transport.stream()[Symbol.asyncIterator]()
    const pending = iterator.next()

    h.transport.close()
    h.transport.close()
    expect(await pending).toEqual({ done: true, value: undefined })
    expect(es.closed).toBe(true)
    expect(h.transport.connection.getState()).toBe("offline")

    es.onopen?.(new Event("open"))
    es.emit("a2ui", ["late"], "7")
    es.emit("reset", {})
    expect(h.transport.connection.getState()).toBe("offline")
    expect(h.onReset).not.toHaveBeenCalled()
    await expect(h.transport.send(action())).resolves.toEqual([])
    expect(h.messageCalls()).toHaveLength(0)
  })

  it("clears the pending backoff timer", async () => {
    useFakeTimers()
    const h = setup()
    h.sessionReplies.push(new TypeError("fetch failed"))
    await h.transport.initial()
    h.transport.close()
    await advance(60000)
    expect(h.sessionCalls()).toHaveLength(1)
  })

  it("deletes a handshake that completes after close", async () => {
    let release: (res: Response) => void = () => {}
    const h = setup()
    h.sessionReplies.push(
      () =>
        new Promise<Response>((resolve) => {
          release = resolve
        })
    )
    const initial = h.transport.initial()
    await flush()
    h.transport.close()
    release(respond({ sessionId: "late" }, 201))
    await expect(initial).resolves.toEqual([])
    await flush()
    expect(h.deleteCalls()).toEqual(["/a2ui/sessions/late"])
    expect(FakeEventSource.instances).toHaveLength(0)
    expect(h.transport.sessionId).toBeUndefined()
  })

  it("initial() after close resolves []", async () => {
    const h = setup()
    h.transport.close()
    await expect(h.transport.initial()).resolves.toEqual([])
    expect(h.fetchMock).not.toHaveBeenCalled()
  })
})

describe("SseTransport session close", () => {
  const pageshow = (persisted: boolean) => Object.assign(new Event("pageshow"), { persisted })

  it("close() deletes the session once with keepalive", async () => {
    const h = setup()
    await h.transport.initial()
    h.transport.close()
    h.transport.close()
    const deletes = h.fetchMock.mock.calls.filter(([, init]) => init?.method === "DELETE")
    expect(deletes).toEqual([["/a2ui/sessions/s1", { method: "DELETE", keepalive: true }]])
  })

  it("close() before any session sends no DELETE", () => {
    const h = setup()
    h.transport.close()
    expect(h.deleteCalls()).toEqual([])
  })

  it("a failing DELETE is logged, not reported, and never throws", async () => {
    const h = setup()
    await h.transport.initial()
    h.fetchMock.mockImplementationOnce(() => Promise.reject(new TypeError("offline")))
    expect(() => h.transport.close()).not.toThrow()
    await flush()
    const other = setup()
    await other.transport.initial()
    other.fetchMock.mockImplementationOnce(() => {
      throw new TypeError("sync")
    })
    expect(() => other.transport.close()).not.toThrow()
    expect(h.errors).toEqual([])
    expect(other.errors).toEqual([])
    expect(console.warn).toHaveBeenCalledWith(
      "[a2ui] closing session",
      "s1",
      "failed:",
      expect.any(TypeError)
    )
  })

  it("pagehide deletes the session and suspends without a reset", async () => {
    const target = new EventTarget()
    const h = setup({ pageLifecycle: target })
    await h.transport.initial()
    const es = FakeEventSource.latest()
    es.open()
    target.dispatchEvent(new Event("pagehide"))
    expect(h.deleteCalls()).toEqual(["/a2ui/sessions/s1"])
    expect(es.closed).toBe(true)
    expect(h.transport.sessionId).toBeUndefined()
    expect(h.transport.connection.getState()).toBe("offline")
    expect(h.onReset).not.toHaveBeenCalled()
    target.dispatchEvent(new Event("pagehide"))
    expect(h.deleteCalls()).toHaveLength(1)
    await expect(h.transport.send(action())).resolves.toEqual([])
    expect(h.messageCalls()).toHaveLength(0)
  })

  it("a persisted pageshow resets and creates a new session; a plain one does nothing", async () => {
    const target = new EventTarget()
    const h = setup({ pageLifecycle: target })
    await h.transport.initial()
    FakeEventSource.latest().open()
    target.dispatchEvent(pageshow(true))
    expect(h.onReset).not.toHaveBeenCalled()

    target.dispatchEvent(new Event("pagehide"))
    target.dispatchEvent(pageshow(false))
    await flush()
    expect(h.onReset).not.toHaveBeenCalled()
    expect(h.sessionCalls()).toHaveLength(1)

    target.dispatchEvent(pageshow(true))
    expect(h.transport.connection.getState()).toBe("reconnecting")
    await flush()
    expect(h.onReset).toHaveBeenCalledTimes(1)
    expect(h.sessionCalls()).toHaveLength(2)
    expect(h.transport.sessionId).toBe("s2")
    const es = FakeEventSource.latest()
    expect(es.url).toBe("/a2ui/sessions/s2/stream")
    expect(es.closed).toBe(false)
  })

  it("a persisted pageshow before any stream was online reports connecting", async () => {
    const target = new EventTarget()
    const h = setup({ pageLifecycle: target })
    await h.transport.initial()
    target.dispatchEvent(new Event("pagehide"))
    target.dispatchEvent(pageshow(true))
    expect(h.transport.connection.getState()).toBe("connecting")
    await flush()
    expect(h.transport.sessionId).toBe("s2")
  })

  it("pagehide stops a pending retry", async () => {
    useFakeTimers()
    const target = new EventTarget()
    const h = setup({ pageLifecycle: target })
    h.sessionReplies.push(new TypeError("fetch failed"))
    await h.transport.initial()
    target.dispatchEvent(new Event("pagehide"))
    await advance(60_000)
    expect(h.sessionCalls()).toHaveLength(1)
    expect(h.deleteCalls()).toEqual([])
  })

  it("ignores a handshake failure that settles after pagehide", async () => {
    let fail: (error: Error) => void = () => {}
    const target = new EventTarget()
    const h = setup({ pageLifecycle: target })
    h.sessionReplies.push(
      () =>
        new Promise<Response>((_, reject) => {
          fail = reject
        })
    )
    const initial = h.transport.initial()
    await flush()
    target.dispatchEvent(new Event("pagehide"))
    fail(new TypeError("fetch failed"))
    await expect(initial).resolves.toEqual([])
    expect(h.errors).toEqual([])
  })

  it("close() removes the lifecycle listeners", async () => {
    const target = new EventTarget()
    const remove = vi.spyOn(target, "removeEventListener")
    const h = setup({ pageLifecycle: target })
    await h.transport.initial()
    h.transport.close()
    expect(remove).toHaveBeenCalledTimes(2)
    target.dispatchEvent(new Event("pagehide"))
    target.dispatchEvent(pageshow(true))
    await flush()
    expect(h.deleteCalls()).toEqual(["/a2ui/sessions/s1"])
    expect(h.sessionCalls()).toHaveLength(1)
  })

  it("uses the global target when it has addEventListener", async () => {
    const add = vi.fn()
    const removeListener = vi.fn()
    vi.stubGlobal("addEventListener", add)
    vi.stubGlobal("removeEventListener", removeListener)
    try {
      const h = setup({ pageLifecycle: undefined })
      await h.transport.initial()
      expect(add.mock.calls.map(([type]) => type)).toEqual(["pagehide", "pageshow"])
      h.transport.close()
      expect(removeListener.mock.calls.map(([type]) => type)).toEqual(["pagehide", "pageshow"])
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it("deletes a lost session on the server", async () => {
    useFakeTimers()
    const h = setup()
    await h.transport.initial()
    FakeEventSource.latest().emit("reset", {})
    expect(h.deleteCalls()).toEqual(["/a2ui/sessions/s1"])
    await advance(1000)
    expect(h.transport.sessionId).toBe("s2")
    FakeEventSource.latest().fail()
    expect(h.deleteCalls()).toEqual(["/a2ui/sessions/s1", "/a2ui/sessions/s2"])
  })

  it("deletes a handshake abandoned by pagehide", async () => {
    let release: (res: Response) => void = () => {}
    const target = new EventTarget()
    const h = setup({ pageLifecycle: target })
    h.sessionReplies.push(
      () =>
        new Promise<Response>((resolve) => {
          release = resolve
        })
    )
    const initial = h.transport.initial()
    await flush()
    target.dispatchEvent(new Event("pagehide"))
    release(respond({ sessionId: "late" }, 201))
    await expect(initial).resolves.toEqual([])
    await flush()
    expect(h.deleteCalls()).toEqual(["/a2ui/sessions/late"])
    expect(FakeEventSource.instances).toHaveLength(0)
    expect(h.transport.sessionId).toBeUndefined()
  })
})
