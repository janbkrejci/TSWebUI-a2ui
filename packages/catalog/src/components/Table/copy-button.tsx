/**
 * Table cell copy button (catalog.md C36 T7), ported from TSWebUI `ts-table/columns.tsx`
 * `CopyButton` (origin/main). B42 fixed: the accessible name is the library string
 * `table.copyToClipboard` (cs and en), not an English default.
 */
import {
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react"
import { cn } from "../../lib/cn"
import { copyTextToClipboard } from "../../runtime/clipboard"
import { renderIcon } from "../../runtime/icons"
import { Button } from "../../ui/button"

/** How long the check icon stays after a successful copy (as TS). */
export const COPIED_MS = 1500

export interface CopyButtonProps {
  /** The raw cell value as text (TS copies `String(value)`, not the formatted text). */
  readonly text: string
  readonly label: string
  /** `copyOnly` cells show the button always; `canBeCopied` ones on row hover and focus. */
  readonly alwaysVisible?: boolean
}

export function CopyButton({ text, label, alwaysVisible = false }: CopyButtonProps): ReactNode {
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

  const onClick = (e: MouseEvent): void => {
    // The copy never counts as a row or a link click.
    e.stopPropagation()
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
      data-slot="table-copy"
      data-copied={copied ? "true" : "false"}
      aria-label={label}
      // Stays in the tab order; focus-visible shows it for keyboard users (as the B30 fix).
      className={cn(
        "shrink-0 transition-opacity focus-visible:opacity-100",
        !alwaysVisible && "opacity-0 group-hover/row:opacity-100"
      )}
      onClick={onClick}
      onKeyDown={(e: KeyboardEvent) => e.stopPropagation()}
    >
      {renderIcon(copied ? "check" : "contentCopy", {
        size: 14,
        className: copied ? "text-success" : undefined,
      })}
    </Button>
  )
}
