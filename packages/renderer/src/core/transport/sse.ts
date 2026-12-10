/**
 * SseTransport: the network `SessionLike` of the renderer (architecture.md §3.10, §3.11, §6;
 * D27, D28). The batch channel and the "never throw into the renderer" rule are ported from the
 * Omnibus client's `RemoteSession`.
 *
 *   POST /a2ui/sessions                  {path?, metadata: {a2uiRendererCapabilities}}  -> {sessionId}
 *   GET  /a2ui/sessions/<id>/stream      SSE: `a2ui` (one batch = JSON array), `reset`
 *   POST /a2ui/sessions/<id>/messages    {messages: [message], metadata?}  -> reply batch
 *   DELETE /a2ui/sessions/<id>           closes the session (fetch `keepalive`, response ignored)
 *
 * Capabilities travel only with the session creation (D27). Every POST carries `Accept-Language`
 * read from the injected locale getter at call time, so the agent follows a language switch (D28).
 *
 * Lifecycle and connection state (`connection`):
 * - `connecting` until the first stream opens; `online` on `onopen` (or the first batch).
 * - A transient stream error (EventSource back in CONNECTING) is `reconnecting`; the browser
 *   reconnects by itself and resends `Last-Event-ID`.
 * - A lost session (the stream CLOSED, e.g. 404 or a wrong content type; a `reset` event; a 404 on
 *   `/messages`) clears the batch channel, calls `onReset` (the app clears its store), sets
 *   `reconnecting` and creates a new session after a backoff of 1, 2, 4, 8, 16, 30, 30… s.
 * - A failed handshake is retried with the same backoff. While waiting, the state is `offline`
 *   when no stream has ever been online, `reconnecting` otherwise. The backoff counter resets
 *   only when a stream opens.
 * - `close()` stops everything, deletes the server session and sets `offline`.
 * - `pagehide` suspends the transport and deletes the server session; the page keeps its UI. A
 *   `pageshow` with `persisted` (back from bfcache) calls `onReset` and creates a new session.
 * - A lost session is deleted on the server too (it may still exist after a CLOSED stream), and a
 *   handshake that resolves after it was abandoned (close, pagehide, StrictMode) is deleted at once.
 *
 * Failures are reported through `onError` and logged, never thrown: `A2UIClient.dispatch()`
 * resolves after the reply, so a rejecting `send` would be an unhandled rejection. DOM-free apart
 * from the injectable `fetch` and `EventSource`.
 */
import type { RendererCapabilities } from "@tswebui/protocol/types"
import {
  type ClientMessageMetadata,
  describeOutgoing,
  type OutgoingMessage,
  type SessionLike,
} from "../client"
import { type ConnectionAware, type ConnectionSource, ConnectionStatus } from "../connection"

/** Structural subset of the DOM `EventSource` the transport uses (injectable for Node/tests). */
export interface EventSourceLike {
  /** 0 CONNECTING, 1 OPEN, 2 CLOSED. */
  readonly readyState: number
  onopen: ((ev: Event) => void) | null
  onerror: ((ev: Event) => void) | null
  addEventListener(type: string, listener: (ev: MessageEvent) => void): void
  close(): void
}

/** Opens an event stream on `url`. */
export type EventSourceFactory = (url: string) => EventSourceLike

/** The part of `fetch` the transport uses. */
export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

/** Where the transport listens for `pagehide` / `pageshow` (the window). */
export interface PageLifecycleTarget {
  addEventListener(type: "pagehide" | "pageshow", listener: (ev: Event) => void): void
  removeEventListener(type: "pagehide" | "pageshow", listener: (ev: Event) => void): void
}

/** Where a reported failure happened. */
export type SseErrorKind = "handshake" | "send" | "stream"

/** A failure reported through `onError`. */
export interface SseTransportError {
  readonly kind: SseErrorKind
  readonly error: unknown
  readonly detail?: string
}

