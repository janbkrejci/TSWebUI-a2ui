import type { ColorToken, FONT_TOKENS, SHADOWS, SHAPE_NUMBERS, SKIN_LANGUAGES } from "./tokens.ts"

/** Colours by token name (without `--`): `#rrggbb` or `oklch(L C H)`. */
export type SkinColors = { readonly [Token in ColorToken]?: string }

/**
 * A skin (KD2): the look of the components as data, see `tswebui-docs/guide/skin-guide.md`. What it
 * does not set stays as in the default look.
 */
export interface Skin {
  readonly id: string
  /** One text, or one per language; `skinName` (`name.ts`) picks the text to show. */
  readonly name: string | { readonly [Lang in (typeof SKIN_LANGUAGES)[number]]: string }
  readonly light?: SkinColors
  readonly dark?: SkinColors
  /** Font families in order of preference; the app loads the fonts. */
  readonly fonts?: { readonly [Font in (typeof FONT_TOKENS)[number]]?: readonly string[] }
  readonly shape?: { readonly [Name in keyof typeof SHAPE_NUMBERS]?: number } & {
    readonly shadow?: (typeof SHADOWS)[number]
  }
  /** A base64 data URL of an image, shown in the TopBar. */
  readonly logo?: string
}
