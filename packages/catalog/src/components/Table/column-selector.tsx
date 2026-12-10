/**
 * The column selector of Table (catalog.md C36 T5), ported from TSWebUI `ts-table-toolbar.tsx`
 * (origin/main): a panel with an autofocused search, one checkbox per data column in the
 * displayed order, a filter icon on filtered columns and "Clear all filters".
 *
 * TS used a dropdown menu, but ARIA lets a menu own items only, and the search textbox inside it
 * fails axe (aria-required-children). The port is a popover dialog labelled "View columns" with
 * the search, the clear button and `role="checkbox"` options, keeping the TS look and keys.
 */

import {
  type KeyboardEvent,
  type ReactNode,
  type SyntheticEvent,
  useId,
  useRef,
  useState,
} from "react"
import { cn } from "../../lib/cn"
import { renderIcon } from "../../runtime/icons"
import { useLocale } from "../../runtime/locale"
import { useT } from "../../runtime/strings"
import { Button } from "../../ui/button"
import { Input } from "../../ui/input"
import { Popover, PopoverContent, PopoverTrigger } from "../../ui/popover"
import { selectorColumns } from "./column-layout"

/** One data column as the selector shows it. */
export interface SelectorColumn {
  readonly key: string
  readonly title: string
  readonly visible: boolean
  readonly unhideable: boolean
  readonly unshowable: boolean
  readonly filtered: boolean
}

export interface ColumnSelectorProps {
  /** Every data column, in declared order. */
  readonly columns: readonly SelectorColumn[]
  /** The column order state (ids); the list follows it. */
  readonly order: readonly string[]
  readonly onToggle: (key: string, visible: boolean) => void
  /** Shows "Clear all filters". */
  readonly canClear: boolean
  readonly onClearAll: () => void
}

/** React events bubble through the Radix portal; keep them inside the panel (as `menus.tsx`). */
const stop = (e: SyntheticEvent): void => e.stopPropagation()

const OPTION_CLASSES =
  "relative flex w-full cursor-default items-center gap-2 rounded-sm py-1.5 pr-2 pl-8 text-left text-sm outline-hidden select-none hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:text-accent-foreground disabled:pointer-events-none disabled:opacity-50"

export function ColumnSelector({
  columns,
  order,
  onToggle,
  canClear,
  onClearAll,
}: ColumnSelectorProps): ReactNode {
  const t = useT()
  const locale = useLocale()
  const labelId = useId()
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState("")
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const shown = selectorColumns(columns, order, search, locale)

  /** Enabled options in display order. */
  const options = (): HTMLElement[] => [
    ...(listRef.current?.querySelectorAll<HTMLElement>('[role="checkbox"]:not(:disabled)') ?? []),
  ]

  // ArrowDown/ArrowUp walk the search and the enabled options (menu-like keys, as the TS menu).
  const onListKeyDown = (e: KeyboardEvent<HTMLElement>): void => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return
    const items = options()
    const index = items.indexOf(e.target as HTMLElement)
    const next =
      e.key === "ArrowDown" ? items[index + 1] : index <= 0 ? inputRef.current : items[index - 1]
    if (next != null) {
      e.preventDefault()
      next.focus()
    }
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) setSearch("")
      }}
    >
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="h-control gap-2"
          data-slot="table-column-selector"
        >
          {renderIcon("settings", { size: 16 })}
          {t("table.columns")}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-[220px] p-1"
        aria-labelledby={labelId}
        data-slot="table-column-panel"
        onClick={stop}
        onKeyDown={stop}
        onOpenAutoFocus={(e) => {
          // The search takes the focus on open (TS autofocus).
          e.preventDefault()
          inputRef.current?.focus()
        }}
        onEscapeKeyDown={(e) => {
          // The first Escape clears the search; only then the panel closes (TS).
          if (search !== "") {
            e.preventDefault()
            setSearch("")
          }
        }}
      >
        <div id={labelId} className="px-2 py-1.5 text-sm font-label">
          {t("table.viewColumns")}
        </div>
        <div className="-mx-1 my-1 h-px bg-border" />
        {canClear && (
          <>
            <button
              type="button"
              data-slot="table-clear-filters"
              className={cn(
                "flex w-full cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm text-destructive outline-hidden",
                "hover:bg-destructive/10 focus-visible:bg-destructive/10"
              )}
              onClick={() => {
                onClearAll()
                inputRef.current?.focus()
              }}
            >
              {renderIcon("cancel", { size: 14, className: "shrink-0" })}
              {t("table.clearAllFilters")}
            </button>
            <div className="-mx-1 my-1 h-px bg-border" />
          </>
        )}
        <div className="px-2 pb-1.5">
          <Input
            ref={inputRef}
            data-slot="table-column-search"
            className="h-control-compact text-xs"
            placeholder={t("table.searchColumns")}
            aria-label={t("table.searchColumns")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.preventDefault()
              if (e.key === "ArrowDown") {
                const first = options()[0]
                if (first !== undefined) {
                  e.preventDefault()
                  first.focus()
                }
              }
            }}
          />
        </div>
        <div
          ref={listRef}
          role="group"
          aria-labelledby={labelId}
          className="max-h-[300px] overflow-y-auto"
          onKeyDown={onListKeyDown}
        >
          {shown.map((col) => {
            const disabled = col.unhideable || col.unshowable
            return (
              <button
                key={col.key}
                type="button"
                role="checkbox"
                aria-checked={col.visible}
                data-slot="table-column-option"
                data-key={col.key}
                disabled={disabled}
                className={cn(OPTION_CLASSES, col.unshowable && "opacity-50")}
                onClick={() => {
                  if (!disabled) onToggle(col.key, !col.visible)
                }}
              >
                <span className="pointer-events-none absolute left-2 flex size-3.5 items-center justify-center">
                  {col.visible && renderIcon("check", { size: 16 })}
                </span>
                <span className="flex-1 truncate">{col.title}</span>
                {col.filtered && (
                  <span data-slot="table-column-filtered" aria-hidden="true" className="ml-auto">
                    {renderIcon("filter", { size: 12, className: "shrink-0 text-primary" })}
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </PopoverContent>
    </Popover>
  )
}
