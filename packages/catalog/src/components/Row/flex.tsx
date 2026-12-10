/**
 * Shared flex container of Row (C10) and Column (C11), ported from the Omnibus client's Row
 * (`JUSTIFY`, `ALIGN`, `gap`, `wrap`, weighted children) without its non-catalog props.
 *
 * The renderer does not apply `weight`, and the pre-rendered `children` carry no weight, so the
 * container renders its children itself and wraps each weighted child in a flex box.
 */
import type { ChildList, ChildTemplate, ComponentDef } from "@tswebui/protocol/types"
import {
  isChildTemplate,
  useComponentEntry,
  useSurface,
  type WidgetApi,
  type WidgetProps,
} from "@tswebui/renderer/react"
import {
  ALIGN_VALUES,
  type Align,
  GAP_VALUES,
  type Gap,
  JUSTIFY_VALUES,
  type Justify,
} from "@tswebui/schemas/components/Row/constants"
import type { RowDef } from "@tswebui/schemas/components/Row/schema"
import type { ReactNode } from "react"
import { cn } from "../../lib/cn"

export type Axis = "row" | "column"

/** Every string is written out literally so Tailwind can scan it. */
export const JUSTIFY_CLASSES_ROW: Record<Justify, string> = {
  start: "justify-start",
  center: "justify-center",
  end: "justify-end",
  spaceBetween: "justify-between",
  spaceAround: "justify-around",
  spaceEvenly: "justify-evenly",
  stretch: "justify-start *:min-w-0 *:flex-[1_1_0]",
}

export const JUSTIFY_CLASSES_COLUMN: Record<Justify, string> = {
  start: "justify-start",
  center: "justify-center",
  end: "justify-end",
  spaceBetween: "justify-between",
  spaceAround: "justify-around",
  spaceEvenly: "justify-evenly",
  stretch: "justify-start *:min-h-0 *:flex-[1_1_0%]",
}

export const JUSTIFY_CLASSES: Record<Axis, Record<Justify, string>> = {
  row: JUSTIFY_CLASSES_ROW,
  column: JUSTIFY_CLASSES_COLUMN,
}

export const ALIGN_CLASSES: Record<Align, string> = {
  start: "items-start",
  center: "items-center",
  end: "items-end",
  stretch: "items-stretch",
}

/** 0 / 4 / 8 / 16 / 24 px (D31). */
export const GAP_CLASSES: Record<Gap, string> = {
  none: "gap-0",
  xs: "gap-1",
  sm: "gap-2",
  md: "gap-4",
  lg: "gap-6",
}

export const AXIS_CLASSES: Record<Axis, string> = {
  row: "flex w-full min-w-0 flex-row",
  column: "flex min-w-0 flex-col",
}

const WEIGHT_BOX_CLASSES: Record<Axis, string> = {
  row: "flex min-w-0 flex-row empty:hidden *:min-w-0 *:flex-1",
  column: "flex min-h-0 min-w-0 flex-col empty:hidden *:min-h-0 *:flex-1",
}

// Malformed values warn once per component id and kind (X12).
const warned = new Set<string>()

function warnOnce(key: string, message: string): void {
  if (warned.has(key)) return
  warned.add(key)
  console.warn(message)
}

/** An enum prop: the value when valid, else the default; a malformed value warns once. */
export function pickEnum<T extends string>(
  value: unknown,
  values: readonly T[],
  fallback: T,
  where: string,
  prop: string
): T {
  if (value === undefined) return fallback
  if (typeof value === "string" && (values as readonly string[]).includes(value)) return value as T
  warnOnce(
    `${where}:${prop}`,
    `[${where}] invalid ${prop} ${JSON.stringify(value)}, using "${fallback}"`
  )
  return fallback
}

/** A child's flex-grow: a finite number > 0, else undefined; malformed values warn once. */
export function weightOf(def: ComponentDef | undefined): number | undefined {
  const weight = (def as { weight?: unknown } | undefined)?.weight
  if (weight === undefined || weight === 0) return undefined
  if (typeof weight === "number" && Number.isFinite(weight) && weight > 0) return weight
  warnOnce(
    `${def?.id ?? "?"}:weight`,
    `[${def?.id ?? "?"}] invalid weight ${JSON.stringify(weight)}, ignored`
  )
  return undefined
}

