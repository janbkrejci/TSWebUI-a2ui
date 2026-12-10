/**
 * Popover (catalog.md C53): a button that opens an anchored panel with
 * agent-rendered content, on the Radix popover of `ui/popover.tsx` (portalled into the current
 * overlay layer like the other popups).
 *
 * The open state is two-way (`open`); a user close (Escape, a click outside, the trigger) writes
 * false first and then fires `closeAction`; an agent close fires nothing. Radix moves the focus to
 * the first focusable element inside on open and back to the trigger on close. The dropdowns of
 * the fields inside (Select, Combobox, DateTimeInput, RelationshipPicker, MultiSelect) are Radix
 * layers nested in this one, so choosing an option in them is no click outside.
 */
import type { WidgetProps } from "@tswebui/renderer/react"
import {
  DEFAULT_POPOVER_WIDTH,
  POPOVER_ALIGNS,
  type PopoverAlign,
} from "@tswebui/schemas/components/Popover/constants"
import type { PopoverDef } from "@tswebui/schemas/components/Popover/schema"
import { formatNumber } from "@tswebui/schemas/runtime/format"
import { BUTTON_VARIANTS, type ButtonVariant } from "@tswebui/schemas/schema/constants"
import { type ReactNode, type SyntheticEvent, useState } from "react"
import { cn } from "../../lib/cn"
import { getIcon, renderIcon } from "../../runtime/icons"
import { useLocale } from "../../runtime/locale"
import { PopoverContent, Popover as PopoverRoot, PopoverTrigger } from "../../ui/popover"
import { buttonClasses } from "../Button/variants"

function toText(value: unknown): string {
  if (typeof value === "string") return value
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  return ""
}

function labelOf(value: unknown): string | null {
  if (value === null || typeof value !== "object") return null
  const text = (value as { label?: unknown }).label
  return typeof text === "string" && text !== "" ? text : null
}

const pick = <T extends string>(value: unknown, values: readonly T[], fallback: T): T =>
  typeof value === "string" && (values as readonly string[]).includes(value)
    ? (value as T)
    : fallback

/**
 * React events bubble through the Radix portal to the trigger's ancestors (a Table row, a Form):
 * keys and clicks in the panel stay in it, as in the Table's own popovers.
 */
const stop = (e: SyntheticEvent): void => e.stopPropagation()

/** Popover (C53): a trigger button and its anchored panel. */
export function Popover({ props, api }: WidgetProps<PopoverDef>): ReactNode {
  const locale = useLocale()
  const bound = api.isBound("open")
  const [local, setLocal] = useState(false)
  const open = bound ? props.open === true : local

  const label = toText(props.label)
  const rawCount: unknown = props.count
  const count =
    typeof rawCount === "number" && Number.isFinite(rawCount) && rawCount > 0
      ? Math.floor(rawCount)
      : 0
  const countText = count > 0 ? formatNumber(count, locale, 0) : ""
  const name = count > 0 ? `${label} (${countText})` : label
  const variant = pick<ButtonVariant>(props.variant, BUTTON_VARIANTS, "outline")
  const align = pick<PopoverAlign>(props.align, POPOVER_ALIGNS, "start")
  const rawWidth: unknown = props.width
  const width =
    typeof rawWidth === "number" && Number.isFinite(rawWidth) && rawWidth > 0
      ? rawWidth
      : DEFAULT_POPOVER_WIDTH
  const content: unknown = props.content
  const iconName: unknown = props.icon
  const hasIcon = getIcon(iconName) !== null
  const panelLabel = labelOf((props as { accessibility?: unknown }).accessibility) ?? label

  const onOpenChange = (next: boolean): void => {
    if (next === open) return
    setLocal(next)
    // Write before dispatch, so a context bound to the open path sees false (as Modal).
    api.write("open", next)
    if (!next && props.closeAction !== undefined) void api.dispatch(props.closeAction)
  }

  return (
    <PopoverRoot open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={count > 0 ? name : undefined}
          data-variant={variant}
          className={buttonClasses(variant, "md", "relative")}
        >
          {hasIcon ? renderIcon(iconName as string, { size: 16 }) : null}
          <span>{label}</span>
          {count > 0 && (
            <span
              data-slot="popover-count"
              aria-hidden="true"
              className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-xs font-label text-primary-foreground"
            >
              {countText}
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent
        align={align}
        role="dialog"
        data-popover-panel=""
        aria-label={panelLabel === "" ? undefined : panelLabel}
        className={cn("w-auto p-3")}
        style={{ width: `min(${width}px, calc(100vw - 16px))` }}
        onClick={stop}
        onKeyDown={stop}
      >
        {typeof content === "string" && content !== "" ? api.renderChild(content) : null}
      </PopoverContent>
    </PopoverRoot>
  )
}
