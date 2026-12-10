/** Texts of the blueprints (D41): one string for every language, or one per language. */
import type { Language } from "../types"

export type Text = string | Readonly<Record<Language, string>>

/** `text` in `lang`. */
export function textOf(text: Text, lang: Language): string {
  return typeof text === "string" ? text : text[lang]
}

/** BCP 47 tag of a language (for locale-aware sorting and filtering). */
export const LOCALE_TAGS: Readonly<Record<Language, string>> = { cs: "cs-CZ", en: "en-US" }