export interface SseTransportOptions {
  /** URL of the agent's A2UI endpoint; sessions live under `<endpoint>/sessions`. Default `DEFAULT_ENDPOINT`. */
  readonly endpoint?: string
  /** Client path sent as `path` in the session-creation body; read on every session creation. */
  readonly getPath?: () => string | undefined
  /** Capabilities for `POST /a2ui/sessions` only (D27); read on every session creation. */
  readonly getCapabilities: () => RendererCapabilities
  /** Current locale for `Accept-Language` on every POST (§6, D28). Empty or undefined: no header. */
  readonly getLocale?: () => string | undefined
  /** Called when the session was lost (404, closed stream or `reset` event): clear the store. */
  readonly onReset?: () => void
  /** Failure report (a toast in the app). A throwing callback is logged, never rethrown. */
  readonly onError?: (error: SseTransportError) => void
  /** Default `globalThis.fetch`. */
  readonly fetch?: FetchLike
  /** Default `(url) => new EventSource(url)` from `globalThis`. */
  readonly eventSource?: EventSourceFactory
  /** First backoff delay in ms; default 1000. */
  readonly backoffInitialMs?: number
  /** Maximum backoff delay in ms; default 30000. */
  readonly backoffMaxMs?: number
  /** Page lifecycle events; default `globalThis` when it has `addEventListener` (a window), null disables. */
  readonly pageLifecycle?: PageLifecycleTarget | null
}

/** Default A2UI endpoint: same origin, `/a2ui`. */
export const DEFAULT_ENDPOINT = "/a2ui"
/** Path of the session collection below the endpoint. */
export const SESSIONS_PATH = "/sessions"
/** Metadata key of the client capabilities in the session-creation body (D27). */
export const CAPABILITIES_METADATA_KEY = "a2uiRendererCapabilities"
export const BACKOFF_INITIAL_MS = 1000
export const BACKOFF_MAX_MS = 30000

const CLOSED = 2

/** Delay before retry `attempt` (0-based): min(initial * 2^attempt, max), so 1, 2, 4, 8, 16, 30, 30… s. */
export function backoffDelay(
  attempt: number,
  initialMs: number = BACKOFF_INITIAL_MS,
  maxMs: number = BACKOFF_MAX_MS
): number {
  return Math.min(initialMs * 2 ** Math.max(0, attempt), maxMs)
}

type Batch = readonly unknown[]

/**
 * Single-consumer batch queue (Omnibus `BatchChannel`). `end()` keeps whatever is still queued;
 * `clear()` drops undelivered batches of a dead session.
 */
class BatchChannel {
  #queue: Batch[] = []
  #wake: (() => void) | null = null
  #ended = false

  push(batch: Batch): void {
    this.#queue.push(batch)
    this.#flushWake()
  }

  clear(): void {
    this.#queue = []
  }

  end(): void {
    this.#ended = true
    this.#flushWake()
  }

  /** The next batch, or null once the channel is ended and drained. */
  async next(): Promise<Batch | null> {
    for (;;) {
      const head = this.#queue.shift()
      if (head !== undefined) return head
      if (this.#ended) return null
      await new Promise<void>((resolve) => {
        this.#wake = resolve
      })
    }
  }

  #flushWake(): void {
    const wake = this.#wake
    this.#wake = null
    wake?.()
  }
}

const defaultEventSource = (): EventSourceFactory => {
  const ctor: unknown = Reflect.get(globalThis, "EventSource")
  if (typeof ctor !== "function") {
    throw new Error("SseTransport: no EventSource in this environment; pass options.eventSource")
  }
  const EventSourceCtor = ctor as new (url: string) => EventSourceLike
  return (url) => new EventSourceCtor(url)
}

const defaultPageLifecycle = (): PageLifecycleTarget | null =>
  typeof Reflect.get(globalThis, "addEventListener") === "function"
    ? (globalThis as unknown as PageLifecycleTarget)
    : null

/** The network session: session handshake, SSE stream with reconnect, POSTed client messages. */
export class SseTransport implements SessionLike, ConnectionAware {
  readonly #status = new ConnectionStatus("connecting")
  readonly connection: ConnectionSource = this.#status

