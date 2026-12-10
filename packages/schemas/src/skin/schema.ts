/** JSON Schema of a skin, for editors and other tools. It holds all of `validateSkin` but the contrast. */
import {
  ALPHA_COLOR_PATTERN,
  ALPHA_TOKENS,
  COLOR_PATTERN,
  COLOR_TOKENS,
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

const object = (properties: Readonly<Record<string, object>>) => ({
  type: "object",
  additionalProperties: false,
  properties,
})

const each = <Name extends string>(names: readonly Name[], schema: (name: Name) => object) =>
  object(Object.fromEntries(names.map((name) => [name, schema(name)])))

const colors = each(COLOR_TOKENS, (token) => ({
  type: "string",
  pattern: ALPHA_TOKENS.includes(token) ? ALPHA_COLOR_PATTERN : COLOR_PATTERN,
}))

const name = { type: "string", minLength: 1, maxLength: MAX_NAME_LENGTH }

export const SKIN_SCHEMA = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  title: "TSWebUI skin",
  required: ["id", "name"],
  ...object({
    id: { type: "string", pattern: ID_PATTERN },
    name: { anyOf: [name, { ...each(SKIN_LANGUAGES, () => name), required: SKIN_LANGUAGES }] },
    light: colors,
    dark: colors,
    fonts: each(FONT_TOKENS, () => ({
      type: "array",
      minItems: 1,
      maxItems: MAX_FONTS,
      items: { type: "string", pattern: FONT_PATTERN },
    })),
    shape: object({
      ...Object.fromEntries(
        Object.entries(SHAPE_NUMBERS).map(([name, limits]) => [name, { type: "number", ...limits }])
      ),
      shadow: { enum: SHADOWS },
    }),
    logo: { type: "string", pattern: LOGO_PATTERN, maxLength: MAX_LOGO_LENGTH },
  }),
}
