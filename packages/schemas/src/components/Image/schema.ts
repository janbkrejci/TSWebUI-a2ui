import { type Static, Type } from "typebox"
import { componentSchema, DynamicString, StringEnum } from "../../schema/common"

export const IMAGE_FITS = ["contain", "cover", "fill", "none", "scaleDown"] as const
export const IMAGE_VARIANTS = [
  "icon",
  "avatar",
  "smallFeature",
  "mediumFeature",
  "largeFeature",
  "header",
] as const

export type ImageFit = (typeof IMAGE_FITS)[number]
export type ImageVariant = (typeof IMAGE_VARIANTS)[number]

/** Props of Image (catalog.md C02): exactly the basic `url`, `description`, `fit`, `variant` (D9). */
export const ImageProps = Type.Object(
  {
    component: Type.Literal("Image"),
    url: DynamicString({
      description:
        "The URL of the image to display. Allowed: http(s), blob: and data:image/… URLs or a relative path; javascript: and any other scheme are rejected. A missing, rejected or failing URL shows a placeholder with a photo icon.",
    }),
    description: Type.Optional(
      DynamicString({
        description:
          "Accessibility text for the image. Used as the alt text and as the placeholder label; leave empty for a purely decorative image.",
      })
    ),
    fit: Type.Optional(
      StringEnum(IMAGE_FITS, {
        default: "fill",
        description:
          "Specifies how the image should be resized to fit its container. This corresponds to the CSS 'object-fit' property. scaleDown maps to scale-down. Default fill; the header variant always uses cover.",
      })
    ),
    variant: Type.Optional(
      StringEnum(IMAGE_VARIANTS, {
        default: "mediumFeature",
        description:
          "A hint for the image size and style. icon 24×24, avatar 40×40 round, smallFeature 100×100, mediumFeature up to 300px wide (default), largeFeature full width up to 400px high, header full width 200px high and cropped.",
      })
    ),
  },
  {
    description:
      "Displays an image from a URL with an accessibility description, a size variant and an object-fit mode. Shows a placeholder when the image cannot be loaded.",
  }
)

export type ImageDef = Static<typeof ImageProps>

export const schema = componentSchema(ImageProps)
