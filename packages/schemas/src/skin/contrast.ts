/** The text and background pairs that must reach WCAG AA, in the default look and in every skin (KD3). */
import { type Color, composite, contrast, oklch, parseColor } from "./color.ts"
import type { ColorToken } from "./tokens.ts"

export const MIN_CONTRAST = 4.5

/**
 * Avatar initials are white on a chart colour with OKLCH lightness below this value, black otherwise.
 * 0.58 gives >= 4.5:1 for every default chart token in both themes; 0.62 left light --chart-2 (L 0.6)
 * with white initials at 3.7:1.
 */
export const INITIALS_LIGHTNESS_THRESHOLD = 0.58

export interface ContrastPair {
  readonly text: ColorToken | "initials"
  readonly surface: ColorToken
  /** The text stands on its own colour at this opacity over the surface (soft badges, alerts). */
  readonly tint?: number
}

/**
 * Surface tokens; the text on `x` is `x-foreground`. `canvas` (the page behind the work), `surface`
 * (tables, forms, board columns) and `topbar` also carry muted text, and canvas and surface the tones
 * as text, plain and on their tints, as `card` does.
 */
const SURFACES = [
  "canvas",
  "surface",
  "topbar",
  "card",
  "popover",
  "primary",
  "secondary",
  "muted",
  "accent",
  "destructive",
  "success",
  "warning",
  "info",
  "sidebar",
  "sidebar-primary",
  "sidebar-accent",
] as const
/** Colours that are also text: statuses, and `primary` in links, steps and calendar events. */
const TONES = ["primary", "destructive", "success", "warning", "info"] as const
const CHARTS = ["chart-1", "chart-2", "chart-3", "chart-4", "chart-5", "chart-6"] as const

export const CONTRAST_PAIRS: readonly ContrastPair[] = [
  { text: "foreground", surface: "background" },
  ...SURFACES.map((surface) => ({ text: `${surface}-foreground` as const, surface })),
  ...(["background", "canvas", "surface", "topbar", "card", "secondary", "accent"] as const).map(
    (surface) => ({
      text: "muted-foreground" as const,
      surface,
    })
  ),
  { text: "sidebar-muted-foreground", surface: "sidebar" },
  ...TONES.flatMap((text) => [
    ...(["background", "canvas", "surface", "card", "popover", "muted"] as const).map(
      (surface) => ({
        text,
        surface,
      })
    ),
    ...(["background", "canvas", "surface", "card", "muted"] as const).flatMap((surface) =>
      [0.1, 0.15].map((tint) => ({ text, surface, tint }))
    ),
  ]),
  ...CHARTS.map((surface) => ({ text: "initials" as const, surface })),
]

/** The colour `Avatar` computes for its initials in CSS. */
const initialsOn = ({ lightness }: Color): Color =>
  oklch(Math.min(1, Math.max(0, (INITIALS_LIGHTNESS_THRESHOLD - lightness) * 1000)), 0, 0)

export function pairContrast(
  { text, surface, tint }: ContrastPair,
  colors: Readonly<Record<ColorToken, string>>
): number {
  const bottom = parseColor(colors[surface])
  const top = text === "initials" ? initialsOn(bottom) : parseColor(colors[text])
  return contrast(top.rgb, tint === undefined ? bottom.rgb : composite(top.rgb, tint, bottom.rgb))
}

/** One sentence for every pair below the minimum. */
export function contrastProblems(colors: Readonly<Record<ColorToken, string>>): string[] {
  return CONTRAST_PAIRS.flatMap((pair) => {
    const value = pairContrast(pair, colors)
    if (value >= MIN_CONTRAST) return []
    const { text, surface, tint } = pair
    const on = tint === undefined ? surface : `its ${tint * 100}% tint over ${surface}`
    // Rounded down, so that 4.49 does not read as enough.
    const shown = Math.floor(value * 10) / 10
    return [`${text} on ${on} has contrast ${shown}, at least ${MIN_CONTRAST} is needed`]
  })
}
