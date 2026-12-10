/** Checks a skin (KD3). Written by hand: it ships in the client, which carries no schema validator. */
import { contrastProblems } from "./contrast.ts"
import {
  ALPHA_COLOR_PATTERN,
  ALPHA_TOKENS,
  COLOR_PATTERN,
  COLOR_TOKENS,
  DEFAULT_COLORS,
  FONT_PATTERN,
  FONT_TOKENS,
  ID_PATTERN,
  LOGO_PATTERN,
  MAX_FONTS,
  MAX_LOGO_LENGTH,
  MAX_NAME_LENGTH,
  SHADOWS,
  SHAPE_NUMBERS,
  SKIN_LANGUAGES,
} from "./tokens.ts"
import type { Skin } from "./types.ts"

export type SkinValidation =
  | { readonly ok: true; readonly skin: Skin }
  | { readonly ok: false; readonly errors: readonly string[] }

/** Whether a value is allowed, and what is allowed instead. */
type Rule = readonly [test: (value: unknown) => boolean, allowed: string]
type Rules = Readonly<Record<string, Rule | ((value: unknown, path: string) => string[])>>

const matches = (pattern: string, maxLength = Number.POSITIVE_INFINITY) => {
  const regexp = new RegExp(pattern)
  return (value: unknown): boolean =>
    typeof value === "string" && value.length <= maxLength && regexp.test(value)
}

const entries = <Name extends string>(names: readonly Name[], rule: (name: Name) => Rule): Rules =>
  Object.fromEntries(names.map((name) => [name, rule(name)]))

/** Checks an object whose keys are all in `rules`. */
function checkObject(value: unknown, path: string, rules: Rules, unknown: string): string[] {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return [`${path || "skin"}: must be an object`]
  }
  return Object.entries(value).flatMap(([key, item]) => {
    const at = path === "" ? key : `${path}.${key}`
    const rule = Object.hasOwn(rules, key) ? rules[key] : undefined
    if (rule === undefined) return [`${at}: ${unknown}`]
    if (typeof rule === "function") return rule(item, at)
    return rule[0](item) ? [] : [`${at}: must be ${rule[1]}`]
  })
}

const color: Rule = [matches(COLOR_PATTERN), "a colour #rrggbb or oklch(L C H)"]
const alphaColor: Rule = [
  matches(ALPHA_COLOR_PATTERN),
  "a colour #rrggbb, oklch(L C H) or oklch(L C H / N%)",
]
const COLOR_RULES = entries(COLOR_TOKENS, (token) =>
  ALPHA_TOKENS.includes(token) ? alphaColor : color
)

const isFont = matches(FONT_PATTERN)
const FONT_RULES = entries(FONT_TOKENS, () => [
  (value) =>
    Array.isArray(value) && value.length > 0 && value.length <= MAX_FONTS && value.every(isFont),
  `a list of 1 to ${MAX_FONTS} font family names`,
])

const SHAPE_RULES: Rules = {
  ...Object.fromEntries(
    Object.entries(SHAPE_NUMBERS).map(
      ([name, { minimum, maximum, multipleOf }]): [string, Rule] => [
        name,
        [
          (value) =>
            typeof value === "number" &&
            value >= minimum &&
            value <= maximum &&
            value % multipleOf === 0,
          `a number from ${minimum} to ${maximum} in steps of ${multipleOf}`,
        ],
      ]
    )
  ),
  shadow: [(value) => SHADOWS.some((shadow) => shadow === value), SHADOWS.join(", ")],
}

const colors = (value: unknown, path: string): string[] =>
  checkObject(value, path, COLOR_RULES, "unknown token")

const isName = (value: unknown): boolean =>
  typeof value === "string" && value !== "" && [...value].length <= MAX_NAME_LENGTH

/** A text in every language and nothing else. */
const isTranslatedName = (value: unknown): boolean =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  Object.keys(value).length === SKIN_LANGUAGES.length &&
  SKIN_LANGUAGES.every(
    (lang) => Object.hasOwn(value, lang) && isName((value as Record<string, unknown>)[lang])
  )

const SKIN_RULES: Rules = {
  id: [matches(ID_PATTERN), "lowercase letters, digits and dashes, at most 40"],
  name: [
    (value) => isName(value) || isTranslatedName(value),
    `a text of 1 to ${MAX_NAME_LENGTH} characters, or { ${SKIN_LANGUAGES.join(", ")} } with such texts`,
  ],
  light: colors,
  dark: colors,
  fonts: (value, path) => checkObject(value, path, FONT_RULES, "unknown key"),
  shape: (value, path) => checkObject(value, path, SHAPE_RULES, "unknown key"),
  logo: [
    matches(LOGO_PATTERN, MAX_LOGO_LENGTH),
    `a base64 data URL of a png, jpeg, webp or svg image, at most ${MAX_LOGO_LENGTH} characters`,
  ],
}

/**
 * Accepts known tokens with values of their type only, so a skin cannot bring CSS or load a URL, and
 * only readable colours: the contrast is checked on the default look with the skin applied.
 */
export function validateSkin(value: unknown): SkinValidation {
  const errors = checkObject(value, "", SKIN_RULES, "unknown key")
  const skin = value as Skin
  if (errors.length === 0) {
    for (const key of ["id", "name"] as const) {
      if (!Object.hasOwn(skin, key)) errors.push(`${key}: is missing`)
    }
  }
  if (errors.length === 0) {
    for (const mode of ["light", "dark"] as const) {
      const problems = contrastProblems({ ...DEFAULT_COLORS[mode], ...skin[mode] })
      errors.push(...problems.map((problem) => `${mode}: ${problem}`))
    }
  }
  return errors.length === 0 ? { ok: true, skin } : { ok: false, errors }
}
