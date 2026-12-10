/** A valid skin as the CSS custom properties of `styles/tokens.css` that it changes. */
import { COLOR_TOKENS, type SHADOWS } from "./tokens.ts"
import type { Skin } from "./types.ts"

export type CssVariables = Readonly<Record<string, string>>

export interface SkinVariables {
  readonly light: CssVariables
  readonly dark: CssVariables
}

const SHADOW_NAMES = ["--shadow-xs", "--shadow-sm", "--shadow-md", "--shadow-lg"] as const
type Shadows = Readonly<Record<(typeof SHADOW_NAMES)[number], string>>

/** `none` is not valid in a list of shadows, where these variables stand. */
const NO_SHADOW = "0 0 #0000"

/** The shadows by `shape.shadow`; `soft` are those of `tokens.css`. */
const SHADOW_VARIABLES: Readonly<Record<(typeof SHADOWS)[number], Shadows | null>> = {
  none: {
    "--shadow-xs": NO_SHADOW,
    "--shadow-sm": NO_SHADOW,
    "--shadow-md": NO_SHADOW,
    "--shadow-lg": NO_SHADOW,
  },
  soft: null,
  // About 2.5 times as dark as `soft`.
  strong: {
    "--shadow-xs": "0 1px 2px 0 rgb(0 0 0 / 0.12)",
    "--shadow-sm": "0 1px 3px 0 rgb(0 0 0 / 0.25), 0 1px 2px -1px rgb(0 0 0 / 0.25)",
    "--shadow-md": "0 4px 6px -1px rgb(0 0 0 / 0.25), 0 2px 4px -2px rgb(0 0 0 / 0.25)",
    "--shadow-lg": "0 10px 15px -3px rgb(0 0 0 / 0.25), 0 4px 6px -4px rgb(0 0 0 / 0.25)",
  },
  // Nearly flat controls; menus and dialogs float above the page.
  floating: {
    "--shadow-xs": "0 1px 1px 0 rgb(0 0 0 / 0.04)",
    "--shadow-sm": "0 1px 2px 0 rgb(0 0 0 / 0.06)",
    "--shadow-md": "0 8px 16px 0 rgb(0 0 0 / 0.14)",
    "--shadow-lg": "0 2px 8px 0 rgb(0 0 0 / 0.1), 0 16px 48px 0 rgb(0 0 0 / 0.22)",
  },
}

const SHAPE_VARIABLES = {
  radius: "--radius",
  controlHeight: "--control-height",
  headingWeight: "--font-weight-heading",
  labelWeight: "--font-weight-label",
  spacing: "--spacing",
} as const

/** Every property a skin can set. */
export const SKIN_VARIABLES: readonly string[] = [
  ...COLOR_TOKENS.map((token) => `--${token}`),
  "--font-sans",
  "--font-mono",
  ...Object.values(SHAPE_VARIABLES),
  ...SHADOW_NAMES,
]

/** CSS keywords; every other family is a quoted name. */
const GENERIC_FONTS =
  /^(?:(?:ui-)?(?:serif|sans-serif|monospace)|system-ui|-apple-system|cursive|fantasy)$/

const fontList = (fonts: readonly string[]): string =>
  fonts.map((font) => (GENERIC_FONTS.test(font) ? font : `"${font}"`)).join(", ")

export function skinVariables(skin: Skin): SkinVariables {
  const { fonts = {}, shape = {} } = skin
  const common: Record<string, string> = {}
  if (fonts.sans !== undefined) common["--font-sans"] = fontList(fonts.sans)
  if (fonts.mono !== undefined) common["--font-mono"] = fontList(fonts.mono)
  for (const name of ["radius", "controlHeight", "spacing"] as const) {
    const px = shape[name]
    // Always with a unit: the lengths stand in calc().
    if (px !== undefined) common[SHAPE_VARIABLES[name]] = `${px / 16}rem`
  }
  for (const name of ["headingWeight", "labelWeight"] as const) {
    const weight = shape[name]
    if (weight !== undefined) common[SHAPE_VARIABLES[name]] = String(weight)
  }
  if (shape.shadow !== undefined) Object.assign(common, SHADOW_VARIABLES[shape.shadow])
  const withColors = (colors: Skin["light"] = {}): CssVariables => ({
    ...common,
    ...Object.fromEntries(Object.entries(colors).map(([token, value]) => [`--${token}`, value])),
  })
  return { light: withColors(skin.light), dark: withColors(skin.dark) }
}
