/**
 * The only access point to `localStorage` in the library (D15).
 *
 * Only the whitelisted keys may be read or written. An unknown key throws, so
 * a stray key is caught in tests. Backend failures (missing `localStorage`,
 * sandboxed iframes, disabled cookies, quota errors) are swallowed: `get`
 * returns null and `set` / `remove` return false, so storage never crashes the app.
 */

export const THEME_STORAGE_KEY = "tswebui-a2ui:theme"
export const LOCALE_STORAGE_KEY = "tswebui-a2ui:locale"
export const SIDEBAR_STORAGE_KEY = "tswebui-a2ui:sidebar"
export const SKIN_STORAGE_KEY = "tswebui-a2ui:skin"

export const STORAGE_KEYS = [
  THEME_STORAGE_KEY,
  LOCALE_STORAGE_KEY,
  SIDEBAR_STORAGE_KEY,
  SKIN_STORAGE_KEY,
] as const
export type StorageKey = (typeof STORAGE_KEYS)[number]

/** Minimal Web Storage surface (window.localStorage satisfies it). */
export type StorageBackend = Pick<Storage, "getItem" | "setItem" | "removeItem">

export interface AppStorage {
  /** Stored value, or null when absent or when the backend is missing or throws. */
  get(key: StorageKey): string | null
  /** true when written; false when the backend is missing or throws. */
  set(key: StorageKey, value: string): boolean
  /** true when removed; false when the backend is missing or throws. */
  remove(key: StorageKey): boolean
}

export function isStorageKey(key: string): key is StorageKey {
  return (STORAGE_KEYS as readonly string[]).includes(key)
}

export function assertStorageKey(key: string): asserts key is StorageKey {
  if (!isStorageKey(key)) {
    throw new Error(
      `localStorage key "${key}" is not allowed (D15); allowed: ${STORAGE_KEYS.join(", ")}`
    )
  }
}

type BackendSource = StorageBackend | null | (() => StorageBackend | null)

export function createAppStorage(backend: BackendSource): AppStorage {
  const resolve = (): StorageBackend | null => (typeof backend === "function" ? backend() : backend)

  return {
    get(key) {
      assertStorageKey(key)
      try {
        return resolve()?.getItem(key) ?? null
      } catch {
        return null
      }
    },
    set(key, value) {
      assertStorageKey(key)
      try {
        const b = resolve()
        if (!b) return false
        b.setItem(key, value)
        return true
      } catch {
        return false
      }
    },
    remove(key) {
      assertStorageKey(key)
      try {
        const b = resolve()
        if (!b) return false
        b.removeItem(key)
        return true
      } catch {
        return false
      }
    },
  }
}

/** `globalThis.localStorage`, or null when it is missing or its access throws. */
export function browserLocalStorage(): StorageBackend | null {
  try {
    return globalThis.localStorage ?? null
  } catch {
    return null
  }
}

/** Default storage, resolving `localStorage` lazily on every call. */
export const appStorage: AppStorage = createAppStorage(browserLocalStorage)
