import type { WidgetProps } from "@tswebui/renderer/react"
import type { AccordionDef } from "@tswebui/schemas/components/Accordion/schema"
import { type ReactNode, useState } from "react"
import {
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
  Accordion as UiAccordion,
} from "../../ui/accordion"
import { STYLE_CLASSES } from "../Text/variants"

type Variant = "default" | "section" | "compact"

/**
 * Classes of each `variant`: `section` gives the trigger the type of a level-4 Text
 * heading (a folded form section titles like a plain one), `compact` a dense borderless header for
 * a folded detail inside a list item.
 */
const VARIANT_CLASSES: Record<Variant, { item: string; trigger: string; content: string }> = {
  default: { item: "", trigger: "", content: "" },
  section: {
    item: "border-b-0",
    trigger: `py-2 ${STYLE_CLASSES.h4}`,
    content: "",
  },
  compact: {
    item: "border-b-0",
    trigger: "justify-start gap-1 py-1 text-xs text-muted-foreground",
    content: "pb-1 text-sm",
  },
}

const toVariant = (value: unknown): Variant =>
  value === "section" || value === "compact" ? value : "default"

/** Converts a resolved value to display text: strings as is, numbers and booleans via String. */
function toDisplayString(value: unknown): string {
  if (typeof value === "string") return value
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  return ""
}

const isIndex = (value: unknown, n: number): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value < n

/** Valid open indices (unique, ascending): a number becomes one index, an array is filtered. */
function toIndices(raw: unknown, n: number): number[] {
  const list: unknown[] = Array.isArray(raw) ? raw : [raw]
  const valid = list.filter((v): v is number => isIndex(v, n))
  return [...new Set(valid)].sort((a, b) => a - b)
}

type ItemView = { readonly title: string; readonly child: unknown }

function toItem(raw: unknown): ItemView {
  const item = raw !== null && typeof raw === "object" ? (raw as Record<string, unknown>) : {}
  return { title: toDisplayString(item.title), child: item.child }
}

const sameIndices = (a: readonly number[], b: readonly number[]): boolean =>
  a.length === b.length && a.every((v, i) => v === b[i])

/** Accordion (C15): Radix accordion with a two-way open index (single) or indices (multiple). */
export function Accordion({ props, api }: WidgetProps<AccordionDef>): ReactNode {
  const itemsProp: unknown = props.items
  const items = Array.isArray(itemsProp) ? itemsProp.map(toItem) : []
  const multiple = props.multiple === true
  const variant = toVariant(props.variant)
  const classes = VARIANT_CLASSES[variant]
  const bound = api.isBound("value")
  const resolved = toIndices(props.value, items.length)
  const key = resolved.join(",")

  // Unbound: local state seeded from the literal; a changed literal re-seeds it.
  const [local, setLocal] = useState<number[]>(resolved)
  const [seed, setSeed] = useState<string>(key)
  if (!bound && seed !== key) {
    setSeed(key)
    setLocal(resolved)
  }

  if (items.length === 0) return null
  const all = bound ? resolved : local
  // Single mode: only the first valid index counts.
  const open = multiple ? all : all.slice(0, 1)

  const commit = (next: number[], written: number | number[] | null): void => {
    if (sameIndices(next, open)) return
    setLocal(next)
    if (bound) api.write("value", written)
  }

  const onSingle = (v: string): void => {
    const i = v === "" ? null : Number(v)
    const next = i !== null && isIndex(i, items.length) ? i : null
    commit(next === null ? [] : [next], next)
  }

  const onMultiple = (vs: string[]): void => {
    const next = toIndices(vs.map(Number), items.length)
    commit(next, next)
  }

  const sections = items.map((item, i) => (
    <AccordionItem key={i} value={String(i)} className={classes.item}>
      <AccordionTrigger className={classes.trigger}>{item.title}</AccordionTrigger>
      <AccordionContent className={classes.content}>
        {typeof item.child === "string" && item.child !== ""
          ? api.renderChild(item.child, { key: String(i) })
          : null}
      </AccordionContent>
    </AccordionItem>
  ))

  // Radix types `single` and `multiple` as a discriminated union, so both branches are explicit.
  return multiple ? (
    <UiAccordion
      type="multiple"
      value={open.map(String)}
      onValueChange={onMultiple}
      data-variant={variant}
      className="w-full"
    >
      {sections}
    </UiAccordion>
  ) : (
    <UiAccordion
      type="single"
      collapsible
      value={open[0] === undefined ? "" : String(open[0])}
      onValueChange={onSingle}
      data-variant={variant}
      className="w-full"
    >
      {sections}
    </UiAccordion>
  )
}
