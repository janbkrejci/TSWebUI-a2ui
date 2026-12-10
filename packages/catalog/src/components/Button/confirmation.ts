/**
 * Pure helpers of the Button confirmation dialog (catalog.md C18, port of TS `TsConfirmation`):
 * footer button normalization with the default Cancel/Confirm pair (D36), grouping by position
 * and the click-time snapshot of the parent action context (TS `pendingData`).
 */
import { type Action, isDataBinding, isFunctionCall, type JsonValue } from "@tswebui/protocol/types"
import {
  type ButtonVariant,
  CONFIRMATION_POSITIONS,
  type ConfirmationPosition,
} from "@tswebui/schemas/schema/constants"
import type { Translate } from "../../runtime/strings"
import { normalizeVariant } from "./variants"

/** A normalized dialog button; `index` is its place in the authored array (React key). */
export type ConfirmationButtonSpec = {
  readonly index: number
  readonly label: string
  readonly variant: ButtonVariant
  readonly confirm: boolean
  readonly position: ConfirmationPosition
  readonly action: Action | undefined
}

function normalizePosition(value: unknown): ConfirmationPosition {
  return typeof value === "string" && (CONFIRMATION_POSITIONS as readonly string[]).includes(value)
    ? (value as ConfirmationPosition)
    : "right"
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/**
 * The dialog buttons: missing, non-array or empty `buttons` give the default pair on the right,
 * Cancel (`default`) then Confirm (`primary`, confirm) (D36). `action` is kept only for
 * non-confirm buttons.
 */
export function normalizeConfirmationButtons(
  buttons: unknown,
  t: Translate
): ConfirmationButtonSpec[] {
  if (!Array.isArray(buttons) || buttons.length === 0) {
    return [
      {
        index: 0,
        label: t("common.cancel"),
        variant: "default",
        confirm: false,
        position: "right",
        action: undefined,
      },
      {
        index: 1,
        label: t("common.confirm"),
        variant: "primary",
        confirm: true,
        position: "right",
        action: undefined,
      },
    ]
  }
  return buttons.map((raw: unknown, index): ConfirmationButtonSpec => {
    const item = isObject(raw) ? raw : {}
    const confirm = item.confirm === true
    return {
      index,
      label: typeof item.label === "string" ? item.label : "",
      variant: normalizeVariant(item.variant),
      confirm,
      position: normalizePosition(item.position),
      action: !confirm && isObject(item.action) ? (item.action as Action) : undefined,
    }
  })
}

/** Buttons split into the left, center and right footer groups, each in array order. */
export function groupByPosition(
  specs: readonly ConfirmationButtonSpec[]
): Record<ConfirmationPosition, ConfirmationButtonSpec[]> {
  const groups: Record<ConfirmationPosition, ConfirmationButtonSpec[]> = {
    left: [],
    center: [],
    right: [],
  }
  for (const spec of specs) groups[spec.position].push(spec)
  return groups
}

/** The parent action captured at click time, dispatched unchanged on confirm. */
export type ActionSnapshot = {
  readonly action: Action | undefined
  readonly context: Record<string, JsonValue>
}

/**
 * Resolves the parent action context now (same rules as the renderer's `resolveActionContext`).
 * The snapshot action carries no author context: the resolved values travel as component context,
 * which the renderer never resolves again, so data changed while the dialog is open does not leak
 * in. A functionCall action has no context to capture; it runs when the user confirms.
 */
export function captureContext(
  action: Action | undefined,
  resolve: (value: unknown) => JsonValue | undefined
): ActionSnapshot {
  if (action === undefined || !("event" in action)) return { action, context: {} }
  const context: Record<string, JsonValue> = {}
  for (const [key, value] of Object.entries(action.event.context ?? {})) {
    const resolved =
      isDataBinding(value) || isFunctionCall(value)
        ? resolve(value)
        : structuredClone(value as JsonValue)
    if (resolved !== undefined) context[key] = resolved
  }
  return { action: { event: { name: action.event.name } }, context }
}
