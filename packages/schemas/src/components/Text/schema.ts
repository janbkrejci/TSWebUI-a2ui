import { type Static, Type } from "typebox"
import { componentSchema, DynamicString, type PropOptions, StringEnum } from "../../schema/common"
import { TEXT_TONES, TEXT_VARIANTS } from "./constants"

export * from "./constants"

export const TEXT_ALIGNS = ["start", "center", "end"] as const

export type TextAlign = (typeof TEXT_ALIGNS)[number]

/** The non-literal forms of a DynamicString: a data binding or a string function call. */
type DynamicNonLiteral = Exclude<Static<ReturnType<typeof DynamicString>>, string>

/**
 * A DynamicString whose literal form must be one of `values` (same shape as DateTimeInput
 * IsoBound): a data binding or a string function call is accepted as well, so the binding map
 * classifies the prop as dynamic. The static type keeps the literal restricted to `values`.
 */
const DynamicEnum = <const V extends readonly string[]>(values: V, options: PropOptions) =>
  Type.Unsafe<V[number] | DynamicNonLiteral>(
    DynamicString({ if: { type: "string" }, then: { enum: [...values] }, ...options })
  )

/**
 * Props of Text (catalog.md C01): basic `text` and `variant` (D9) plus optional extensions (D20).
 * `variant` and `tone` are dynamic (G3): a literal from the list, a binding or a function call.
 */
export const TextProps = Type.Object(
  {
    component: Type.Literal("Text"),
    tone: Type.Optional(
      DynamicEnum(TEXT_TONES, {
        default: "default",
        description:
          'Semantic colour from theme tokens: default, muted, info, success, warning or danger. default inherits the surrounding colour (e.g. inside a primary Button); muted is secondary text; info/success/warning/danger signal status. Bind it to a path ({"@path": "/x"}) or a string function call to change it at runtime; a bound value outside the list renders default.',
      })
    ),
    align: Type.Optional(
      StringEnum(TEXT_ALIGNS, {
        default: "start",
        description:
          "Horizontal text alignment (start, center, end); follows the writing direction. Default start.",
      })
    ),
    truncate: Type.Optional(
      Type.Boolean({
        default: false,
        description:
          "When true the text stays on one line, overflow ends with an ellipsis and the full text is shown as a tooltip. Default false.",
      })
    ),
    text: DynamicString({
      description: `The text content to display. While simple Markdown formatting is supported (i.e. without HTML, images, or links), utilizing dedicated UI components is generally preferred for a richer and more structured presentation. Supported: **bold**, *italic*, \`code\`, hard line breaks and bullet/numbered lists; links render as plain text, images and raw HTML are dropped. Bind to a path ({"@path": "/x"}) or use formatString to show data-model values. A text that is one Markdown heading line (# to #####, e.g. "## Orders") renders as a heading of that level (# largest); headings inside a longer text render as headings too.`,
    }),
    variant: Type.Optional(
      DynamicEnum(TEXT_VARIANTS, {
        default: "body",
        description:
          'A hint for the base text style: caption renders small muted text, body (default) renders a paragraph. Write a heading as Markdown in text (# to #####). Bind it to a path ({"@path": "/x"}) or a string function call to change it at runtime; a bound value outside the list renders body.',
      })
    ),
  },
  {
    description:
      "Displays a short piece of text: a heading, a body paragraph or a caption, with a small inline Markdown subset. Use Markdown for long formatted documents.",
  }
)

export type TextDef = Static<typeof TextProps>

export const schema = componentSchema(TextProps)
