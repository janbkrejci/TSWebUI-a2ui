/**
 * Implementations of the client catalog functions (architecture.md §3.5, AD7) on top of the
 * app-wide theme, locale and time-zone stores (plus `download` and `focus` on the DOM), plus their registration in the renderer's function registry.
 * Schemas live in `schemas.ts` (DOM-free) so the server can build the catalog without this module.
 */
import { BASIC_FUNCTIONS } from "@tswebui/renderer/core/functions/basic/index"
import {
  type A2uiFunction,
  type FunctionArgs,
  FunctionError,
  FunctionRegistry,
} from "@tswebui/renderer/core/functions/registry"
import {
  CLIENT_FUNCTION_ALLOWED_CALLERS,
  CLIENT_FUNCTION_ARG_NAMES,
  CLIENT_FUNCTION_DEPS,
  CLIENT_FUNCTION_RETURN_TYPES,
  type ClientFunctionName,
  LOCALE_ARG_VALUES,
  type LocaleArgValue,
  THEME_PREFERENCE_ARG_VALUES,
  type ThemePreferenceArgValue,
} from "@tswebui/schemas/functions/constants"
import { isTimeZone } from "@tswebui/schemas/runtime/zoned"
import { fieldDomIds } from "../field/sanitizeId"
import { getLocale, setLocale } from "../runtime/locale"
import { navigate } from "../runtime/location"
import { getTheme, setThemePreference } from "../runtime/theme"
import { getTimeZone, setTimeZone } from "../runtime/timeZone"
import { type DownloadRequest, downloadFile, isAllowedDownloadUrl } from "./download"

/** The stores the client functions read and write. */
export interface ClientFunctionStores {
  /** Current BCP 47 locale tag (`cs-CZ` or `en-GB`). */
  getLocale(): string
  setLanguage(lang: LocaleArgValue): void
  /** Effective theme. */
  getTheme(): "light" | "dark"
  setThemePreference(preference: ThemePreferenceArgValue): void
  /** Effective client time zone (IANA). */
  getTimeZone(): string
  /** Sets the client time zone; called with a valid IANA zone only. */
  setTimeZone(zone: string): void
  /** Pushes a client path (D43). */
  navigate(path: string): void
  /** Saves a file in the browser (a validated `download` call). */
  download(request: DownloadRequest): void
  /** Focuses the first element found by these DOM ids; returns whether one was focused. */
  focusControl(domIds: readonly string[]): boolean
}

/** The browser's focus: the first element found by id gets the focus, an input its text selected. */
export function focusControlById(domIds: readonly string[]): boolean {
  if (typeof document === "undefined") return false
  for (const id of domIds) {
    const el = document.getElementById(id)
    if (!(el instanceof HTMLElement)) continue
    el.focus()
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) el.select()
    return true
  }
  return false
}

/** The app-wide theme and locale stores. */
export const APP_CLIENT_FUNCTION_STORES: ClientFunctionStores = {
  getLocale,
  setLanguage: setLocale,
  getTheme,
  setThemePreference,
  getTimeZone,
  setTimeZone,
  navigate,
  download: (request) => downloadFile(request),
  focusControl: focusControlById,
}

/**
 * Root scope as function contexts see it. Widgets get `""` at the root, but `fieldDomIds`
 * sanitizes both to the same DOM id.
 */
const ROOT_SCOPE = "/"

const oneOf = <T extends string>(values: readonly T[], value: unknown): value is T =>
  typeof value === "string" && (values as readonly string[]).includes(value)

/** Reads a required enum argument; throws FunctionError (store unchanged) when it is invalid. */
function enumArg<T extends string>(
  functionName: ClientFunctionName,
  args: FunctionArgs,
  key: string,
  values: readonly T[]
): T {
  const value = args[key]
  if (oneOf(values, value)) return value
  throw new FunctionError({
    invalidCall: true,
    functionName,
    message: `${functionName}: argument "${key}" must be one of ${values.join(", ")}, got ${JSON.stringify(value ?? null)}`,
  })
}

function optionalString(functionName: ClientFunctionName, args: FunctionArgs, key: string) {
  const value = args[key]
  if (value === undefined || typeof value === "string") return value
  throw new FunctionError({
    invalidCall: true,
    functionName,
    message: `${functionName}: argument "${key}" must be a string`,
  })
}

function requiredString(functionName: ClientFunctionName, args: FunctionArgs, key: string) {
  const value = args[key]
  if (typeof value === "string" && value !== "") return value
  throw new FunctionError({
    invalidCall: true,
    functionName,
    message: `${functionName}: argument "${key}" must be a non-empty string`,
  })
}

