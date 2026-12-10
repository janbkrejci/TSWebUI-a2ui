/**
 * Title of the page heading (decisions.md D43, I5): a component that names the app, the TopBar,
 * publishes its title; the host renders it as the page's `h1` for assistive tech. The latest
 * mounted publisher wins; without one the host falls back to the document title.
 */
import {
  createContext,
  createElement,
  type ReactNode,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
} from "react"

export interface PageTitleStore {
  /** The title of the latest live publisher, else undefined. */
  get(): string | undefined
  /** Publishes `title` for `owner`; undefined withdraws it. */
  set(owner: object, title: string | undefined): void
  subscribe(listener: () => void): () => void
}

export function createPageTitleStore(): PageTitleStore {
  const titles = new Map<object, string>()
  const listeners = new Set<() => void>()
  let current: string | undefined
  return {
    get: () => current,
    set(owner, title) {
      titles.delete(owner)
      if (title !== undefined) titles.set(owner, title)
      const next = [...titles.values()].at(-1)
      if (next === current) return
      current = next
      for (const listener of [...listeners]) listener()
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

const PageTitleContext = createContext<PageTitleStore | null>(null)

export function PageTitleProvider(props: {
  readonly store: PageTitleStore
  readonly children?: ReactNode
}): ReactNode {
  return createElement(PageTitleContext.Provider, { value: props.store }, props.children)
}

/** Publishes `title` while mounted; a no-op outside a `PageTitleProvider`. */
export function usePublishPageTitle(title: string | undefined): void {
  const store = useContext(PageTitleContext)
  const [owner] = useState(() => ({}))
  useEffect(() => {
    if (store === null) return
    store.set(owner, title)
    return () => store.set(owner, undefined)
  }, [store, owner, title])
}

const NO_TITLE = (): undefined => undefined
const NO_SUBSCRIPTION = (): (() => void) => () => {}

/** The published title, else undefined. */
export function usePageTitle(): string | undefined {
  const store = useContext(PageTitleContext)
  return useSyncExternalStore(
    store?.subscribe ?? NO_SUBSCRIPTION,
    store?.get ?? NO_TITLE,
    store?.get ?? NO_TITLE
  )
}
