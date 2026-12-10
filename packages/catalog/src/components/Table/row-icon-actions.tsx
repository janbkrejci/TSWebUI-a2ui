/**
 * The icon action buttons of a Table row (G7, the `rowActions` prop; Omnibus DataTable
 * `rowActions`). One ghost icon button per item; `label` is its accessible name and native
 * tooltip (a Radix tooltip per row would cost too much on large tables, R5).
 */

import type { ToneT } from "@tswebui/schemas/schema/common"
import { memo, type ReactNode } from "react"
import { renderIcon } from "../../runtime/icons"
import { Button } from "../../ui/button"
import type { ResolvedRowAction } from "./row-actions"

/** Icon colour per tone (tokens only, X9). */
const TONE_CLASSES: Readonly<Record<ToneT, string>> = {
  neutral: "",
  info: "text-info",
  success: "text-success",
  warning: "text-warning",
  danger: "text-destructive",
}

export const RowIconActions = memo(function RowIconActions({
  items,
  rowIndex,
  onAction,
}: {
  readonly items: readonly ResolvedRowAction[]
  readonly rowIndex: number
  readonly onAction: (rowIndex: number, actionIndex: number) => void
}): ReactNode {
  return (
    <div className="flex items-center justify-end gap-1">
      {items.map((item, i) => (
        <Button
          key={i}
          type="button"
          variant="ghost"
          size="icon-sm"
          data-slot="table-row-action"
          aria-label={item.label}
          title={item.label}
          className={item.tone === undefined ? undefined : TONE_CLASSES[item.tone]}
          onClick={(e) => {
            // The row's own click fires rowAction; an action button is not a row click.
            e.stopPropagation()
            onAction(rowIndex, i)
          }}
        >
          {renderIcon(item.icon, { size: 16 })}
        </Button>
      ))}
    </div>
  )
})