function labelOf(value: unknown, key: "label" | "description"): string | null {
  if (typeof value !== "object" || value === null) return null
  const text = (value as Record<string, unknown>)[key]
  return typeof text === "string" && text !== "" ? text : null
}

/**
 * Wraps a weighted child: `flex: n 1 0; min-width: 0` in longhand. On the column axis the basis
 * is a percentage: the content height in a Column of automatic height (a plain 0 would collapse the
 * child there), zero in one with a set height. `empty:hidden` drops the box
 * when the child is hidden (renders nothing), so it leaves no flex item and no gap.
 */
function WeightBox({
  axis,
  weight,
  children,
}: {
  axis: Axis
  weight: number
  children: ReactNode
}): ReactNode {
  return (
    <div
      data-a2ui-weight={String(weight)}
      className={WEIGHT_BOX_CLASSES[axis]}
      style={{
        flexGrow: weight,
        flexShrink: 1,
        flexBasis: axis === "column" ? "0%" : 0,
        minWidth: 0,
        ...(axis === "column" ? { minHeight: 0 } : {}),
      }}
    >
      {children}
    </div>
  )
}

/** One child of an explicit list; subscribes to the child's definition for its weight. */
function Slot({ id, axis, api }: { id: string; axis: Axis; api: WidgetApi }): ReactNode {
  const entry = useComponentEntry(useSurface(), id)
  const weight = weightOf(entry?.def)
  const child = api.renderChild(id)
  return weight === undefined ? (
    child
  ) : (
    <WeightBox axis={axis} weight={weight}>
      {child}
    </WeightBox>
  )
}

/** Template items; the template component's weight applies to every item. */
function TemplateSlots({
  template,
  axis,
  api,
}: {
  template: ChildTemplate
  axis: Axis
  api: WidgetApi
}): ReactNode {
  const entry = useComponentEntry(useSurface(), template.componentId)
  const weight = weightOf(entry?.def)
  const nodes = api.renderChildren(template)
  if (weight === undefined) return nodes
  return nodes.map((node, index) => (
    <WeightBox key={String(index)} axis={axis} weight={weight}>
      {node}
    </WeightBox>
  ))
}

/** Row and Column: a flex container on `axis` with justify, align, gap, wrap and weights. */
export function FlexContainer({
  axis,
  def,
  props,
  api,
}: { axis: Axis } & WidgetProps<RowDef>): ReactNode {
  const where = `${def.component}#${def.id}`
  const justify = pickEnum(props.justify, JUSTIFY_VALUES, "start", where, "justify")
  const align = pickEnum(props.align, ALIGN_VALUES, "stretch", where, "align")
  const gap = pickEnum(props.gap, GAP_VALUES, "md", where, "gap")
  const wrap = props.wrap === true

  const accessibility: unknown = (props as { accessibility?: unknown }).accessibility
  const label = labelOf(accessibility, "label")
  const description = labelOf(accessibility, "description")

  const list: unknown = def.children
  let content: ReactNode = null
  if (Array.isArray(list)) {
    content = (list as ChildList as unknown[])
      .filter((id): id is string => typeof id === "string")
      .map((id) => <Slot key={id} id={id} axis={axis} api={api} />)
  } else if (isChildTemplate(list)) {
    content = <TemplateSlots template={list} axis={axis} api={api} />
  } else if (list !== undefined) {
    warnOnce(`${where}:children`, `[${where}] invalid children ${JSON.stringify(list)}, ignored`)
  }

  return (
    <div
      data-slot={axis}
      className={cn(
        AXIS_CLASSES[axis],
        JUSTIFY_CLASSES[axis][justify],
        ALIGN_CLASSES[align],
        GAP_CLASSES[gap],
        wrap ? "flex-wrap" : "flex-nowrap"
      )}
      {...(label === null ? {} : { role: "group", "aria-label": label })}
      {...(description === null ? {} : { "aria-description": description })}
    >
      {content}
    </div>
  )
}
