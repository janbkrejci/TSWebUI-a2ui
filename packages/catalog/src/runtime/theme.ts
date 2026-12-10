/**
 * App-wide theme (ported from the Omnibus client).
 *
 * Two separate values:
 *  - the PREFERENCE ('light' | 'dark' | 'system') is what the user picked. It is
 *    stored under `localStorage['tswebui-a2ui:theme']` through `storage.ts`
 *    (D15). Nothing stored, or any unknown value, means 'system'.
 *  - the EFFECTIVE theme ('light' | 'dark') is applied on `<html>` as the `.dark`
 *    class (present only for dark) and as `style.colorScheme`. With 'system' it
 *    follows `prefers-color-scheme: dark`, and a `change` listener on that media
 *    query re-applies it (and notifies subscribers) while the page is open.
 *    With 'light' / 'dark' the media query is ignored.
 *
 * Theme stays on the client (D7). The pre-paint script in `prepaint.ts` does the
 * same resolution before first paint to avoid a flash; this store re-applies it
 * on every change.
 *
 * The store is built by `createThemeStore` from an injected environment so
 * tests can drive it with a fake storage, media query and root element.
 */

import { useSyncExternalStore } from "react"
import { type AppStorage, appStorage, THEME_STORAGE_KEY } from "./storage.ts"

export { THEME_STORAGE_KEY } from "./storage.ts"

export type AppTheme = "light" | "dark"
export type ThemePreference = "light" | "dark" | "system"

export const THEME_CYCLE: readonly ThemePreference[] = ["light", "dark", "system"]
export const SYSTEM_DARK_QUERY = "(prefers-color-scheme: dark)"

/** Absent / unknown → 'system'. */
export function parsePreference(raw: string | null | undefined): ThemePreference {
  return raw === "light" || raw === "dark" || raw === "system" ? raw : "system"
}

/** light → dark → system → light */
export function nextPreference(p: ThemePreference): ThemePreference {
  const i = THEME_CYCLE.indexOf(p)
  return THEME_CYCLE[(i + 1) % THEME_CYCLE.length] ?? "light"
}

export function resolveTheme(p: ThemePreference, systemDark: boolean): AppTheme {
  if (p === "system") return systemDark ? "dark" : "light"
  return p
}

export interface MediaQueryLike {
  readonly matches: boolean
  addEventListener?(type: "change", cb: () => void): void
  removeEventListener?(type: "change", cb: () => void): void
}

/** The part of `<html>` the theme touches (`document.documentElement` satisfies it). */
export interface ThemeRoot {
  readonly classList: { toggle(token: string, force?: boolean): boolean }
  readonly style: { colorScheme: string }
}

export function applyTheme(root: ThemeRoot, theme: AppTheme): void {
  root.classList.toggle("dark", theme === "dark")
  root.style.colorScheme = theme
}

export interface ThemeEnv {
  storage?: Pick<AppStorage, "get" | "set"> | null
  media?: MediaQueryLike | null
  root?: ThemeRoot | null
}

export interface ThemeStore {
  getPreference(): ThemePreference
  /** Effective theme: always 'light' or 'dark'. */
  getTheme(): AppTheme
  setPreference(p: ThemePreference): void
  /** light → dark → system → light */
  cycle(): void
  subscribe(cb: () => void): () => void
  /** Remove the media-query listener. */
  dispose(): void
}

export function createThemeStore(env: ThemeEnv): ThemeStore {
  const { storage = null, media = null, root = null } = env
  const subs = new Set<() => void>()

  let pref: ThemePreference = "system"
  try {
    pref = parsePreference(storage?.get(THEME_STORAGE_KEY))
  } catch {
    /* storage unavailable */
  }

  const systemDark = (): boolean => media?.matches ?? false
  let effective: AppTheme = resolveTheme(pref, systemDark())

  const apply = (): void => {
    if (root) applyTheme(root, effective)
  }
  const notify = (): void => {
    for (const cb of subs) cb()
  }

  const onChange = (): void => {
    if (pref !== "system") return
    const next = resolveTheme(pref, systemDark())
    if (next === effective) return
    effective = next
    apply()
    notify()
  }

  apply()
  media?.addEventListener?.("change", onChange)

  const store: ThemeStore = {
    getPreference: () => pref,
    getTheme: () => effective,
    setPreference(p) {
      if (p === pref) return
      pref = p
      try {
        storage?.set(THEME_STORAGE_KEY, p)
      } catch {
        /* storage unavailable */
      }
      effective = resolveTheme(pref, systemDark())
      apply()
      // Always notify: the icon/tooltip follow the preference even when the
      // effective theme is unchanged (e.g. dark → system with the OS dark).
      notify()
    },
    cycle() {
      store.setPreference(nextPreference(pref))
    },
    subscribe(cb) {
      subs.add(cb)
      return () => {
        subs.delete(cb)
      }
    },
    dispose() {
      media?.removeEventListener?.("change", onChange)
    },
  }
  return store
}

function systemMedia(): MediaQueryLike | null {
  try {
    return typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia(SYSTEM_DARK_QUERY)
      : null
  } catch {
    return null
  }
}

const store = createThemeStore({
  storage: appStorage,
  media: systemMedia(),
  root: typeof document !== "undefined" ? document.documentElement : null,
})

/** Effective theme ('light' | 'dark'). */
export const getTheme = (): AppTheme => store.getTheme()
export const getThemePreference = (): ThemePreference => store.getPreference()
export const setThemePreference = (p: ThemePreference): void => store.setPreference(p)
/** Cycles light → dark → system. */
export const cycleTheme = (): void => store.cycle()
export const subscribeTheme = (cb: () => void): (() => void) => store.subscribe(cb)

export function useTheme(): AppTheme {
  return useSyncExternalStore(subscribeTheme, getTheme, getTheme)
}

export function useThemePreference(): ThemePreference {
  return useSyncExternalStore(subscribeTheme, getThemePreference, getThemePreference)
}
