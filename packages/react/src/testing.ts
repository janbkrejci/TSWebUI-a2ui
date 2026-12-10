/**
 * Fake network for client tests (adapted from the SseTransport tests): a `fetch` that answers the
 * session handshake and the message POSTs, and an `EventSource` factory whose instances the test
 * opens and feeds with `a2ui` batches.
 */
import type { EventSourceLike, FetchLike } from "@tswebui/renderer/core/transport/sse"

type MessageListener = (ev: MessageEvent) => void

export class FakeEventSource implements EventSourceLike {
  readonly url: string
  readyState = 0
  onopen: ((ev: Event) => void) | null = null
  onerror: ((ev: Event) => void) | null = null
  closed = false
  readonly #listeners = new Map<string, MessageListener[]>()

  constructor(url: string) {
    this.url = url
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

  emit(batch: readonly unknown[], id?: string): void {
    const ev = new MessageEvent("a2ui", { data: JSON.stringify(batch), lastEventId: id ?? "" })
    for (const listener of this.#listeners.get("a2ui") ?? []) listener(ev)
  }
}

/** One recorded request. */
export interface FakeRequest {
  readonly url: string
  readonly headers: Readonly<Record<string, string>>
  readonly body: unknown
}

/** What a `/messages` POST returns; a function is called per request. */
export type MessageReply = Response | Error | (() => Promise<Response>)

export interface FakeNetwork {
  readonly fetch: FetchLike
  readonly eventSource: (url: string) => FakeEventSource
  readonly requests: FakeRequest[]
  readonly sources: FakeEventSource[]
  /** Handshake failure to raise instead of answering (until cleared). */
  handshakeError: Error | undefined
  /** Replies of the next `/messages` POSTs, in order; default `200 []`. */
  readonly messageReplies: MessageReply[]
  /** The last opened stream. */
  latest(): FakeEventSource
  close(): void
}

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })

export function createFakeNetwork(): FakeNetwork {
  const requests: FakeRequest[] = []
  const sources: FakeEventSource[] = []
  const messageReplies: MessageReply[] = []
  let count = 0
  const network: FakeNetwork = {
    requests,
    sources,
    messageReplies,
    handshakeError: undefined,
    fetch: async (url, init) => {
      const headers = { ...(init?.headers as Record<string, string> | undefined) }
      const body: unknown = typeof init?.body === "string" ? JSON.parse(init.body) : undefined
      requests.push({ url, headers, body })
      if (url.endsWith("/a2ui/sessions")) {
        if (network.handshakeError !== undefined) throw network.handshakeError
        count++
        return json({ sessionId: `s${count}` }, 201)
      }
      const next = messageReplies.shift()
      if (next === undefined) return json([])
      if (next instanceof Error) throw next
      if (typeof next === "function") return next()
      return next
    },
    eventSource: (url) => {
      const source = new FakeEventSource(url)
      sources.push(source)
      return source
    },
    latest() {
      const last = sources.at(-1)
      if (last === undefined) throw new Error("no EventSource opened")
      return last
    },
    close() {
      for (const source of sources) source.close()
    },
  }
  return network
}

export { json as jsonResponse }
