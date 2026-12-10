/**
 * Traffic log of the A2UI loop (architecture.md §3.1, client row): every server message, every
 * client message and every local event (two-way binding writes, local functionCalls, suppressed
 * duplicate errors). The protocol inspector reads it later. Ported from the Omnibus client log.
 * DOM-free and React-free.
 */

/** Who produced an entry: the server, the client (sent to the server) or the client locally. */
export type LogDirection = "server" | "client" | "local"

export interface LogEntry {
  /** Increasing from 0; never reused, also after `clear()`. */
  readonly seq: number
  readonly dir: LogDirection
  /** Time of the entry in ms since the epoch. */
  readonly at: number
  /** Short label, e.g. "updateDataModel /stats" or "error VALIDATION_FAILED". */
  readonly label: string
  readonly payload: unknown
  /** Component ids, data path or error text the inspector shows next to the label. */
  readonly detail?: string
  /** True for rejected server messages and outgoing error messages (inspector "Errors" filter). */
  readonly error?: boolean
}

/** An entry before the log adds `seq` and `at`. */
export type LogInput = Omit<LogEntry, "seq" | "at">

export interface TrafficLogOptions {
  /** Clock for `at`; default `Date.now`. */
  readonly now?: () => number
}

type Listener = () => void

/** Append-only log with an immutable entry array, so `useSyncExternalStore` sees stable snapshots. */
export class TrafficLog {
  readonly #now: () => number
  readonly #listeners = new Set<Listener>()
  #entries: readonly LogEntry[] = []
  #seq = 0

  constructor(options: TrafficLogOptions = {}) {
    this.#now = options.now ?? Date.now
  }

  /** Appends one entry and notifies the listeners; returns the stored entry. */
  push(input: LogInput): LogEntry {
    const entry: LogEntry = { ...input, seq: this.#seq++, at: this.#now() }
    this.#entries = [...this.#entries, entry]
    this.#notify()
    return entry
  }

  /** The current entries; the same array until the next `push` or `clear`. */
  entries(): readonly LogEntry[] {
    return this.#entries
  }

  /** Observes pushes and clears; returns an idempotent unsubscribe. */
  subscribe(listener: Listener): () => void {
    // A wrapper keeps two subscriptions of the same function independent.
    const wrapper: Listener = () => listener()
    this.#listeners.add(wrapper)
    return () => {
      this.#listeners.delete(wrapper)
    }
  }

  /** Drops every entry and notifies; `seq` keeps increasing. */
  clear(): void {
    this.#entries = []
    this.#notify()
  }

  #notify(): void {
    for (const listener of [...this.#listeners]) listener()
  }
}