  /** `<endpoint>/sessions` without a trailing slash. */
  readonly #sessionsUrl: string
  readonly #options: SseTransportOptions
  readonly #fetch: FetchLike
  readonly #eventSource: EventSourceFactory
  readonly #channel = new BatchChannel()

  #sessionId: string | undefined
  #lastEventId: string | undefined
  #lastSeq = Number.NEGATIVE_INFINITY
  #source: EventSourceLike | undefined
  /** Bumped on every lost session and on close; stale handlers and handshakes compare it. */
  #generation = 0
  #attempt = 0
  #timer: ReturnType<typeof setTimeout> | undefined
  #started: Promise<readonly unknown[]> | undefined
  #closed = false
  #everOnline = false
  /** Between `pagehide` and a persisted `pageshow`: no session, no retries. */
  #suspended = false
  readonly #lifecycle: PageLifecycleTarget | null
  #listening = false
  readonly #onPageHide = (): void => this.#suspend()
  readonly #onPageShow = (ev: Event): void => {
    if (Reflect.get(ev, "persisted") === true) this.#resume()
  }

  constructor(options: SseTransportOptions) {
    this.#options = options
    this.#sessionsUrl = `${(options.endpoint ?? DEFAULT_ENDPOINT).replace(/\/+$/, "")}${SESSIONS_PATH}`
    this.#fetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init))
    this.#eventSource = options.eventSource ?? defaultEventSource()
    this.#lifecycle =
      options.pageLifecycle === undefined ? defaultPageLifecycle() : options.pageLifecycle
  }

  /** Id of the current session; undefined while none exists. */
  get sessionId(): string | undefined {
    return this.#sessionId
  }

  /** Id of the last delivered `a2ui` event of the current session. */
  get lastEventId(): string | undefined {
    return this.#lastEventId
  }

  /**
   * Starts the first handshake and resolves `[]` once it settles, successful or not (a failure
   * keeps retrying in the background); never rejects. Every server batch, the scenario's first UI
   * included, arrives through `stream()`: `A2UIClient.init()` awaits this before it pulls
   * `stream()`, and the batch channel buffers whatever arrives in between. Idempotent.
   */
  initial(): Promise<readonly unknown[]> {
    return this.#start()
  }

  /** Every server batch in arrival order, across session resets, until `close()`. */
  async *stream(): AsyncIterable<readonly unknown[]> {
    void this.#start()
    for (;;) {
      const batch = await this.#channel.next()
      if (batch === null) return
      yield batch
    }
  }

  /** POSTs one client message; resolves to the reply batch, or `[]` after a reported failure. */
  async send(
    message: OutgoingMessage,
    metadata?: ClientMessageMetadata
  ): Promise<readonly unknown[]> {
    const detail = describeOutgoing(message)
    const id = this.#sessionId
    if (this.#closed || id === undefined) {
      const error = new Error(`no a2ui session, dropped ${detail}`)
      console.warn(`[a2ui] ${error.message}`)
      this.#report({ kind: "send", error, detail })
      return []
    }
    try {
      const body =
        metadata === undefined ? { messages: [message] } : { messages: [message], metadata }
      const res = await this.#fetch(`${this.#sessionsUrl}/${encodeURIComponent(id)}/messages`, {
        method: "POST",
        headers: this.#headers(),
        body: JSON.stringify(body),
      })
      if (res.status === 404) {
        if (this.#sessionId === id && !this.#closed) this.#sessionLost()
        throw new Error(`session ${id} not found`)
      }
      if (!res.ok) throw new Error(`${res.status} ${res.statusText}`)
      const reply: unknown = await res.json()
      if (!Array.isArray(reply)) throw new TypeError("reply was not an array of messages")
      return reply
    } catch (error) {
      console.error(`[a2ui] ${detail} failed:`, error)
      this.#report({ kind: "send", error, detail })
      return []
    }
  }

  /**
   * Stops the stream, the retries and the `stream()` generator and deletes the server session.
   * Idempotent.
   */
  close(): void {
    if (this.#closed) return
    this.#closed = true
    const id = this.#sessionId
    this.#sessionId = undefined
    this.#unlisten()
    if (id !== undefined) this.#deleteSession(id)
    this.#generation++
    if (this.#timer !== undefined) clearTimeout(this.#timer)
    this.#timer = undefined
    this.#source?.close()
    this.#source = undefined
    this.#channel.end()
    this.#status.set("offline")
  }

  // -- internals ---------------------------------------------------------------

  #start(): Promise<readonly unknown[]> {
    if (this.#started === undefined && !this.#closed) this.#listen()
    this.#started ??= this.#closed ? Promise.resolve([]) : this.#connect().then(() => [])
    return this.#started
  }

  #listen(): void {
    if (this.#listening || this.#lifecycle === null) return
    this.#listening = true
    this.#lifecycle.addEventListener("pagehide", this.#onPageHide)
    this.#lifecycle.addEventListener("pageshow", this.#onPageShow)
  }

  #unlisten(): void {
    if (!this.#listening || this.#lifecycle === null) return
    this.#listening = false
    this.#lifecycle.removeEventListener("pagehide", this.#onPageHide)
    this.#lifecycle.removeEventListener("pageshow", this.#onPageShow)
  }

  /** Fire-and-forget `DELETE` of a server session; failures are logged, never reported. */
  #deleteSession(id: string): void {
    const warn = (error: unknown) => console.warn("[a2ui] closing session", id, "failed:", error)
    try {
      this.#fetch(`${this.#sessionsUrl}/${encodeURIComponent(id)}`, {
        method: "DELETE",
        keepalive: true,
      }).then(undefined, warn)
    } catch (error) {
      warn(error)
    }
  }

  /** `pagehide`: delete the session and stop; the store keeps the last UI for bfcache. */
  #suspend(): void {
    if (this.#closed || this.#suspended) return
    this.#suspended = true
    this.#generation++
    if (this.#timer !== undefined) clearTimeout(this.#timer)
    this.#timer = undefined
    this.#source?.close()
    this.#source = undefined
    this.#channel.clear()
    const old = this.#sessionId
    this.#sessionId = undefined
    this.#lastEventId = undefined
    this.#lastSeq = Number.NEGATIVE_INFINITY
    if (old !== undefined) this.#deleteSession(old)
    this.#status.set("offline")
  }

  /** Persisted `pageshow`: clear the store and create a new session. */
  #resume(): void {
    if (this.#closed || !this.#suspended) return
    this.#suspended = false
    this.#attempt = 0
    this.#callOnReset()
    this.#status.set(this.#everOnline ? "reconnecting" : "connecting")
    void this.#connect()
  }

  #callOnReset(): void {
    try {
      this.#options.onReset?.()
    } catch (error) {
      console.error("[a2ui] onReset callback threw:", error)
      this.#report({ kind: "stream", error, detail: "onReset" })
    }
  }

  #headers(): Record<string, string> {
    const headers: Record<string, string> = { "content-type": "application/json" }
    const locale = this.#options.getLocale?.()
    if (typeof locale === "string" && locale !== "") headers["accept-language"] = locale
    return headers
  }

  #report(error: SseTransportError): void {
    try {
      this.#options.onError?.(error)
    } catch (callbackError) {
      console.error("[a2ui] onError callback threw:", callbackError)
    }
  }

  /** One handshake attempt; on failure schedules the next one. Never rejects. */
  async #connect(): Promise<void> {
    this.#timer = undefined
    if (this.#closed || this.#suspended) return
    const generation = this.#generation
    let id: string
    try {
      id = await this.#createSession()
    } catch (error) {
      if (generation !== this.#generation || this.#closed || this.#suspended) return
      console.error("[a2ui] session handshake failed:", error)
      this.#report({ kind: "handshake", error })
      this.#status.set(this.#everOnline ? "reconnecting" : "offline")
      this.#schedule()
      return
    }
    if (generation !== this.#generation || this.#closed || this.#suspended) {
      // Abandoned while the handshake was in flight (close, pagehide, StrictMode): free it.
      this.#deleteSession(id)
      return
    }
    this.#sessionId = id
    this.#lastEventId = undefined
    this.#lastSeq = Number.NEGATIVE_INFINITY
    this.#open(id, generation)
  }

  async #createSession(): Promise<string> {
    const metadata = { [CAPABILITIES_METADATA_KEY]: this.#options.getCapabilities() }
    const path = this.#options.getPath?.()
    const body = path === undefined ? { metadata } : { path, metadata }
    const res = await this.#fetch(this.#sessionsUrl, {
      method: "POST",
      headers: this.#headers(),
      body: JSON.stringify(body),
    })
    if (!res.ok) throw new Error(`session creation refused: ${res.status} ${res.statusText}`)
    const json: unknown = await res.json()
    const sessionId =
      typeof json === "object" && json !== null && "sessionId" in json ? json.sessionId : undefined
    if (typeof sessionId !== "string" || sessionId === "") {
      throw new TypeError("session creation reply has no sessionId")
    }
    return sessionId
  }

  #schedule(): void {
    const delay = backoffDelay(
      this.#attempt++,
      this.#options.backoffInitialMs,
      this.#options.backoffMaxMs
    )
    this.#timer = setTimeout(() => void this.#connect(), delay)
  }

  #open(id: string, generation: number): void {
    const url = `${this.#sessionsUrl}/${encodeURIComponent(id)}/stream`
    let source: EventSourceLike
    try {
      source = this.#eventSource(url)
    } catch (error) {
      console.error("[a2ui] cannot open the stream:", error)
      this.#report({ kind: "stream", error })
      this.#sessionLost()
      return
    }
    this.#source = source
    const live = () => generation === this.#generation && !this.#closed

    source.onopen = () => {
      if (!live()) return
      this.#attempt = 0
      this.#setOnline()
    }
    source.addEventListener("a2ui", (ev) => {
      if (live()) this.#onBatch(ev)
    })
    source.addEventListener("reset", () => {
      if (live()) this.#sessionLost()
    })
    source.onerror = () => {
      if (!live()) return
      if (source.readyState === CLOSED) {
        // The browser gave up (404, wrong content type): the session is gone.
        this.#sessionLost()
      } else {
        // Native auto-reconnect: EventSource cannot set headers, so the browser itself resends
        // `Last-Event-ID` with the id of the last event it saw (§3.10.3). The transport only
        // tracks that id and drops replayed batches by sequence number.
        this.#status.set("reconnecting")
      }
    }
  }

  #setOnline(): void {
    this.#everOnline = true
    this.#status.set("online")
  }

  #onBatch(ev: MessageEvent): void {
    let batch: unknown
    try {
      batch = typeof ev.data === "string" ? JSON.parse(ev.data) : ev.data
    } catch (error) {
      console.warn("[a2ui] dropped an unparsable stream event:", ev.data, error)
      return
    }
    if (!Array.isArray(batch)) {
      console.warn("[a2ui] dropped a stream event that was not an array:", ev.data)
      return
    }
    const eventId = ev.lastEventId
    if (eventId !== "") {
      const seq = Number(eventId)
      if (Number.isFinite(seq)) {
        if (seq <= this.#lastSeq) return // replayed after a reconnect
        this.#lastSeq = seq
      }
      this.#lastEventId = eventId
    }
    // Some polyfills deliver events before `onopen`.
    if (this.#status.getState() !== "online") this.#setOnline()
    this.#channel.push(batch)
  }

  /**
   * 404, CLOSED stream or `reset`: drop the session (and delete it on the server), clear, and
   * create a new one after backoff.
   */
  #sessionLost(): void {
    const old = this.#sessionId
    this.#generation++
    this.#source?.close()
    this.#source = undefined
    this.#channel.clear()
    this.#sessionId = undefined
    this.#lastEventId = undefined
    this.#lastSeq = Number.NEGATIVE_INFINITY
    if (old !== undefined) this.#deleteSession(old)
    this.#callOnReset()
    if (this.#closed) return
    this.#status.set("reconnecting")
    this.#schedule()
  }
}

/** Creates an `SseTransport`. */
export function createSseTransport(options: SseTransportOptions): SseTransport {
  return new SseTransport(options)
}
