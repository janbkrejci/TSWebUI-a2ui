import { type ComponentProps, createContext, type ReactNode, useContext, useId } from "react"
import ReactMarkdown, { type Components } from "react-markdown"
import remarkGfm from "remark-gfm"
import type { AppTheme } from "../../runtime/theme"
import { CodeBlock } from "./CodeBlock"
import { codeLanguage, type HastNode, hastText } from "./content"

export type MarkdownRenderProps = {
  readonly content: string
  readonly codeTheme: AppTheme
  readonly copyLabel: string
}

const REMARK_PLUGINS = [remarkGfm]

/** Id of the enclosing GFM task-list item, which names its checkbox. */
const TaskItemContext = createContext<string | undefined>(undefined)

function TaskItem({ children, ...rest }: ComponentProps<"li">): ReactNode {
  const id = useId()
  return (
    <li {...rest} id={id}>
      <TaskItemContext value={id}>{children}</TaskItemContext>
    </li>
  )
}

/** GFM task-list checkbox, named by its list item's text (axe `label`). */
function TaskCheckbox(props: ComponentProps<"input">): ReactNode {
  const itemId = useContext(TaskItemContext)
  return <input {...props} aria-labelledby={itemId} />
}

/**
 * Lazy chunk of the Markdown component. Raw HTML stays inert text and unsafe URLs are removed by
 * react-markdown's defaults (no rehype-raw, default urlTransform).
 */
export default function MarkdownRender({
  content,
  codeTheme,
  copyLabel,
}: MarkdownRenderProps): ReactNode {
  const components: Components = {
    a: ({ href, children }) => (
      <a href={href} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    ),
    li: ({ node: _node, className, children, ...rest }) =>
      typeof className === "string" && className.split(" ").includes("task-list-item") ? (
        <TaskItem className={className} {...rest}>
          {children}
        </TaskItem>
      ) : (
        <li className={className} {...rest}>
          {children}
        </li>
      ),
    input: ({ node: _node, ...rest }) =>
      rest.type === "checkbox" ? <TaskCheckbox {...rest} /> : <input {...rest} />,
    // Overriding `pre` (not `code`) keeps the block markup valid: no <div> inside <pre>.
    pre: ({ node, children }) => {
      const child = (node as HastNode | undefined)?.children?.find((c) => c.type === "element")
      const language = child?.tagName === "code" ? codeLanguage(child.properties?.className) : null
      if (child === undefined || language === null) return <pre>{children}</pre>
      return (
        <CodeBlock
          language={language}
          code={hastText(child).replace(/\n$/, "")}
          theme={codeTheme}
          copyLabel={copyLabel}
        />
      )
    },
  }
  return (
    <ReactMarkdown remarkPlugins={REMARK_PLUGINS} components={components}>
      {content}
    </ReactMarkdown>
  )
}
