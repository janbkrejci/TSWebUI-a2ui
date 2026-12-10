import { type Static, Type } from "typebox"
import { componentSchema, DynamicString, StringEnum } from "../../schema/common"

export const AVATAR_SIZES = ["sm", "md", "lg"] as const

export type AvatarSize = (typeof AVATAR_SIZES)[number]

/** Props of Avatar (catalog.md C47, D24). */
export const AvatarProps = Type.Object(
  {
    component: Type.Literal("Avatar"),
    name: Type.Optional(
      DynamicString({
        default: "",
        description:
          "Person name. Initials (first letters of up to two words, upper-cased) are shown and the name is the accessible label and alt text. Without a name and without an image a person icon is shown.",
      })
    ),
    src: Type.Optional(
      DynamicString({
        description:
          "Image URL of the person. Allowed: http(s), blob: and data:image/… URLs or a relative path; any other scheme is ignored. If the image fails to load, the initials are shown instead.",
      })
    ),
    size: Type.Optional(
      StringEnum(AVATAR_SIZES, {
        default: "md",
        description: "Avatar size: sm 24px, md 32px (default), lg 40px.",
      })
    ),
  },
  {
    description:
      "A round avatar for a person: an image, or initials on a colour derived from the name, or a person icon.",
  }
)

export type AvatarDef = Static<typeof AvatarProps>

export const schema = componentSchema(AvatarProps)
