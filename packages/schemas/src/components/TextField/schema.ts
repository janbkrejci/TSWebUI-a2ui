import { type Static, Type } from "typebox"
import {
  ActionRef,
  componentSchema,
  DynamicString,
  fieldBaseProps,
  IconName,
  StringEnum,
} from "../../schema/common"
import { DEFAULT_TEXT_FIELD_ROWS, TEXT_FIELD_INPUT_TYPES, TEXT_FIELD_VARIANTS } from "./constants"

export * from "./constants"

/** Props of TextField (catalog.md C19); a pattern is a `regex` check in `@checks`. */
const TextFieldProps = Type.Object(
  {
    component: Type.Literal("TextField"),
    label: DynamicString({ description: "The text label for the input field." }),
    variant: Type.Optional(
      StringEnum(TEXT_FIELD_VARIANTS, {
        default: "shortText",
        description:
          "The type of input field to display: shortText (single line), longText (multi-line; Enter inserts a newline, Ctrl/Cmd+Enter runs the Enter behaviour), number (single line with a numeric keyboard; still writes a string, use NumberField for typed numbers), obscured (password with a show/hide toggle).",
      })
    ),
    rows: Type.Optional(
      Type.Number({
        default: DEFAULT_TEXT_FIELD_ROWS,
        description: "Number of visible text rows for variant longText.",
      })
    ),
    inputType: Type.Optional(
      StringEnum(TEXT_FIELD_INPUT_TYPES, {
        default: "text",
        description:
          "HTML input type for variant shortText; selects the matching keyboard on mobile devices.",
      })
    ),
    icon: Type.Optional(
      IconName({
        description:
          "Icon inside the input at its start, for example search. Decorative; variant longText has none.",
      })
    ),
    shortcut: Type.Optional(
      Type.String({
        description:
          "Ext. Keyboard shortcut that focuses the field and selects its text, e.g. 'mod+k' ('mod' is Ctrl, or Cmd on macOS). Shown as a hint at the end of the input while it is empty and not focused, and in aria-keyshortcuts. Ignored while a modal is open above the field and for variant longText. A field hidden in a collapsed TopBar center is revealed first.",
      })
    ),
    selectAllOnFocus: Type.Optional(
      Type.Boolean({
        description:
          "Selects the whole text when the field gains focus. Defaults to true, and to false for variant longText.",
      })
    ),
    maxLength: Type.Optional(
      Type.Number({ description: "Maximum number of characters the user can type." })
    ),
    plain: Type.Optional(
      Type.Boolean({
        default: false,
        description:
          "Ext. Shows the label and the value as body text: no input box and no border, the label and message spacing of a field kept, and the field stays a member of its Form. Implies readOnly. An empty value shows the placeholder muted, else a muted em dash. Use it for computed, numbered or fixed values that are shown but never edited. Default false.",
      })
    ),
    valueAction: Type.Optional(
      ActionRef({
        description:
          "Ext. With plain and a non-empty value, the value is a link that fires this action (for example open the referenced record). The context gets `value` (the shown text) added.",
      })
    ),
    ...fieldBaseProps,
    value: DynamicString({
      description:
        'The value of the text field. Bind it to a data path: every keystroke is written there. To check its format add a regex check, e.g. {"condition": {"@call": "regex", "args": {"value": {"@path": "/x"}, "pattern": "^[0-9]+$"}}, "message": "Digits only"}.',
    }),
  },
  {
    description:
      "A labelled text input: single line, multi-line, number as text, or password. Writes the bound value on every keystroke and fires changeAction when the user commits a change (blur or Enter).",
  }
)

export const schema = componentSchema(TextFieldProps, { checkable: true })

export type TextFieldDef = Static<typeof TextFieldProps>
