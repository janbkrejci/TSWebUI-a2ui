/**
 * The network-error toast state: a single toast that a new failure replaces (never stacks), so
 * handshake retries with backoff do not spam the user. It closes itself after `NETWORK_TOAST_MS`.
 */

/** Auto-dismiss delay of the network toast. */
export const NETWORK_TOAST_MS = 6000

export interface NetworkToastTimers {
  readonly setTimeout: (callback: () => void, ms: number) => unknown
  readonly clearTimeout: (handle: unknown) => void
}

export interface NetworkToastStoreOptions {
  /** Default `NETWORK_TOAST_MS`. */
  readonly durationMs?: number
  /** Default the global timers. */
  readonly timers?: NetworkToastTimers
}

export interface NetworkToastStore {
  /** Opens the toast, or restarts its timer when it is already open. */
  show(): void
  dismiss(): void
  isOpen(): boolean
  subscribe(listener: () => void): () => void
}

const globalTimers: NetworkToastTimers = {
  setTimeout: (callback, ms) => globalThis.setTimeout(callback, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
}

export function createNetworkToastStore(options: NetworkToastStoreOptions = {}): NetworkToastStore {
  const durationMs = options.durationMs ?? NETWORK_TOAST_MS
  const timers = options.timers ?? globalTimers
  const listeners = new Set<() => void>()
  let open = false
  let handle: unknown

  const stopTimer = (): void => {
    if (handle !== undefined) timers.clearTimeout(handle)
    handle = undefined
  }
  const set = (value: boolean): void => {
    if (open === value) return
    open = value
    for (const listener of [...listeners]) listener()
  }
  const dismiss = (): void => {
    stopTimer()
    set(false)
  }

  return {
    show() {
      stopTimer()
      handle = timers.setTimeout(() => {
        handle = undefined
        set(false)
      }, durationMs)
      set(true)
    },
    dismiss,
    isOpen: () => open,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
