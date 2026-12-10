/**
 * Toolbar (catalog.md C51): one row above a list. Leading `children`, a search input
 * that takes the free width, trailing `end` items; it never wraps.
 *
 * Inside a Table's `toolbar` slot it reads `TableToolbarContext`: without an own `search` it shows
 * the table's search input in the search position, it appends the table's controls after `end`,
 * and while rows are selected for the bulk menu it shows only the table's selection bar, at the
 * same height, so nothing below moves.
 */
import type { WidgetProps } from "@tswebui/renderer/react"
import { TOOLBAR_SEARCH_DEBOUNCE_MS } from "@tswebui/schemas/components/Toolbar/constants"
import type { ToolbarDef } from "@tswebui/schemas/components/Toolbar/schema"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { cn } from "../../lib/cn"
import { renderIcon } from "../../runtime/icons"
import { useT } from "../../runtime/strings"
import { Input } from "../../ui/input"
import { useTableToolbar } from "../Table/toolbar-context"

/** The row: one line, the controls at their own width. */
const ROW_CLASSES = "flex min-h-control min-w-0 flex-nowrap items-center gap-2"
/**
 * A field child with `hideLabel` keeps empty label and message slots for form rows; in the toolbar
 * they would make it taller than a control, so empty ones are dropped.
 */
const FIELD_SLOTS = "[&_[data-field]>div:empty]:hidden"
/** The search position: it takes the free width between a minimum and a maximum. */
export const TOOLBAR_SEARCH_CLASSES = "min-w-[12rem] max-w-[32rem] flex-1"

function labelOf(value: unknown): string | null {
  if (value === null || typeof value !== "object") return null
  const text = (value as { label?: unknown }).label
  return typeof text === "string" && text !== "" ? text : null
}

interface SearchProps {
  readonly value: string
  readonly placeholder: string
  readonly onInput: (text: string) => void
  /** Fires the search now (Enter, clear) or after the debounce (typing). */
  readonly onSearch: (text: string) => void
}

/** The search input: magnifier inside, `type=search`, a clear button while it holds text. */
function ToolbarSearch({ value, placeholder, onInput, onSearch }: SearchProps): ReactNode {
  const t = useT()
  // Mirror state (X6): typing changes it locally, an external change always wins.
  const [text, setText] = useState(value)
  const [seen, setSeen] = useState(value)
  if (seen !== value) {
    setSeen(value)
    setText(value)
  }
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const cancel = (): void => {
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = null
  }
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current)
      timer.current = null
    },
    []
  )

  const change = (next: string): void => {
    setText(next)
    setSeen(next)
    onInput(next)
  }
  const now = (next: string): void => {
    cancel()
    onSearch(next)
  }
  const clear = (): void => {
    change("")
    now("")
    inputRef.current?.focus()
  }

  return (
    <div data-slot="toolbar-search" className={cn("relative", TOOLBAR_SEARCH_CLASSES)}>
      {renderIcon("search", {
        size: 16,
        className:
          "pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted-foreground",
      })}
      <Input
        ref={inputRef}
        type="search"
        placeholder={placeholder}
        aria-label={placeholder}
        className="h-control pr-8 pl-8 [&::-webkit-search-cancel-button]:hidden"
        value={text}
        onChange={(e) => {
          const next = e.target.value
          change(next)
          cancel()
          timer.current = setTimeout(() => {
            timer.current = null
            onSearch(next)
          }, TOOLBAR_SEARCH_DEBOUNCE_MS)
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault()
            now(text)
          } else if (e.key === "Escape" && text !== "") {
            e.preventDefault()
            change("")
            now("")
          }
        }}
      />
      {text !== "" && (
        <button
          type="button"
          data-slot="toolbar-search-clear"
          aria-label={t("toolbar.clearSearch")}
          className={cn(
            "absolute top-1/2 right-1.5 inline-flex size-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-sm text-muted-foreground hover:bg-accent hover:text-accent-foreground",
            "focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
          )}
          onClick={clear}
        >
          {renderIcon("close", { size: 14 })}
        </button>
      )}
    </div>
  )
}

/** One item of `children` or `end`: kept at its own width. */
function items(nodes: readonly ReactNode[], slot: string): ReactNode {
  if (nodes.length === 0) return null
  return (
    <div data-slot={slot} className="flex shrink-0 items-center gap-2">
      {nodes}
    </div>
  )
}

/** Toolbar (C51): leading items, a growing search, trailing items; one row. */
export function Toolbar({ props, api }: WidgetProps<ToolbarDef>): ReactNode {
  const t = useT()
  const table = useTableToolbar()
  const label = labelOf((props as { accessibility?: unknown }).accessibility)
  const hasSearch = api.isBound("search")
  const rawSearch: unknown = props.search
  const searchValue = typeof rawSearch === "string" ? rawSearch : ""
  const placeholder =
    typeof props.searchPlaceholder === "string" && props.searchPlaceholder !== ""
      ? props.searchPlaceholder
      : t("toolbar.search")

  const rootProps = {
    role: "toolbar",
    "data-slot": "toolbar",
    "aria-label": label ?? undefined,
    className: cn(ROW_CLASSES, FIELD_SLOTS),
  } as const

  if (table !== null && table.selection !== null) {
    return (
      <div {...rootProps} data-selection="true">
        {table.selection}
      </div>
    )
  }

  const own = hasSearch ? (
    <ToolbarSearch
      value={searchValue}
      placeholder={placeholder}
      onInput={(text) => api.write("search", text)}
      onSearch={(text) => {
        if (props.searchAction !== undefined) {
          void api.dispatch(props.searchAction, { context: { search: text.trim() } })
        }
      }}
    />
  ) : null
  const tableSearch =
    own === null && table?.search != null ? (
      <div data-slot="toolbar-search" className={TOOLBAR_SEARCH_CLASSES}>
        {table.search}
      </div>
    ) : null
  const search = own ?? tableSearch

  return (
    <div {...rootProps}>
      {items(api.renderChildren(props.children), "toolbar-start")}
      {search ?? <div aria-hidden="true" className="flex-1" />}
      {items(api.renderChildren(props.end), "toolbar-end")}
      {table?.controls != null && table.controls !== false ? (
        <div data-slot="toolbar-table-controls" className="flex shrink-0 items-center gap-2">
          {table.controls}
        </div>
      ) : null}
    </div>
  )
}
