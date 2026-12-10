/**
 * The JSON data model of one surface with change-aware path subscriptions
 * (architecture.md §1.6, §3.1; ported from the Omnibus `Surface` subscription map).
 *
 * A subscriber is notified when its path intersects the changed path (exact, ancestor or
 * descendant, compared by segments) and the value at its own path actually changed. A write of
 * an equal value notifies nobody. DOM-free and React-free.
 */
import {
  deleteAtPath,
  formatPointer,
  getAtPath,
  isAncestorPath,
  parsePointer,
  setAtPath,
} from "@tswebui/protocol/pointer"
import type { JsonValue } from "@tswebui/protocol/types"
import { sameJson } from "./json"

/** Called after the value at a subscribed path changed. */
export type DataListener = () => void

interface Subscription {
  readonly path: string
  readonly listener: DataListener
}

const ROOT = "/"

function normalize(path: string): string {
  return formatPointer(parsePointer(path))
}

function intersects(a: string, b: string): boolean {
  return a === b || isAncestorPath(a, b) || isAncestorPath(b, a)
}

/** True when presence differs (absent vs. present, `null` included) or the JSON differs. */
function changed(prev: JsonValue | undefined, next: JsonValue | undefined): boolean {
  if (prev === next) return false
  return (prev === undefined) !== (next === undefined) || !sameJson(prev, next)
}

/** One surface's data model: copy-on-write JSON plus path subscriptions. */
export class DataModel {
  #root: JsonValue
  readonly #subs = new Set<Subscription>()

  /** Creates a model holding `initial` (default `{}`); the value is treated as immutable. */
  constructor(initial: JsonValue = {}) {
    this.#root = initial
  }

  /**
   * Value at `path` (absolute or relative from the root; `""` and `"/"` are the root).
   *
   * @throws {PointerError} on a forbidden segment.
   */
  get(path: string = ROOT): JsonValue | undefined {
    return getAtPath(this.#root, path)
  }

  /**
   * Upserts `value` at `path`; the root path replaces the whole model. On a throw nothing
   * changes and nobody is notified.
   *
   * @throws {PointerError} on an invalid path (see `setAtPath`).
   */
  set(path: string, value: JsonValue): void {
    const next = setAtPath(this.#root, path, value)
    this.#commit(next, normalize(path))
  }

  /**
   * Removes the value at `path` (object key removed, array item set to `null`). The root path
   * resets the model to `{}`. A missing path is a no-op.
   *
   * @throws {PointerError} on a forbidden segment.
   */
  delete(path: string): void {
    const normalized = normalize(path)
    const next = normalized === ROOT ? {} : (deleteAtPath(this.#root, path) ?? {})
    if (next === this.#root) return
    this.#commit(next, normalized)
  }

  /**
   * Observes `path`; returns an idempotent unsubscribe. Subscribing the same listener twice
   * registers two independent subscriptions.
   *
   * @throws {PointerError} on a forbidden segment.
   */
  subscribe(path: string, listener: DataListener): () => void {
    getAtPath(this.#root, path)
    const sub: Subscription = { path: normalize(path), listener }
    this.#subs.add(sub)
    return () => {
      this.#subs.delete(sub)
    }
  }

  #commit(next: JsonValue, changedPath: string): void {
    const prev = this.#root
    if (!changed(prev, next)) return
    this.#root = next
    const due: Subscription[] = []
    for (const sub of this.#subs) {
      if (!intersects(sub.path, changedPath)) continue
      if (changed(getAtPath(prev, sub.path), getAtPath(next, sub.path))) due.push(sub)
    }
    const errors: unknown[] = []
    for (const sub of due) {
      // A subscription removed by an earlier listener of this dispatch no longer fires.
      if (!this.#subs.has(sub)) continue
      try {
        sub.listener()
      } catch (error) {
        errors.push(error)
      }
    }
    if (errors.length === 1) throw errors[0]
    if (errors.length > 1) throw new AggregateError(errors, "Data listeners failed")
  }
}
