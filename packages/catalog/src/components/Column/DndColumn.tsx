/**
 * Drag-and-drop Column (catalog.md C11 `dnd`, gap G4), ported from the Omnibus `DndColumn`
 * (`catalog/layout.tsx`) onto the catalog idioms. The pure model (gesture ownership, insertion
 * slot, payloads, the page drag store) is shared with Kanban (C37): `../Kanban/dndModel`.
 *
 * Columns with the same `group` are lists. Every id-listed child gets a focusable grip: dragging
 * it and dropping into a Column of the group dispatches the target's `moveAction` with
 * `{item, from, fromIndex, to, index}`; Alt+ArrowUp/ArrowDown on it dispatches the source's
 * `moveAction` with `{item, from, fromIndex, dir}`. Nothing moves locally (X5): the server's
 * answer redraws `children`. Template children have no grip.
 * A Tabs whose `dropGroups` contains the group also accepts the drag on its tab titles
 * (`dropAction`); a Tabs inside a dnd Column owns the gesture on its titles.
 *
 * Known limit (as in Omnibus): a dnd Column inside a template shares its id across instances,
 * so `from`/`to` cannot tell the instances apart.
 */
import type { ChildList, ChildTemplate, JsonValue } from "@tswebui/protocol/types"
import {
  isChildTemplate,
  useComponentEntry,
  useSurface,
  type WidgetApi,
  type WidgetProps,
} from "@tswebui/renderer/react"
import {
  ALIGN_VALUES,
  GAP_VALUES,
  JUSTIFY_VALUES,
} from "@tswebui/schemas/components/Column/constants"
import type { ColumnDef } from "@tswebui/schemas/components/Column/schema"
import {
  type DragEvent as ReactDragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react"
import { cn } from "../../lib/cn"
import { renderIcon } from "../../runtime/icons"
import { type Translate, useT } from "../../runtime/strings"
import {
  claimGesture,
  type DndSpec,
  dragStore,
  dropContext,
  type ItemBox,
  insertionIndex,
  keyMoveContext,
} from "../Kanban/dndModel"
import {
  ALIGN_CLASSES,
  AXIS_CLASSES,
  GAP_CLASSES,
  JUSTIFY_CLASSES,
  pickEnum,
  weightOf,
} from "../Row/flex"

const ITEM_SELECTOR = ':scope > [data-slot="column-dnd-item"]'

/** A hidden child renders nothing: its wrapper is hidden too and leaves no gap. */
const ITEM_CLASSES =
  "relative flex min-w-0 items-start gap-1 [&:has(>[data-slot=column-dnd-body]:empty)]:hidden"

function labelOf(value: unknown, key: "label" | "description"): string | null {
  if (typeof value !== "object" || value === null) return null
  const text = (value as Record<string, unknown>)[key]
  return typeof text === "string" && text !== "" ? text : null
}

/** Vertical boxes of the items directly in `root` (nested Columns' items excluded). */
function itemBoxes(root: HTMLElement | null): ItemBox[] {
  if (root === null) return []
  return [...root.querySelectorAll<HTMLElement>(ITEM_SELECTOR)].map((el) => {
    const r = el.getBoundingClientRect()
    return { top: r.top, bottom: r.bottom }
  })
}

// A percentage basis is the content height in a Column of automatic height, zero in a fixed one.
function weightStyle(weight: number | undefined) {
  return weight === undefined
    ? undefined
    : { flexGrow: weight, flexShrink: 1, flexBasis: "0%", minHeight: 0 }
}

function Indicator({ edge }: { edge: "top" | "bottom" }): ReactNode {
  return (
    <span
      aria-hidden="true"
      data-slot="column-dnd-indicator"
      data-edge={edge}
      className={cn(
        "bg-primary pointer-events-none absolute inset-x-0 h-0.5 rounded-full",
        edge === "top" ? "-top-[3px]" : "-bottom-[3px]"
      )}
    />
  )
}

interface ItemProps {
  id: string
  index: number
  edge: "top" | "bottom" | null
  dragging: boolean
  api: WidgetApi
  t: Translate
  onGripDragStart: (e: ReactDragEvent<HTMLElement>, id: string, index: number) => void
  onGripKeyDown: (e: ReactKeyboardEvent<HTMLElement>, id: string, index: number) => void
}

/** One id-listed child with its grip; subscribes to the child's definition for its weight. */
function DndItem({
  id,
  index,
  edge,
  dragging,
  api,
  t,
  onGripDragStart,
  onGripKeyDown,
}: ItemProps): ReactNode {
  const entry = useComponentEntry(useSurface(), id)
  return (
    <div
      data-slot="column-dnd-item"
      data-dnd-item={id}
      className={cn(ITEM_CLASSES, dragging && "opacity-50")}
      style={weightStyle(weightOf(entry?.def))}
    >
      {edge === null ? null : <Indicator edge={edge} />}
      <button
        type="button"
        draggable
        data-slot="column-dnd-handle"
        data-dnd-item={id}
        aria-label={t("dnd.handle")}
        title={t("dnd.handleHint")}
        className="text-muted-foreground hover:text-foreground focus-visible:ring-ring shrink-0 cursor-grab rounded-sm p-0.5 outline-none focus-visible:ring-2"
        onDragStart={(e) => onGripDragStart(e, id, index)}
        onDragEnd={() => dragStore.end()}
        onKeyDown={(e) => onGripKeyDown(e, id, index)}
      >
        {renderIcon("dragIndicator", { size: 14 })}
      </button>
      <div data-slot="column-dnd-body" className="min-w-0 flex-1">
        {api.renderChild(id)}
      </div>
    </div>
  )
}

/** Template children: static items (no grip), still counted by the drop slot. */
function TemplateItems({
  template,
  slot,
  api,
}: {
  template: ChildTemplate
  slot: number | null
  api: WidgetApi
}): ReactNode {
  const entry = useComponentEntry(useSurface(), template.componentId)
  const style = weightStyle(weightOf(entry?.def))
  const nodes = api.renderChildren(template)
  const n = nodes.length
  return nodes.map((node, index) => (
    <div key={String(index)} data-slot="column-dnd-item" className={ITEM_CLASSES} style={style}>
      {slot === index ? <Indicator edge="top" /> : null}
      {slot === n && index === n - 1 ? <Indicator edge="bottom" /> : null}
      <div data-slot="column-dnd-body" className="min-w-0 flex-1">
        {node}
      </div>
    </div>
  ))
}

/** Column with a valid `dnd`: a drag-and-drop list (see the module comment). */
export function DndColumn({
  def,
  props,
  api,
  dnd,
}: WidgetProps<ColumnDef> & { dnd: DndSpec }): ReactNode {
  const t = useT()
  const rootRef = useRef<HTMLDivElement>(null)
  const [slot, setSlot] = useState<number | null>(null)
  const [dragging, setDragging] = useState<string | null>(null)
  const [announcement, setAnnouncement] = useState("")

  useEffect(
    () =>
      dragStore.subscribe(() => {
        if (dragStore.current() === null) {
          setSlot(null)
          setDragging(null)
        }
      }),
    []
  )

  const where = `${def.component}#${def.id}`
  const justify = pickEnum(props.justify, JUSTIFY_VALUES, "start", where, "justify")
  const align = pickEnum(props.align, ALIGN_VALUES, "stretch", where, "align")
  const gap = pickEnum(props.gap, GAP_VALUES, "md", where, "gap")
  const wrap = props.wrap === true
  const accessibility: unknown = (props as { accessibility?: unknown }).accessibility
  const label = labelOf(accessibility, "label")
  const description = labelOf(accessibility, "description")
  const { group } = dnd

  const dispatch = (context: Record<string, JsonValue>) => {
    if (dnd.moveAction) void api.dispatch(dnd.moveAction, { context })
  }

  const onGripDragStart = (e: ReactDragEvent<HTMLElement>, id: string, index: number) => {
    e.stopPropagation()
    e.dataTransfer.setData("text/plain", id)
    e.dataTransfer.effectAllowed = "move"
    const itemEl = e.currentTarget.closest<HTMLElement>('[data-slot="column-dnd-item"]')
    if (itemEl !== null && typeof e.dataTransfer.setDragImage === "function") {
      e.dataTransfer.setDragImage(itemEl, 8, 8)
    }
    dragStore.begin({ item: id, from: def.id, fromIndex: index, group })
    setDragging(id)
    // The source may unmount mid-drag (the server redraws), so the end is also caught globally.
    const finish = () => {
      window.removeEventListener("dragend", finish, true)
      window.removeEventListener("drop", finish, true)
      setTimeout(() => dragStore.end(), 0)
    }
    window.addEventListener("dragend", finish, true)
    window.addEventListener("drop", finish, true)
  }

  const onGripKeyDown = (e: ReactKeyboardEvent<HTMLElement>, id: string, index: number) => {
    const ctx = keyMoveContext(e, { item: id, from: def.id, fromIndex: index })
    if (ctx === null) return
    e.preventDefault()
    e.stopPropagation()
    dispatch(ctx)
    setAnnouncement(t(ctx.dir === -1 ? "dnd.movedUp" : "dnd.movedDown"))
  }

  const over = (e: ReactDragEvent<HTMLDivElement>) => {
    if (!claimGesture(e.nativeEvent, group, dragStore.current())) return
    e.preventDefault()
    if (e.dataTransfer) e.dataTransfer.dropEffect = "move"
    const next = insertionIndex(itemBoxes(rootRef.current), e.clientY)
    setSlot((s) => (s === next ? s : next))
  }

  const leave = (e: ReactDragEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setSlot(null)
  }

  const drop = (e: ReactDragEvent<HTMLDivElement>) => {
    const drag = dragStore.current()
    if (drag === null || !claimGesture(e.nativeEvent, group, drag)) return
    e.preventDefault()
    const index = insertionIndex(itemBoxes(rootRef.current), e.clientY)
    dispatch(dropContext(drag, def.id, index))
    setAnnouncement(t("dnd.movedTo", { n: index + 1 }))
    setSlot(null)
    dragStore.end()
  }

  const list: unknown = def.children
  let content: ReactNode = null
  let n = 0
  if (Array.isArray(list)) {
    const ids = (list as ChildList as unknown[]).filter(
      (id): id is string => typeof id === "string"
    )
    n = ids.length
    content = ids.map((id, index) => (
      <DndItem
        key={id}
        id={id}
        index={index}
        edge={slot === index ? "top" : slot === n && index === n - 1 ? "bottom" : null}
        dragging={dragging === id}
        api={api}
        t={t}
        onGripDragStart={onGripDragStart}
        onGripKeyDown={onGripKeyDown}
      />
    ))
  } else if (isChildTemplate(list)) {
    // emptyText applies to an id list; the template items are counted where they render.
    n = -1
    content = <TemplateItems template={list} slot={slot} api={api} />
  }

  return (
    <div
      ref={rootRef}
      data-slot="column"
      data-dnd-group={group}
      data-dnd-column={def.id}
      className={cn(
        AXIS_CLASSES.column,
        JUSTIFY_CLASSES.column[justify],
        ALIGN_CLASSES[align],
        GAP_CLASSES[gap],
        wrap ? "flex-wrap" : "flex-nowrap",
        "relative"
      )}
      {...(label === null ? {} : { role: "group", "aria-label": label })}
      {...(description === null ? {} : { "aria-description": description })}
      onDragEnter={over}
      onDragOver={over}
      onDragLeave={leave}
      onDrop={drop}
    >
      {n === 0 ? (
        <div
          data-slot="column-dnd-empty"
          className={cn(
            "text-muted-foreground min-h-10 rounded-md border border-dashed px-3 py-2 text-center text-sm transition-colors",
            slot !== null && "bg-primary/10"
          )}
        >
          {dnd.emptyText ?? ""}
        </div>
      ) : null}
      {content}
      <span role="status" aria-live="polite" data-slot="column-dnd-status" className="sr-only">
        {announcement}
      </span>
    </div>
  )
}
