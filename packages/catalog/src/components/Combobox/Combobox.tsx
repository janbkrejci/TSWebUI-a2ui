import type { Action, JsonValue } from "@tswebui/protocol/types"
import type { WidgetProps } from "@tswebui/renderer/react"
import type { ComboboxDef } from "@tswebui/schemas/components/Combobox/schema"
import { type KeyboardEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react"
import { FieldShell } from "../../field/FieldShell"
import { useFieldKeys } from "../../field/keys"
import { useField } from "../../field/useField"
import { cn } from "../../lib/cn"
import { renderIcon } from "../../runtime/icons"
import { useT } from "../../runtime/strings"
import { Button } from "../../ui/button"
import { Command, CommandGroup, CommandInput, CommandItem, CommandList } from "../../ui/command"
import { Popover, PopoverAnchor, PopoverContent } from "../../ui/popover"
import { buttonClasses } from "../Button/variants"
import { type NormalizedOption, normalizeOptions } from "../Select/Select"

/** cmdk value of the custom "Use: text" item; option items use their index. */
const CUSTOM = "__custom__"

/** Server search debounce (catalog.md C27, OB Combobox). */
const SEARCH_DEBOUNCE_MS = 300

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

/** Text of a value that matches no option: the raw value. */
function rawText(value: JsonValue): string {
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value)
  }
  return JSON.stringify(value)
}

/**
 * Combobox (C27): a single-value picker with a Button trigger and a Popover + cmdk search list. A
 * port of TSWebUI `ts-form/widgets/combobox-widget.tsx` with the server search of the Omnibus
 * `catalog/inputs.tsx` Combobox (`searchAction`, 300 ms debounce, timer cleared on unmount, no
 * local filtering, option updates never clobber the typed text).
 *
 * Values keep their JSON type and matching is strict (`===`); `0` and `false` are values, not
 * empty. A selection writes and commits, closes the list and clears the search. The first Escape
 * clears the search, the second closes the list. Fixes: `selectAllOnFocus` dropped (B6); cmdk
 * items are keyed by index, not by label (B16); the clear button is a sibling of the trigger, so
 * the keyboard reaches it.
 *
 * `openAction`: while a value is selected, an icon button inside the trigger (left of
 * the clear button, room reserved) fires it with `{value}`, so the field is exactly as
 * wide as its neighbours; on a read-only Combobox (its own or its Form's) the selected label is a link that
 * fires it instead of the read-only trigger.
 */
