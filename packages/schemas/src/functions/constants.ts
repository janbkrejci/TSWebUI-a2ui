/** Constants of the client functions; no TypeBox here, so the client bundle stays free of it. */
import type { AllowedCallers, FunctionDependency } from "@tswebui/protocol/types"

/** Names of the client functions (theme and locale stay on the client, D7). */
export const CLIENT_FUNCTION_NAMES = [
  "getLocale",
  "getTheme",
  "setLocale",
  "setTheme",
  "getTimeZone",
  "setTimeZone",
  "navigate",
  "download",
  "focus",
] as const

export type ClientFunctionName = (typeof CLIENT_FUNCTION_NAMES)[number]

/** Languages accepted by `setLocale` (the locale store's languages). */
export const LOCALE_ARG_VALUES = ["cs", "en"] as const

export type LocaleArgValue = (typeof LOCALE_ARG_VALUES)[number]

/** Preferences accepted by `setTheme` (the theme store's preferences). */
export const THEME_PREFERENCE_ARG_VALUES = ["light", "dark", "system"] as const

export type ThemePreferenceArgValue = (typeof THEME_PREFERENCE_ARG_VALUES)[number]

/** Return types of the client functions. */
export const CLIENT_FUNCTION_RETURN_TYPES: Readonly<Record<ClientFunctionName, "string" | "void">> =
  {
    getLocale: "string",
    getTheme: "string",
    setLocale: "void",
    setTheme: "void",
    getTimeZone: "string",
    setTimeZone: "void",
    navigate: "void",
    download: "void",
    focus: "void",
  }

/**
 * Who may call each client function. The agent may read the display state, set what it already owns
 * (the time zone, the path) and finish its own work in the browser (a download, the focus). The
 * locale and the theme are the person's own choice (D7).
 */
export const CLIENT_FUNCTION_ALLOWED_CALLERS: Readonly<Record<ClientFunctionName, AllowedCallers>> =
  {
    getLocale: "rendererOrAgent",
    getTheme: "rendererOrAgent",
    setLocale: "rendererOnly",
    setTheme: "rendererOnly",
    getTimeZone: "rendererOrAgent",
    setTimeZone: "rendererOrAgent",
    navigate: "rendererOrAgent",
    download: "rendererOrAgent",
    focus: "rendererOrAgent",
  }

/** Argument names of each client function: the properties of its `args` in `schemas.ts`. */
export const CLIENT_FUNCTION_ARG_NAMES: Readonly<Record<ClientFunctionName, readonly string[]>> = {
  getLocale: [],
  getTheme: [],
  setLocale: ["locale"],
  setTheme: ["preference"],
  getTimeZone: [],
  setTimeZone: ["timeZone"],
  navigate: ["path"],
  download: ["filename", "content", "url", "mimeType"],
  focus: ["componentId"],
}

/** Client state each function reads (the renderer re-evaluates when it changes). */
export const CLIENT_FUNCTION_DEPS: Readonly<
  Partial<Record<ClientFunctionName, readonly FunctionDependency[]>>
> = { getLocale: ["locale"], getTheme: ["theme"], getTimeZone: ["timeZone"] }
