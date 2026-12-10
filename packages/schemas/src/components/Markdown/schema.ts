import { type Static, Type } from "typebox"
import { componentSchema, DynamicString } from "../../schema/common"

/** Props of Markdown (catalog.md C06): one required `content` string. */
export const MarkdownProps = Type.Object(
  {
    component: Type.Literal("Markdown"),
    content: DynamicString({
      description:
        'GitHub-flavoured Markdown to render as a formatted document: headings, paragraphs, emphasis, lists, task lists, tables, block quotes, links and fenced code blocks (```lang highlights the code and adds a copy button). Links open in a new tab. Raw HTML is not rendered and unsafe URLs (e.g. javascript:) are removed. Bind to a path ({"@path": "/doc"}) to show data-model text.',
    }),
  },
  {
    description:
      "Displays a long formatted Markdown (GFM) document, e.g. help text, a report or release notes. Read-only. Use Text for short labels and headings.",
  }
)

export type MarkdownDef = Static<typeof MarkdownProps>

export const schema = componentSchema(MarkdownProps)
