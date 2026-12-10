/**
 * Field keyboard helpers K1–K3 (catalog.md §5.7, D18): the shared Enter and Escape handling of the
 * atomic form fields. A port with fixes of TSWebUI `ts-form/utils.ts` `handleFieldKeyDown`.
 *
 * - K1 Enter in a single-line field: `enterAction` when set (context `{value}`, X5), otherwise
 *   `enterBehavior`: `submit` (default inside a Form unless it has `submitOnEnter=false`) triggers
 *   the Form's submit button, `next` focuses the next operable control of the Form, `none` does
 *   nothing. A multiline field (longText) runs K1 only on Ctrl/Cmd+Enter. A field can consume the
 *   Enter (`consumeEnter`) when it only evaluated an expression or committed a typed value.
 * - K2 Escape: (1) an open popover/listbox closes first, (2) the field's `escapeAction`, (3) the
 *   Form's cancel button, (4) otherwise the key bubbles to the Escape stack (Modal, Window).
 * - K3 A readOnly Form turns off the Form-level K1/K2 behaviours; a readOnly or disabled field
 *   fires no actions.
 *
 * Fixes against TSWebUI: Escape never clears the value and never emits cancel by itself (B10);
 * Enter `submit` = `requestSubmit('submit')` through the Button's gate with checks (B11); the
 * "first visible enabled button" fallback is dropped.
 *
 * The Button owns the gate: keys.ts never calls `requestSubmit` and never dispatches the submit or
 * cancel action. It finds the role button and calls `click()`, so Enter and a mouse click run the
 * same gate (`requestSubmit`, `focusFirstInvalid` on `invalid`, then confirmation and dispatch).
 *
 * DOM contract the Form and Button (C18) apply:
 * - `FORM_ROOT_ATTR` on the Form root element, value = the Form componentId (`FormConfig`).
 * - `FORM_FOOTER_ATTR` on the footer container; footer buttons win over body buttons.
 * - `FORM_ROLE_ATTR` on a role button's focusable element: `submit`, `cancel` or `reset`.
 * - `FORM_SUBMIT_ON_ENTER_ATTR="false"` on the Form root when `submitOnEnter` is false.
 *
 * Escape-handled convention (`runtime/overlay.tsx`): whoever handles a key calls
 * `preventDefault()`, nobody calls `stopPropagation()`. Radix closes an open popover in the
 * document capture phase and prevents the event, so this handler ignores prevented events, and an
 * Escape it does not handle reaches the Escape stack in the bubble phase.
 */
import type { Action, JsonValue } from "@tswebui/protocol/types"
import { useFormApi, type WidgetApi } from "@tswebui/renderer/react"
import { type KeyboardEvent, useCallback, useRef } from "react"
import type { FieldState } from "./useField"

/** On the Form root element; value = the Form componentId (FormConfig.componentId). */
export const FORM_ROOT_ATTR = "data-a2ui-form"
/** On the Form footer container (footer buttons win over body buttons, K1). */
export const FORM_FOOTER_ATTR = "data-a2ui-form-footer"
/** On a role button's focusable element: "submit" | "cancel" | "reset". */
export const FORM_ROLE_ATTR = "data-form-role"
/** On the Form root: "false" when the Form has submitOnEnter=false. */
export const FORM_SUBMIT_ON_ENTER_ATTR = "data-submit-on-enter"

export type EnterBehavior = "submit" | "next" | "none"
export type FormButtonRole = "submit" | "cancel"

const CONTROL_SELECTOR =
  "input:not([type=hidden]), textarea, select, button, [role=combobox], [contenteditable=true]"

/** Nearest ancestor (inclusive) whose FORM_ROOT_ATTR equals formId; null if none. */
export function findFormRoot(from: Element, formId: string): HTMLElement | null {
  let el: Element | null = from
  while (el !== null) {
    if (el instanceof HTMLElement && el.getAttribute(FORM_ROOT_ATTR) === formId) return el
    el = el.parentElement
  }
  return null
}

function isHiddenElement(el: Element): boolean {
  if (el.hasAttribute("hidden") || el.hasAttribute("inert")) return true
  if (el.getAttribute("aria-hidden") === "true") return true
  const view = el.ownerDocument.defaultView
  if (view === null) return false
  const style = view.getComputedStyle(el)
  return style.display === "none" || style.visibility === "hidden"
}

/** True when el and its ancestors up to (and including) root are rendered and not hidden. */
export function isShown(el: Element, root?: Element): boolean {
  let cur: Element | null = el
  while (cur !== null) {
    if (isHiddenElement(cur)) return false
    if (cur === root) return true
    cur = cur.parentElement
  }
  return true
}

function isEnabled(el: Element): boolean {
  return !el.matches(":disabled") && el.getAttribute("aria-disabled") !== "true"
}

function closestFormRoot(el: Element): Element | null {
  return el.closest(`[${FORM_ROOT_ATTR}]`)
}