/** Validates the arguments of `download` into a request; throws FunctionError. */
function downloadRequest(args: FunctionArgs, baseUrl: string | undefined): DownloadRequest {
  const filename = requiredString("download", args, "filename")
  const content = optionalString("download", args, "content")
  const url = optionalString("download", args, "url")
  const mimeType = optionalString("download", args, "mimeType")
  if ((content === undefined) === (url === undefined)) {
    throw new FunctionError({
      invalidCall: true,
      functionName: "download",
      message: 'download: give exactly one of "content" or "url"',
    })
  }
  if (url !== undefined) {
    if (!isAllowedDownloadUrl(url, baseUrl)) {
      throw new FunctionError({
        invalidCall: true,
        functionName: "download",
        message: `download: "url" must be an http(s), relative, blob: or data: URL, got ${JSON.stringify(url)}`,
      })
    }
    return { filename, url }
  }
  return {
    filename,
    content: content ?? "",
    ...(mimeType === undefined || mimeType === "" ? {} : { mimeType }),
  }
}

const meta = (name: ClientFunctionName) => {
  const deps = CLIENT_FUNCTION_DEPS[name]
  return {
    name,
    returnType: CLIENT_FUNCTION_RETURN_TYPES[name],
    allowedCallers: CLIENT_FUNCTION_ALLOWED_CALLERS[name],
    argNames: CLIENT_FUNCTION_ARG_NAMES[name],
    ...(deps === undefined ? {} : { deps }),
  }
}

/** The client functions bound to `stores`, in `CLIENT_FUNCTION_NAMES` order. */
export function createClientFunctions(stores: ClientFunctionStores): readonly A2uiFunction[] {
  return [
    { ...meta("getLocale"), execute: () => stores.getLocale() },
    { ...meta("getTheme"), execute: () => stores.getTheme() },
    {
      ...meta("setLocale"),
      execute: (args) => {
        stores.setLanguage(enumArg("setLocale", args, "locale", LOCALE_ARG_VALUES))
        return undefined
      },
    },
    {
      ...meta("setTheme"),
      execute: (args) => {
        stores.setThemePreference(
          enumArg("setTheme", args, "preference", THEME_PREFERENCE_ARG_VALUES)
        )
        return undefined
      },
    },
    { ...meta("getTimeZone"), execute: () => stores.getTimeZone() },
    {
      ...meta("setTimeZone"),
      execute: (args) => {
        const zone = args.timeZone
        if (!isTimeZone(zone)) {
          throw new FunctionError({
            invalidCall: true,
            functionName: "setTimeZone",
            message: `setTimeZone: argument "timeZone" must be an IANA time zone, got ${JSON.stringify(zone ?? null)}`,
          })
        }
        stores.setTimeZone(zone)
        return undefined
      },
    },
    {
      ...meta("navigate"),
      execute: (args) => {
        const path = args.path
        if (typeof path !== "string" || !path.startsWith("/")) {
          throw new FunctionError({
            invalidCall: true,
            functionName: "navigate",
            message: 'navigate: "path" must be a string starting with "/"',
          })
        }
        stores.navigate(path)
        return undefined
      },
    },
    {
      ...meta("download"),
      execute: (args, ctx) => {
        stores.download(downloadRequest(args, ctx.baseUrl))
        return undefined
      },
    },
    {
      ...meta("focus"),
      execute: (args, ctx) => {
        const componentId = requiredString("focus", args, "componentId")
        // The field in the caller's template scope first, then the root-level one.
        const ids = [fieldDomIds(ctx.surface.id, componentId, ctx.scope).control]
        if (ctx.scope !== ROOT_SCOPE) {
          ids.push(fieldDomIds(ctx.surface.id, componentId, ROOT_SCOPE).control)
        }
        // An unknown id is ignored (no error).
        const focused = stores.focusControl(ids)
        // The agent may call right after it sent the field, before React has rendered it.
        if (!focused && ctx.caller === "agent") setTimeout(() => stores.focusControl(ids), 0)
        return undefined
      },
    },
  ]
}

/** The client functions on the app-wide stores. */
export const CLIENT_FUNCTIONS: readonly A2uiFunction[] = createClientFunctions(
  APP_CLIENT_FUNCTION_STORES
)

/** Registers the client functions in `registry` (throws on a duplicate name) and returns it. */
export function registerClientFunctions(
  registry: FunctionRegistry,
  functions: readonly A2uiFunction[] = CLIENT_FUNCTIONS
): FunctionRegistry {
  for (const fn of functions) registry.register(fn)
  return registry
}

/** A fresh registry with the 14 basic functions and the client functions. */
export function createCatalogFunctionRegistry(): FunctionRegistry {
  return new FunctionRegistry([...BASIC_FUNCTIONS, ...CLIENT_FUNCTIONS])
}
