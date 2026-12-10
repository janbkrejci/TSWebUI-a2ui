/**
 * App-wide skin (KD4): its CSS variables stand on `<html>`, so dialogs, menus and toasts follow too.
 * They are the set of the effective theme and change with it. The last skin is kept in
 * `localStorage['tswebui-a2ui:skin']` as `{ skin, css }`; the pre-paint script copies `css` before
 * the first paint and this store checks it when it loads.
 *
 * An invalid skin changes nothing and is reported once.
 */
import type { Skin } from "@tswebui/schemas/skin/types"
import { validateSkin } from "@tswebui/schemas/skin/validate"
import { SKIN_VARIABLES, type SkinVariables, skinVariables } from "@tswebui/schemas/skin/variables"
import { useSyncExternalStore } from "react"
import { type AppStorage, appStorage, SKIN_STORAGE_KEY } from "./storage.ts"
import { getTheme, subscribeTheme, type ThemeStore } from "./theme.ts"

/** The part of `<html>` the skin touches. */
export interface SkinRoot {
  readonly style: Pick<CSSStyleDeclaration, "setProperty" | "removeProperty">
}

export interface SkinEnv {
  readonly storage: AppStorage
  readonly root: SkinRoot | null
  readonly theme: Pick<ThemeStore, "getTheme" | "subscribe">
}

export interface SkinStore {
  /** The applied skin; null is the default look. */
  getSkin(): Skin | null
  /** Applies and stores a skin; null returns to the default look. */
  setSkin(value: unknown): void
  subscribe(cb: () => void): () => void
}

function parseStored(raw: string): unknown {
  try {
    return (JSON.parse(raw) as { skin?: unknown } | null)?.skin
  } catch {
    return undefined
  }
}

export function createSkinStore({ storage, root, theme }: SkinEnv): SkinStore {
  const subs = new Set<() => void>()
  const warned = new Set<string>()
  let skin: Skin | null = null
  let css: SkinVariables | null = null

  const apply = (): void => {
    const variables = css?.[theme.getTheme()] ?? {}
    for (const name of SKIN_VARIABLES) {
      const value = variables[name]
      if (value === undefined) root?.style.removeProperty(name)
      else root?.style.setProperty(name, value)
    }
  }

  /** The skin when it is valid, otherwise undefined and one warning. */
  const check = (value: unknown): Skin | undefined => {
    const result = validateSkin(value)
    if (result.ok) return result.skin
    const message = `[a2ui] invalid skin, ignored:\n${result.errors.join("\n")}`
    if (!warned.has(message)) {
      warned.add(message)
      console.warn(message)
    }
    return undefined
  }

  const use = (next: Skin | null): void => {
    skin = next
    css = next === null ? null : skinVariables(next)
    if (next === null) storage.remove(SKIN_STORAGE_KEY)
    else storage.set(SKIN_STORAGE_KEY, JSON.stringify({ skin, css }))
    apply()
  }

  const stored = storage.get(SKIN_STORAGE_KEY)
  if (stored !== null) use(check(parseStored(stored)) ?? null)

  theme.subscribe(() => {
    if (css !== null) apply()
  })

  return {
    getSkin: () => skin,
    setSkin(value) {
      const next = value === null ? null : check(value)
      if (next === undefined || JSON.stringify(next) === JSON.stringify(skin)) return
      use(next)
      for (const cb of subs) cb()
    },
    subscribe(cb) {
      subs.add(cb)
      return () => {
        subs.delete(cb)
      }
    },
  }
}

const store = createSkinStore({
  storage: appStorage,
  root: typeof document !== "undefined" ? document.documentElement : null,
  theme: { getTheme, subscribe: subscribeTheme },
})

export const getSkin = (): Skin | null => store.getSkin()
export const setSkin = (value: unknown): void => store.setSkin(value)
export const subscribeSkin = (cb: () => void): (() => void) => store.subscribe(cb)

export function useSkin(): Skin | null {
  return useSyncExternalStore(subscribeSkin, getSkin, getSkin)
}
