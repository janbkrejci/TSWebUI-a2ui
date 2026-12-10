/**
 * One cell of LineItems (catalog.md C50). Every cell registers with the nearest Form under its
 * own id (by row, not by index) and the JSON Pointer of its value (`/form/lines/2/qty`), so the Form's submit checks,
 * its focus on the first invalid field, `touched`/`dirty` (G1) and the server errors map reach
 * the cell without any renderer change. The cell renders its editor and, under it, the message
 * of its registration: the first failing check after blur or a submit attempt, else the
 * non-stale server error.
 *
 * Writes go through `onWrite` (the grid writes the whole array); a commit (blur or Enter for
 * typed cells, a pick for select and combobox) goes to `onCommit` first, which sends the grid's
 * `changeAction`, then to the Form (catalog.md §5.8 order). Escape restores the value the cell
 * had when it gained focus.
 */
import { formatPointer, parsePointer } from "@tswebui/protocol/pointer"
import type { JsonValue } from "@tswebui/protocol/types"
import { useFormField, type WidgetApi } from "@tswebui/renderer/react"
import {
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from "react"
import { sanitizeId } from "../../field/sanitizeId"
import { cn } from "../../lib/cn"
import { renderIcon } from "../../runtime/icons"
import { useLocale } from "../../runtime/locale"
import { useT } from "../../runtime/strings"
import { Button } from "../../ui/button"
import { Command, CommandGroup, CommandInput, CommandItem, CommandList } from "../../ui/command"
import { Input } from "../../ui/input"
import { Popover, PopoverAnchor, PopoverContent } from "../../ui/popover"
import {
  SelectContent,
  SelectItem,
  Select as SelectRoot,
  SelectTrigger,
  SelectValue,
} from "../../ui/select"
import {
  type ColumnSpec,
  cellChecks,
  cellCodec,
  formatReadonly,
  type NumberValue,
  navigatesByArrows,
  optionText,
} from "./columns"

/** Server search debounce, as Combobox (catalog.md C27). */
const SEARCH_DEBOUNCE_MS = 300

/** Read-only look of an editor (as NumberField); the value can still be copied. */
const READ_ONLY_CLASSES = "focus-visible:ring-0 shadow-none cursor-default"

export interface LineItemsCellProps {
  readonly api: WidgetApi
  readonly column: ColumnSpec
  readonly rowIndex: number
  /** Stable key of the row: the cell's `touched` and stale errors move with it. */
  readonly rowKey: string
  readonly value: JsonValue | undefined
  /** Resolved path of the rows array; undefined for a literal value. */
  readonly arrayPath: string | undefined
  /** The grid's own flags; the Form's are added by the registration. */
  readonly disabled: boolean
  readonly readOnly: boolean
  readonly excludeFromSubmit: boolean
  onWrite(rowIndex: number, key: string, value: JsonValue): void
  onCommit(rowIndex: number, key: string, value: JsonValue): void
  /** Enter after the cell's own commit (the grid adds a row on the last one). */
  onEnter(rowIndex: number): void
}

const same = (a: JsonValue | undefined, b: JsonValue | undefined): boolean =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/** The editor state every cell kind shares: registration, focus-time value, write and commit. */
function useCellState(props: LineItemsCellProps, invalidText: boolean) {
  const { api, column, rowIndex, value, arrayPath } = props
  const t = useT()
  const locale = useLocale()
  const elementRef = useRef<HTMLElement | null>(null)
  const componentId = `${api.componentId}${api.scope}/${props.rowKey}/${column.key}`
  const valuePath =
    arrayPath === undefined
      ? undefined
      : formatPointer([...parsePointer(arrayPath), String(rowIndex), column.key])
  const checks = cellChecks(value, column, invalidText, locale, t)
  const form = useFormField({
    componentId,
    valuePath,
    checks,
    elementRef,
    disabled: props.disabled,
    readOnly: props.readOnly,
    excludeFromSubmit: props.excludeFromSubmit,
  })
  const locked = form.disabled || form.readOnly

  const valueRef = useRef(value)
  valueRef.current = value
  /** The value at focus time (Escape target) and the last committed one. */
  const focusValueRef = useRef<JsonValue | undefined>(value)

  const write = (next: JsonValue): void => {
    if (locked) return
    valueRef.current = next
    props.onWrite(rowIndex, column.key, next)
    form.markEdited()
  }
  const commitIfChanged = (): void => {
    if (locked) return
    const current = valueRef.current
    if (same(current, focusValueRef.current)) return
    focusValueRef.current = current
    props.onCommit(rowIndex, column.key, current ?? null)
    form.notifyCommit(current ?? null)
  }
  const message = form.clientError ?? form.serverError
  const base = `a2ui-${sanitizeId(componentId)}-${api.surfaceId}`
  const messageId = `${base}-message`
  const name = t("lineItems.cellLabel", { column: column.title, n: rowIndex + 1 })
  const controlProps = {
    "aria-label": name,
    "aria-invalid": form.invalid ? (true as const) : undefined,
    "aria-required": column.required ? (true as const) : undefined,
    "aria-describedby": message === undefined ? undefined : messageId,
    "data-li-row": rowIndex,
    "data-li-key": column.key,
    "data-li-nav": navigatesByArrows(column) ? "" : undefined,
  }
  return {
    form,
    locked,
    elementRef,
    valueRef,
    focusValueRef,
    write,
    commitIfChanged,
    message,
    messageId,
    controlProps,
    locale,
    t,
  }
}

type CellState = ReturnType<typeof useCellState>

function CellMessage({ cell }: { cell: CellState }): ReactNode {
  if (cell.message === undefined) return null
  return (
    <p id={cell.messageId} className="pt-1 text-xs leading-tight text-destructive">
      {cell.message}
    </p>
  )
}

/** Escape on a cell: restore the focus-time value; returns whether anything was restored. */
function restore(cell: CellState): boolean {
  const before = cell.focusValueRef.current
  if (same(cell.valueRef.current, before)) return false
  cell.write(before ?? null)
  return true
}

function onEditorKeyDown(
  e: KeyboardEvent<HTMLElement>,
  cell: CellState,
  props: LineItemsCellProps,
  beforeCommit?: () => void,
  onEscape?: () => void
): void {
  if (e.altKey || e.ctrlKey || e.metaKey) return
  if (e.key === "Escape") {
    onEscape?.()
    if (restore(cell)) {
      e.preventDefault()
      e.stopPropagation()
    }
    return
  }
  if (e.key === "Enter") {
    // Enter commits the cell (and on the last row adds one); it never submits the Form.
    e.preventDefault()
    e.stopPropagation()
    beforeCommit?.()
    cell.commitIfChanged()
    props.onEnter(props.rowIndex)
  }
}

function alignClass(column: ColumnSpec): string | undefined {
  return column.align === "end" ? "text-right tabular-nums" : undefined
}

/** A text or date cell: the input writes while typing and commits on blur or Enter. */
function TextCell(props: LineItemsCellProps): ReactNode {
  const cell = useCellState(props, false)
  const { column } = props
  const value = props.value
  const shown = typeof value === "string" ? value : value == null ? "" : String(value)
  return (
    <>
      <Input
        ref={cell.elementRef as RefObject<HTMLInputElement | null>}
        {...cell.controlProps}
        type={column.type === "date" ? "date" : "text"}
        autoComplete="off"
        value={shown}
        min={column.type === "date" ? column.minDate : undefined}
        max={column.type === "date" ? column.maxDate : undefined}
        disabled={cell.form.disabled}
        readOnly={cell.form.readOnly}
        onFocus={() => {
          cell.focusValueRef.current = cell.valueRef.current
        }}
        onChange={(e) => cell.write(e.target.value === "" ? null : e.target.value)}
        onBlur={() => {
          cell.form.markTouched()
          cell.commitIfChanged()
        }}
        onKeyDown={(e) => onEditorKeyDown(e, cell, props)}
        className={cn(
          "h-control-sm min-w-0",
          alignClass(column),
          cell.form.readOnly && READ_ONLY_CLASSES
        )}
      />
      <CellMessage cell={cell} />
    </>
  )
}

/**
 * A number, exact decimal or money cell: local text while focused; typing writes every value
 * that parses (expressions on blur or Enter), blur and Enter normalize the text. Text that does
 * not parse stays visible, writes null and fails `lineItems.invalidNumber`.
 */
function NumberCell(props: LineItemsCellProps): ReactNode {
  const [invalidText, setInvalidText] = useState(false)
  const cell = useCellState(props, invalidText)
  const { column } = props
  const codec = cellCodec(column, cell.locale, props.value)
  const external = codec.read(props.value)
  const [focused, setFocused] = useState(false)
  const [text, setText] = useState("")
  const shown = focused || invalidText ? text : codec.formatBlurred(external)

  const writeValue = (next: NumberValue): void => {
    const json = codec.toJson(next)
    if (!same(json, cell.valueRef.current)) cell.write(json)
  }

  const finish = (): void => {
    if (cell.locked) return
    const parsed = text.trim() === "" ? null : codec.parse(text)
    if (parsed === undefined) {
      setInvalidText(true)
      writeValue(null)
      return
    }
    setInvalidText(false)
    writeValue(parsed)
    setText(codec.formatFocused(parsed))
  }

  const onFocus = (e: FocusEvent<HTMLInputElement>): void => {
    setFocused(true)
    cell.focusValueRef.current = cell.valueRef.current
    if (!invalidText) setText(codec.formatFocused(external))
    e.currentTarget.select()
  }

  return (
    <>
      <Input
        ref={cell.elementRef as RefObject<HTMLInputElement | null>}
        {...cell.controlProps}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        value={shown}
        disabled={cell.form.disabled}
        readOnly={cell.form.readOnly}
        onFocus={onFocus}
        onChange={(e) => {
          if (cell.locked) return
          const next = e.target.value
          setText(next)
          if (next.trim() === "") {
            setInvalidText(false)
            writeValue(null)
            return
          }
          const parsed = codec.parse(next)
          if (parsed !== undefined) writeValue(parsed)
          else cell.form.markEdited()
        }}
        onBlur={() => {
          finish()
          setFocused(false)
          cell.form.markTouched()
          cell.commitIfChanged()
        }}
        onKeyDown={(e) =>
          onEditorKeyDown(e, cell, props, finish, () => {
            const before = cell.focusValueRef.current
            setInvalidText(false)
            setText(codec.formatFocused(codec.read(before)))
          })
        }
        className={cn(
          "h-control-sm min-w-0",
          alignClass(column),
          cell.form.readOnly && READ_ONLY_CLASSES
        )}
      />
      <CellMessage cell={cell} />
    </>
  )
}

/** A select or combobox cell in readOnly: the option text in a read-only, focusable input. */
function ReadOnlyChoice({
  cell,
  column,
  value,
}: {
  cell: CellState
  column: ColumnSpec
  value: JsonValue | undefined
}): ReactNode {
  return (
    <>
      <Input
        ref={cell.elementRef as RefObject<HTMLInputElement | null>}
        {...cell.controlProps}
        type="text"
        readOnly
        value={optionText(value, column)}
        className={cn("h-control-sm min-w-0", READ_ONLY_CLASSES)}
      />
      <CellMessage cell={cell} />
    </>
  )
}

/** A select cell: a pick writes and commits at once. */
function SelectCell(props: LineItemsCellProps): ReactNode {
  const cell = useCellState(props, false)
  const { column, value } = props
  if (cell.form.readOnly) return <ReadOnlyChoice cell={cell} column={column} value={value} />
  const index = column.options.findIndex((o) => o.value === value)
  const pick = (next: string): void => {
    const option = column.options[Number(next)]
    if (option === undefined || option.disabled) return
    cell.focusValueRef.current = cell.valueRef.current
    cell.write(option.value)
    cell.commitIfChanged()
  }
  return (
    <>
      <SelectRoot
        value={index < 0 ? "" : String(index)}
        onValueChange={pick}
        disabled={cell.form.disabled}
      >
        <SelectTrigger
          ref={cell.elementRef as RefObject<HTMLButtonElement | null>}
          {...cell.controlProps}
          size="sm"
          onBlur={() => cell.form.markTouched()}
          className="w-full min-w-0"
        >
          <SelectValue placeholder={cell.t("form.selectPlaceholder")}>
            {index < 0 ? optionText(value, column) || undefined : column.options[index]?.label}
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          {column.options.map((o, i) => (
            <SelectItem key={`${i}`} value={String(i)} textValue={o.label} disabled={o.disabled}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </SelectRoot>
      <CellMessage cell={cell} />
    </>
  )
}

/**
 * A combobox cell: a trigger with a Popover search list, as Combobox (C27). With `searchAction`
 * the typed text is sent 300 ms after typing stops with `{query, rowIndex, key}` and the options
 * are shown as bound; without it they are filtered by label locally.
 */
function ComboboxCell(props: LineItemsCellProps): ReactNode {
  const cell = useCellState(props, false)
  const { api, column, value, rowIndex } = props
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState("")
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const cancelSearch = (): void => {
    if (timerRef.current !== null) clearTimeout(timerRef.current)
    timerRef.current = null
  }
  useEffect(
    () => () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current)
      timerRef.current = null
    },
    []
  )

  if (cell.form.readOnly) return <ReadOnlyChoice cell={cell} column={column} value={value} />

  const setOpenSafe = (next: boolean): void => {
    if (cell.locked && next) return
    setOpen(next)
    if (!next) {
      setSearch("")
      cancelSearch()
      cell.form.markTouched()
    }
  }

  const onSearch = (next: string): void => {
    setSearch(next)
    const action = column.searchAction
    if (action === undefined) return
    cancelSearch()
    if (next.length < column.minQueryLength) return
    timerRef.current = setTimeout(() => {
      timerRef.current = null
      void api.dispatch(action, {
        coalesceKey: `${api.surfaceId}/${api.componentId}${api.scope}/${rowIndex}/${column.key}/search`,
        context: { query: next, rowIndex, key: column.key },
      })
    }, SEARCH_DEBOUNCE_MS)
  }

  const needle = search.trim().toLowerCase()
  const visible = column.options
    .map((option, index) => ({ option, index }))
    .filter(
      ({ option }) =>
        column.searchAction !== undefined ||
        needle === "" ||
        option.label.toLowerCase().includes(needle)
    )
  const shown = optionText(value, column)
  const contentId = `${cell.messageId}-list`

  return (
    <>
      <Popover open={open} onOpenChange={setOpenSafe} modal>
        <PopoverAnchor asChild>
          <div className="w-full">
            <Button
              ref={cell.elementRef as RefObject<HTMLButtonElement | null>}
              {...cell.controlProps}
              type="button"
              variant="outline"
              size="sm"
              role="combobox"
              aria-haspopup="listbox"
              aria-expanded={open}
              aria-controls={open ? contentId : undefined}
              disabled={cell.form.disabled}
              onClick={() => setOpenSafe(!open)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault()
                  e.stopPropagation()
                  setOpenSafe(!open)
                  return
                }
                onEditorKeyDown(e, cell, props)
              }}
              onBlur={() => {
                if (!open) cell.form.markTouched()
              }}
              className={cn(
                "w-full min-w-0 justify-between font-normal hover:bg-background dark:hover:bg-input/30",
                cell.form.invalid && "border-destructive"
              )}
            >
              <span className={cn("truncate", shown === "" && "text-muted-foreground")}>
                {shown === "" ? cell.t("form.selectPlaceholder") : shown}
              </span>
              {renderIcon("chevronDown", { size: 16, className: "ml-2 shrink-0 opacity-50" })}
            </Button>
          </div>
        </PopoverAnchor>
        <PopoverContent
          id={contentId}
          aria-label={column.title}
          align="start"
          className="w-64 p-0"
          onOpenAutoFocus={(e) => {
            e.preventDefault()
            inputRef.current?.focus()
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault()
            cell.elementRef.current?.focus()
          }}
        >
          <Command shouldFilter={false} label={cell.t("form.searchPlaceholder")}>
            <CommandInput
              ref={inputRef}
              value={search}
              onValueChange={onSearch}
              placeholder={cell.t("form.searchPlaceholder")}
            />
            {visible.length === 0 && (
              <div className="px-2 py-1.5 text-left text-sm italic text-muted-foreground">
                {cell.t("form.notFound")}
              </div>
            )}
            <CommandList label={column.title}>
              {visible.length > 0 && (
                <CommandGroup>
                  {visible.map(({ option, index }) => (
                    <CommandItem
                      key={`${index}`}
                      value={String(index)}
                      keywords={[option.label]}
                      disabled={option.disabled}
                      data-checked={option.value === value ? "" : undefined}
                      onSelect={() => {
                        cell.focusValueRef.current = cell.valueRef.current
                        cell.write(option.value)
                        cell.commitIfChanged()
                        setOpenSafe(false)
                      }}
                    >
                      {renderIcon("check", {
                        size: 16,
                        className: option.value === value ? "opacity-100" : "opacity-0",
                      })}
                      <span>{option.label}</span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              )}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      <CellMessage cell={cell} />
    </>
  )
}

/**
 * A readonly (computed) cell: the formatted value as text. It still registers, so a server error
 * at its pointer shows here and is not reported as unmatched.
 */
function ReadonlyCell(props: LineItemsCellProps): ReactNode {
  const cell = useCellState(props, false)
  const { column } = props
  return (
    <>
      <span
        className={cn("block px-1 py-1.5 text-sm", alignClass(column))}
        data-slot="line-items-readonly"
      >
        {formatReadonly(props.value, column, cell.locale)}
      </span>
      <CellMessage cell={cell} />
    </>
  )
}

/** The editor of one cell by column type. */
export function LineItemsCell(props: LineItemsCellProps): ReactNode {
  switch (props.column.type) {
    case "number":
    case "money":
      return <NumberCell {...props} />
    case "select":
      return <SelectCell {...props} />
    case "combobox":
      return <ComboboxCell {...props} />
    case "readonly":
      return <ReadonlyCell {...props} />
    default:
      return <TextCell {...props} />
  }
}
