import type { JsonValue } from "@tswebui/protocol/types"
import { isDataBinding } from "@tswebui/protocol/types"
import type { ImplicitCheck } from "@tswebui/renderer/core/checks"
import { resolveDataPath } from "@tswebui/renderer/core/resolve"
import type { WidgetProps } from "@tswebui/renderer/react"
import type { LineItemsDef } from "@tswebui/schemas/components/LineItems/schema"
import {
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { FieldShell } from "../../field/FieldShell"
import { useField } from "../../field/useField"
import { cn } from "../../lib/cn"
import { renderIcon } from "../../runtime/icons"
import { useT } from "../../runtime/strings"
import { Button } from "../../ui/button"
import { insertionIndex } from "../Kanban/dndModel"
import { LineItemsCell } from "./cells"
import { type ColumnSpec, isEditable, normalizeColumns } from "./columns"
import {
  createRow,
  dropTarget,
  insertRow,
  movePointer,
  moveRow,
  type Row,
  readRows,
  removeRow,
  setCell,
} from "./rows"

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

function count(value: unknown): number | undefined {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : undefined
}

/** What to focus after the next render: a cell editor, a row grip or a row's remove button. */
type PendingFocus =
  | { kind: "cell"; row: number; key: string }
  | { kind: "grip" | "remove"; row: number }
  | { kind: "add" }

let keySeed = 0
const nextKey = (): string => `r${++keySeed}`

/**
 * LineItems (C50, Omnibus RD15): editable line items of a document inside a Form. The value is
 * the path of an array of row objects; every local change (cell edit, add, remove, move) writes
 * the whole new array, so the row order in the data model is the order shown.
 *
 * Each cell registers with the Form under the JSON Pointer of its value (`cells.tsx`), so the
 * Form's submit checks, its errors map and `dirty`/`touched` work per cell. The registration is
 * keyed by the row's React key and a removed or moved row re-keys the errors map, so client and
 * server errors belong to their row. The grid itself
 * registers at the array's path: its implicit checks are `required` (at least one row),
 * `minRows` and `maxRows`, and a server error at the array path shows under the grid.
 *
 * `changeAction` is sent after every committed change with `op` (`cell`, `add`, `remove`,
 * `move`) and `rowIndex` (plus `key` and `value` for a cell, `from` for a move), so the server
 * can recompute readonly columns and totals. Rows have no ids; React keys are kept locally in
 * step with the local operations and regenerated when the array length changes from outside.
 *
 * Keyboard: Tab follows the DOM (grip, cells, remove of each row); ArrowUp / ArrowDown in a text,
 * number or money cell move to the same column of the previous / next row; Alt+ArrowUp / Down on
 * a grip or a cell moves the row; Enter commits a cell and on the last row adds a row; Escape
 * restores the value a cell had when it gained focus.
 */
export function LineItems({ props, def, api }: WidgetProps<LineItemsDef>): ReactNode {
  const t = useT()
  const where = `${api.surfaceId}/${api.componentId}`

  const rows = readRows(props.value)
  const rowsRef = useRef<Row[]>(rows)
  rowsRef.current = rows

  const rawColumns: unknown = props.columns
  const columnsKey = JSON.stringify(rawColumns ?? null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: columns are keyed by their JSON so a re-resolved but equal array keeps the memo.
  const columns = useMemo(() => normalizeColumns(rawColumns), [columnsKey])
  useEffect(() => {
    normalizeColumns(rawColumns, (index, reason) =>
      warnOnce(
        `${where}/columns/${index}`,
        `[a2ui] LineItems #${where}: column ${index} ${reason}, skipped`
      )
    )
  }, [rawColumns, where])

  const bound = isDataBinding(def.value)
  useEffect(() => {
    if (!bound) {
      warnOnce(`${where}/value`, `[a2ui] LineItems #${where}: value is not bound; edits go nowhere`)
    }
  }, [bound, where])
  const arrayPath = isDataBinding(def.value)
    ? resolveDataPath(def.value["@path"], api.scope)
    : undefined

  const minRows = count(props.minRows) ?? 0
  const maxRows = count(props.maxRows)
  const required = props.required === true
  const reorderable = props.reorderable !== false

  const rowCount = rows.length
  const implicitChecks = useMemo(() => {
    const rules: ImplicitCheck[] = []
    if (required) {
      const condition = rowCount > 0
      const message = t("form.requiredMessage")
      rules.push(() => ({ condition, message }))
    }
    if (minRows > 0) {
      const condition = rowCount >= minRows
      const message = t("lineItems.minRows", { n: minRows })
      rules.push(() => ({ condition, message }))
    }
    if (maxRows !== undefined) {
      const condition = rowCount <= maxRows
      const message = t("lineItems.maxRows", { n: maxRows })
      rules.push(() => ({ condition, message }))
    }
    return rules
  }, [required, rowCount, minRows, maxRows, t])

  const f = useField<HTMLButtonElement>({
    api,
    def,
    props: {
      label: toText(props.label),
      // `required` is the row-count rule above: the generic empty check does not treat [] as empty.
      required: false,
      disabled: props.disabled === true,
      readOnly: props.readOnly === true,
      hint: typeof props.hint === "string" ? props.hint : undefined,
      error: typeof props.error === "string" ? props.error : undefined,
      hideLabel: props.hideLabel === true,
      excludeFromSubmit: props.excludeFromSubmit === true,
      visible: (props as { visible?: unknown }).visible !== false,
    },
    implicitChecks,
  })
  const { readOnly, disabled } = f
  const locked = readOnly || disabled

  // React keys of the rows, kept in step with local operations.
  const keysRef = useRef<string[]>([])
  if (keysRef.current.length !== rows.length) keysRef.current = rows.map(nextKey)

  const rootRef = useRef<HTMLTableElement | null>(null)
  const bodyRef = useRef<HTMLTableSectionElement | null>(null)
  const pendingFocus = useRef<PendingFocus | null>(null)
  const [announcement, setAnnouncement] = useState("")

  useLayoutEffect(() => {
    const target = pendingFocus.current
    if (target === null) return
    pendingFocus.current = null
    const root = rootRef.current
    if (target.kind === "add") {
      f.elementRef.current?.focus()
      return
    }
    const selector =
      target.kind === "cell"
        ? `[data-li-row="${target.row}"][data-li-key="${target.key}"]`
        : `[data-li-${target.kind}="${target.row}"]`
    const element = root?.querySelector<HTMLElement>(selector)
    if (element) element.focus()
    else f.elementRef.current?.focus()
  })

  const changeAction = props.changeAction
  const sendChange = (context: Record<string, JsonValue>): void => {
    if (changeAction !== undefined) void api.dispatch(changeAction, { context })
  }

  /** Writes the whole array; `keys` are the React keys of the new rows. */
  const writeRows = (next: Row[], keys: string[]): void => {
    keysRef.current = keys
    rowsRef.current = next
    api.write("value", next as JsonValue)
  }

  /** A structural change: the field action first, then the Form (catalog.md §5.8 order). */
  const structural = (next: Row[], keys: string[], context: Record<string, JsonValue>): void => {
    const before = keysRef.current
    writeRows(next, keys)
    if (arrayPath !== undefined) {
      const newIndex = (index: number): number | undefined => {
        const at = keys.indexOf(before[index] ?? "")
        return at < 0 ? undefined : at
      }
      f.form.moveErrors((pointer) => movePointer(pointer, arrayPath, newIndex))
    }
    sendChange(context)
    f.form.notifyCommit(next as JsonValue)
    f.onBlur()
  }

  const canAdd = !locked && (maxRows === undefined || rows.length < maxRows)
  const canRemove = !locked && rows.length > minRows
  const canMove = !locked && reorderable

  const firstEditable: ColumnSpec | undefined = columns.find(isEditable)

  const addRow = (): void => {
    if (!canAdd) return
    const current = rowsRef.current
    const index = current.length
    const next = insertRow(current, index, createRow(props.newRow))
    structural(next, [...keysRef.current, nextKey()], { op: "add", rowIndex: index })
    pendingFocus.current =
      firstEditable === undefined
        ? { kind: "remove", row: index }
        : { kind: "cell", row: index, key: firstEditable.key }
    setAnnouncement(t("lineItems.rowAdded", { n: index + 1 }))
  }

  const deleteRow = (index: number): void => {
    if (!canRemove) return
    const next = removeRow(rowsRef.current, index)
    structural(next, removeRow(keysRef.current, index), { op: "remove", rowIndex: index })
    pendingFocus.current =
      next.length === 0
        ? { kind: "add" }
        : { kind: "remove", row: Math.min(index, next.length - 1) }
    setAnnouncement(t("lineItems.rowRemoved", { n: index + 1 }))
  }

  const move = (from: number, to: number, focus: PendingFocus | null): void => {
    const current = rowsRef.current
    if (!canMove || to < 0 || to >= current.length || to === from) return
    const next = moveRow(current, from, to)
    structural(next, moveRow(keysRef.current, from, to), { op: "move", rowIndex: to, from })
    pendingFocus.current = focus
    setAnnouncement(t("lineItems.movedTo", { n: to + 1 }))
  }

  const onCellWrite = (rowIndex: number, key: string, value: JsonValue): void => {
    if (locked) return
    writeRows(setCell(rowsRef.current, rowIndex, key, value), keysRef.current)
  }

  const onCellCommit = (rowIndex: number, key: string, value: JsonValue): void => {
    sendChange({ op: "cell", rowIndex, key, value })
  }

  const onCellEnter = (rowIndex: number): void => {
    if (rowIndex === rowsRef.current.length - 1) addRow()
  }

  const onGridKeyDown = (e: KeyboardEvent<HTMLTableElement>): void => {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return
    if (e.ctrlKey || e.metaKey || e.shiftKey) return
    const target = e.target as HTMLElement
    const rowText = target.dataset.liRow ?? target.dataset.liGrip
    if (rowText === undefined) return
    const row = Number(rowText)
    const delta = e.key === "ArrowUp" ? -1 : 1
    if (e.altKey) {
      e.preventDefault()
      const key = target.dataset.liKey
      move(
        row,
        row + delta,
        key === undefined
          ? { kind: "grip", row: row + delta }
          : { kind: "cell", row: row + delta, key }
      )
      return
    }
    const key = target.dataset.liKey
    if (key === undefined || target.dataset.liNav === undefined) return
    const element = rootRef.current?.querySelector<HTMLElement>(
      `[data-li-row="${row + delta}"][data-li-key="${key}"]`
    )
    if (element) {
      e.preventDefault()
      element.focus()
    }
  }

  // Drag and drop within this grid only: rows never leave it.
  const dragFrom = useRef<number | null>(null)
  const [dropSlot, setDropSlot] = useState<number | null>(null)
  const slotAt = (clientY: number): number => {
    const body = bodyRef.current
    if (body === null) return 0
    const boxes = [...body.querySelectorAll<HTMLElement>(':scope > tr[data-slot="line-items-row"]')]
      .map((el) => el.getBoundingClientRect())
      .map((r) => ({ top: r.top, bottom: r.bottom }))
    return insertionIndex(boxes, clientY)
  }
  const onDragStart = (e: DragEvent<HTMLButtonElement>, index: number): void => {
    if (!canMove) return
    dragFrom.current = index
    e.dataTransfer?.setData?.("text/plain", String(index + 1))
    if (e.dataTransfer) e.dataTransfer.effectAllowed = "move"
  }
  const onDragOver = (e: DragEvent<HTMLTableSectionElement>): void => {
    if (dragFrom.current === null) return
    e.preventDefault()
    const slot = slotAt(e.clientY)
    if (slot !== dropSlot) setDropSlot(slot)
  }
  const endDrag = (): void => {
    dragFrom.current = null
    setDropSlot(null)
  }
  const onDrop = (e: DragEvent<HTMLTableSectionElement>): void => {
    const from = dragFrom.current
    if (from === null) return
    e.preventDefault()
    const to = dropTarget(from, slotAt(e.clientY))
    endDrag()
    move(from, to, { kind: "grip", row: to })
  }

  const showGrip = reorderable && !readOnly
  const showActions = !readOnly
  const colSpan = columns.length + 1 + (showGrip ? 1 : 0) + (showActions ? 1 : 0)
  const label = f.label
  const shellField = { ...f, required }
  const hintId = `${f.ids.control}-move-hint`
  const excludeFromSubmit = props.excludeFromSubmit === true

  return (
    <FieldShell field={shellField}>
      <div className="w-full overflow-x-auto" data-slot="line-items">
        <table
          ref={rootRef}
          id={f.ids.control}
          role="grid"
          aria-labelledby={f.hideLabel || label === "" ? undefined : f.ids.label}
          aria-label={f.hideLabel && label !== "" ? label : undefined}
          aria-describedby={f.message === undefined ? undefined : f.ids.message}
          aria-invalid={f.invalid ? true : undefined}
          aria-readonly={readOnly ? true : undefined}
          aria-disabled={disabled ? true : undefined}
          onKeyDown={onGridKeyDown}
          className="w-full border-collapse text-sm"
        >
          <thead>
            <tr className="border-b leading-tight">
              {showGrip && (
                <th scope="col" className="w-8 px-1 pb-1.5">
                  <span className="sr-only">{t("lineItems.move")}</span>
                </th>
              )}
              <th
                scope="col"
                className="w-8 px-1 pb-1.5 text-right font-label text-muted-foreground"
              >
                {t("lineItems.rowNumber")}
              </th>
              {columns.map((column) => (
                <th
                  key={column.key}
                  scope="col"
                  aria-required={column.required ? true : undefined}
                  style={column.width === undefined ? undefined : { width: column.width }}
                  className={cn(
                    "px-1 pb-1.5 font-label",
                    column.align === "end" ? "text-right" : "text-left"
                  )}
                >
                  {column.title}
                  {column.required && (
                    <span aria-hidden="true" className="ml-0.5">
                      *
                    </span>
                  )}
                </th>
              ))}
              {showActions && (
                <th scope="col" className="w-10 px-1 pb-1.5">
                  <span className="sr-only">{t("lineItems.actions")}</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody
            ref={bodyRef}
            onDragOver={onDragOver}
            onDrop={onDrop}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropSlot(null)
            }}
          >
            {rows.length === 0 ? (
              <tr>
                <td
                  role="gridcell"
                  colSpan={colSpan}
                  className="px-1 py-3 text-center text-muted-foreground"
                >
                  {t("lineItems.empty")}
                </td>
              </tr>
            ) : (
              rows.map((row, rowIndex) => (
                <tr
                  key={keysRef.current[rowIndex]}
                  data-slot="line-items-row"
                  className={cn(
                    "border-b align-top",
                    dropSlot === rowIndex && "shadow-[inset_0_2px_0_0_var(--color-primary)]",
                    dropSlot === rows.length &&
                      rowIndex === rows.length - 1 &&
                      "shadow-[inset_0_-2px_0_0_var(--color-primary)]"
                  )}
                >
                  {showGrip && (
                    <td role="gridcell" className="px-1 py-1">
                      <button
                        type="button"
                        draggable={canMove}
                        disabled={!canMove}
                        data-li-grip={rowIndex}
                        aria-label={t("lineItems.moveRow", { n: rowIndex + 1 })}
                        aria-describedby={hintId}
                        onDragStart={(e) => onDragStart(e, rowIndex)}
                        onDragEnd={endDrag}
                        className="flex size-control-sm cursor-grab items-center justify-center rounded-md text-muted-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {renderIcon("dragIndicator", { size: 16 })}
                      </button>
                    </td>
                  )}
                  <td
                    role="gridcell"
                    className="px-1 py-1.5 text-right tabular-nums text-muted-foreground"
                  >
                    {rowIndex + 1}
                  </td>
                  {columns.map((column) => (
                    <td role="gridcell" key={column.key} className="px-1 py-1">
                      <LineItemsCell
                        api={api}
                        column={column}
                        rowIndex={rowIndex}
                        rowKey={keysRef.current[rowIndex] ?? String(rowIndex)}
                        value={row[column.key]}
                        arrayPath={arrayPath}
                        disabled={props.disabled === true}
                        readOnly={props.readOnly === true}
                        excludeFromSubmit={excludeFromSubmit}
                        onWrite={onCellWrite}
                        onCommit={onCellCommit}
                        onEnter={onCellEnter}
                      />
                    </td>
                  ))}
                  {showActions && (
                    <td role="gridcell" className="px-1 py-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        data-li-remove={rowIndex}
                        disabled={!canRemove}
                        aria-label={t("lineItems.removeRow", { n: rowIndex + 1 })}
                        onClick={() => deleteRow(rowIndex)}
                      >
                        {renderIcon("delete", { size: 16 })}
                      </Button>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {showActions && (
        <Button
          ref={f.elementRef}
          type="button"
          variant="outline"
          size="sm"
          className="mt-2"
          disabled={!canAdd}
          onClick={addRow}
        >
          {renderIcon("add", { size: 16 })}
          {toText(props.addLabel) || t("lineItems.addRow")}
        </Button>
      )}
      {showGrip && (
        <span id={hintId} className="sr-only">
          {t("lineItems.moveHint")}
        </span>
      )}
      <div aria-live="polite" role="status" className="sr-only">
        {announcement}
      </div>
    </FieldShell>
  )
}
