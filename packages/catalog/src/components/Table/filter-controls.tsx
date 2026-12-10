/**
 * Filter-row and toolbar controls of the Table (catalog.md C36), ported from TSWebUI
 * `ts-table/ts-table-view.tsx` and `ts-table-toolbar.tsx` (origin/main): the debounced text
 * filter, the boolean Select, the combobox of distinct values and the global search input.
 * Fixes: the combobox texts come from the library strings (B4), its trigger is a real button and
 * the clear button is its sibling, so both are keyboard reachable.
 */

import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react"
import { cn } from "../../lib/cn"
import { renderIcon } from "../../runtime/icons"
import { useT } from "../../runtime/strings"
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "../../ui/command"
import { Input } from "../../ui/input"
import { Popover, PopoverContent, PopoverTrigger } from "../../ui/popover"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../ui/select"

/** Debounce of the column text filters (catalog.md C36). */
export const FILTER_DEBOUNCE_MS = 500

interface FilterControlProps {
  /** Accessible name: the column title. */
  readonly label: string
  /** Current filter value; `""` when inactive. */
  readonly value: string
  readonly onChange: (value: string) => void
}

interface DebouncedFilterInputProps extends FilterControlProps {
  /** Debounce in ms (default 500); 0 reports every keystroke (server mode debounces itself). */
  readonly debounceMs?: number
}

/**
 * Text filter: applied 500 ms after the last keystroke; Escape clears at once. A value set from
 * outside (predefined filters, clear all) replaces the local text.
 */
export function DebouncedFilterInput({
  label,
  value,
  onChange,
  debounceMs = FILTER_DEBOUNCE_MS,
}: DebouncedFilterInputProps): ReactNode {
  const [local, setLocal] = useState(value)
  const [seen, setSeen] = useState(value)
  if (seen !== value) {
    setSeen(value)
    setLocal(value)
  }
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange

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

  return (
    <Input
      data-slot="table-filter-input"
      aria-label={label}
      className="h-control-compact px-2 text-xs md:text-xs"
      value={local}
      onChange={(e) => {
        const next = e.target.value
        setLocal(next)
        cancel()
        if (debounceMs <= 0) {
          onChange(next)
          return
        }
        timer.current = setTimeout(() => {
          timer.current = null
          onChangeRef.current(next)
        }, debounceMs)
      }}
      onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key !== "Escape") return
        e.preventDefault()
        cancel()
        setLocal("")
        onChange("")
      }}
    />
  )
}

/** Boolean filter values: all, empty (`!*`), yes and no. */
const BOOLEAN_VALUES = ["all", "!*", "true", "false"] as const
const BOOLEAN_LABELS = {
  all: "table.all",
  "!*": "table.empty",
  true: "table.yes",
  false: "table.no",
} as const

/** Boolean filter: Vše / Prázdné / Ano / Ne, applied immediately. */
export function BooleanFilter({ label, value, onChange }: FilterControlProps): ReactNode {
  const t = useT()
  const current = (BOOLEAN_VALUES as readonly string[]).includes(value) ? value : "all"
  return (
    <Select value={current} onValueChange={(next) => onChange(next === "all" ? "" : next)}>
      <SelectTrigger
        data-slot="table-filter-boolean"
        aria-label={label}
        size="sm"
        className="h-control-compact w-full px-2 text-xs data-[size=sm]:h-control-compact"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {BOOLEAN_VALUES.map((v) => (
          <SelectItem key={v} value={v} className="text-xs">
            {t(BOOLEAN_LABELS[v])}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

interface ComboboxFilterProps extends FilterControlProps {
  /** The values offered, read when the list opens. */
  readonly getOptions: () => readonly string[]
}

/** Exact-match pick list of distinct values; choosing the current value clears it. */
export function ComboboxFilter({
  label,
  value,
  onChange,
  getOptions,
}: ComboboxFilterProps): ReactNode {
  const t = useT()
  const [open, setOpen] = useState(false)
  const options = open ? getOptions() : []
  return (
    <div data-slot="table-filter-combobox" className="flex w-full min-w-0 items-center gap-1">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            role="combobox"
            aria-label={label}
            aria-haspopup="listbox"
            aria-expanded={open}
            className={cn(
              "flex h-control-compact min-w-0 flex-1 cursor-pointer items-center justify-between gap-1 rounded-md border border-input bg-background px-2 text-xs font-normal shadow-xs",
              "focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
            )}
          >
            <span
              className={cn("flex-1 truncate text-left", value === "" && "text-muted-foreground")}
            >
              {value === "" ? "…" : value}
            </span>
            {renderIcon("expandMore", { size: 12, className: "shrink-0 opacity-50" })}
          </button>
        </PopoverTrigger>
        <PopoverContent className="w-[200px] p-0" align="start">
          <Command>
            <CommandInput placeholder={t("table.filterSearch")} className="h-control-sm text-xs" />
            <CommandList>
              <CommandEmpty className="py-2 text-center text-xs text-muted-foreground italic">
                {t("table.filterNoValues")}
              </CommandEmpty>
              <CommandGroup>
                {options.map((option, index) => (
                  <CommandItem
                    key={option}
                    value={String(index)}
                    keywords={[option]}
                    className="text-xs"
                    onSelect={() => {
                      onChange(option === value ? "" : option)
                      setOpen(false)
                    }}
                  >
                    {renderIcon("check", {
                      size: 12,
                      className: cn("mr-2", option === value ? "opacity-100" : "opacity-0"),
                    })}
                    {option}
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {value !== "" && (
        <button
          type="button"
          data-clear=""
          aria-label={t("form.clear")}
          className="shrink-0 cursor-pointer rounded-sm p-1 text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
          onClick={() => onChange("")}
        >
          {renderIcon("close", { size: 12 })}
        </button>
      )}
    </div>
  )
}

interface SearchInputProps {
  readonly value: string
  readonly onChange: (value: string) => void
  /** Placeholder and accessible name (`searchPlaceholder`); the library text when absent. */
  readonly placeholder?: string | undefined
  /** Width classes of the wrapper; default pushed right and at most 20rem (the Table's own toolbar). */
  readonly className?: string | undefined
}

/** Global search: applied on every keystroke (client mode); Escape clears it. */
export function TableSearchInput({
  value,
  onChange,
  placeholder,
  className = "ml-auto w-full max-w-xs",
}: SearchInputProps): ReactNode {
  const t = useT()
  const text = placeholder ?? t("table.search")
  return (
    <div data-slot="table-search" className={cn("relative", className)}>
      {renderIcon("search", {
        size: 16,
        className:
          "pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted-foreground",
      })}
      <Input
        type="text"
        placeholder={text}
        aria-label={text}
        className="h-control pl-8"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return
          e.preventDefault()
          onChange("")
        }}
      />
    </div>
  )
}
