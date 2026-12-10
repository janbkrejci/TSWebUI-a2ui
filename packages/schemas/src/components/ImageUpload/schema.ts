import { type Static, Type } from "typebox"
import {
  ActionRef,
  componentSchema,
  DataBinding,
  DynamicString,
  ENTER_BEHAVIORS,
  fieldBaseProps,
  StringEnum,
} from "../../schema/common"
import { THUMBNAIL_SIZES } from "./constants"

export * from "./constants"

// All FB props apply (catalog.md C31, C32). `placeholder` and `enterBehavior` have no effect on a
// file picker; `enterAction` replaces opening the picker on Enter. They get ImageUpload descriptions.
const {
  placeholder: _placeholder,
  enterBehavior: _enterBehavior,
  enterAction: _enterAction,
  ...imageUploadFieldProps
} = fieldBaseProps

const ImageUploadProps = Type.Object(
  {
    component: Type.Literal("ImageUpload"),
    label: Type.Optional(
      DynamicString({
        description: "The label shown above the image upload; it names the drop zone.",
      })
    ),
    value: Type.Optional(
      DataBinding({
        default: [],
        description:
          "Data path holding the uploaded images: an array of {id, name, size, type, url} file references. Always an array; with multiple false it keeps at most one item. Written after each finished upload batch and after each removal. Images still uploading or failed are never written.",
      })
    ),
    multiple: Type.Optional(
      Type.Boolean({
        default: false,
        description:
          "Allows several images. When false, a new image replaces the current one. Literal only.",
      })
    ),
    maxSize: Type.Optional(
      Type.Number({
        minimum: 0,
        description:
          "Largest accepted image size in bytes; larger files are rejected with a message.",
      })
    ),
    maxFiles: Type.Optional(
      Type.Integer({
        minimum: 1,
        description:
          "Largest number of images in multiple mode; extra files are rejected with a message.",
      })
    ),
    thumbnailSize: Type.Optional(
      StringEnum(THUMBNAIL_SIZES, {
        default: "md",
        description: "Edge size of each row thumbnail: sm 48 px, md 64 px, lg 96 px.",
      })
    ),
    showDropZone: Type.Optional(
      Type.Boolean({
        default: true,
        description:
          "Shows the dashed drop zone. When false, an 'Add file(s)' link button opens the picker instead.",
      })
    ),
    dropLabel: Type.Optional(
      DynamicString({
        description:
          "Text inside the drop zone. Defaults to the localized 'Drop file(s) here or click to upload'.",
      })
    ),
    addFileLabel: Type.Optional(
      DynamicString({
        description:
          "Text of the add link shown when showDropZone is false. Defaults to the localized 'Add file(s)'.",
      })
    ),
    uploadUrl: Type.Optional(
      Type.String({
        default: "/api/uploads",
        description:
          "Upload endpoint that receives each file as a multipart POST (field `file`) and answers with a {id, name, size, type, url} file reference. A relative path is resolved against the agent server; an absolute URL is used as is. Literal only.",
      })
    ),
    ...imageUploadFieldProps,
    placeholder: Type.Optional(
      DynamicString({ description: "Accepted for the field contract; has no effect." })
    ),
    enterBehavior: Type.Optional(
      StringEnum(ENTER_BEHAVIORS, {
        description:
          "Accepted for the field contract; has no effect. Enter on the drop zone opens the file picker.",
      })
    ),
    enterAction: Type.Optional(
      ActionRef({
        description:
          "Action fired on Enter on the drop zone instead of opening the file picker. The context gets the current `value` array added.",
      })
    ),
  },
  {
    description:
      "An image upload field: like FileUpload, but it accepts only image/* files (other dropped files are ignored) and each row shows a cover thumbnail, taken from the file url or, while uploading, from a local preview. Clicking a thumbnail opens a dialog with a large preview of the image. Successfully uploaded images are written as the file reference array to the bound path and changeAction fires with {value}. Inside a Form, submit is blocked while uploads are in flight. Enter or Space on the drop zone opens the picker.",
  }
)

export const schema = componentSchema(ImageUploadProps, { checkable: true })

export type ImageUploadDef = Static<typeof ImageUploadProps>
