/**
 * Client context of the React adapter (architecture.md §3.3, §3.10): provides the `A2UIClient`
 * and the connection state of its session to the UI. `usePendingActions()` drives the global
 * progress indicator, `useConnectionState()` the TopBar connection badge.
 *
 * The client keeps its session private, so the provider takes the session (or an explicit
 * `ConnectionSource`) next to the client. A session without a `connection` (`LocalSession`)
 * reports `online` (`ALWAYS_ONLINE`).
 */
import {
  createContext,
  createElement,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useSyncExternalStore,
} from "react"
import type { A2UIClient, SessionLike } from "../core/client"
import {
  ALWAYS_ONLINE,
  type ConnectionSource,
  type ConnectionState,
  hasConnection,
} from "../core/connection"

interface ClientContextValue {
  readonly client: A2UIClient
  readonly connection: ConnectionSource
}

const ClientContext = createContext<ClientContextValue | null>(null)

export interface A2UIClientProviderProps {
  readonly client: A2UIClient
  /** Session the client runs on; when it exposes `connection` (SseTransport) its state is used. */
  readonly session?: SessionLike
  /** Explicit connection source; wins over `session`. */
  readonly connection?: ConnectionSource
  readonly children?: ReactNode
}

/** Provides the client and its connection state to the hooks below it. */
export function A2UIClientProvider(props: A2UIClientProviderProps): ReactNode {
  const { client, session, connection, children } = props
  const value = useMemo<ClientContextValue>(
    () => ({
      client,
      connection: connection ?? (hasConnection(session) ? session.connection : ALWAYS_ONLINE),
    }),
    [client, connection, session]
  )
  return createElement(ClientContext.Provider, { value }, children)
}

function useClientContext(): ClientContextValue {
  const value = useContext(ClientContext)
  if (value === null) throw new Error("A2UIClientProvider is missing")
  return value
}

/** The client; throws outside an `A2UIClientProvider`. */
export function useA2UIClient(): A2UIClient {
  return useClientContext().client
}

/** The client, or null outside an `A2UIClientProvider`. */
export function useOptionalA2UIClient(): A2UIClient | null {
  return useContext(ClientContext)?.client ?? null
}

/** Init, error and action sends in flight or queued; re-renders on every change. */
export function usePendingActions(): number {
  const { client } = useClientContext()
  const subscribe = useCallback(
    (listener: () => void) => client.subscribePending(listener),
    [client]
  )
  const getSnapshot = useCallback(() => client.getPendingCount(), [client])
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

/** Connection state of the client's session; `online` for sessions without a network. */
export function useConnectionState(): ConnectionState {
  const { connection } = useClientContext()
  const subscribe = useCallback(
    (listener: () => void) => connection.subscribe(listener),
    [connection]
  )
  const getSnapshot = useCallback(() => connection.getState(), [connection])
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}
