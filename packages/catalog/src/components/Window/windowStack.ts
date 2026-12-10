/**
 * Z-order of the windows in one window layer (catalog.md C46, B50). No module-global counter:
 * one stack per owner (the layer element, or `document.body` without a layer), keyed by a string
 * built from the component identity. Ranks are compact (0 = bottom); modal windows always sort
 * above non-modal ones. The stack also keeps the open order (Ctrl+F6 cycling, D31), the window
 * root elements (focus targets) and the cascade slots of auto-placed windows (architecture §7.3).
 */

export interface WindowStack {
  /** Moves `key` to the top of its band (modal or non-modal), registering it if needed. */
  raise(key: string, modal?: boolean): void
  /** Unregisters `key`. */
  remove(key: string): void
  /** 0-based position among the registered windows; -1 when absent. */
  rank(key: string): number
  /** Subscribes to changes; returns the unsubscribe function. */
  subscribe(listener: () => void): () => void
  /** Increments on every change (for `useSyncExternalStore`). */
  version(): number
  /** Registered keys in open order; a later `raise` does not move a key. */
  order(): readonly string[]
  /** True when `key` is registered as a modal window. */
  isModal(key: string): boolean
  /** The next (or previous) non-modal key after `key` in open order, wrapping; undefined if none. */
  next(key: string, backward?: boolean): string | undefined
  /** Stores the root element of `key`; the returned function detaches it if it is still current. */
  attach(key: string, el: HTMLElement): () => void
  /** The attached root element of `key`. */
  element(key: string): HTMLElement | undefined
  /** The cascade slot of `key`: the one it holds, otherwise the lowest free one. Idempotent. */
  claimCascade(key: string): number
  /** Frees the cascade slot of `key`. */
  releaseCascade(key: string): void
}

export function createWindowStack(): WindowStack {
  let normal: string[] = []
  let modal: string[] = []
  let opened: string[] = []
  let version = 0
  const elements = new Map<string, HTMLElement>()
  const slots = new Map<string, number>()
  const listeners = new Set<() => void>()

  const notify = (): void => {
    version += 1
    for (const listener of [...listeners]) listener()
  }

  return {
    raise(key, isModal = false) {
      const band = isModal ? modal : normal
      if (!opened.includes(key)) opened.push(key)
      if (band[band.length - 1] === key) return
      normal = normal.filter((k) => k !== key)
      modal = modal.filter((k) => k !== key)
      if (isModal) modal.push(key)
      else normal.push(key)
      notify()
    },
    remove(key) {
      opened = opened.filter((k) => k !== key)
      if (!normal.includes(key) && !modal.includes(key)) return
      normal = normal.filter((k) => k !== key)
      modal = modal.filter((k) => k !== key)
      notify()
    },
    rank(key) {
      const index = normal.indexOf(key)
      if (index >= 0) return index
      const modalIndex = modal.indexOf(key)
      return modalIndex >= 0 ? normal.length + modalIndex : -1
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    version: () => version,
    order: () => opened,
    isModal: (key) => modal.includes(key),
    next(key, backward = false) {
      const start = opened.indexOf(key)
      if (start < 0) return undefined
      const step = backward ? -1 : 1
      for (let i = 1; i < opened.length; i += 1) {
        const candidate =
          opened[(((start + step * i) % opened.length) + opened.length) % opened.length]
        if (candidate !== undefined && !modal.includes(candidate)) return candidate
      }
      return undefined
    },
    attach(key, el) {
      elements.set(key, el)
      return () => {
        if (elements.get(key) === el) elements.delete(key)
      }
    },
    element: (key) => elements.get(key),
    claimCascade(key) {
      const held = slots.get(key)
      if (held !== undefined) return held
      const taken = new Set(slots.values())
      let slot = 0
      while (taken.has(slot)) slot += 1
      slots.set(key, slot)
      return slot
    },
    releaseCascade(key) {
      slots.delete(key)
    },
  }
}

const stacks = new WeakMap<object, WindowStack>()

/** The stack of `owner`, created on first use. */
export function windowStackFor(owner: object): WindowStack {
  let stack = stacks.get(owner)
  if (stack === undefined) {
    stack = createWindowStack()
    stacks.set(owner, stack)
  }
  return stack
}
