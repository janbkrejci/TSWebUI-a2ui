/**
 * What a skin may set (KD2, KD3): the one table behind the JSON schema (`schema.ts`), the validation
 * (`validate.ts`) and the CSS variables (`variables.ts`). The modules of this folder run anywhere: no
 * React, no DOM, no schema library.
 */

/** The colours of the default look, as in `styles/tokens.css` (a test compares them). */
export const DEFAULT_COLORS = {
  light: {
    background: "oklch(1 0 0)",
    foreground: "oklch(0.145 0 0)",
    card: "oklch(1 0 0)",
    "card-foreground": "oklch(0.145 0 0)",
    popover: "oklch(1 0 0)",
    "popover-foreground": "oklch(0.145 0 0)",
    primary: "oklch(0.205 0 0)",
    "primary-foreground": "oklch(0.985 0 0)",
    secondary: "oklch(0.97 0 0)",
    "secondary-foreground": "oklch(0.205 0 0)",
    muted: "oklch(0.97 0 0)",
    "muted-foreground": "oklch(0.5 0 0)",
    accent: "oklch(0.97 0 0)",
    "accent-foreground": "oklch(0.205 0 0)",
    destructive: "oklch(0.48 0.2 27.5)",
    "destructive-foreground": "oklch(1 0 0)",
    success: "oklch(0.448 0.119 151.328)",
    "success-foreground": "oklch(0.985 0 0)",
    warning: "oklch(0.473 0.137 46.201)",
    "warning-foreground": "oklch(0.985 0 0)",
    info: "oklch(0.488 0.243 264.376)",
    "info-foreground": "oklch(0.985 0 0)",
    border: "oklch(0.922 0 0)",
    input: "oklch(0.922 0 0)",
    ring: "oklch(0.708 0 0)",
    overlay: "oklch(0 0 0)",
    canvas: "oklch(0.965 0 0)",
    "canvas-foreground": "oklch(0.145 0 0)",
    surface: "oklch(1 0 0)",
    "surface-foreground": "oklch(0.145 0 0)",
    topbar: "oklch(1 0 0)",
    "topbar-foreground": "oklch(0.145 0 0)",
    divider: "oklch(0.922 0 0)",
    "chart-1": "oklch(0.488 0.243 264.376)",
    "chart-2": "oklch(0.6 0.118 184.704)",
    "chart-3": "oklch(0.646 0.222 41.116)",
    "chart-4": "oklch(0.398 0.07 227.392)",
    "chart-5": "oklch(0.769 0.188 70.08)",
    "chart-6": "oklch(0.558 0.288 302.321)",
    sidebar: "oklch(0.985 0 0)",
    "sidebar-foreground": "oklch(0.145 0 0)",
    "sidebar-muted-foreground": "oklch(0.5 0 0)",
    "sidebar-primary": "oklch(0.97 0 0)",
    "sidebar-primary-foreground": "oklch(0.205 0 0)",
    "sidebar-accent": "oklch(0.97 0 0)",
    "sidebar-accent-foreground": "oklch(0.205 0 0)",
    "sidebar-border": "oklch(0.922 0 0)",
    "sidebar-ring": "oklch(0.708 0 0)",
  },
  dark: {
    background: "oklch(0.145 0 0)",
    foreground: "oklch(0.985 0 0)",
    card: "oklch(0.205 0 0)",
    "card-foreground": "oklch(0.985 0 0)",
    popover: "oklch(0.205 0 0)",
    "popover-foreground": "oklch(0.985 0 0)",
    primary: "oklch(0.922 0 0)",
    "primary-foreground": "oklch(0.205 0 0)",
    secondary: "oklch(0.269 0 0)",
    "secondary-foreground": "oklch(0.985 0 0)",
    muted: "oklch(0.269 0 0)",
    "muted-foreground": "oklch(0.708 0 0)",
    accent: "oklch(0.269 0 0)",
    "accent-foreground": "oklch(0.985 0 0)",
    destructive: "oklch(0.74 0.17 22.216)",
    "destructive-foreground": "oklch(0.145 0 0)",
    success: "oklch(0.696 0.17 162.48)",
    "success-foreground": "oklch(0.145 0 0)",
    warning: "oklch(0.828 0.189 84.429)",
    "warning-foreground": "oklch(0.205 0 0)",
    info: "oklch(0.73 0.15 254.624)",
    "info-foreground": "oklch(0.145 0 0)",
    border: "oklch(1 0 0 / 10%)",
    input: "oklch(1 0 0 / 15%)",
    ring: "oklch(0.556 0 0)",
    overlay: "oklch(0 0 0)",
    canvas: "oklch(0.145 0 0)",
    "canvas-foreground": "oklch(0.985 0 0)",
    surface: "oklch(0.205 0 0)",
    "surface-foreground": "oklch(0.985 0 0)",
    topbar: "oklch(0.18 0 0)",
    "topbar-foreground": "oklch(0.985 0 0)",
    divider: "oklch(1 0 0 / 10%)",
    "chart-1": "oklch(0.488 0.243 264.376)",
    "chart-2": "oklch(0.696 0.17 162.48)",
    "chart-3": "oklch(0.769 0.188 70.08)",
    "chart-4": "oklch(0.627 0.265 303.9)",
    "chart-5": "oklch(0.645 0.246 16.439)",
    "chart-6": "oklch(0.715 0.143 215.221)",
    sidebar: "oklch(0.18 0 0)",
    "sidebar-foreground": "oklch(0.985 0 0)",
    "sidebar-muted-foreground": "oklch(0.708 0 0)",
    "sidebar-primary": "oklch(0.269 0 0)",
    "sidebar-primary-foreground": "oklch(0.985 0 0)",
    "sidebar-accent": "oklch(0.269 0 0)",
    "sidebar-accent-foreground": "oklch(0.985 0 0)",
    "sidebar-border": "oklch(1 0 0 / 10%)",
    "sidebar-ring": "oklch(0.556 0 0)",
  },
} as const

