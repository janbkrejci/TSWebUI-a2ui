/**
 * `useField`: the shared hook of every atomic form component (catalog.md §2.1 field base FB).
 *
 * It combines the renderer `WidgetApi`, the Form registry hook `useFormField` (catalog.md RF4) and
 * the checks: the implicit rules derived from props (`required`, plus component rules such as
 * numeric bounds) come first, then the explicit `checks` of the definition. It computes
 * the message the field shows (catalog.md §2.1 priority: first failing check after blur or a
 * submit attempt, then the non-stale server error (D29), then a warning or info result, then
 * `hint`), the DOM ids, the ARIA
 * attributes of the control, `commit` (X5, RF4) and `autofocus`.
 *
 * Keyboard behaviour (Enter/Escape) is not part of this hook.
 */
import {
  type Action,
  type ComponentDef,
  type DynamicValue,
  isDataBinding,
  isFunctionCall,
  type JsonValue,
} from "@tswebui/protocol/types"
import {
  checkRuleFailure,
  type ImplicitCheck,
  implicitMustBeTrue,
  implicitRequired,
  type Rule,
} from "@tswebui/renderer/core/checks"
import { resolveDataPath } from "@tswebui/renderer/core/resolve"
import { type FormFieldState, useFormField, type WidgetApi } from "@tswebui/renderer/react"
import { type RefObject, useCallback, useEffect, useMemo, useRef } from "react"
import { useT } from "../runtime/strings/index"
import { type FieldDomIds, fieldDomIds } from "./sanitizeId"

/** Resolved field base props (catalog.md §2.1 FB) a field passes in; every key is optional. */
export interface FieldBaseProps {
  label?: string | undefined
  required?: boolean | undefined
  disabled?: boolean | undefined
  readOnly?: boolean | undefined
  hint?: string | undefined
  error?: string | undefined
  hideLabel?: boolean | undefined
  autofocus?: boolean | undefined
  excludeFromSubmit?: boolean | undefined
  visible?: boolean | undefined
  changeAction?: Action | undefined
}

export interface UseFieldOptions {
  api: WidgetApi
  /** Raw definition: its value prop gives the value path and is bound into the implicit rules. */
  def: ComponentDef
  /** Resolved props (`WidgetProps.props`). */
  props: FieldBaseProps
  /** Implicit rule of `required`: "required" (default) or "mustBeTrue" (CheckBox, Switch). */
  requiredRule?: "required" | "mustBeTrue" | undefined
  /** Extra implicit rules (numeric), already configured with their messages. */
  implicitChecks?: readonly ImplicitCheck[] | undefined
  /** Name of the value prop; default "value". */
  valueProp?: string | undefined
}

/** The message shown under the control. */
export interface FieldMessage {
  /** `warning` and `info` come from a non-blocking ValidationResult and never block. */
  readonly kind: "error" | "warning" | "info" | "hint"
  readonly text: string
}

/** ARIA and id attributes to spread onto the focusable control element. */
export interface FieldControlProps {
  id: string
  "aria-invalid": true | undefined
  /** Id of the message element when a message is rendered. */
  "aria-describedby": string | undefined
  "aria-required": true | undefined
  /** The label when `hideLabel` is set (the visible label is not rendered). */
  "aria-label": string | undefined
}

export interface FieldState<E extends HTMLElement = HTMLElement> {
  readonly ids: FieldDomIds
  /** Ref of the focusable control (Form focus, autofocus). */
  readonly elementRef: RefObject<E | null>
  readonly label: string
  readonly hideLabel: boolean
  readonly required: boolean
  /** Effective: inherited from the Form OR own. */
  readonly disabled: boolean
  /** Effective: inherited from the Form OR own. The control stays focusable (B12). */
  readonly readOnly: boolean
  readonly invalid: boolean
  readonly message: FieldMessage | undefined
  /** Failing check messages (implicit first, then explicit), whether shown or not. */
  readonly failingChecks: readonly string[]
  readonly controlProps: FieldControlProps
  /** Call on blur of the control: client check messages become visible. */
  onBlur(): void
  /** Call on every user value change: the current server error becomes stale (D29). */
  onEdit(): void
  /**
   * A committed user change: dispatches `changeAction` with context `{value}` (X5), then notifies
   * the Form (RF4) without waiting for the server. Does nothing when disabled or readOnly. The
   * promise settles with the dispatch.
   */
  commit(value: JsonValue): Promise<void>
  /** The Form field state (inForm, tab, validationMode, beginUpload, ...). */
  readonly form: FormFieldState
}

function isDynamicValue(value: unknown): value is DynamicValue {
  return (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean" ||
    Array.isArray(value) ||
    isDataBinding(value) ||
    isFunctionCall(value)
  )
}

