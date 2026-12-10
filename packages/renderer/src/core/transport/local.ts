/**
 * LocalSession: an in-memory `SessionLike` (architecture.md §3.1, row "vendor mock session";
 * concept taken from the Omnibus mock session `ScenarioSession` with `initial` / `onAction` /
 * `stream`, without network latency or scenario machinery).
 *
 * It serves a fixed batch of initial server messages, answers every client message through an
 * optional handler, lets the host push server batches from outside (`push`) and records every
 * client message it received (`sent`, `actions`, `errors`). Used by the component gallery and by
 * DOM tests. DOM-free and React-free.
 */
import type {
  ClientMessageMetadata,
  OutgoingAction,
  OutgoingError,
  OutgoingMessage,
  SessionLike,
} from "../client"

/** Reply of the handler: one batch or a promised batch. */
export type LocalReply = readonly unknown[] | Promise<readonly unknown[]>

/** Server side of a local session: receives every client message, returns the reply batch. */
export type LocalHandler = (
  message: OutgoingMessage,
  metadata: ClientMessageMetadata | undefined
) => LocalReply

/** One recorded client message with its metadata (undefined when none was sent). */
export interface SentMessage {
  readonly message: OutgoingMessage
  readonly metadata: ClientMessageMetadata | undefined
}

export interface LocalSessionOptions {
  /** Initial server messages (one batch); default []. Copied at construction. */
  readonly initial?: readonly unknown[]
  /** Optional handler; without it `send` replies with an empty batch. */
  readonly handler?: LocalHandler
}

/** In-memory session: initial batch, handler replies, external push and a record of sends. */
export class LocalSession implements SessionLike {
  readonly #initial: readonly unknown[]
  readonly #handler: LocalHandler | undefined
  readonly #sent: SentMessage[] = []
  readonly #buffer: (readonly unknown[])[] = []
  #waiters: (() => void)[] = []
  #closed = false

  constructor(options: LocalSessionOptions = {}) {
    this.#initial = [...(options.initial ?? [])]
    this.#handler = options.handler
  }

  /** Returns a fresh copy of the initial batch on every call. */
  initial(): readonly unknown[] {
    return [...this.#initial]
  }

  /**
   * Records the message first (so the record is complete even when the handler throws), then
   * returns the handler's reply, or an empty batch without a handler.
   */
  send(message: OutgoingMessage, metadata?: ClientMessageMetadata): LocalReply {
    this.#sent.push({ message, metadata })
    if (this.#handler === undefined) return []
    return this.#handler(message, metadata)
  }

  /**
   * Server-push channel. Batches pushed before iteration starts are buffered and delivered in
   * order. Single-consumer: the buffer is shared, so each batch is delivered once even when
   * `stream()` is iterated more than once (the client calls it once per `init()`). Ends after
   * `close()` once the buffer has drained.
   */
  async *stream(): AsyncIterable<readonly unknown[]> {
    while (true) {
      const next = this.#buffer.shift()
      if (next !== undefined) {
        yield next
      } else if (this.#closed) {
        return
      } else {
        await new Promise<void>((resolve) => this.#waiters.push(resolve))
      }
    }
  }

  /** Pushes one server batch (copied) to the stream. Throws after `close()`. */
  push(messages: readonly unknown[]): void {
    if (this.#closed) throw new Error("LocalSession is closed")
    this.#buffer.push([...messages])
    this.#wake()
  }

  /** Ends the push stream after the buffer drains. Idempotent. */
  close(): void {
    this.#closed = true
    this.#wake()
  }

  get closed(): boolean {
    return this.#closed
  }

  /** Snapshot of every recorded client message, in order. */
  get sent(): readonly SentMessage[] {
    return [...this.#sent]
  }

  /** Only the recorded `action` messages, in order. */
  get actions(): readonly OutgoingAction[] {
    const out: OutgoingAction[] = []
    for (const { message } of this.#sent)
      if ("action" in message) out.push(message as OutgoingAction)
    return out
  }

  /** Only the recorded `error` messages, in order. */
  get errors(): readonly OutgoingError[] {
    const out: OutgoingError[] = []
    for (const { message } of this.#sent) if ("error" in message) out.push(message as OutgoingError)
    return out
  }

  /** Forgets all recorded client messages. */
  clearSent(): void {
    this.#sent.length = 0
  }

  #wake(): void {
    const waiters = this.#waiters
    this.#waiters = []
    for (const resolve of waiters) resolve()
  }
}

/** Convenience factory for `new LocalSession(options)`. */
export function createLocalSession(options?: LocalSessionOptions): LocalSession {
  return new LocalSession(options)
}
