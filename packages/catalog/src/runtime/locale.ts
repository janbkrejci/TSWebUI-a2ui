/**
 * App-wide locale (ported from the Omnibus client's locale store and `useLocale`,
 * merged with the TSWebUI `locale/context.tsx` provider).
 *
 *  - Two languages: `cs` (default) and `en`. Their formatting tags are fixed to `cs-CZ`
 *    and `en-GB` (D16); the browser region is not kept (D16 wins over Omnibus).
 *  - The initial language is the stored value (`localStorage['tswebui-a2ui:locale']`
 *    through `storage.ts`, D15), else the first `navigator.languages` entry (or
 *    `navigator.language`) whose language is cs or en, else `cs`.
 *  - Only `"cs"` or `"en"` is ever stored. `<html lang>` follows the locale tag.
 *  - Locale stays on the client and is one client-wide store (D7, D10): the TSWebUI
 *    per-component `override` and custom locale objects are not ported.
 *
 * The store is built by `createLocaleStore` from an injected environment so tests can
 * drive it with a fake storage, navigator and root element.
 */

import { useSyncExternalStore } from "react"
import { type AppStorage, appStorage, LOCALE_STORAGE_KEY } from "./storage"

export { LOCALE_STORAGE_KEY } from "./storage"

export type Language = "cs" | "en"
export type LocaleTag = "cs-CZ" | "en-GB"

export const LANGUAGES: readonly Language[] = ["cs", "en"]
export const DEFAULT_LANGUAGE: Language = "cs"
/** D16, F1. */
export const LOCALE_TAGS: Readonly<Record<Language, LocaleTag>> = { cs: "cs-CZ", en: "en-GB" }

export function isLanguage(v: unknown): v is Language {
  return v === "cs" || v === "en"
}

/** The tag's primary language in lower case ('cs-CZ' -> 'cs'); '' for an invalid or missing tag. */
export function localeLanguage(tag: unknown): string {
  if (typeof tag !== "string" || tag === "") return ""
  try {
    return new Intl.Locale(tag).language.toLowerCase()
  } catch {
    return ""
  }
}

/** A tag ('cs', 'en-US', 'EN') or language -> Language, or null when it is not cs or en. */
export function toLanguage(tag: unknown): Language | null {
  const lang = localeLanguage(tag)
  return isLanguage(lang) ? lang : null
}

export function toLocaleTag(lang: Language): LocaleTag {
  return LOCALE_TAGS[lang]
}

export interface NavigatorLike {
  languages?: readonly string[]
  language?: string
}

/** First entry of navigator.languages (else navigator.language) whose language is cs or en; else 'cs'. */
export function resolveLanguage(nav: NavigatorLike | undefined): Language {
  const tags = nav?.languages?.length ? nav.languages : nav?.language ? [nav.language] : []
  for (const tag of tags) {
    const lang = toLanguage(tag)
    if (lang) return lang
  }
  return DEFAULT_LANGUAGE
}

/** The stored value when it is exactly 'cs' or 'en', else resolveLanguage(nav). */
export function initialLanguage(
  stored: string | null | undefined,
  nav: NavigatorLike | undefined
): Language {
  return isLanguage(stored) ? stored : resolveLanguage(nav)
}

/** The cs or en entry of a `{ cs, en }` table. */
export function byLanguage<T>(table: Readonly<Record<Language, T>>, lang: Language): T {
  return table[lang]
}

/** The browser's navigator, read at call time; undefined outside a browser. */
export function currentNavigator(): NavigatorLike | undefined {
  return typeof navigator === "undefined" ? undefined : (navigator as NavigatorLike)
}

/** The part of `<html>` the locale touches (`document.documentElement` satisfies it). */
export interface LocaleRoot {
  lang: string
}

export interface LocaleEnv {
  storage?: Pick<AppStorage, "get" | "set"> | null
  navigator?: NavigatorLike | null
  root?: LocaleRoot | null
}

export interface LocaleStore {
  getLanguage(): Language
  getLocale(): LocaleTag
  /** Ignores anything that is not 'cs' or 'en'. No write and no notify when unchanged. */
  setLanguage(lang: Language): void
  /** cs -> en -> cs */
  toggle(): void
  subscribe(cb: () => void): () => void
}

export function createLocaleStore(env: LocaleEnv): LocaleStore {
  const { storage = null, navigator: nav = null, root = null } = env
  const subs = new Set<() => void>()

  let stored: string | null = null
  try {
    stored = storage?.get(LOCALE_STORAGE_KEY) ?? null
  } catch {
    /* storage unavailable */
  }
  let lang: Language = initialLanguage(stored, nav ?? undefined)

  const apply = (): void => {
    if (root) root.lang = toLocaleTag(lang)
  }
  apply()

  const store: LocaleStore = {
    getLanguage: () => lang,
    getLocale: () => toLocaleTag(lang),
    setLanguage(next) {
      // Runtime guard: the value can come from an agent function call.
      if (!isLanguage(next) || next === lang) return
      lang = next
      try {
        storage?.set(LOCALE_STORAGE_KEY, next)
      } catch {
        /* storage unavailable */
      }
      apply()
      for (const cb of subs) cb()
    },
    toggle() {
      store.setLanguage(lang === "cs" ? "en" : "cs")
    },
    subscribe(cb) {
      subs.add(cb)
      return () => {
        subs.delete(cb)
      }
    },
  }
  return store
}

const store = createLocaleStore({
  storage: appStorage,
  navigator: currentNavigator() ?? null,
  root: typeof document !== "undefined" ? document.documentElement : null,
})

export const getLanguage = (): Language => store.getLanguage()
/** The BCP 47 formatting tag ('cs-CZ' | 'en-GB'). */
export const getLocale = (): LocaleTag => store.getLocale()
export const setLocale = (lang: Language): void => store.setLanguage(lang)
/** cs -> en -> cs */
export const toggleLocale = (): void => store.toggle()
export const subscribeLocale = (cb: () => void): (() => void) => store.subscribe(cb)

export function useLocale(): LocaleTag {
  return useSyncExternalStore(subscribeLocale, getLocale, getLocale)
}

export function useLanguage(): Language {
  return useSyncExternalStore(subscribeLocale, getLanguage, getLanguage)
}
