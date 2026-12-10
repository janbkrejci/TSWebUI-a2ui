import type { JsonValue } from "@tswebui/protocol/types"
import type { WidgetProps } from "@tswebui/renderer/react"
import type { MultiSelectDef } from "@tswebui/schemas/components/MultiSelect/schema"
import { type KeyboardEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react"
import { FieldShell } from "../../field/FieldShell"
import { useFieldKeys } from "../../field/keys"
import { useField } from "../../field/useField"
import { cn } from "../../lib/cn"
import { renderIcon } from "../../runtime/icons"
import { useT } from "../../runtime/strings"
import { Badge } from "../../ui/badge"
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "../../ui/command"
import { Popover, PopoverAnchor, PopoverContent } from "../../ui/popover"
import { type NormalizedOption, normalizeOptions } from "../Select/Select"

/** cmdk value of the custom "+ text" item; option items use their index. */
const CUSTOM = "__custom__"

const warned = new Set<string>()

function warnOnce(key: string, message: string): void {
  if (warned.has(key)) return
  warned.add(key)
  console.warn(message)
}

function toText(value: unknown): string {
  if (typeof value === "string") return value
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  return ""
}

/** Text of a selected value: its option label, otherwise the raw value. */
function chipLabel(value: JsonValue, options: readonly NormalizedOption[]): string {
  const option = options.find((o) => o.value === value)
  if (option !== undefined) return option.label
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value)
  }
  return JSON.stringify(value)
}

/** Case-insensitive substring match on the item keywords (the option label). */
function filterItems(value: string, search: string, keywords?: string[]): number {
  const haystack = (keywords ?? [value]).join(" ").toLowerCase()
  return haystack.includes(search.toLowerCase()) ? 1 : 0
}

/**
 * MultiSelect (C26): a chips trigger with a Popover + cmdk list over `options`. A port of TSWebUI
 * `ts-form/widgets/multi-select-widget.tsx`.
 *
 * Values keep their JSON type and membership is strict (`===`). Each toggle writes the whole
 * array and commits. The first Escape clears the search, the second closes the list. `allowCustom`
 * offers a "+ text" item when the search matches no option. Fixes: chip remove is a named
 * `<button>` (B15); cmdk items are keyed by index with the label as keywords (B16).
 */
