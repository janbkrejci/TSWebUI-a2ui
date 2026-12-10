/**
 * Wire session (architecture §3.10 point 9, MD3): the seq-numbered replay buffer, bounded in
 * batches and in bytes of the batches' SSE frames (RD14, N6), the
 * `Last-Event-ID` replay with its reset decision, one live sink, and the SSE frame text. It has
 * no framework and no Scenario, so `createAgentApp` (Hono) and Omnibus (Bun) share it.
 */

/** Replay buffer size in batches (Omnibus queue bound); the second guard beside the bytes. */
export const MAX_BUFFERED_BATCHES = 256
/** Replay buffer size in bytes of the held batches' SSE frames, UTF-8 (1 MiB, RD14). */
export const MAX_BUFFERED_BYTES = 1024 * 1024
/** Reconnect delay the client is told in the `retry` field. */
export const SSE_RETRY_MS = 2000

/** Receiver of one wire session's pushes: the live stream. */
export type WireSink<B> = {
  send(seq: number, batch: B): void
  reset(): void
  close(): void
}

export type WireAttachment = { detach(): boolean }

export type BufferedBatch<B> = { readonly seq: number; readonly batch: B }

/**
 * Seq after which to replay: blank/null/undefined -> 0, a run of decimal digits (after trim) ->
 * that number, anything else -> null (the caller answers with a reset).
 */
export function parseLastEventId(raw: string | null | undefined): number | null {
  const text = raw?.trim() ?? ""
  if (text === "") return 0
  if (!/^\d+$/.test(text)) return null
  return Number(text)
}

export type WireSessionOptions = {
  /** Replay buffer bound in batches; default `MAX_BUFFERED_BATCHES`. */
  readonly maxBuffered?: number
  /** Replay buffer bound in bytes of the batches' SSE frames (UTF-8); default `MAX_BUFFERED_BYTES`. */
  readonly maxBufferedBytes?: number
}

type HeldBatch<B> = { readonly seq: number; readonly batch: B; readonly bytes: number }

export class WireSession<B> {
  readonly #max: number
  readonly #maxBytes: number
  readonly #buffer: HeldBatch<B>[] = []
  #bytes = 0
  #seq = 0
  #sink: WireSink<B> | null = null
  #closed = false

  constructor(options: WireSessionOptions = {}) {
    this.#max = options.maxBuffered ?? MAX_BUFFERED_BATCHES
    this.#maxBytes = options.maxBufferedBytes ?? MAX_BUFFERED_BYTES
  }

  /** Seq of the newest pushed batch (0 before the first push). */
  get seq(): number {
    return this.#seq
  }

  /** Number of batches held for replay. */
  get bufferedCount(): number {
    return this.#buffer.length
  }

  /** Bytes of the SSE frames of the batches held for replay. */
  get bufferedBytes(): number {
    return this.#bytes
  }

  get closed(): boolean {
    return this.#closed
  }

  /** True while a live sink is attached. */
  get attached(): boolean {
    return this.#sink !== null
  }

  /**
   * Numbers, buffers (dropping the oldest above the batch or the byte bound) and sends a batch to
   * the live sink. A batch whose frame alone exceeds the byte bound goes live only and empties the
   * buffer, so a reconnect from before it gets "reset". Returns the new seq; returns 0 and does
   * nothing when closed. Empty batches are not filtered.
   */
  push(batch: B): number {
    if (this.#closed) return 0
    this.#seq += 1
    const bytes = sseBatchFrameBytes(this.#seq, batch)
    if (bytes > this.#maxBytes) {
      // Nothing older may be replayed past a batch the buffer cannot hold.
      this.#buffer.length = 0
      this.#bytes = 0
    } else {
      this.#buffer.push({ seq: this.#seq, batch, bytes })
      this.#bytes += bytes
      while (this.#buffer.length > this.#max || this.#bytes > this.#maxBytes) {
        const dropped = this.#buffer.shift()
        if (!dropped) break
        this.#bytes -= dropped.bytes
      }
    }
    this.#sink?.send(this.#seq, batch)
    return this.#seq
  }

  /**
   * The buffered batches newer than `lastEventId`, oldest first, or "reset" when the id is not a
   * number, is newer than `seq`, falls before the oldest buffered batch, or the session is closed.
   */
  replay(lastEventId: string | null | undefined): readonly BufferedBatch<B>[] | "reset" {
    if (this.#closed) return "reset"
    const last = parseLastEventId(lastEventId)
    if (last === null) return "reset"
    const first = this.#buffer[0]?.seq ?? this.#seq + 1
    if (last > this.#seq || last < first - 1) return "reset"
    return this.#buffer
      .filter((entry) => entry.seq > last)
      .map(({ seq, batch }) => ({ seq, batch }))
  }

  /**
   * Installs `sink` as the one live sink after `lastEventId` and replays the newer batches
   * synchronously; the previous sink is closed. On "reset" nothing changes. `detach()` returns
   * false and changes nothing when another sink has replaced this one since.
   */
  attach(sink: WireSink<B>, lastEventId: string | null | undefined): WireAttachment | "reset" {
    const entries = this.replay(lastEventId)
    if (entries === "reset") return "reset"
    const previous = this.#sink
    this.#sink = sink
    previous?.close()
    for (const entry of entries) sink.send(entry.seq, entry.batch)
    return {
      detach: () => {
        if (this.#sink !== sink) return false
        this.#sink = null
        return true
      },
    }
  }

  /** Idempotent: marks the session closed and closes the live sink. The buffer is kept. */
  close(): void {
    if (this.#closed) return
    this.#closed = true
    const sink = this.#sink
    this.#sink = null
    sink?.close()
  }
}

// SSE frames: pure, each returns the whole frame text including the terminating blank line.

/** `retry: <ms>` (default `SSE_RETRY_MS`). */
export function sseRetryFrame(ms: number = SSE_RETRY_MS): string {
  return `retry: ${ms}\n\n`
}

/** One batch as `event: a2ui` with `id: <seq>`; compact JSON keeps it on one `data:` line. */
export function sseBatchFrame(seq: number, batch: unknown): string {
  return `event: a2ui\ndata: ${JSON.stringify(batch)}\nid: ${seq}\n\n`
}

const utf8 = new TextEncoder()

/** Size of `sseBatchFrame(seq, batch)` in bytes (UTF-8): what the replay byte bound counts. */
export function sseBatchFrameBytes(seq: number, batch: unknown): number {
  return utf8.encode(sseBatchFrame(seq, batch)).byteLength
}

/** Tells the client the gap cannot be replayed. */
export function sseResetFrame(): string {
  return "event: reset\ndata: {}\n\n"
}

/** Comment heartbeat that keeps proxies from closing an idle stream. */
export function sseHeartbeatFrame(): string {
  return ": heartbeat\n\n"
}
