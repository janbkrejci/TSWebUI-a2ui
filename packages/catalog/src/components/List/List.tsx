/**
 * List (catalog.md C12), ported from the Omnibus client's List and its `.aw-list*`
 * styles: `role=list` with one `role=listitem` wrapper per child, vertical or horizontal
 * scrolling, optional dividers and an empty state.
 */
import type { ChildList, ChildTemplate } from "@tswebui/protocol/types"
import { isChildTemplate, type WidgetProps } from "@tswebui/renderer/react"
import {
  ALIGN_VALUES,
  DIRECTION_VALUES,
  GAP_VALUES,
  type ListDirection,
} from "@tswebui/schemas/components/List/constants"
import type { ListDef } from "@tswebui/schemas/components/List/schema"
import type { ReactNode } from "react"
import { cn } from "../../lib/cn"
import { ALIGN_CLASSES, GAP_CLASSES, pickEnum } from "../Row/flex"

/** Every string is written out literally so Tailwind can scan it. */
export const LIST_CLASSES: Record<ListDirection, string> = {
  vertical: "flex min-h-0 min-w-0 flex-col overflow-y-auto",
  horizontal: "flex w-full min-w-0 flex-row overflow-x-auto overflow-y-hidden scrollbar-hidden",
}

/** `empty:hidden` drops the wrapper of a hidden child, so it leaves no gap or divider. */
export const ITEM_CLASSES: Record<ListDirection, string> = {
  vertical: "min-w-0 empty:hidden",
  horizontal: "min-w-0 max-w-[80%] shrink-0 empty:hidden",
}

export const DIVIDED_CLASSES: Record<ListDirection, string> = {
  vertical: "gap-0 divide-y divide-border",
  horizontal: "gap-0 divide-x divide-border",
}

export const ITEM_DIVIDED_CLASSES: Record<ListDirection, string> = {
  vertical: "py-2 first:pt-0 last:pb-0",
  horizontal: "px-2 first:pl-0 last:pr-0",
}

export const EMPTY_CLASSES =
  "flex min-w-0 items-center justify-center px-4 py-5 text-center text-sm italic text-muted-foreground"

const warned = new Set<string>()

function labelOf(value: unknown, key: "label" | "description"): string | null {
  if (typeof value !== "object" || value === null) return null
  const text = (value as Record<string, unknown>)[key]
  return typeof text === "string" && text !== "" ? text : null
}

function textOf(value: unknown): string | null {
  if (typeof value === "string") return value
  if (typeof value === "number" && Number.isFinite(value)) return String(value)
  return null
}

/** The valid child list: string ids or a template; anything else is empty (warns once, X12). */
function childrenOf(list: unknown, where: string): string[] | ChildTemplate {
  if (Array.isArray(list)) {
    return (list as ChildList as unknown[]).filter((id): id is string => typeof id === "string")
  }
  if (isChildTemplate(list)) return list
  if (list !== undefined && !warned.has(where)) {
    warned.add(where)
    console.warn(`[${where}] invalid children ${JSON.stringify(list)}, ignored`)
  }
  return []
}

export function List({ def, props, api }: WidgetProps<ListDef>): ReactNode {
  const where = `${def.component}#${def.id}`
  const direction = pickEnum(props.direction, DIRECTION_VALUES, "vertical", where, "direction")
  const align = pickEnum(props.align, ALIGN_VALUES, "stretch", where, "align")
  const gap = pickEnum(props.gap, GAP_VALUES, "sm", where, "gap")
  const divided = props.divided === true

  const accessibility: unknown = (props as { accessibility?: unknown }).accessibility
  const label = labelOf(accessibility, "label")
  const description = labelOf(accessibility, "description")
  const aria = {
    ...(label === null ? {} : { "aria-label": label }),
    ...(description === null ? {} : { "aria-description": description }),
  }

  const nodes = api.renderChildren(childrenOf(def.children, `${where}:children`))

  if (nodes.length === 0) {
    // No role=list without listitems (axe aria-required-children).
    return (
      <div data-slot="list" data-empty="" className={EMPTY_CLASSES} {...aria}>
        {textOf(props.emptyText)}
      </div>
    )
  }

  return (
    <div
      data-slot="list"
      data-direction={direction}
      role="list"
      className={cn(
        LIST_CLASSES[direction],
        ALIGN_CLASSES[align],
        divided ? DIVIDED_CLASSES[direction] : GAP_CLASSES[gap]
      )}
      {...aria}
    >
      {nodes.map((node, index) => (
        <div
          // Children have no stable key of their own here; position is the item's identity.
          key={String(index)}
          role="listitem"
          data-slot="list-item"
          className={cn(ITEM_CLASSES[direction], divided && ITEM_DIVIDED_CLASSES[direction])}
        >
          {node}
        </div>
      ))}
    </div>
  )
}
