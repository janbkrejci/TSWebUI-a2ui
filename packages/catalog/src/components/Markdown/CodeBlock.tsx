import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react"
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter"
import { oneDark } from "react-syntax-highlighter/dist/esm/styles/prism"
// The light theme meets WCAG AA token contrast (prism oneLight does not, e.g. #50a14f on #fafafa).
import a11yOneLight from "react-syntax-highlighter/dist/esm/styles/prism/a11y-one-light"
import { copyTextToClipboard } from "../../runtime/clipboard"
import { renderIcon } from "../../runtime/icons"
import type { AppTheme } from "../../runtime/theme"
import { Button } from "../../ui/button"

const COPIED_MS = 2000

type CodeTheme = Readonly<Record<string, CSSProperties>>

/** The colours of a Prism theme with the font of the token `--font-mono` instead of its own. */
function withMonoFont(theme: CodeTheme): Record<string, CSSProperties> {
  const font = { fontFamily: "var(--font-mono)" }
  const [code, pre] = ['code[class*="language-"]', 'pre[class*="language-"]'] as const
  return { ...theme, [code]: { ...theme[code], ...font }, [pre]: { ...theme[pre], ...font } }
}

const CODE_THEMES = { light: withMonoFont(a11yOneLight), dark: withMonoFont(oneDark) } as const

type CopyButtonProps = { readonly text: string; readonly label: string }

/** Copy button: always focusable, visible on hover and focus-visible (B30 fixed). */
function CopyButton({ text, label }: CopyButtonProps): ReactNode {
  const [copied, setCopied] = useState(false)
  const mounted = useRef(true)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      clearTimeout(timer.current)
    }
  }, [])

  const onClick = () => {
    void copyTextToClipboard(text).then((ok) => {
      if (!ok || !mounted.current) return
      setCopied(true)
      clearTimeout(timer.current)
      timer.current = setTimeout(() => {
        if (mounted.current) setCopied(false)
      }, COPIED_MS)
    })
  }

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-xs"
      aria-label={label}
      data-copied={copied ? "true" : "false"}
      className="absolute end-2 top-2 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
      onClick={onClick}
    >
      {renderIcon(copied ? "check" : "contentCopy", { size: 12 })}
    </Button>
  )
}

export type CodeBlockProps = {
  readonly language: string
  readonly code: string
  readonly theme: AppTheme
  readonly copyLabel: string
}

/** Prism-highlighted fenced code block; the code theme follows the app theme (B30 fixed). */
export function CodeBlock({ language, code, theme, copyLabel }: CodeBlockProps): ReactNode {
  return (
    <div
      data-slot="markdown-code"
      data-code-theme={theme}
      className="not-prose group relative my-4"
    >
      <CopyButton text={code} label={copyLabel} />
      <SyntaxHighlighter
        language={language}
        style={CODE_THEMES[theme]}
        PreTag="pre"
        className="!m-0 rounded-md text-sm"
      >
        {code}
      </SyntaxHighlighter>
    </div>
  )
}