export function useField<E extends HTMLElement = HTMLElement>(
  options: UseFieldOptions
): FieldState<E> {
  const {
    api,
    def,
    props,
    requiredRule = "required",
    implicitChecks,
    valueProp = "value",
  } = options
  const t = useT()
  const elementRef = useRef<E | null>(null)
  const { surfaceId, componentId, scope } = api
  const ids = useMemo(
    () => fieldDomIds(surfaceId, componentId, scope),
    [surfaceId, componentId, scope]
  )

  const raw: unknown = def[valueProp]
  const valuePath = isDataBinding(raw) ? resolveDataPath(raw["@path"], scope) : undefined
  const required = props.required === true

  // Implicit rules are evaluated in render; the node re-renders when its bound value changes.
  // `required` returns a ValidationResult, which `checkRuleFailure` reads. A box is drawn checked
  // only for exactly `true`, so "mustBeTrue" compares the same way, before any coercion.
  const failing: string[] = []
  const implicitRules: Rule[] = []
  if (required) {
    const message = t("form.requiredMessage")
    implicitRules.push(
      requiredRule === "mustBeTrue"
        ? implicitMustBeTrue(message)(api.resolve<unknown>(raw) === true)
        : implicitRequired(message)(isDynamicValue(raw) ? raw : "")
    )
  }
  for (const build of implicitChecks ?? [])
    implicitRules.push(build(isDynamicValue(raw) ? raw : ""))
  for (const rule of implicitRules) {
    const failure = checkRuleFailure(rule, api.resolve<unknown>(rule.condition))
    if (failure?.severity === "error") failing.push(failure.message ?? "")
  }
  failing.push(...api.validation.errors)
  // A failure without a message (a rule without `message` whose function returns none) shows
  // the generic text, so the field, the Form summary and a Button tooltip never show "".
  const invalidValue = t("form.invalidValue")
  for (let i = 0; i < failing.length; i++) if (failing[i] === "") failing[i] = invalidValue
  const failingKey = JSON.stringify(failing)
  const failingChecks = useMemo(() => JSON.parse(failingKey) as string[], [failingKey])

  const form = useFormField({
    componentId,
    valuePath,
    checks: failingChecks,
    elementRef,
    visible: props.visible,
    disabled: props.disabled,
    readOnly: props.readOnly,
    excludeFromSubmit: props.excludeFromSubmit,
    error: props.error,
  })

  // A non-blocking result (severity warning or info) shows like a client error: after blur
  // or a submit attempt, and only when no error is shown.
  const notice = form.showClientErrors
    ? api.validation.results.find((r) => r.severity !== "error" && r.message !== undefined)
    : undefined

  const message: FieldMessage | undefined =
    form.clientError !== undefined
      ? { kind: "error", text: form.clientError }
      : form.serverError !== undefined
        ? { kind: "error", text: form.serverError }
        : notice !== undefined && notice.message !== undefined && notice.message !== ""
          ? { kind: notice.severity === "warning" ? "warning" : "info", text: notice.message }
          : props.hint !== undefined && props.hint !== ""
            ? { kind: "hint", text: props.hint }
            : undefined

  const label = props.label ?? ""
  const hideLabel = props.hideLabel === true
  const { disabled, readOnly, invalid, markTouched, markEdited, notifyCommit } = form
  const { touch } = api.validation

  const onBlur = useCallback(() => {
    markTouched()
    touch()
  }, [markTouched, touch])

  const { dispatch } = api
  const changeAction = props.changeAction
  const commit = useCallback(
    (value: JsonValue): Promise<void> => {
      if (disabled || readOnly) return Promise.resolve()
      const settled =
        changeAction === undefined
          ? Promise.resolve()
          : dispatch(changeAction, { context: { value } })
      // The field action is sent first, then the Form hears about it (catalog.md §5.8 order).
      notifyCommit(value)
      return settled
    },
    [disabled, readOnly, changeAction, dispatch, notifyCommit]
  )

  const autofocus = props.autofocus === true
  // biome-ignore lint/correctness/useExhaustiveDependencies: focus once on mount; focus on a tab switch is driven by the Form
  useEffect(() => {
    if (autofocus && !disabled) elementRef.current?.focus()
  }, [])

  const controlProps: FieldControlProps = {
    id: ids.control,
    "aria-invalid": invalid ? true : undefined,
    "aria-describedby": message === undefined ? undefined : ids.message,
    "aria-required": required ? true : undefined,
    "aria-label": hideLabel && label !== "" ? label : undefined,
  }

  return {
    ids,
    elementRef,
    label,
    hideLabel,
    required,
    disabled,
    readOnly,
    invalid,
    message,
    failingChecks,
    controlProps,
    onBlur,
    onEdit: markEdited,
    commit,
    form,
  }
}
