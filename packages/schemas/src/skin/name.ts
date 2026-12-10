import type { SKIN_LANGUAGES } from "./tokens.ts"
import type { Skin } from "./types.ts"

/** The name of a skin in the reader's language. */
export const skinName = (
  { name }: Pick<Skin, "name">,
  lang: (typeof SKIN_LANGUAGES)[number]
): string => (typeof name === "string" ? name : name[lang])
