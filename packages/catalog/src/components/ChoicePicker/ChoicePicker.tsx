import type { WidgetProps } from "@tswebui/renderer/react"
import type { ChoicePickerDef } from "@tswebui/schemas/components/ChoicePicker/schema"
import { RadioGroup as RadioGroupPrimitive } from "radix-ui"
import {
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"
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
import { Input } from "../../ui/input"
import { Popover, PopoverAnchor, PopoverContent } from "../../ui/popover"
import {
  SelectContent,
  SelectItem,
  Select as SelectRoot,
  SelectTrigger,
  SelectValue,
} from "../../ui/select"
import { Toggle } from "../../ui/toggle"
import { type NormalizedOption, normalizeOptions } from "../Select/Select"

/** An option of the basic catalog: the value is always a string (S15). */
type ChoiceOption = NormalizedOption & { readonly value: string }

/** Radix value of a current value that matches no option (no item has it). */
const UNKNOWN = "unknown"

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

const isString = (value: unknown): value is string => typeof value === "string"

/** Normalizes resolved options like Select (C25) and keeps only string values (S15). */
function choiceOptions(raw: unknown, onInvalid?: (index: number) => void): ChoiceOption[] {
  if (!Array.isArray(raw)) return []
  const result: ChoiceOption[] = []
  ;(raw as unknown[]).forEach((item, index) => {
    const option = normalizeOptions([item])[0]
    if (option !== undefined && isString(option.value)) {
      result.push({ ...option, value: option.value })
      return
    }
    onInvalid?.(index)
  })
  return result
}

/** Case-insensitive substring match of a label; an empty search matches everything. */
function matchesSearch(label: string, search: string): boolean {
  return label.toLowerCase().includes(search.toLowerCase())
}

/** cmdk filter: case-insensitive substring match on the item keywords (the option label). */
function filterItems(value: string, search: string, keywords?: string[]): number {
  const haystack = (keywords ?? [value]).join(" ").toLowerCase()
  return haystack.includes(search.toLowerCase()) ? 1 : 0
}

/** Text of a selected value: its option label, otherwise the raw value. */
function valueLabel(value: string, options: readonly ChoiceOption[]): string {
  return options.find((o) => o.value === value)?.label ?? value
}

const CHIP_BASE =
  "inline-flex h-control-sm items-center justify-center rounded-full border px-3 text-sm font-label whitespace-nowrap transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
const CHIP_ON = "border-transparent bg-primary text-primary-foreground hover:bg-primary/90"
const CHIP_OFF = "border-input bg-background text-foreground hover:bg-accent"

/**
 * ChoicePicker (C24): the basic catalog's choice input. The value is always a string array;
 * `mutuallyExclusive` writes `[v]` (S17), `multipleSelection` toggles membership and appends new
 * values at the end. Values that match no option stay in the array.
 *
 * `displayStyle: checkbox` is a dropdown built from the Select (C25) and MultiSelect (C26)
 * internals: single without `filterable` is a Radix select, otherwise a Popover + cmdk list
 * (single closes on pick, multiple stays open and shows removable chips in the trigger).
 * `displayStyle: chips` is a wrapping row of chips: single is a Radix `radiogroup` of `radio`
 * chips whose state is `aria-checked` (axe forbids `aria-pressed` on `role=radio`), multiple is a
 * `group` of toggle buttons with `aria-pressed` (the group carries no `aria-required` or
 * `aria-readonly`, which `role=group` does not allow; the label announces "required").
 * `filterable` adds a search input in the dropdown or above the chips; filtered-out values stay
 * selected. readOnly writes nothing but keeps the control focusable (FB B12). Each change commits.
 */
export function ChoicePicker({ props, def, api }: WidgetProps<ChoicePickerDef>): ReactNode {
  const t = useT()
  const where = `${api.surfaceId}/${api.componentId}`

  const f = useField<HTMLElement>({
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
  const options = useMemo(() => choiceOptions(rawOptions), [optionsKey])
  const rawValue: unknown = props.value
  useEffect(() => {
    if (rawValue !== undefined && rawValue !== null && !Array.isArray(rawValue)) {
      warnOnce(`${where}/value`, `[a2ui] ChoicePicker #${where}: value is not an array`)
    }
    if (rawOptions !== undefined && !Array.isArray(rawOptions)) {
      warnOnce(`${where}/options`, `[a2ui] ChoicePicker #${where}: options is not an array`)
      return
    }
    choiceOptions(rawOptions, (index) =>
      warnOnce(
        `${where}/options/${index}`,
        `[a2ui] ChoicePicker #${where}: option ${index} has no string value, skipped`
      )
    )
  }, [rawOptions, rawValue, where])

  // Mirror state (X6): a literal value changes locally, an external change always wins.
  const external: string[] = Array.isArray(rawValue) ? (rawValue as unknown[]).filter(isString) : []
  const externalKey = JSON.stringify(external)
  const [current, setCurrent] = useState<string[]>(external)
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
  const commandRef = useRef<HTMLDivElement | null>(null)

  const keys = useFieldKeys(f, api, {
    enterAction: props.enterAction,
    enterBehavior: "none",
    escapeAction: props.escapeAction,
    getValue: () => currentRef.current,
  })

  const multiple = props.variant === "multipleSelection"
  const style = props.displayStyle === "chips" ? "chips" : "checkbox"
  const filterable = props.filterable === true
  const locked = f.readOnly || f.disabled
  const placeholder = toText(props.placeholder) || t("form.selectPlaceholder")
  const valueId = `${f.ids.control}-value`
  // A <label for> does not name a div; reference the label (or the shown text without a label).
  const labelledBy = f.label === "" ? valueId : f.hideLabel ? undefined : f.ids.label
  const groupLabelledBy = !f.hideLabel && f.label !== "" ? f.ids.label : undefined

  const isSelected = (value: string): boolean => current.includes(value)

  const write = (next: string[]): void => {
    if (locked) return
    setCurrent(next)
    currentRef.current = next
    api.write("value", next)
    f.onEdit()
    void f.commit(next)
  }

  const choose = (option: ChoiceOption): void => {
    const now = currentRef.current
    if (!multiple) {
      if (now.length === 1 && now[0] === option.value) return
      write([option.value])
      return
    }
    write(
      now.includes(option.value) ? now.filter((v) => v !== option.value) : [...now, option.value]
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

  const onTriggerBlur = (): void => {
    if (!openRef.current) f.onBlur()
  }

  const onGroupBlur = (event: FocusEvent<HTMLDivElement>): void => {
    // Moving between chips keeps focus inside the group; checks show once it leaves.
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) f.onBlur()
  }

  // --- View A: single dropdown without search (Radix select, C25 style) ----------------------

  const renderSelect = (): ReactNode => {
    const first = current[0]
    const selectedIndex = first === undefined ? -1 : options.findIndex((o) => o.value === first)
    const radixValue =
      first === undefined ? "" : selectedIndex >= 0 ? String(selectedIndex) : UNKNOWN
    const selected = selectedIndex >= 0 ? options[selectedIndex] : undefined
    return (
      <SelectRoot
        value={radixValue}
        onValueChange={(v) => {
          const option = options[Number(v)]
          if (option !== undefined) choose(option)
        }}
        disabled={f.disabled}
        {...(f.readOnly ? { open: false } : {})}
        onOpenChange={(next) => {
          openRef.current = next
          // The trigger blurs when Radix moves focus into the list; checks show once it closes.
          if (!next) f.onBlur()
        }}
      >
        <SelectTrigger
          ref={f.elementRef as RefObject<HTMLButtonElement | null>}
          {...f.controlProps}
          aria-readonly={f.readOnly ? true : undefined}
          aria-labelledby={f.label === "" ? valueId : undefined}
          onBlur={onTriggerBlur}
          onKeyDown={keys.onKeyDown}
          className={cn(
            "w-full",
            f.readOnly && "pointer-events-none cursor-default",
            f.invalid && "border-destructive"
          )}
        >
          <SelectValue id={valueId} placeholder={placeholder}>
            {selected !== undefined ? (
              selected.label
            ) : first !== undefined ? (
              <span className="text-muted-foreground" data-unknown-value="">
                {current.join(", ")}
              </span>
            ) : null}
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          {options.map((o, i) => (
            <SelectItem key={`${i}`} value={String(i)} textValue={o.label}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </SelectRoot>
    )
  }

  // --- View B: Popover + cmdk dropdown (C26 style) --------------------------------------------

  const onTriggerKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    // Keys on a chip remove button are not the trigger's.
    if (e.target !== e.currentTarget) return
    if ((e.key === "Enter" && props.enterAction === undefined) || e.key === " ") {
      e.preventDefault()
      if (!locked) setOpenSafe(!openRef.current)
      return
    }
    keys.onKeyDown(e)
  }

  const renderTriggerValue = (): ReactNode => {
    if (multiple) {
      if (current.length === 0) return <span className="text-muted-foreground">{placeholder}</span>
      return current.map((value, i) => {
        const label = valueLabel(value, options)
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
    }
    const first = current[0]
    if (first === undefined) return <span className="text-muted-foreground">{placeholder}</span>
    const option = options.find((o) => o.value === first)
    if (option !== undefined) return <span>{option.label}</span>
    return (
      <span className="text-muted-foreground" data-unknown-value="">
        {current.join(", ")}
      </span>
    )
  }

  const renderPopover = (): ReactNode => {
    const contentId = `${f.ids.control}-popover`
    const listLabel = f.label || placeholder
    return (
      <Popover open={open} onOpenChange={setOpenSafe} modal>
        <PopoverAnchor asChild>
          <div
            ref={f.elementRef as RefObject<HTMLDivElement | null>}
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
              {renderTriggerValue()}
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
            if (filterable) inputRef.current?.focus()
            else commandRef.current?.focus()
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
          <Command
            ref={commandRef}
            tabIndex={-1}
            filter={filterItems}
            label={t("form.searchPlaceholder")}
            className="outline-none"
          >
            {filterable && (
              <CommandInput
                ref={inputRef}
                value={search}
                onValueChange={setSearch}
                placeholder={t("form.searchPlaceholder")}
              />
            )}
            <CommandList label={listLabel}>
              <CommandEmpty className="px-2 py-1.5 text-left text-sm italic text-muted-foreground">
                {t("form.notFound")}
              </CommandEmpty>
              <CommandGroup>
                {options.map((o, i) => {
                  const selected = isSelected(o.value)
                  return (
                    <CommandItem
                      key={`${i}`}
                      value={String(i)}
                      keywords={[o.label]}
                      aria-checked={selected}
                      data-checked={selected ? "" : undefined}
                      onSelect={() => {
                        choose(o)
                        if (!multiple) setOpenSafe(false)
                      }}
                    >
                      {renderIcon("check", {
                        size: 16,
                        className: selected ? "opacity-100" : "opacity-0",
                      })}
                      <span>{o.label}</span>
                    </CommandItem>
                  )
                })}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    )
  }

  // --- View C: chips ---------------------------------------------------------------------------

  const renderChips = (): ReactNode => {
    const visible = options
      .map((o, i) => ({ o, i }))
      .filter(({ o }) => !filterable || matchesSearch(o.label, search))
    const searchInput = filterable ? (
      <Input
        // The search input is the field's focus target (autofocus and Form focus).
        ref={(el) => {
          inputRef.current = el
          f.elementRef.current = el
        }}
        type="search"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && search !== "") {
            // The first Escape clears the search; useFieldKeys ignores a prevented event.
            e.preventDefault()
            setSearch("")
            return
          }
          keys.onKeyDown(e)
        }}
        aria-label={t("form.searchPlaceholder")}
        placeholder={t("form.searchPlaceholder")}
        disabled={f.disabled}
        className="mb-2"
      />
    ) : null
    const notFound =
      visible.length === 0 ? (
        <p className="text-sm italic text-muted-foreground">{t("form.notFound")}</p>
      ) : null

    if (!multiple) {
      const first = current[0]
      const selectedIndex = first === undefined ? -1 : options.findIndex((o) => o.value === first)
      const focusIndex = visible.some(({ i }) => i === selectedIndex)
        ? selectedIndex
        : (visible[0]?.i ?? -1)
      return (
        <div onBlur={onGroupBlur}>
          {searchInput}
          {notFound}
          <RadioGroupPrimitive.Root
            {...f.controlProps}
            aria-labelledby={groupLabelledBy}
            aria-readonly={f.readOnly ? true : undefined}
            value={selectedIndex >= 0 ? String(selectedIndex) : ""}
            onValueChange={(v) => {
              const option = options[Number(v)]
              if (option !== undefined) choose(option)
            }}
            disabled={f.disabled}
            // No roving orientation, so all four arrows move; the chips form a row.
            aria-orientation="horizontal"
            loop
            className="flex flex-wrap gap-2"
          >
            {visible.map(({ o, i }) => {
              const on = i === selectedIndex
              return (
                <RadioGroupPrimitive.Item
                  key={`${i}`}
                  ref={
                    !filterable && i === focusIndex
                      ? (f.elementRef as RefObject<HTMLButtonElement | null>)
                      : undefined
                  }
                  value={String(i)}
                  aria-invalid={f.invalid ? true : undefined}
                  onKeyDown={keys.onKeyDown}
                  data-chip=""
                  data-selected={on ? "" : undefined}
                  className={cn(
                    CHIP_BASE,
                    on ? CHIP_ON : CHIP_OFF,
                    f.invalid && !on && "border-destructive",
                    f.disabled
                      ? "cursor-not-allowed opacity-50"
                      : f.readOnly
                        ? "cursor-default"
                        : "cursor-pointer"
                  )}
                >
                  {o.label}
                </RadioGroupPrimitive.Item>
              )
            })}
          </RadioGroupPrimitive.Root>
        </div>
      )
    }

    const firstVisible = visible[0]?.i ?? -1
    return (
      <div onBlur={onGroupBlur}>
        {searchInput}
        {notFound}
        <div
          role="group"
          id={f.controlProps.id}
          aria-label={f.controlProps["aria-label"]}
          aria-labelledby={groupLabelledBy}
          aria-describedby={f.controlProps["aria-describedby"]}
          aria-invalid={f.controlProps["aria-invalid"]}
          className="flex flex-wrap gap-2"
        >
          {visible.map(({ o, i }) => {
            const on = isSelected(o.value)
            return (
              <Toggle
                key={`${i}`}
                ref={
                  !filterable && i === firstVisible
                    ? (f.elementRef as RefObject<HTMLButtonElement | null>)
                    : undefined
                }
                variant="outline"
                size="sm"
                pressed={on}
                onPressedChange={() => choose(o)}
                disabled={f.disabled}
                aria-invalid={f.invalid ? true : undefined}
                onKeyDown={keys.onKeyDown}
                data-chip=""
                data-selected={on ? "" : undefined}
                className={cn(
                  "rounded-full px-3",
                  "data-[state=on]:border-transparent data-[state=on]:bg-primary data-[state=on]:text-primary-foreground",
                  f.readOnly && "cursor-default"
                )}
              >
                {o.label}
              </Toggle>
            )
          })}
        </div>
      </div>
    )
  }

  return (
    <FieldShell field={f}>
      {style === "chips"
        ? renderChips()
        : !multiple && !filterable
          ? renderSelect()
          : renderPopover()}
    </FieldShell>
  )
}
