/**
 * The library string bundle (P4): one file per namespace, each exporting `{ cs, en }`.
 *
 * Keys are `<namespace>.<key>`; `StringKey` is derived from the namespace objects, so a
 * later task adds a key by editing only its `strings/<ns>.ts`. Templates use the
 * ICU-like syntax of `template.ts` (catalog.md F9).
 */

import { useCallback } from "react"
import { getLanguage, type Language, toLocaleTag, useLanguage } from "../locale"
import { appShellStrings } from "./appShell"
import { asideLayoutStrings } from "./asideLayout"
import { avatarStrings } from "./avatar"
import { buttonStrings } from "./button"
import { calendarStrings } from "./calendar"
import { chartStrings } from "./chart"
import { comboboxStrings } from "./combobox"
import { commonStrings } from "./common"
import { connectionStrings } from "./connection"
import { dndStrings } from "./dnd"
import { errorsStrings } from "./errors"
import { fileStrings } from "./file"
import { formStrings } from "./form"
import { iconStrings } from "./icon"
import { inspectorStrings } from "./inspector"
import { kanbanStrings } from "./kanban"
import { lineItemsStrings } from "./lineItems"
import { localeStrings } from "./locale"
import { mediaStrings } from "./media"
import { modalStrings } from "./modal"
import { moneyStrings } from "./money"
import { previewStrings } from "./preview"
import { ruianStrings } from "./ruian"
import { sidebarStrings } from "./sidebar"
import { statStrings } from "./stat"
import { tableStrings } from "./table"
import { formatTemplate, type TemplateParams } from "./template"
import { themeStrings } from "./theme"
import { toastStrings } from "./toast"
import { toolbarStrings } from "./toolbar"
import { topBarStrings } from "./topBar"
import { windowStrings } from "./window"

export type { TemplateParams } from "./template"

export const STRINGS = {
  table: tableStrings,
  form: formStrings,
  window: windowStrings,
  sidebar: sidebarStrings,
  appShell: appShellStrings,
  topBar: topBarStrings,
  common: commonStrings,
  file: fileStrings,
  modal: modalStrings,
  media: mediaStrings,
  preview: previewStrings,
  kanban: kanbanStrings,
  calendar: calendarStrings,
  chart: chartStrings,
  stat: statStrings,
  toast: toastStrings,
  ruian: ruianStrings,
  theme: themeStrings,
  locale: localeStrings,
  connection: connectionStrings,
  avatar: avatarStrings,
  inspector: inspectorStrings,
  errors: errorsStrings,
  icon: iconStrings,
  dnd: dndStrings,
  button: buttonStrings,
  money: moneyStrings,
  lineItems: lineItemsStrings,
  toolbar: toolbarStrings,
  asideLayout: asideLayoutStrings,
  combobox: comboboxStrings,
} as const

export type Namespace = keyof typeof STRINGS

export type StringKey = {
  [N in Namespace]: `${N}.${Extract<keyof (typeof STRINGS)[N]["cs"], string>}`
}[Namespace]

export const NAMESPACES: readonly Namespace[] = Object.keys(STRINGS) as Namespace[]

function isNamespace(ns: string): ns is Namespace {
  return Object.hasOwn(STRINGS, ns)
}

/** Raw template of `key` in `lang`; undefined for an unknown key. */
export function template(lang: Language, key: string): string | undefined {
  const dot = key.indexOf(".")
  if (dot < 0) return undefined
  const ns = key.slice(0, dot)
  if (!isNamespace(ns)) return undefined
  const table: Readonly<Record<string, string>> = STRINGS[ns][lang]
  const name = key.slice(dot + 1)
  return Object.hasOwn(table, name) ? table[name] : undefined
}

/** Pure: `key` formatted in `lang`. An unknown key returns the key itself. */
export function translate(lang: Language, key: StringKey, params?: TemplateParams): string {
  const tpl = template(lang, key)
  return tpl === undefined ? key : formatTemplate(tpl, params, toLocaleTag(lang))
}

/** `key` formatted in the current client language (for non-React code). */
export function t(key: StringKey, params?: TemplateParams): string {
  return translate(getLanguage(), key, params)
}

export type Translate = (key: StringKey, params?: TemplateParams) => string

/** Re-renders on a locale change; the returned function is stable per language. */
export function useT(): Translate {
  const lang = useLanguage()
  return useCallback<Translate>((key, params) => translate(lang, key, params), [lang])
}