/** First shown, enabled FORM_ROLE_ATTR=role button: inside FORM_FOOTER_ATTR first, then document order. */
export function findFormButton(root: HTMLElement, role: FormButtonRole): HTMLElement | null {
  const candidates = Array.from(root.querySelectorAll<HTMLElement>(`[${FORM_ROLE_ATTR}]`)).filter(
    (el) =>
      el.getAttribute(FORM_ROLE_ATTR) === role &&
      closestFormRoot(el) === root &&
      isEnabled(el) &&
      isShown(el, root)
  )
  const inFooter = candidates.find((el) => {
    const footer = el.closest(`[${FORM_FOOTER_ATTR}]`)
    return footer !== null && root.contains(footer) && closestFormRoot(footer) === root
  })
  return inFooter ?? candidates[0] ?? null
}

/** Focuses the next focusable control after `from` inside root; returns it or null (no wrap). */
export function focusNextControl(root: HTMLElement, from: HTMLElement): HTMLElement | null {
  const next = Array.from(root.querySelectorAll<HTMLElement>(CONTROL_SELECTOR)).find(
    (el) =>
      el !== from &&
      !from.contains(el) &&
      (from.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0 &&
      !el.matches(":disabled") &&
      el.tabIndex >= 0 &&
      el.getAttribute("tabindex") !== "-1" &&
      isShown(el, root)
  )
  if (next === undefined) return null
  next.focus()
  return next
}

export interface FieldKeysOptions {
  /** Resolved `enterAction` prop: fired instead of enterBehavior (context {value}). */
  enterAction?: Action | undefined
  /** Resolved `enterBehavior`; default "submit" inside a Form whose root has no data-submit-on-enter="false", else "none". */
  enterBehavior?: EnterBehavior | undefined
  /** Resolved `escapeAction` prop (context {value}). */
  escapeAction?: Action | undefined
  /** longText: plain Enter is a newline; only Ctrl/Cmd+Enter runs K1. */
  multiline?: boolean | undefined
  /** Current value for the {value} action context (X5). */
  getValue: () => JsonValue
  /**
   * Runs first on a K1 Enter. Return true when this Enter only evaluated an expression or
   * committed a manually typed value (NumberField, DateTimeInput): the Enter is consumed
   * (preventDefault) and no action or behaviour runs.
   */
  consumeEnter?: (() => boolean) | undefined
}

export interface FieldKeys {
  onKeyDown(event: KeyboardEvent<HTMLElement>): void
}

interface Latest {
  field: Pick<FieldState, "readOnly" | "disabled">
  api: Pick<WidgetApi, "dispatch">
  options: FieldKeysOptions
  form: ReturnType<typeof useFormApi>
}

/** Enter (K1) and Escape (K2) handling of a field; spread `onKeyDown` onto the control. */
export function useFieldKeys(
  field: Pick<FieldState, "readOnly" | "disabled">,
  api: Pick<WidgetApi, "dispatch">,
  options: FieldKeysOptions
): FieldKeys {
  const form = useFormApi()
  const latest = useRef<Latest>({ field, api, options, form })
  latest.current = { field, api, options, form }

  const onKeyDown = useCallback((event: KeyboardEvent<HTMLElement>) => {
    if (event.defaultPrevented || event.nativeEvent.defaultPrevented) return
    if (event.nativeEvent.isComposing) return
    if (event.key !== "Enter" && event.key !== "Escape") return

    const { field, api, options, form } = latest.current
    const formReadOnly = form?.config.readOnly === true
    const fieldInert = field.readOnly || field.disabled
    const root = form ? findFormRoot(event.currentTarget, form.config.componentId) : null

    if (event.key === "Enter") {
      if (options.multiline === true && !event.ctrlKey && !event.metaKey) return
      if (options.consumeEnter?.() === true) {
        event.preventDefault()
        return
      }
      if (options.enterAction !== undefined) {
        if (fieldInert) return
        event.preventDefault()
        void api.dispatch(options.enterAction, { context: { value: options.getValue() } })
        return
      }
      const behavior: EnterBehavior =
        options.enterBehavior ??
        (form !== null && root !== null && root.getAttribute(FORM_SUBMIT_ON_ENTER_ATTR) !== "false"
          ? "submit"
          : "none")
      if (formReadOnly || root === null) return
      if (behavior === "submit") {
        const button = findFormButton(root, "submit")
        if (button === null) return
        event.preventDefault()
        button.click()
      } else if (behavior === "next") {
        event.preventDefault()
        focusNextControl(root, event.currentTarget)
      }
      return
    }

    // Escape (K2). The value is never written (D18, B10).
    if (options.escapeAction !== undefined && !fieldInert) {
      event.preventDefault()
      void api.dispatch(options.escapeAction, { context: { value: options.getValue() } })
      return
    }
    if (!formReadOnly && root !== null) {
      const button = findFormButton(root, "cancel")
      if (button !== null) {
        event.preventDefault()
        button.click()
      }
    }
  }, [])

  return { onKeyDown }
}
