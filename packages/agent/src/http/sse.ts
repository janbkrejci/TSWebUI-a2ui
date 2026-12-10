/** SSE push channel of a session (architecture §3.10; heartbeat concept from Omnibus index.ts). */
import type { Context } from "hono"
import { streamSSE } from "hono/streaming"
import type { Session, StreamSink } from "../session"
import { sseBatchFrame, sseHeartbeatFrame, sseResetFrame, sseRetryFrame } from "../wire"

export { SSE_RETRY_MS } from "../wire"

function heartbeatFromEnv(value: string | undefined): number {
  const parsed = Number(value ?? 15_000)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 15_000
}

/** Comment heartbeat interval; `A2UI_SSE_HEARTBEAT_MS` overrides the 15 s default. */
export const DEFAULT_HEARTBEAT_MS = heartbeatFromEnv(process.env.A2UI_SSE_HEARTBEAT_MS)

/**
 * Streams one session: `retry`, replay after `lastEventId`, then live `a2ui` events with
 * `id: <seq>` and comment heartbeats. A gap that cannot be replayed sends `event: reset`, calls
 * `onReset` and ends the stream. A client disconnect only detaches; the session stays for replay.
 */
export function streamSession(
  c: Context,
  session: Session,
  lastEventId: string | null,
  heartbeatMs: number,
  onReset: () => void
): Response {
  return streamSSE(
    c,
    async (stream) => {
      let chain: Promise<void> = Promise.resolve()
      const enqueue = (write: () => Promise<void>) => {
        chain = chain.then(write).catch(() => {
          // The connection is gone; the abort handler ends the stream.
        })
      }
      let finish: () => void = () => {}
      const done = new Promise<void>((resolve) => {
        finish = resolve
      })

      const write = (text: string) => enqueue(() => stream.write(text).then(() => undefined))

      write(sseRetryFrame())
      const sink: StreamSink = {
        send: (seq, batch) => write(sseBatchFrame(seq, batch)),
        reset: () => write(sseResetFrame()),
        close: () => finish(),
      }

      const attached = session.attach(sink, lastEventId)
      if (attached === "reset") {
        sink.reset()
        await chain
        onReset()
        return
      }

      const heartbeat = setInterval(() => write(sseHeartbeatFrame()), heartbeatMs)
      stream.onAbort(() => finish())
      try {
        await done
        await chain
      } finally {
        clearInterval(heartbeat)
        attached.detach()
      }
    },
    async (error) => {
      console.error("[server] SSE stream failed", session.id, error)
    }
  )
}
