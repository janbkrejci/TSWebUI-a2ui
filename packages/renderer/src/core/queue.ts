/**
 * SerialQueue: a generic, DOM-free serial work queue (architecture.md §3.7 points 4–6).
 *
 * At most one item runs at a time, in enqueue order, so replies are applied in order. A queued
 * (not yet started) entry with the same `coalesceKey` is replaced by the newer item; it keeps its
 * position and every caller of the replaced item resolves together with the replacement. The
 * item in flight is never replaced. An idle queue starts the item synchronously inside
 * `enqueue`. Promises returned by `enqueue` resolve after the run settles and never reject.
 */

/** Options of one enqueued item. */
export interface EnqueueOptions {
  /** Queued (not yet started) entries with the same key are replaced by the newer item. */
  readonly coalesceKey?: string
}

/** Runs one item; it should not reject, but a rejection (or a synchronous throw) is tolerated. */
export type QueueRunner<T> = (item: T) => Promise<void>

export interface SerialQueueOptions<T> {
  readonly run: QueueRunner<T>
  /** Called with the replaced item when coalescing drops it (for logging). */
  readonly onCoalesce?: (replaced: T, replacement: T) => void
}

interface Entry<T> {
  item: T
  readonly coalesceKey: string | undefined
  readonly resolvers: Array<() => void>
}

export class SerialQueue<T> {
  readonly #run: QueueRunner<T>
  readonly #onCoalesce: ((replaced: T, replacement: T) => void) | undefined
  readonly #queued: Entry<T>[] = []
  readonly #listeners = new Set<() => void>()
  #active: Entry<T> | undefined

  constructor(options: SerialQueueOptions<T>) {
    this.#run = options.run
    this.#onCoalesce = options.onCoalesce
  }

  /** Queues an item; resolves after its run (or its replacement's run) settles. Never rejects. */
  enqueue(item: T, options: EnqueueOptions = {}): Promise<void> {
    return new Promise<void>((resolve) => {
      const key = options.coalesceKey
      if (key !== undefined) {
        const existing = this.#queued.find((entry) => entry.coalesceKey === key)
        if (existing !== undefined) {
          const replaced = existing.item
          existing.item = item
          existing.resolvers.push(resolve)
          this.#onCoalesce?.(replaced, item)
          return
        }
      }
      this.#queued.push({ item, coalesceKey: key, resolvers: [resolve] })
      this.#notify()
      this.#pump()
    })
  }

  /** Queued plus in-flight entries (a coalesced pair counts once). */
  get size(): number {
    return this.#queued.length + (this.#active === undefined ? 0 : 1)
  }

  /** Fires whenever `size` changes. */
  subscribe(listener: () => void): () => void {
    const wrapper = () => listener()
    this.#listeners.add(wrapper)
    return () => {
      this.#listeners.delete(wrapper)
    }
  }

  /** Drops queued (not started) entries and resolves their promises; the in-flight one finishes. */
  clear(): void {
    if (this.#queued.length === 0) return
    const dropped = this.#queued.splice(0)
    for (const entry of dropped) for (const resolve of entry.resolvers) resolve()
    this.#notify()
  }

  #pump(): void {
    if (this.#active !== undefined) return
    const entry = this.#queued.shift()
    if (entry === undefined) return
    this.#active = entry
    let done: Promise<void>
    try {
      done = Promise.resolve(this.#run(entry.item))
    } catch {
      done = Promise.resolve()
    }
    void done.catch(() => undefined).then(() => this.#finish(entry))
  }

  #finish(entry: Entry<T>): void {
    this.#active = undefined
    for (const resolve of entry.resolvers) resolve()
    this.#notify()
    this.#pump()
  }

  #notify(): void {
    for (const listener of [...this.#listeners]) listener()
  }
}
