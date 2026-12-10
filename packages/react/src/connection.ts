/**
 * How `A2UIApp` reaches its agent (decisions.md D39 layer L2, D43). A connection builds the
 * session transport; the frontend does not know which kind it got. `httpConnection` talks to an
 * agent server over SSE + POST. An in-process and a Web Worker connection come later.
 */
import type { RendererCapabilities } from "@tswebui/protocol/types"
import type { SessionLike } from "@tswebui/renderer/core/client"
import type { ConnectionAware } from "@tswebui/renderer/core/connection"
import {
  DEFAULT_ENDPOINT,
  type EventSourceFactory,
  type FetchLike,
  SseTransport,
  type SseTransportError,
} from "@tswebui/renderer/core/transport/sse"

/** A session transport with its connection state. */
export interface A2UITransport extends SessionLike, ConnectionAware {
  close(): void
}

/** What the frontend hands to a connection when it opens a session. */
export interface TransportHooks {
  /** Capabilities of the client, sent with the session creation (D27). */
  readonly getCapabilities: () => RendererCapabilities
  /** Current locale (`Accept-Language`, D28). */
  readonly getLocale: () => string | undefined
  /** Current client path below the base (D43), sent with the session creation. */
  readonly getPath: () => string
  /** The session was lost; the store must be cleared. */
  readonly onReset: () => void
  /** Handshake, send and stream failures. */
  readonly onError: (error: SseTransportError) => void
}

export interface A2UIConnection {
  /** Identity of the connection: the session is recreated only when the key changes. */
  readonly key: string
  /** Base URL of the agent's other services (uploads, RÚIAN); "" is the page origin. */
  readonly agentBaseUrl: string
  /** Opens a new transport; nothing is sent before the client's `init()`. */
  createTransport(hooks: TransportHooks): A2UITransport
}

export interface HttpConnectionOptions {
  /** Default `globalThis.fetch`. */
  readonly fetch?: FetchLike
  /** Default the DOM `EventSource`. */
  readonly eventSource?: EventSourceFactory
  /** First reconnect delay in ms; default the transport's. */
  readonly backoffInitialMs?: number
}

/** Origin of an absolute endpoint URL, else "" (same origin). Pure. */
export function originOf(endpoint: string): string {
  try {
    return new URL(endpoint).origin
  } catch {
    return ""
  }
}

/** An agent server at `endpoint` (default `/a2ui`): SSE stream plus POSTed messages. */
export function httpConnection(
  endpoint: string = DEFAULT_ENDPOINT,
  options: HttpConnectionOptions = {}
): A2UIConnection {
  return {
    key: `http:${endpoint}`,
    agentBaseUrl: originOf(endpoint),
    createTransport: (hooks) =>
      new SseTransport({
        endpoint,
        getCapabilities: hooks.getCapabilities,
        getLocale: hooks.getLocale,
        getPath: hooks.getPath,
        onReset: hooks.onReset,
        onError: hooks.onError,
        ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
        ...(options.eventSource === undefined ? {} : { eventSource: options.eventSource }),
        ...(options.backoffInitialMs === undefined
          ? {}
          : { backoffInitialMs: options.backoffInitialMs }),
      }),
  }
}
