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

// All FB props apply (catalog.md C31). `placeholder` and `enterBehavior` have no effect on a file
// picker; `enterAction` replaces opening the picker on Enter. They get FileUpload descriptions.
const {
  placeholder: _placeholder,
  enterBehavior: _enterBehavior,
  enterAction: _enterAction,
  ...fileUploadFieldProps
} = fieldBaseProps

const FileUploadProps = Type.Object(
  {
    component: Type.Literal("FileUpload"),
    label: Type.Optional(
      DynamicString({
        description: "The label shown above the file upload; it names the drop zone.",
      })
    ),
    value: Type.Optional(
      DataBinding({
        default: [],
        description:
          "Data path holding the uploaded files: an array of {id, name, size, type, url} file references. Always an array; with multiple false it keeps at most one item. Written after each finished upload batch and after each removal. Files still uploading or failed are never written.",
      })
    ),
    accept: Type.Optional(
      Type.String({
        description:
          "Comma-separated accepted files: MIME types (application/pdf, image/*), extensions (.csv) or bare extensions (csv becomes .csv), and the aliases excel, word, image, pdf, text, json, markdown, zip.",
      })
    ),
    multiple: Type.Optional(
      Type.Boolean({
        default: false,
        description:
          "Allows several files. When false, a new file replaces the current one. Literal only.",
      })
    ),
    maxSize: Type.Optional(
      Type.Number({
        minimum: 0,
        description:
          "Largest accepted file size in bytes; larger files are rejected with a message.",
      })
    ),
    maxFiles: Type.Optional(
      Type.Integer({
        minimum: 1,
        description:
          "Largest number of files in multiple mode; extra files are rejected with a message.",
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
    ...fileUploadFieldProps,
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
      "A file upload field: a drop zone (or an add link) that uploads each chosen or dropped file, lists the files with download and remove buttons, shows a progress row with a cancel button per uploading file and a failure row with retry and remove, writes only successfully uploaded files as the file reference array to the bound path and fires changeAction with {value}. Inside a Form, submit is blocked while uploads are in flight. Enter or Space on the drop zone opens the picker.",
  }
)

export const schema = componentSchema(FileUploadProps, { checkable: true })

export type FileUploadDef = Static<typeof FileUploadProps>