export type ColorToken = keyof typeof DEFAULT_COLORS.light
export const COLOR_TOKENS = Object.keys(DEFAULT_COLORS.light) as ColorToken[]

/** Lines may be translucent. Text stands on the other colours, so they are opaque. */
export const ALPHA_TOKENS: readonly ColorToken[] = ["border", "input", "divider", "sidebar-border"]

const OKLCH = "(?:0(?:\\.\\d{1,6})?|1) 0(?:\\.[0-3]\\d{0,5})? \\d{1,3}(?:\\.\\d{1,4})?"
export const COLOR_PATTERN = `^(?:#[0-9a-fA-F]{6}|oklch\\(${OKLCH}\\))$`
export const ALPHA_COLOR_PATTERN = `^(?:#[0-9a-fA-F]{6}|oklch\\(${OKLCH}(?: / (?:\\d{1,2}|100)%)?\\))$`

export const ID_PATTERN = "^[a-z][a-z0-9-]{0,39}$"
export const MAX_NAME_LENGTH = 80
/** The languages of a translated `name`. */
export const SKIN_LANGUAGES = ["cs", "en"] as const

export const FONT_TOKENS = ["sans", "mono"] as const
export const FONT_PATTERN = "^(?:-apple-system|[A-Za-z][A-Za-z0-9 _-]{0,59})$"
export const MAX_FONTS = 8

/** The numbers of `shape`: lengths in px, weights as in CSS. */
export const SHAPE_NUMBERS = {
  radius: { minimum: 0, maximum: 24, multipleOf: 1 },
  controlHeight: { minimum: 28, maximum: 56, multipleOf: 1 },
  headingWeight: { minimum: 100, maximum: 800, multipleOf: 100 },
  labelWeight: { minimum: 100, maximum: 900, multipleOf: 100 },
  /** One step of the spacing scale (`--spacing`): every gap and padding is a multiple of it. */
  spacing: { minimum: 3, maximum: 6, multipleOf: 1 },
} as const
export const SHADOWS = ["none", "soft", "strong", "floating"] as const

/** An embedded image only: a skin never makes the page load a URL. */
export const LOGO_PATTERN = "^data:image/(?:png|jpeg|webp|svg\\+xml);base64,[A-Za-z0-9+/]+={0,2}$"
export const MAX_LOGO_LENGTH = 32768

/**
 * The reserved data path an agent writes a skin to, on any surface (KD4). The frontend applies the
 * value and deletes it. `DEFAULT_SKIN` returns to the default look: a `null` of `updateDataModel`
 * deletes a path that is not there, which the frontend cannot see.
 */
export const SKIN_POINTER = "/$skin"
export const DEFAULT_SKIN = "default"
