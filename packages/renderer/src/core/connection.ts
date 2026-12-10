/**
 * Connection state of a session (architecture.md §3.10): `connecting` before the first stream
 * opens, `online` while the server-push stream is open, `reconnecting` while the transport
 * recovers a dropped stream or a lost session, `offline` while waiting for a retry after a failed
 * first handshake and after `close()`.
 *
 * `ConnectionStatus` is the writable store the SSE transport owns; `ConnectionSource` is the read
 * side consumed by `useConnectionState()`. Sessions without a network
 * (`LocalSession`) report `ALWAYS_ONLINE`. DOM-free and React-free.
 */

/** State of the connection to the agent. */
export type ConnectionState = "connecting" | "online" | "reconnecting" | "offline"

/** Every connection state, in lifecycle order. */
export const CONNECTION_STATES: readonly ConnectionState[] = [
  "connecting",
  "online",
  "reconnecting",
  "offline",
]

type Listener = () => void

/** Read side of a connection state, consumed by `useConnectionState()`. */
export interface ConnectionSource {
  getState(): ConnectionState
  /** Fires on every state change; returns an idempotent unsubscribe. */
  subscribe(listener: Listener): () => void
}

/** Observable connection state store. */
export class ConnectionStatus implements ConnectionSource {
  #state: ConnectionState
  readonly #listeners = new Set<Listener>()

  constructor(initial: ConnectionState = "connecting") {
    this.#state = initial
  }

  getState(): ConnectionState {
    return this.#state
  }

  /** Changes the state and notifies; a no-op without notification when unchanged. */
  set(next: ConnectionState): boolean {
    if (next === this.#state) return false
    this.#state = next
    for (const listener of [...this.#listeners]) listener()
    return true
  }

  subscribe(listener: Listener): () => void {
    // A wrapper keeps two subscriptions of the same function independent.
    const wrapper: Listener = () => listener()
    this.#listeners.add(wrapper)
    return () => {
      this.#listeners.delete(wrapper)
    }
  }
}

/** A session that exposes its connection state (the SSE transport). */
export interface ConnectionAware {
  readonly connection: ConnectionSource
}

/** True when `session` exposes a `connection` with `getState` and `subscribe`. */
export function hasConnection(session: unknown): session is ConnectionAware {
  if (typeof session !== "object" || session === null || !("connection" in session)) return false
  const connection: unknown = session.connection
  return (
    typeof connection === "object" &&
    connection !== null &&
    "getState" in connection &&
    typeof connection.getState === "function" &&
    "subscribe" in connection &&
    typeof connection.subscribe === "function"
  )
}

/** Always `online` and never notifies; for sessions without a network (`LocalSession`). */
export const ALWAYS_ONLINE: ConnectionSource = Object.freeze({
  getState: (): ConnectionState => "online",
  subscribe: (_listener: Listener) => () => {},
})
