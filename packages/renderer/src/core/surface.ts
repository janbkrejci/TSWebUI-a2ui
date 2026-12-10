/**
 * State of one A2UI surface: its flat component map and its data model (architecture.md §1.3,
 * §3.1; ported from the Omnibus `Surface`, without `title`, `root`, `$client` and `lastOrigin`).
 *
 * Component changes stay buffered until the surface has a `root` component: definitions are
 * stored at once, but component listeners fire only once `root` exists. DOM-free and React-free.
 */

import { ROOT_COMPONENT_ID } from "@tswebui/protocol/integrity"
import type { ComponentDef, ComponentId, JsonObject } from "@tswebui/protocol/types"
import { DataModel } from "./dataModel"

/** Called after the definition of a subscribed component changed. */
export type ComponentListener = () => void

/** A stored component definition with its update counters. */
export interface ComponentEntry {
  /** The definition in the internal shape (whole-object replacement, no prop merge). */
  readonly def: ComponentDef
  /** The definition exactly as received, before `normalizeComponent`. */
  readonly wire?: JsonObject
  /** 1 on create, +1 on every upsert of this id. */
  readonly version: number
  /** Changes when the component is created or its `component` type changes (recreate). */
  readonly instance: number
}

/** Values from `createSurface`. */
export interface SurfaceInit {
  readonly id: string
  readonly catalogId: string
  readonly sendDataModel?: boolean
  /** `createSurface.metadata`. */
  readonly metadata?: JsonObject
}

/** One definition for `Surface.upsertComponents`; `wire` is the received original. */
export interface ComponentInput {
  readonly def: ComponentDef
  readonly wire?: JsonObject
}

/** Result of `Surface.upsertComponents`. */
export interface UpsertResult {
  /** Upserted ids in message order, without duplicates. */
  readonly touched: readonly ComponentId[]
  /** True when this batch created the `root` component. */
  readonly rootAppeared: boolean
}

/** Calls every listener; rethrows one error as is or several as an AggregateError. */
export function dispatchListeners(
  listeners: Iterable<() => void>,
  isActive: (listener: () => void) => boolean,
  label: string
): void {
  const errors: unknown[] = []
  for (const listener of listeners) {
    // A listener removed by an earlier listener of this dispatch no longer fires.
    if (!isActive(listener)) continue
    try {
      listener()
    } catch (error) {
      errors.push(error)
    }
  }
  if (errors.length === 1) throw errors[0]
  if (errors.length > 1) throw new AggregateError(errors, label)
}

/** One surface: components, data model and component subscriptions. */
export class Surface {
  readonly id: string
  readonly catalogId: string
  readonly sendDataModel: boolean
  readonly metadata: Readonly<JsonObject> | undefined
  readonly data: DataModel = new DataModel()

  readonly #entries = new Map<ComponentId, ComponentEntry>()
  readonly #subs = new Map<ComponentId, Set<ComponentListener>>()
  /** Every live subscription wrapper, for the "still subscribed" check during a dispatch. */
  readonly #active = new Set<ComponentListener>()
  #nextInstance = 1
  #defsCache: readonly ComponentDef[] | undefined

  constructor(init: SurfaceInit) {
    this.id = init.id
    this.catalogId = init.catalogId
    this.sendDataModel = init.sendDataModel ?? false
    this.metadata = init.metadata
  }

  /** True once a component with id `root` exists. */
  get hasRoot(): boolean {
    return this.#entries.has(ROOT_COMPONENT_ID)
  }

  /** The current definition; the same object until the component is upserted again. */
  getComponent(id: ComponentId): ComponentDef | undefined {
    return this.#entries.get(id)?.def
  }

  getEntry(id: ComponentId): ComponentEntry | undefined {
    return this.#entries.get(id)
  }

  /** Component ids in first-insertion order. */
  componentIds(): readonly ComponentId[] {
    return [...this.#entries.keys()]
  }

  /** Definitions in first-insertion order; the array identity changes only on an upsert. */
  components(): readonly ComponentDef[] {
    this.#defsCache ??= [...this.#entries.values()].map((entry) => entry.def)
    return this.#defsCache
  }

  /** Observes one component id (it need not exist yet); returns an idempotent unsubscribe. */
  subscribeComponent(id: ComponentId, listener: ComponentListener): () => void {
    let set = this.#subs.get(id)
    if (set === undefined) {
      set = new Set()
      this.#subs.set(id, set)
    }
    const own = set
    // A wrapper keeps two subscriptions of the same function independent.
    const wrapper: ComponentListener = () => listener()
    own.add(wrapper)
    this.#active.add(wrapper)
    return () => {
      this.#active.delete(wrapper)
      own.delete(wrapper)
      if (own.size === 0 && this.#subs.get(id) === own) this.#subs.delete(id)
    }
  }

  /**
   * Store-internal: applies definitions the store has already checked. Upserts by `id` (last
   * wins inside one batch); a changed `component` type recreates the component (new `instance`).
   * Listeners fire only when the surface has `root`; the batch that adds `root` notifies every
   * subscribed id, so buffered changes become visible at once.
   */
  upsertComponents(defs: readonly (ComponentDef | ComponentInput)[]): UpsertResult {
    const hadRoot = this.hasRoot
    const touched: ComponentId[] = []
    for (const input of defs) {
      const { def, wire } = isInput(input) ? input : { def: input, wire: undefined }
      const prev = this.#entries.get(def.id)
      const instance =
        prev === undefined || prev.def.component !== def.component
          ? this.#nextInstance++
          : prev.instance
      const version = (prev?.version ?? 0) + 1
      this.#entries.set(
        def.id,
        wire === undefined ? { def, version, instance } : { def, wire, version, instance }
      )
      if (!touched.includes(def.id)) touched.push(def.id)
    }
    if (touched.length > 0) this.#defsCache = undefined
    const rootAppeared = !hadRoot && this.hasRoot
    if (this.hasRoot) {
      const ids = rootAppeared ? [...this.#subs.keys()] : touched
      const due = ids.flatMap((id) => [...(this.#subs.get(id) ?? [])])
      dispatchListeners(due, (listener) => this.#active.has(listener), "Component listeners failed")
    }
    return { touched, rootAppeared }
  }
}

const isInput = (value: ComponentDef | ComponentInput): value is ComponentInput =>
  typeof (value as { def?: unknown }).def === "object" &&
  (value as { def?: unknown }).def !== null &&
  typeof (value as { component?: unknown }).component !== "string"
