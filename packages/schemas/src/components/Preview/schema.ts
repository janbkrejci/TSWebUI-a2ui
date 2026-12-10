import { type Static, Type } from "typebox"
import { componentSchema, DynamicString, StringEnum } from "../../schema/common"

/** Props of Preview (catalog.md C09). No prop is required. */
export const PreviewProps = Type.Object(
  {
    component: Type.Literal("Preview"),
    src: Type.Optional(
      DynamicString({
        description:
          "Image or PDF URL, data URI or blob URL. Allowed: http(s), blob:, data:image/…, data:application/pdf and relative paths. Other schemes, a missing src or an image that fails to load show the fallback notice. A new src retries loading.",
      })
    ),
    kind: Type.Optional(
      StringEnum(["auto", "image", "pdf"], {
        default: "auto",
        description:
          "What src contains. auto = PDF when src starts with data:application/pdf or its path without the query (?) and hash (#) ends with .pdf, otherwise an image.",
      })
    ),
    height: Type.Optional(
      Type.Union([Type.Number({ minimum: 0 }), Type.String({ minLength: 1 })], {
        description:
          "CSS height of the preview; a number means pixels. Defaults to 260 for images and 380 for PDFs.",
      })
    ),
    caption: Type.Optional(
      DynamicString({
        description: "Caption shown below the preview; also used as the image alt text.",
      })
    ),
    emptyText: Type.Optional(
      DynamicString({
        description:
          "Text of the fallback notice shown when there is nothing to preview. Defaults to a localized 'Nothing to preview'.",
      })
    ),
  },
  {
    description:
      "Shows a preview of an image or a PDF document from a URL, with an optional caption. Shows a fallback notice when there is nothing to preview.",
  }
)

export type PreviewDef = Static<typeof PreviewProps>

export const schema = componentSchema(PreviewProps)