export function Combobox({ props, def, api }: WidgetProps<ComboboxDef>): ReactNode {
  const t = useT()
  const where = `${api.surfaceId}/${api.componentId}`

  const f = useField<HTMLButtonElement>({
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
      warnOnce(`${where}/options`, `[a2ui] Combobox #${where}: options is not an array`)
      return
    }
    normalizeOptions(rawOptions, (index) =>
      warnOnce(
        `${where}/options/${index}`,
        `[a2ui] Combobox #${where}: option ${index} has no string, number or boolean value, skipped`
      )
    )
  }, [rawOptions, where])

  // Mirror state (X6): a literal value changes locally, an external change always wins.
  const external: JsonValue = (props.value as JsonValue | undefined) ?? null
  const externalKey = JSON.stringify(external)
  const [current, setCurrent] = useState<JsonValue>(external)
  const [seenExternal, setSeenExternal] = useState(externalKey)
  if (externalKey !== seenExternal) {
    setSeenExternal(externalKey)
    setCurrent(external)
  }
  const currentRef = useRef(current)
  currentRef.current = current

  const [open, setOpen] = useState(false)
  // The search text is local state: nothing outside select, clear, close and Escape resets it, so
  // server option, loading or value updates never clobber what the user typed.
  const [search, setSearch] = useState("")
  const openRef = useRef(false)
  openRef.current = open
  const inputRef = useRef<HTMLInputElement | null>(null)
  const anchorRef = useRef<HTMLDivElement | null>(null)

  const searchAction: Action | undefined = props.searchAction
  const searchActionRef = useRef(searchAction)
  searchActionRef.current = searchAction
  const minQueryLength =
    typeof props.minQueryLength === "number" && Number.isFinite(props.minQueryLength)
      ? props.minQueryLength
      : 1
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const cancelSearch = (): void => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }
  useEffect(
    () => () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current)
      timerRef.current = null
    },
    []
  )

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
  // Reference the label (or the shown text without a label): a combobox is not named by content.
  const labelledBy = f.label === "" ? valueId : f.hideLabel ? undefined : f.ids.label

  const selected: NormalizedOption | undefined = options.find((o) => o.value === current)
  const empty = selected === undefined && (current === null || current === undefined)
  const text =
    selected !== undefined
      ? selected.label
      : !empty
        ? rawText(current)
        : toText(props.placeholder) || t("form.selectPlaceholder")
  const showClear = props.clearable === true && !locked && !empty
  const loading = props.loading === true

  const setOpenSafe = (next: boolean): void => {
    if (locked && next) return
    setOpen(next)
    openRef.current = next
    if (!next) {
      setSearch("")
      cancelSearch()
      // Checks become visible once the list closes.
      f.onBlur()
    }
  }

  const write = (next: JsonValue): void => {
    if (locked) return
    setCurrent(next)
    currentRef.current = next
    api.write("value", next)
    f.onEdit()
    void f.commit(next)
  }

  const select = (option: NormalizedOption): void => {
    if (option.disabled) return
    write(option.value)
    setOpenSafe(false)
  }

  const trimmed = search.trim()
  const showCustom =
    props.allowCustom === true &&
    !locked &&
    trimmed !== "" &&
    !options.some((o) => o.label.trim().toLowerCase() === trimmed.toLowerCase())

  const selectCustom = (): void => {
    write(trimmed)
    setOpenSafe(false)
  }

  const clear = (): void => {
    write(null)
    if (openRef.current) setOpenSafe(false)
    // The clear button unmounts; keep focus on the field.
    f.elementRef.current?.focus()
  }

  const onSearch = (next: string): void => {
    setSearch(next)
    if (searchActionRef.current === undefined) return
    cancelSearch()
    // A query below the minimum also cancels the pending one.
    if (next.length < minQueryLength) return
    timerRef.current = setTimeout(() => {
      timerRef.current = null
      void api.dispatch(searchActionRef.current, {
        coalesceKey: `${api.surfaceId}/${api.componentId}${api.scope}/search`,
        context: { query: next },
      })
    }, SEARCH_DEBOUNCE_MS)
  }

  // Server search shows the options as bound; otherwise filter by label locally.
  const needle = trimmed.toLowerCase()
  const visible: { option: NormalizedOption; index: number }[] = options
    .map((option, index) => ({ option, index }))
    .filter(
      ({ option }) =>
        searchAction !== undefined || needle === "" || option.label.toLowerCase().includes(needle)
    )

  const onTriggerKeyDown = (e: KeyboardEvent<HTMLButtonElement>): void => {
    if ((e.key === "Enter" && props.enterAction === undefined) || e.key === " ") {
      e.preventDefault()
      if (!locked) setOpenSafe(!openRef.current)
      return
    }
    keys.onKeyDown(e)
  }

  const onTriggerBlur = (): void => {
    if (!openRef.current) f.onBlur()
  }

  const openAction: Action | undefined = props.openAction
  const canOpen = openAction !== undefined && !empty && !f.disabled
  const fireOpen = (): void => {
    void api.dispatch(openAction, { context: { value: current } })
  }

  if (canOpen && f.readOnly) {
    return (
      <FieldShell field={f}>
        <div className="flex min-h-control items-center text-sm">
          <button
            ref={f.elementRef}
            type="button"
            id={f.ids.control}
            // The name is the label and the shown text, as the trigger's would be.
            aria-labelledby={f.hideLabel ? undefined : `${f.ids.label} ${valueId}`}
            aria-label={f.hideLabel && f.label !== "" ? `${f.label} ${text}` : undefined}
            aria-describedby={f.controlProps["aria-describedby"]}
            data-slot="combobox-open-link"
            className={buttonClasses(
              "link",
              "md",
              "h-auto min-h-0 justify-start px-0 py-0 text-left font-normal whitespace-normal"
            )}
            onClick={fireOpen}
          >
            <span id={valueId}>{text}</span>
          </button>
        </div>
      </FieldShell>
    )
  }

  return (
    <FieldShell field={f}>
      <div>
        <Popover open={open} onOpenChange={setOpenSafe} modal>
          <PopoverAnchor asChild>
            <div ref={anchorRef} className="group/combobox relative w-full min-w-0">
              <Button
                ref={f.elementRef}
                {...f.controlProps}
                type="button"
                variant="outline"
                role="combobox"
                aria-haspopup="listbox"
                aria-expanded={open}
                aria-controls={open ? contentId : undefined}
                aria-labelledby={labelledBy}
                aria-readonly={f.readOnly ? true : undefined}
                disabled={f.disabled}
                onClick={() => {
                  if (!locked) setOpenSafe(!openRef.current)
                }}
                onKeyDown={onTriggerKeyDown}
                onBlur={onTriggerBlur}
                className={cn(
                  "w-full justify-between font-normal hover:bg-background dark:hover:bg-input/30",
                  f.readOnly && "cursor-default pr-3",
                  f.invalid && "border-destructive"
                )}
              >
                <span id={valueId} className={cn("truncate", empty && "text-muted-foreground")}>
                  {text}
                </span>
                {/* Room for the clear button, which sits over the trigger as its sibling. */}
                {showClear && <span aria-hidden="true" className="ml-auto w-6 shrink-0" />}
                {/* Room for the open button, which sits over the trigger as its sibling too. */}
                {canOpen && (
                  <span
                    aria-hidden="true"
                    className={cn("w-6 shrink-0", !showClear && "ml-auto")}
                  />
                )}
                {!f.readOnly &&
                  renderIcon("chevronDown", { size: 16, className: "ml-2 shrink-0 opacity-50" })}
              </Button>
              {showClear && (
                <button
                  type="button"
                  aria-label={t("form.clear")}
                  data-clear=""
                  className={cn(
                    "absolute top-1/2 right-8 -translate-y-1/2 cursor-pointer rounded-sm p-1 text-muted-foreground hover:text-foreground",
                    "opacity-0 group-focus-within/combobox:opacity-100 group-hover/combobox:opacity-100 focus-visible:opacity-100",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                  )}
                  onClick={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    clear()
                  }}
                >
                  {renderIcon("close", { size: 12 })}
                </button>
              )}
              {canOpen && (
                <button
                  type="button"
                  aria-label={t("combobox.open")}
                  title={t("combobox.open")}
                  data-slot="combobox-open"
                  className={cn(
                    "absolute top-1/2 -translate-y-1/2 cursor-pointer rounded-sm p-1 text-muted-foreground hover:text-foreground",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                    showClear ? "right-14" : "right-8"
                  )}
                  onClick={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    fireOpen()
                  }}
                >
                  {renderIcon("openInNew", { size: 16 })}
                </button>
              )}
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
                cancelSearch()
              }
            }}
            onInteractOutside={(e) => {
              // A pointerdown on the trigger would close and its click reopen the list.
              const target = e.target
              if (target instanceof Node && anchorRef.current?.contains(target)) {
                e.preventDefault()
              }
            }}
          >
            <Command shouldFilter={false} label={t("form.searchPlaceholder")}>
              <CommandInput
                ref={inputRef}
                value={search}
                onValueChange={onSearch}
                placeholder={t("form.searchPlaceholder")}
              />
              {/* Status texts sit outside the listbox, which may hold only options. */}
              {loading && (
                <div
                  role="status"
                  aria-live="polite"
                  data-loading=""
                  className="flex items-center gap-2 px-2 py-1.5 text-sm text-muted-foreground"
                >
                  {renderIcon("refresh", { size: 16, className: "animate-spin" })}
                  {t("common.loading")}
                </div>
              )}
              {visible.length === 0 && !showCustom && !loading && (
                <div className="px-2 py-1.5 text-left text-sm italic text-muted-foreground">
                  {toText(props.notFoundMessage) || t("form.notFound")}
                </div>
              )}
              <CommandList label={listLabel}>
                {visible.length > 0 && (
                  <CommandGroup>
                    {visible.map(({ option: o, index }) => {
                      const isSelected = o.value === current
                      return (
                        <CommandItem
                          key={`${index}`}
                          value={String(index)}
                          keywords={[o.label]}
                          disabled={o.disabled}
                          data-checked={isSelected ? "" : undefined}
                          onSelect={() => select(o)}
                        >
                          {renderIcon("check", {
                            size: 16,
                            className: isSelected ? "opacity-100" : "opacity-0",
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
                )}
                {showCustom && (
                  <CommandItem
                    value={CUSTOM}
                    onMouseDown={(e) => e.preventDefault()}
                    onSelect={selectCustom}
                  >
                    {t("form.customValueAdd", { value: trimmed })}
                  </CommandItem>
                )}
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>
      </div>
    </FieldShell>
  )
}
