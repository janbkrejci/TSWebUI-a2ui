import { type Static, Type } from "typebox"
import {
  componentSchema,
  DataBinding,
  DynamicString,
  ICON_NAMES,
  type IconNameT,
  StringEnum,
  TONES,
} from "../../schema/common"

export const ICON_SIZES = ["xs", "sm", "md", "lg"] as const
export type IconSize = (typeof ICON_SIZES)[number]

/** Tones of Icon: the shared `Tone` set plus `muted` (catalog.md C03). */
export const ICON_TONES = [...TONES, "muted"] as const
export type IconTone = (typeof ICON_TONES)[number]

/** A custom icon: SVG path data for a 24×24 viewBox, a literal or bound (basic 1.0). */
export type IconSvgPath = { svgPath: Static<ReturnType<typeof DynamicString>> }

/** `name` mirrors the basic `oneOf` with the enum widened to every catalog icon name (X2, X8, D20). */
const IconNameProp = Type.Unsafe<IconNameT | IconSvgPath | Static<ReturnType<typeof DataBinding>>>({
  description:
    "The name of the icon to display. One of the catalog icon names (the 59 basic names plus the TSWebUI extensions such as chevronDown, filter, save), an object {svgPath} with an SVG path for a 24×24 viewBox filled with the current colour, or a data binding to such a name.",
  oneOf: [
    StringEnum(ICON_NAMES),
    {
      type: "object",
      properties: {
        svgPath: DynamicString({
          description:
            'SVG path data (the d attribute) drawn in a 0 0 24 24 viewBox: a string, a binding ({"@path": "/x"}) or a string function call.',
        }),
      },
      required: ["svgPath"],
      additionalProperties: false,
    },
    DataBinding(),
  ],
})

/** Props of Icon (catalog.md C03): the basic `name` plus the `size` and `tone` extensions. */
export const IconProps = Type.Object(
  {
    component: Type.Literal("Icon"),
    name: IconNameProp,
    size: Type.Optional(
      StringEnum(ICON_SIZES, {
        default: "lg",
        description: "Icon size: xs 12px, sm 16px, md 20px, lg 24px (default).",
      })
    ),
    // No `default`: the catalog default "inherit" (currentColor) is not an enum value.
    tone: Type.Optional(
      StringEnum(ICON_TONES, {
        description:
          "Colour token of the icon. Omit it to inherit the surrounding text colour (currentColor).",
      })
    ),
  },
  {
    description:
      "Displays an icon from the catalog icon set or a custom SVG path. Decorative by default; set @accessibility.label to expose it to assistive technology as an image.",
  }
)

export type IconDef = Static<typeof IconProps>

export const schema = componentSchema(IconProps)
