import type { Action, ComponentDef, JsonValue } from "@tswebui/protocol/types"
import type {
  DispatchOptions,
  ResolvedProps,
  WidgetApi,
  WidgetProps,
} from "@tswebui/renderer/react"
import { TABLE_FLAG_KEYS } from "@tswebui/schemas/components/RelationshipPicker/constants"
import type { RelationshipPickerDef } from "@tswebui/schemas/components/RelationshipPicker/schema"
import type { TableDef } from "@tswebui/schemas/components/Table/schema"
import { Dialog as DialogPrimitive } from "radix-ui"
import { type KeyboardEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react"
import { FieldShell } from "../../field/FieldShell"
import { useFieldKeys } from "../../field/keys"
import { useField } from "../../field/useField"
import { cn } from "../../lib/cn"
import { renderIcon } from "../../runtime/icons"
import { OverlayLayer, overlayZIndex } from "../../runtime/overlay"
import { useT } from "../../runtime/strings"
import { Badge } from "../../ui/badge"
import { Button } from "../../ui/button"
import {
  DIALOG_CLOSE_CLASS,
  DIALOG_FRAME_CLASS,
  DIALOG_PANEL_CLASS,
  Dialog,
  DialogClose,
  DialogDescription,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
} from "../../ui/dialog"
import { Popover, PopoverAnchor, PopoverContent } from "../../ui/popover"
import { TableSearchInput } from "../Table/filter-controls"
import { Table } from "../Table/Table"

/** A record of `options`. */
type PickerRecord = Record<string, unknown>

/** Row action handed to the internal Table; the wrapped api intercepts it (never sent). */
const PICK_ACTION: Action = { event: { name: "__relationshipPicker.pick" } }

/** Delay between the last keystroke in the search box and the searchAction dispatch. */
export const SEARCH_DEBOUNCE_MS = 300

const DEFAULT_DISPLAY_FIELDS: readonly string[] = ["name"]

const POSITION_CLASS = "fixed inset-0 flex items-center justify-center p-4"

const CHIP_BUTTON_CLASS =
  "ml-0.5 inline-flex shrink-0 cursor-pointer items-center rounded-sm hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"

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

function isRecord(value: unknown): value is PickerRecord {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

const isId = (value: unknown): value is string | number =>
  typeof value === "string" || (typeof value === "number" && Number.isFinite(value))

/** The selected ids: null/undefined → [], an array → its string and number items, an id → [id]. */
export function selectedIds(value: unknown): (string | number)[] {
  if (Array.isArray(value)) return value.filter(isId)
  return isId(value) ? [value] : []
}

/**
 * Display text of a record: the values of `fields` joined by a space. Missing, null and empty
 * values are skipped, so no "undefined" appears (B26).
 */
export function displayText(record: PickerRecord | undefined, fields: readonly string[]): string {
  if (record === undefined) return ""
  return fields
    .map((field) => record[field])
    .filter((v) => v !== undefined && v !== null && v !== "")
    .map(toText)
    .filter((text) => text !== "")
    .join(" ")
}

function stringList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined
  const list = value.filter((v): v is string => typeof v === "string" && v !== "")
  return list.length > 0 ? list : undefined
}

/**
 * RelationshipPicker (C33): a port of TSWebUI `ts-form/widgets/relationship-widget.tsx`.
 *
 * The trigger is a `role=combobox` div with the selection as chips (each removable by a named
 * button), a `+N` badge after `maxChips` and a clear-all `<button>` (B27). Chip text joins
 * `chipDisplayFields` and skips missing fields (B26). Click, Enter or Space opens the internal
 * Table over `options` in a dialog or, with `variant: "dropdown"`, in a popover under the
 * trigger. Single mode: a row click writes the record's `valueField` value and closes. Multiple
 * mode: the Table's checkboxes start from the value, every real change writes the id array (a
 * no-change selection writes nothing) and Done closes. With `searchAction` the picker shows its
 * own search box (the Table search is hidden) and dispatches `{query}` 300 ms after the last
 * keystroke. Records seen in `options` are cached in memory, so chips keep their labels after the
 * agent replaces `options`. `columns`, `createAction`, `rowMenu`, `rowMenuAction`, `loading` and
 * the `table` flags pass through to the Table.
 */
export function RelationshipPicker({
  props,
  def,
  api,
}: WidgetProps<RelationshipPickerDef>): ReactNode {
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

  const multiple = props.mode === "multiple"
  const dropdown = props.variant === "dropdown"
  const valueField =
    typeof props.valueField === "string" && props.valueField !== "" ? props.valueField : "id"
  const displayFields = stringList(props.displayFields) ?? DEFAULT_DISPLAY_FIELDS
  const chipFields = stringList(props.chipDisplayFields) ?? displayFields
  const maxChips =
    typeof props.maxChips === "number" && Number.isFinite(props.maxChips) && props.maxChips >= 0
      ? Math.floor(props.maxChips)
      : 3
  const dialogWidth =
    typeof props.dialogWidth === "string" && props.dialogWidth.trim() !== ""
      ? props.dialogWidth
      : "98vw"
  const entity = toText(props.targetEntity)

  const rawOptions: unknown = props.options
  const records = useMemo(
    () => (Array.isArray(rawOptions) ? rawOptions.filter(isRecord) : []),
    [rawOptions]
  )
  useEffect(() => {
    if (rawOptions !== undefined && !Array.isArray(rawOptions)) {
      warnOnce(`${where}/options`, `[a2ui] RelationshipPicker #${where}: options is not an array`)
    }
  }, [rawOptions, where])

  // Client cache of every record seen in options, keyed by String(valueField value): chips of
  // selected records keep their labels after a server search replaces options. Memory only (D15).
  const cacheRef = useRef<{ field: string; map: Map<string, PickerRecord> }>({
    field: valueField,
    map: new Map(),
  })
  useMemo(() => {
    if (cacheRef.current.field !== valueField) {
      cacheRef.current = { field: valueField, map: new Map() }
    }
    const { map } = cacheRef.current
    for (const record of records) {
      const id = record[valueField]
      if (isId(id)) map.set(String(id), record)
    }
  }, [records, valueField])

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
  const openRef = useRef(false)
  openRef.current = open

  const keys = useFieldKeys(f, api, {
    enterAction: props.enterAction,
    enterBehavior: "none",
    escapeAction: props.escapeAction,
    getValue: () => currentRef.current,
  })

  const locked = f.readOnly || f.disabled
  const overlayId = `${f.ids.control}-${dropdown ? "dropdown" : "dialog"}`
  const valueId = `${f.ids.control}-value`
  // A <label for> does not name a div; reference the label (or the shown text without a label).
  const labelledBy = f.label === "" ? valueId : f.hideLabel ? undefined : f.ids.label
  const emptyValue: JsonValue = multiple ? [] : null

  const ids = selectedIds(current)
  const shownIds = ids.slice(0, maxChips)
  const hidden = ids.length - shownIds.length

  const findRecord = (id: string | number): PickerRecord | undefined =>
    records.find(
      (record) => isId(record[valueField]) && String(record[valueField]) === String(id)
    ) ?? cacheRef.current.map.get(String(id))
  const chipLabel = (id: string | number): string =>
    displayText(findRecord(id), chipFields) || String(id)

  const write = (next: JsonValue): void => {
    if (locked) return
    setCurrent(next)
    currentRef.current = next
    api.write("value", next)
    f.onEdit()
    void f.commit(next)
  }

  const setOpenSafe = (next: boolean): void => {
    if (locked && next) return
    setOpen(next)
    openRef.current = next
    // Checks become visible once the dialog closes.
    if (!next) f.onBlur()
  }

  const removeChip = (index: number): void => {
    write(multiple ? selectedIds(currentRef.current).filter((_, i) => i !== index) : null)
    // The chip button unmounts; keep focus on the field.
    f.elementRef.current?.focus()
  }

  const clearAll = (): void => {
    write(emptyValue)
    f.elementRef.current?.focus()
  }

  // Single mode: a row click writes the row's valueField value (not Table's rowKey, which falls
  // back to the row index for duplicate keys) and closes.
  const onPick = (context: Record<string, JsonValue> | undefined): void => {
    const row = context?.row
    if (!isRecord(row)) return
    const id = row[valueField]
    if (!isId(id)) return
    write(id)
    setOpenSafe(false)
  }
  const onPickRef = useRef(onPick)
  onPickRef.current = onPick

  // Multiple mode: the Table's selection keys map back to the records' typed valueField values.
  // Keys of selected ids missing from options are kept; a no-change selection writes nothing.
  const onSelection = (value: unknown): void => {
    if (!multiple || !Array.isArray(value)) return
    const before = selectedIds(currentRef.current)
    const next: (string | number)[] = []
    const seen = new Set<string>()
    for (const key of value) {
      if (!isId(key)) continue
      const text = String(key)
      const record = records.find((r) => isId(r[valueField]) && String(r[valueField]) === text)
      const id = record === undefined ? before.find((v) => String(v) === text) : record[valueField]
      if (!isId(id) || seen.has(String(id))) continue
      seen.add(String(id))
      next.push(id)
    }
    if (JSON.stringify(next) === JSON.stringify(before)) return
    write(next)
  }
  const onSelectionRef = useRef(onSelection)
  onSelectionRef.current = onSelection

  const searchAction: Action | undefined = props.searchAction
  const searchActionRef = useRef(searchAction)
  searchActionRef.current = searchAction
  // The query lives in the picker, so it survives closing and reopening the overlay.
  const [query, setQuery] = useState("")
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
  const onSearch = (next: string): void => {
    setQuery(next)
    cancelSearch()
    // An empty query is sent too, so the agent can restore the full list.
    timerRef.current = setTimeout(() => {
      timerRef.current = null
      void api.dispatch(searchActionRef.current, {
        coalesceKey: `${api.surfaceId}/${api.componentId}${api.scope}/search`,
        context: { query: next },
      })
    }, SEARCH_DEBOUNCE_MS)
  }

  const tableApi = useMemo<WidgetApi>(
    () => ({
      ...api,
      // The Table's selection never reaches the data model directly: multiple mode maps it to ids.
      isBound: () => false,
      write: (key: string, value: unknown) => {
        if (key === "selection") onSelectionRef.current(value)
      },
      dispatch: (action: Action | undefined, opts?: DispatchOptions): Promise<void> => {
        if (action === PICK_ACTION) {
          onPickRef.current(opts?.context)
          return Promise.resolve()
        }
        return api.dispatch(action, opts)
      },
    }),
    [api]
  )

  const columns =
    Array.isArray(props.columns) && props.columns.length > 0
      ? props.columns
      : displayFields.map((key) => ({
          key,
          title: key.charAt(0).toUpperCase() + key.slice(1),
          sortable: true,
          filterable: true,
        }))

  const flags: Record<string, unknown> = {}
  const rawTable: unknown = props.table
  if (isRecord(rawTable)) {
    for (const key of TABLE_FLAG_KEYS) {
      if (rawTable[key] !== undefined) flags[key] = rawTable[key]
    }
  }

  const tableProps: Record<string, unknown> = {
    ...flags,
    component: "Table",
    columns,
    // As bound: Table maps the row indices to item scopes itself.
    rows: Array.isArray(rawOptions) ? rawOptions : [],
    rowKey: valueField,
    selectable: multiple,
    loading: props.loading === true,
    ...(multiple ? { selection: ids } : { rowAction: PICK_ACTION }),
    // Server search: the agent filters, so the Table must not filter its results again.
    ...(searchAction === undefined ? {} : { showSearch: false }),
    ...(props.createAction === undefined ? {} : { createAction: props.createAction }),
    ...(props.rowMenu === undefined ? {} : { rowMenu: props.rowMenu }),
    ...(props.rowMenuAction === undefined ? {} : { rowMenuAction: props.rowMenuAction }),
  }
  // Cell templates get the item scope of the bound options path.
  const tableDef: ComponentDef = {
    id: `${def.id}__table`,
    component: "Table",
    columns,
    rows: isRecord(def.options) ? def.options : [],
    rowKey: valueField,
  }

  const onTriggerKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    // Keys on a chip remove or the clear button are not the trigger's.
    if (e.target !== e.currentTarget) return
    if ((e.key === "Enter" && props.enterAction === undefined) || e.key === " ") {
      e.preventDefault()
      setOpenSafe(true)
      return
    }
    keys.onKeyDown(e)
  }

  const onTriggerBlur = (): void => {
    if (!openRef.current) f.onBlur()
  }

  const buttonKeyDown =
    (run: () => void) =>
    (e: KeyboardEvent<HTMLButtonElement>): void => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault()
        e.stopPropagation()
        run()
      }
    }

  const placeholder = toText(props.placeholder) || t("form.selectEntity", { entity })

  const trigger = (
    <div
      ref={f.elementRef}
      {...f.controlProps}
      data-slot="relationship-trigger"
      role="combobox"
      aria-haspopup={dropdown ? "listbox" : "dialog"}
      aria-expanded={open}
      aria-controls={open ? overlayId : undefined}
      aria-labelledby={labelledBy}
      aria-readonly={f.readOnly ? true : undefined}
      aria-disabled={f.disabled ? true : undefined}
      tabIndex={f.disabled ? -1 : 0}
      onClick={() => setOpenSafe(true)}
      onKeyDown={onTriggerKeyDown}
      onBlur={onTriggerBlur}
      className={cn(
        "flex min-h-control w-full items-center gap-2 rounded-md border border-input bg-background px-3 py-1.5 text-sm shadow-xs",
        "focus-visible:border-ring focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
        !locked && "cursor-pointer hover:bg-accent dark:hover:bg-input/30",
        f.invalid && "border-destructive",
        f.disabled && "pointer-events-none opacity-50",
        f.readOnly && "cursor-default"
      )}
    >
      {renderIcon("search", { size: 16, className: "shrink-0 opacity-50" })}
      <div id={valueId} className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
        {ids.length === 0 ? (
          <span className="text-muted-foreground">{placeholder}</span>
        ) : (
          shownIds.map((id, i) => {
            const label = chipLabel(id)
            return (
              <Badge
                key={`${i}`}
                variant="secondary"
                data-chip=""
                title={label}
                className="max-w-[200px]"
              >
                <span className="truncate">{label}</span>
                {!locked && (
                  <button
                    type="button"
                    aria-label={t("form.removeItem", { label })}
                    className={CHIP_BUTTON_CLASS}
                    onClick={(e) => {
                      e.stopPropagation()
                      removeChip(i)
                    }}
                    onKeyDown={buttonKeyDown(() => removeChip(i))}
                  >
                    {renderIcon("close", { size: 12 })}
                  </button>
                )}
              </Badge>
            )
          })
        )}
        {hidden > 0 && (
          <Badge variant="outline" data-more="">
            +{hidden}
          </Badge>
        )}
      </div>
      {ids.length > 0 && !locked && (
        <button
          type="button"
          aria-label={t("form.clear")}
          data-slot="relationship-clear"
          className={CHIP_BUTTON_CLASS}
          onClick={(e) => {
            e.stopPropagation()
            clearAll()
          }}
          onKeyDown={buttonKeyDown(clearAll)}
        >
          {renderIcon("close", { size: 16 })}
        </button>
      )}
    </div>
  )

  const table = (
    <Table def={tableDef} props={tableProps as ResolvedProps<TableDef>} api={tableApi} />
  )
  const searchBox =
    searchAction === undefined ? null : (
      <div data-slot="relationship-search" className="flex">
        <TableSearchInput value={query} onChange={onSearch} />
      </div>
    )
  // Done sits outside the scroll area, so it stays visible.
  const doneFooter = multiple ? (
    <div className="flex justify-end">
      <Button type="button" data-slot="relationship-done" onClick={() => setOpenSafe(false)}>
        {t("form.done")}
      </Button>
    </div>
  ) : null

  if (dropdown) {
    return (
      <FieldShell field={f}>
        <Popover open={open} onOpenChange={setOpenSafe} modal>
          <PopoverAnchor asChild>{trigger}</PopoverAnchor>
          <PopoverContent
            id={overlayId}
            data-slot="relationship-dropdown"
            aria-label={t("form.selectEntity", { entity })}
            align="start"
            className="flex w-[90vw] max-w-[800px] flex-col gap-2 p-2"
            onCloseAutoFocus={(e) => {
              // An Anchor is not a Radix Trigger: return focus to the field by hand.
              e.preventDefault()
              f.elementRef.current?.focus()
            }}
            onInteractOutside={(e) => {
              // A pointerdown on the trigger would close and its click reopen the popover.
              const target = e.target
              if (target instanceof Node && f.elementRef.current?.contains(target)) {
                e.preventDefault()
              }
            }}
          >
            <div data-slot="relationship-body" className="max-h-[400px] min-w-0 overflow-auto">
              {searchBox}
              {table}
            </div>
            {doneFooter}
          </PopoverContent>
        </Popover>
      </FieldShell>
    )
  }

  return (
    <FieldShell field={f}>
      {trigger}
      <Dialog open={open} onOpenChange={(next) => setOpenSafe(next)}>
        <DialogPortal>
          <DialogOverlay style={{ zIndex: overlayZIndex("modal") }} />
          <div className={POSITION_CLASS} style={{ zIndex: overlayZIndex("modal") }}>
            <DialogPrimitive.Content
              id={overlayId}
              data-slot="relationship-dialog"
              className={DIALOG_FRAME_CLASS}
              style={{ maxWidth: dialogWidth }}
              onCloseAutoFocus={(e) => {
                // The trigger is not a Radix DialogTrigger: return focus to it by hand.
                e.preventDefault()
                f.elementRef.current?.focus()
              }}
            >
              <OverlayLayer kind="modal" open={open}>
                <div className={cn(DIALOG_PANEL_CLASS, "flex flex-col overflow-hidden")}>
                  <DialogHeader className="pr-8">
                    <DialogTitle>{t("form.selectEntity", { entity })}</DialogTitle>
                    <DialogDescription className="sr-only">
                      {t("form.chooseFromList")}
                    </DialogDescription>
                  </DialogHeader>
                  <div data-slot="relationship-body" className="min-h-0 min-w-0 overflow-auto">
                    {searchBox}
                    {table}
                  </div>
                  {doneFooter}
                  <DialogClose className={DIALOG_CLOSE_CLASS} aria-label={t("common.close")}>
                    {renderIcon("close", { size: 16 })}
                  </DialogClose>
                </div>
              </OverlayLayer>
            </DialogPrimitive.Content>
          </div>
        </DialogPortal>
      </Dialog>
    </FieldShell>
  )
}
