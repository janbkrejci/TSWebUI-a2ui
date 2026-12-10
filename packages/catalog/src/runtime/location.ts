/**
 * App-wide client location (decisions.md D43): the path of the page below the app's `base`.
 *
 * The path includes the query string (amends D43): `/orders?f=3` survives a reload, `navigate`
 * and `follow`, so an agent may keep screen state such as a filter in the URL. Only the hash is
 * dropped. The base is matched against the pathname part alone.
 *
 * The client owns the URL and the agent only reacts to it (N1–N3): the session creation sends
 * `getPath()`, the client function `navigate` pushes a history entry, and back/forward
 * (`popstate`) are reported to the same subscribers. Subscribers receive every change; the React
 * frontend turns each into a `navigate` action for the agent. Paths outside `base` are not the
 * app's: `getPath()` returns "/" for them.
 *
 * The agent may move the URL too: it writes a path to the reserved data path `NAVIGATE_POINTER`
 * (`@tswebui/schemas/runtime/pointers`) of a surface and the frontend calls `follow`, which
 * pushes the entry without notifying, so the change is not reported back to the agent (it already
 * shows that path).
 *
 * The store is built by `createLocationStore` from an injected environment so tests can drive it
 * with a fake location and history.
 */

/** The parts of `window` the store uses. */
export interface LocationEnv {
  readonly location: { readonly pathname: string; readonly search: string; readonly hash: string }
  readonly history: { pushState(data: unknown, unused: string, url: string): void }
  addEventListener(type: "popstate", listener: () => void): void
  removeEventListener(type: "popstate", listener: () => void): void
}

export type PathListener = (path: string) => void

export interface LocationStore {
  /** The app's base path, normalized to start and end with "/". */
  getBase(): string
  /** Sets the base ("/" when empty); does not notify. */
  setBase(base: string): void
  /** The current path below the base, starting with "/", with its query string (no hash). */
  getPath(): string
  /** Pushes `path` (below the base) as a new history entry and notifies; no-op when unchanged. */
  navigate(path: string): void
  /**
   * Pushes `path` (below the base) as a new history entry without notifying: the agent asked for
   * it (`NAVIGATE_POINTER`). No-op when unchanged.
   */
  follow(path: string): void
  /** Called after `navigate` and on back/forward. */
  subscribe(listener: PathListener): () => void
}

export const ROOT_PATH = "/"

/** Whether `value` is a path `LOAD_POINTER` may load: same-origin, absolute, at most 2048 chars. Pure. */
export function isLoadablePath(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= 2048 &&
    value.startsWith("/") &&
    !value.startsWith("//") &&
    !value.includes("\\") &&
    !/[\u0000-\u001f\u007f]/.test(value)
  )
}

/** `base` with exactly one leading and one trailing slash; "/" for an empty base. Pure. */
export function normalizeBase(base: string): string {
  const trimmed = base.trim().replace(/^\/+|\/+$/g, "")
  return trimmed === "" ? ROOT_PATH : `/${trimmed}/`
}

/** `path` with one leading slash, its query string kept and no hash. Pure. */
export function normalizePath(path: string): string {
  const bare = path.replace(/#.*$/, "")
  return `/${bare.replace(/^\/+/, "")}`
}

/**
 * The path of `url` (a pathname, optionally followed by a query string) below `base`, else "/"
 * (the page is not the app's). The base is matched on the pathname part; the query is kept.
 * Pure.
 */
export function pathBelow(url: string, base: string): string {
  const normalized = normalizeBase(base)
  if (normalized === ROOT_PATH) return normalizePath(url)
  const bare = url.replace(/#.*$/, "")
  const queryAt = bare.indexOf("?")
  const pathname = queryAt === -1 ? bare : bare.slice(0, queryAt)
  const query = queryAt === -1 ? "" : bare.slice(queryAt)
  if (`${pathname}/` === normalized) return normalizePath(`/${query}`)
  return pathname.startsWith(normalized)
    ? normalizePath(`${pathname.slice(normalized.length - 1)}${query}`)
    : ROOT_PATH
}

/** The URL (pathname and query string) of `path` below `base`. Pure. */
export function pathnameOf(path: string, base: string): string {
  return `${normalizeBase(base)}${normalizePath(path).slice(1)}`
}

export function createLocationStore(env: LocationEnv | undefined): LocationStore {
  let base = ROOT_PATH
  const listeners = new Set<PathListener>()
  const current = (): string =>
    env === undefined
      ? ROOT_PATH
      : pathBelow(`${env.location.pathname}${env.location.search}`, base)
  const notify = (): void => {
    const path = current()
    for (const listener of [...listeners]) listener(path)
  }
  /** Pushes `path` below the base; whether it pushed (false when unchanged or without env). */
  const push = (path: string): boolean => {
    if (env === undefined) return false
    const target = pathnameOf(path, base)
    if (target === `${env.location.pathname}${env.location.search}`) return false
    env.history.pushState(null, "", target)
    return true
  }
  return {
    getBase: () => base,
    setBase(next) {
      base = normalizeBase(next)
    },
    getPath: current,
    navigate(path) {
      if (push(path)) notify()
    },
    follow(path) {
      push(path)
    },
    subscribe(listener) {
      if (listeners.size === 0) env?.addEventListener("popstate", notify)
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
        if (listeners.size === 0) env?.removeEventListener("popstate", notify)
      }
    },
  }
}

const browserEnv = (): LocationEnv | undefined =>
  typeof window === "undefined" ? undefined : window

/** The page's location store. */
export const appLocation: LocationStore = createLocationStore(browserEnv())

export const getPath = (): string => appLocation.getPath()
export const navigate = (path: string): void => appLocation.navigate(path)
