/**
 * The row ⋮ menu and the bulk menu of Table (catalog.md C36 T4), ported from TSWebUI `columns.tsx`
 * (actions column) and `ts-table-view.tsx` (the bulk menu, now in the toolbar's selection bar).
 */

import type { ToneT } from "@tswebui/schemas/schema/common"
import { memo, type ReactNode, type SyntheticEvent } from "react"
import { renderIcon } from "../../runtime/icons"
import { useT } from "../../runtime/strings"
import { Button } from "../../ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "../../ui/dropdown-menu"
import type { ResolvedMenuItem } from "./row-actions"

/** Item text colour per tone (tokens only, X9); danger uses the destructive item variant. */
const TONE_CLASSES: Readonly<Record<ToneT, string>> = {
  neutral: "",
  info: "text-info",
  success: "text-success",
  warning: "text-warning",
  danger: "",
}

/**
 * React events bubble through the Radix portal, so a click or a key in the menu would reach the
 * row and fire `rowAction` (TS stops the click the same way).
 */
const stop = (e: SyntheticEvent): void => e.stopPropagation()

function MenuItems({
  items,
  onSelect,
}: {
  readonly items: readonly ResolvedMenuItem[]
  readonly onSelect: (id: string) => void
}): ReactNode {
  return items.map((item) => (
    <DropdownMenuItem
      key={item.id}
      variant={item.tone === "danger" ? "destructive" : "default"}
      className={item.tone === undefined ? undefined : TONE_CLASSES[item.tone]}
      onSelect={() => onSelect(item.id)}
    >
      {renderIcon(item.icon, { size: 16 })}
      <span>{item.label}</span>
    </DropdownMenuItem>
  ))
}

function MenuTrigger({ label }: { readonly label: string }): ReactNode {
  return (
    <DropdownMenuTrigger asChild>
      <Button variant="ghost" className="size-control-sm p-0">
        <span className="sr-only">{label}</span>
        {renderIcon("moreVert", { size: 16 })}
      </Button>
    </DropdownMenuTrigger>
  )
}

export interface RowMenuProps {
  readonly items: readonly ResolvedMenuItem[]
  /** Index of the row in the resolved rows, passed back to `onSelect`. */
  readonly rowIndex: number
  /** Stable callback (the menu is memoised). */
  readonly onSelect: (rowIndex: number, id: string) => void
}

/** The per-row ⋮ menu; memoised, there is one per body row (R5). */
export const RowMenu = memo(function RowMenu({
  items,
  rowIndex,
  onSelect,
}: RowMenuProps): ReactNode {
  const t = useT()
  return (
    <div data-slot="table-row-menu" className="flex justify-center" onClick={stop} onKeyDown={stop}>
      <DropdownMenu>
        <MenuTrigger label={t("table.openMenu")} />
        <DropdownMenuContent align="end">
          <DropdownMenuLabel>{t("table.actions")}</DropdownMenuLabel>
          <MenuItems items={items} onSelect={(id) => onSelect(rowIndex, id)} />
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
})

export interface BulkMenuProps {
  readonly items: readonly ResolvedMenuItem[]
  readonly onSelect: (id: string) => void
}

/**
 * The menu for the selected rows, in the toolbar's selection bar: a labelled
 * "Bulk actions" button whose menu holds the items.
 */
export function BulkMenu({ items, onSelect }: BulkMenuProps): ReactNode {
  const t = useT()
  return (
    <div data-slot="table-bulk-menu" className="flex" onClick={stop} onKeyDown={stop}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="sm" className="h-control gap-2">
            {t("table.bulkActions")}
            {renderIcon("chevronDown", { size: 16 })}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <MenuItems items={items} onSelect={onSelect} />
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
