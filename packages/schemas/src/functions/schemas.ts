/**
 * Arguments and descriptions of the client catalog functions (architecture.md §3.5, AD7, D7, D43): getLocale,
 * getTheme, setLocale, setTheme, getTimeZone, setTimeZone, navigate, download and focus. Pure (TypeBox only, no DOM, no React): the server builds the
 * catalog from this module; the implementations live in `impl.ts`.
 */
import { type Static, type TSchema, type TUnsafe, Type } from "typebox"
import { DataBinding } from "../schema/common"
import {
  type ClientFunctionName,
  LOCALE_ARG_VALUES,
  THEME_PREFERENCE_ARG_VALUES,
} from "./constants"

export * from "./constants"

/** A string enum emitted as `{type: "string", enum}` (readable in the rules text). */
const stringEnum = <T extends string>(values: readonly T[], description: string): TUnsafe<T> =>
  Type.Unsafe<T>({ type: "string", enum: [...values], description })

/** Arguments of a function that takes none. */
export const NoArgs = Type.Object({}, { additionalProperties: false })

/** Arguments of `setLocale`. */
export const SetLocaleArgs = Type.Object(
  { locale: stringEnum(LOCALE_ARG_VALUES, "The new language: `cs` or `en`.") },
  { additionalProperties: false }
)

export type SetLocaleArgsValue = Static<typeof SetLocaleArgs>

/** Arguments of `setTheme`. */
export const SetThemeArgs = Type.Object(
  {
    preference: stringEnum(
      THEME_PREFERENCE_ARG_VALUES,
      "The theme preference; `system` follows the operating system."
    ),
  },
  { additionalProperties: false }
)

export type SetThemeArgsValue = Static<typeof SetThemeArgs>

/** Arguments of `setTimeZone`. */
export const SetTimeZoneArgs = Type.Object(
  {
    timeZone: Type.String({
      minLength: 1,
      description:
        "An IANA time zone such as `Europe/Prague` or `UTC`. Any other value is a function error and the zone stays as it is.",
    }),
  },
  { additionalProperties: false }
)

export type SetTimeZoneArgsValue = Static<typeof SetTimeZoneArgs>

/** Arguments of `navigate`. */
export const NavigateArgs = Type.Object(
  {
    path: Type.Union(
      [
        Type.String({
          pattern: "^/",
          description:
            "The new client path below the app's base, starting with `/`, e.g. `/orders/42`.",
        }),
        DataBinding({
          description:
            'A binding that resolves to such a path when the call runs, e.g. `{"@path": "path"}` in a template item. Any other value is a function error and the client stays where it is.',
        }),
      ],
      { description: "The new client path: a literal, or a binding to one." }
    ),
  },
  { additionalProperties: false }
)

export type NavigateArgsValue = Static<typeof NavigateArgs>

/** Arguments of `download`; exactly one of `content` and `url` is checked when it runs. */
export const DownloadArgs = Type.Object(
  {
    filename: Type.String({
      minLength: 1,
      description: "Name of the saved file, e.g. `orders.csv`.",
    }),
    content: Type.Optional(
      Type.String({
        description: "Text content of the file. Give `content` or `url`, not both.",
      })
    ),
    url: Type.Optional(
      Type.String({
        minLength: 1,
        description:
          "URL to download instead of `content` (http(s), relative, `blob:` or `data:`). Give `content` or `url`, not both.",
      })
    ),
    mimeType: Type.Optional(
      Type.String({
        minLength: 1,
        description:
          "MIME type of `content`; default `text/plain;charset=utf-8`. Ignored with `url`.",
      })
    ),
  },
  { additionalProperties: false }
)

export type DownloadArgsValue = Static<typeof DownloadArgs>

/** Arguments of `focus`. */
export const FocusArgs = Type.Object(
  {
    componentId: Type.String({
      minLength: 1,
      description:
        "Id of the component whose input gets the focus (TextField and other fields) on the same surface; an unknown id does nothing.",
    }),
  },
  { additionalProperties: false }
)

export type FocusArgsValue = Static<typeof FocusArgs>

/** The source of one client function definition of the catalog. */
export interface ClientFunctionSpec {
  readonly description: string
  readonly args: TSchema
  /** True when `args` is required (setters); getters take optional empty args. */
  readonly argsRequired: boolean
}

/** The client functions' descriptions and arguments, keyed by name. */
export const CLIENT_FUNCTION_SPECS: Readonly<Record<ClientFunctionName, ClientFunctionSpec>> =
  Object.freeze({
    getLocale: {
      description:
        "Returns the client's current locale as a BCP 47 tag (`cs-CZ` or `en-GB`). Use it in action contexts to learn the locale.",
      args: NoArgs,
      argsRequired: false,
    },
    getTheme: {
      description:
        "Returns the effective theme, `light` or `dark`. Use it in action contexts to learn the theme.",
      args: NoArgs,
      argsRequired: false,
    },
    setLocale: {
      description:
        "Switches the client's locale (`cs` or `en`). Use it in `action.functionCall`; it returns nothing.",
      args: SetLocaleArgs,
      argsRequired: true,
    },
    setTheme: {
      description:
        "Sets the client's theme preference. Use it in `action.functionCall`; it returns nothing.",
      args: SetThemeArgs,
      argsRequired: true,
    },
    getTimeZone: {
      description:
        "Returns the client's time zone (IANA, e.g. `Europe/Prague`): the zone the server set, else the browser's. Date-times are shown and entered in it.",
      args: NoArgs,
      argsRequired: false,
    },
    setTimeZone: {
      description:
        "Sets the client's time zone (IANA) in which date-times are shown and entered; it is not saved on the client. Use it in `action.functionCall`; it returns nothing.",
      args: SetTimeZoneArgs,
      argsRequired: true,
    },
    navigate: {
      description:
        "Moves the client to another path: the browser URL changes and the client sends the action `navigate` with `context.path` to the surface of the AppShell (else the first surface). Back and forward send the same action. Use it in `action.functionCall` of navigation items, or as a value of an event's `context` to move the client and send the event with one click (the key is left out of the event); it returns nothing.",
      args: NavigateArgs,
      argsRequired: true,
    },
    download: {
      description:
        "Saves a file in the browser: `content` as text with `mimeType`, or the resource at `url`, under `filename`. Give exactly one of `content` and `url`. Use it in `action.functionCall`; it returns nothing.",
      args: DownloadArgs,
      argsRequired: true,
    },
    focus: {
      description:
        "Moves the keyboard focus to the input of the component `componentId` on the same surface and selects its text; an unknown id does nothing. Use it in `action.functionCall` (e.g. a Button with `shortcut`); it returns nothing.",
      args: FocusArgs,
      argsRequired: true,
    },
  })
