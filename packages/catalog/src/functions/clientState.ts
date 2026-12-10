/**
 * Client state source for the renderer backed by the theme, locale and time-zone stores, so nodes
 * whose functions declare `deps: ["theme"]`, `["locale"]` or `["timeZone"]` re-render when the
 * store changes.
 */
import type { FunctionDependency } from "@tswebui/protocol/types"
import type { ClientStateSource } from "@tswebui/renderer/react"
import { getLocale, subscribeLocale } from "../runtime/locale"
import { getTheme, subscribeTheme } from "../runtime/theme"
import { getTimeZone, subscribeTimeZone } from "../runtime/timeZone"

/** The store reads and subscriptions the client state needs. */
export interface CatalogClientStateSources {
  getLocale(): string
  getTheme(): string
  subscribeLocale(listener: () => void): () => void
  subscribeTheme(listener: () => void): () => void
  /** The time zone; optional so older injected sources keep working (then it never changes). */
  getTimeZone?(): string
  subscribeTimeZone?(listener: () => void): () => void
}

const APP_SOURCES: CatalogClientStateSources = {
  getLocale,
  getTheme,
  subscribeLocale,
  subscribeTheme,
  getTimeZone,
  subscribeTimeZone,
}

const noop = (): void => {}

/** A `ClientStateSource` on the app-wide stores (or on injected sources). */
export function createCatalogClientState(
  sources: CatalogClientStateSources = APP_SOURCES
): ClientStateSource {
  return {
    getLocale: () => sources.getLocale(),
    getSnapshot(dep: FunctionDependency): string | number {
      if (dep === "locale") return sources.getLocale()
      if (dep === "theme") return sources.getTheme()
      if (dep === "timeZone") return sources.getTimeZone?.() ?? ""
      return 0
    },
    subscribe(dep: FunctionDependency, listener: () => void): () => void {
      if (dep === "locale") return sources.subscribeLocale(listener)
      if (dep === "theme") return sources.subscribeTheme(listener)
      if (dep === "timeZone") return sources.subscribeTimeZone?.(listener) ?? noop
      return noop
    },
  }
}