export function MultiSelect({ props, def, api }: WidgetProps<MultiSelectDef>): ReactNode {
  const t = useT()
  const where = `${api.surfaceId}/${api.componentId}`

  const f = useField<HTMLDivElement>({
    api,
    def,
    props: {
      label: toText(props.label),
      required: props.required === true,
      disabled: props.disabled === true,
      readOnly: props.readOnly === true,
      hint: typeof props.hint === "string" ? props.hint : undefined,
      error: typeof props.error === "string" ? props.error : undefined,
      hideLabel: props.hideLabel === true,
      autofocus: props.autofocus === true,
      excludeFromSubmit: props.excludeFromSubmit === true,
      visible: (props as { visible?: unknown }).visible !== false,
      changeAction: props.changeAction,
    },
  })

  const rawOptions: unknown = props.options
  const optionsKey = JSON.stringify(rawOptions ?? null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: options are keyed by their JSON so a re-resolved but equal array keeps the memo.
  const options = useMemo(() => normalizeOptions(rawOptions), [optionsKey])
  useEffect(() => {
    if (rawOptions !== undefined && !Array.isArray(rawOptions)) {
      warnOnce(`${where}/options`, `[a2ui] MultiSelect #${where}: options is not an array`)
      return
    }
    normalizeOptions(rawOptions, (index) =>
      warnOnce(
        `${where}/options/${index}`,
        `[a2ui] MultiSelect #${where}: option ${index} has no string, number or boolean value, skipped`
      )
    )
  }, [rawOptions, where])

  // Mirror state (X6): a literal value changes locally, an external change always wins.
  const external: JsonValue[] = Array.isArray(props.value) ? (props.value as JsonValue[]) : []
  const externalKey = JSON.stringify(external)
  const [current, setCurrent] = useState<JsonValue[]>(external)
  const [seenExternal, setSeenExternal] = useState(externalKey)
  if (externalKey !== seenExternal) {
    setSeenExternal(externalKey)
    setCurrent(external)
  }
  const currentRef = useRef(current)
  currentRef.current = current

  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState("")
  const openRef = useRef(false)
  openRef.current = open
  const inputRef = useRef<HTMLInputElement | null>(null)

  const keys = useFieldKeys(f, api, {
    enterAction: props.enterAction,
    enterBehavior: "none",
    escapeAction: props.escapeAction,
    getValue: () => currentRef.current,
  })

  const locked = f.readOnly || f.disabled
  const contentId = `${f.ids.control}-popover`
  const listLabel = f.label || t("form.selectPlaceholder")
  const valueId = `${f.ids.control}-value`
  // A <label for> does not name a div; reference the label (or the shown text without a label).
  const labelledBy = f.label === "" ? valueId : f.hideLabel ? undefined : f.ids.label

  const write = (next: JsonValue[]): void => {
    if (locked) return
    setCurrent(next)
    currentRef.current = next
    api.write("value", next)
    f.onEdit()
    void f.commit(next)
  }

  const isSelected = (value: JsonValue): boolean => current.some((c) => c === value)

  const toggle = (option: NormalizedOption): void => {
    if (option.disabled) return
    const now = currentRef.current
    write(
      now.some((c) => c === option.value)
        ? now.filter((c) => c !== option.value)
        : [...now, option.value]
    )
  }

  const remove = (index: number): void => {
    write(currentRef.current.filter((_, i) => i !== index))
    // The chip button unmounts; keep focus on the field.
    f.elementRef.current?.focus()
  }

  const setOpenSafe = (next: boolean): void => {
    if (locked && next) return
    setOpen(next)
    openRef.current = next
    if (!next) {
      setSearch("")
      // Checks become visible once the list closes.
      f.onBlur()
    }
  }

  const trimmed = search.trim()
  const needle = search.toLowerCase()
  const matches = trimmed !== "" && options.some((o) => o.label.toLowerCase().includes(needle))
  const showCustom = props.allowCustom === true && trimmed !== "" && !matches && !locked

  const addCustom = (): void => {
    const now = currentRef.current
    if (!now.some((c) => c === trimmed)) write([...now, trimmed])
    setOpenSafe(false)
  }

  const onTriggerKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    // Keys on a chip remove button are not the trigger's.
    if (e.target !== e.currentTarget) return
    if (e.key === "Enter" && props.enterAction === undefined) {
      e.preventDefault()
      if (!locked) setOpenSafe(!openRef.current)
      return
    }
    if (e.key === " ") {
      e.preventDefault()
      if (!locked) setOpenSafe(!openRef.current)
      return
    }
    keys.onKeyDown(e)
  }

  const onTriggerBlur = (): void => {
    if (!openRef.current) f.onBlur()
  }

  return (
    <FieldShell field={f}>
      <Popover open={open} onOpenChange={setOpenSafe} modal>
        <PopoverAnchor asChild>
          <div
            ref={f.elementRef}
            {...f.controlProps}
            role="combobox"
            aria-haspopup="listbox"
            aria-expanded={open}
            aria-controls={open ? contentId : undefined}
            aria-labelledby={labelledBy}
            aria-readonly={f.readOnly ? true : undefined}
            aria-disabled={f.disabled ? true : undefined}
            tabIndex={f.disabled ? -1 : 0}
            onClick={() => {
              if (!locked) setOpenSafe(!openRef.current)
            }}
            onKeyDown={onTriggerKeyDown}
            onBlur={onTriggerBlur}
            className={cn(
              "flex min-h-control w-full items-center justify-between rounded-md border border-input bg-background px-3 py-1.5 text-sm shadow-xs",
              "focus-visible:border-ring focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
              !locked && "cursor-pointer hover:bg-accent dark:hover:bg-input/30",
              f.invalid && "border-destructive",
              f.disabled && "pointer-events-none opacity-50",
              f.readOnly && "cursor-default"
            )}
          >
            <div id={valueId} className="flex flex-wrap gap-1">
              {current.length > 0 ? (
                current.map((value, i) => {
                  const label = chipLabel(value, options)
                  return (
                    <Badge key={`${i}`} variant="secondary" data-chip="">
                      {label}
                      {!locked && (
                        <button
                          type="button"
                          aria-label={t("form.removeItem", { label })}
                          className="ml-0.5 inline-flex cursor-pointer items-center rounded-sm hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                          onClick={(e) => {
                            e.stopPropagation()
                            remove(i)
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault()
                              e.stopPropagation()
                              remove(i)
                            }
                          }}
                        >
                          {renderIcon("close", { size: 12 })}
                        </button>
                      )}
                    </Badge>
                  )
                })
              ) : (
                <span className="text-muted-foreground">
                  {toText(props.placeholder) || t("form.selectPlaceholder")}
                </span>
              )}
            </div>
            {!f.readOnly &&
              renderIcon("chevronDown", { size: 16, className: "ml-2 shrink-0 opacity-50" })}
          </div>
        </PopoverAnchor>
        <PopoverContent
          id={contentId}
          aria-label={listLabel}
          align="start"
          className="w-max min-w-(--radix-popover-trigger-width) max-w-[min(24rem,var(--radix-popover-content-available-width))] p-0"
          onOpenAutoFocus={(e) => {
            e.preventDefault()
            inputRef.current?.focus()
          }}
          onCloseAutoFocus={(e) => {
            // An Anchor is not a Radix Trigger: return focus to the field by hand.
            e.preventDefault()
            f.elementRef.current?.focus()
          }}
          onEscapeKeyDown={(e) => {
            // Two-stage Escape: the first clears the search, the second closes.
            if (search !== "") {
              e.preventDefault()
              setSearch("")
            }
          }}
          onInteractOutside={(e) => {
            // A pointerdown on the trigger would close and its click reopen the list.
            const target = e.target
            if (target instanceof Node && f.elementRef.current?.contains(target)) {
              e.preventDefault()
            }
          }}
        >
          <Command filter={filterItems} label={t("form.searchPlaceholder")}>
            <CommandInput
              ref={inputRef}
              value={search}
              onValueChange={setSearch}
              placeholder={t("form.searchPlaceholder")}
            />
            <CommandList label={listLabel}>
              {showCustom ? (
                <CommandItem
                  forceMount
                  value={CUSTOM}
                  onMouseDown={(e) => e.preventDefault()}
                  onSelect={addCustom}
                >
                  + {trimmed}
                </CommandItem>
              ) : (
                <CommandEmpty className="px-2 py-1.5 text-left text-sm italic text-muted-foreground">
                  {toText(props.notFoundMessage) || t("form.notFound")}
                </CommandEmpty>
              )}
              <CommandGroup>
                {options.map((o, i) => {
                  const selected = isSelected(o.value)
                  return (
                    <CommandItem
                      key={`${i}`}
                      value={String(i)}
                      keywords={[o.label]}
                      disabled={o.disabled}
                      aria-checked={selected}
                      data-checked={selected ? "" : undefined}
                      onSelect={() => toggle(o)}
                    >
                      {renderIcon("check", {
                        size: 16,
                        className: selected ? "opacity-100" : "opacity-0",
                      })}
                      <span className="flex flex-col">
                        <span>{o.label}</span>
                        {o.description !== undefined && (
                          <span className="text-xs text-muted-foreground">{o.description}</span>
                        )}
                      </span>
                    </CommandItem>
                  )
                })}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </FieldShell>
  )
}
