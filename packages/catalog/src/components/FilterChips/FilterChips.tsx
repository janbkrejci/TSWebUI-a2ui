/**
 * FilterChips (catalog.md C52): the active filter conditions of a list as removable
 * pills under its toolbar. Nothing renders (no box, no gap) without chips.
 *
 * A remove fires `removeAction` with the chip's `value`; the chip hides at once and the focus moves
 * to the next chip's remove button (else the previous one), so a keyboard user can go on removing.
 * The hidden values come back when the bound `items` change (the agent's answer).
 */
import type { JsonValue } from "@tswebui/protocol/types"
import type { WidgetProps } from "@tswebui/renderer/react"
import type { FilterChipsDef } from "@tswebui/schemas/components/FilterChips/schema"
import { TONES, type ToneT } from "@tswebui/schemas/schema/constants"
import { type ReactNode, useRef, useState } from "react"
import { cn } from "../../lib/cn"
import { renderIcon } from "../../runtime/icons"
import { useT } from "../../runtime/strings"
import { BADGE_CLASSES } from "../Badge/Badge"

export interface Chip {
  readonly value: string | number
  readonly label: string
  readonly tone: ToneT
}

/** The valid chips of `items`: a string or number `value` and a string `label`. */
export function chipsOf(items: unknown): Chip[] {
  if (!Array.isArray(items)) return []
  const out: Chip[] = []
  for (const item of items) {
    if (item === null || typeof item !== "object") continue
    const { value, label, tone } = item as { value?: unknown; label?: unknown; tone?: unknown }
    if (typeof value !== "string" && typeof value !== "number") continue
    if (typeof label !== "string" || label === "") continue
    out.push({
      value,
      label,
      tone:
        typeof tone === "string" && (TONES as readonly string[]).includes(tone)
          ? (tone as ToneT)
          : "neutral",
    })
  }
  return out
}

/** A neutral chip is a secondary pill; the tones use the soft Badge look (tokens only, X9). */
const chipTone = (tone: ToneT): string =>
  tone === "neutral"
    ? "border-transparent bg-secondary text-secondary-foreground"
    : BADGE_CLASSES[tone].soft

const keyOf = (value: string | number): string => `${typeof value}:${value}`

function labelOf(value: unknown): string | null {
  if (value === null || typeof value !== "object") return null
  const text = (value as { label?: unknown }).label
  return typeof text === "string" && text !== "" ? text : null
}

/** FilterChips (C52): one removable pill per active condition, an optional "Clear all". */
export function FilterChips({ props, api }: WidgetProps<FilterChipsDef>): ReactNode {
  const t = useT()
  const rawItems: unknown = props.items
  const itemsKey = JSON.stringify(rawItems ?? null)
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set())
  const [seenItems, setSeenItems] = useState(itemsKey)
  if (seenItems !== itemsKey) {
    setSeenItems(itemsKey)
    setHidden(new Set())
  }
  const listRef = useRef<HTMLUListElement>(null)
  const chips = chipsOf(rawItems).filter((chip) => !hidden.has(keyOf(chip.value)))
  if (chips.length === 0) return null

  const focusRemove = (index: number): void => {
    // After React drops the removed chip, the same index holds the next one.
    requestAnimationFrame(() => {
      const buttons =
        listRef.current?.querySelectorAll<HTMLButtonElement>('[data-slot="filter-chip-remove"]') ??
        []
      const target = buttons[Math.min(index, buttons.length - 1)]
      target?.focus()
    })
  }
  const remove = (chip: Chip, index: number): void => {
    setHidden((prev) => new Set([...prev, keyOf(chip.value)]))
    focusRemove(index)
    void api.dispatch(props.removeAction, { context: { value: chip.value as JsonValue } })
  }
  const clearAction = props.clearAction
  const clearLabel =
    typeof props.clearLabel === "string" && props.clearLabel !== ""
      ? props.clearLabel
      : t("toolbar.clearFilters")
  const label =
    labelOf((props as { accessibility?: unknown }).accessibility) ?? t("toolbar.filters")

  return (
    <div data-slot="filter-chips" className="flex min-w-0 flex-wrap items-center gap-1.5">
      <ul ref={listRef} aria-label={label} className="flex min-w-0 flex-wrap items-center gap-1.5">
        {chips.map((chip, index) => (
          <li
            key={keyOf(chip.value)}
            data-slot="filter-chip"
            data-tone={chip.tone}
            className={cn(
              "inline-flex h-6 max-w-full items-center gap-1 rounded-full border py-0.5 pr-0.5 pl-2.5 text-xs font-label",
              chipTone(chip.tone)
            )}
          >
            <span className="truncate">{chip.label}</span>
            <button
              type="button"
              data-slot="filter-chip-remove"
              aria-label={t("toolbar.removeFilter", { label: chip.label })}
              className={cn(
                "inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-full opacity-70 hover:bg-foreground/10 hover:opacity-100",
                "focus-visible:opacity-100 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
              )}
              onClick={() => remove(chip, index)}
              onKeyDown={(e) => {
                if (e.key !== "Backspace" && e.key !== "Delete") return
                e.preventDefault()
                remove(chip, index)
              }}
            >
              {renderIcon("close", { size: 12 })}
            </button>
          </li>
        ))}
      </ul>
      {clearAction !== undefined && chips.length >= 2 && (
        <button
          type="button"
          data-slot="filter-chips-clear"
          className={cn(
            "h-6 cursor-pointer rounded-sm px-1 text-xs font-label text-primary underline-offset-4 hover:underline",
            "focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
          )}
          onClick={() => {
            setHidden(new Set(chips.map((chip) => keyOf(chip.value))))
            void api.dispatch(clearAction)
          }}
        >
          {clearLabel}
        </button>
      )}
    </div>
  )
}
