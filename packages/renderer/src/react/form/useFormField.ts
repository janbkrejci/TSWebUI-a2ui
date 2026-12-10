/**
 * `useFormField`: registers a field with the nearest Form (catalog.md RF4, §5.1) and returns its
 * display state. Outside a Form the field gets a private standalone registry, so touched-after-blur
 * and staleness of its own `error` prop still work, while commits and uploads go nowhere.
 */
import type { JsonValue } from "@tswebui/protocol/types"
import {
  type RefObject,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react"
import { computeFieldDisplay, DEFAULT_FORM_CONFIG } from "./display"
import { FormContext, FormTabContext } from "./FormProvider"
import { createFormStore } from "./formStore"
import type { FieldDisplay, FieldRegistration, ValidationMode } from "./types"

export interface UseFormFieldOptions {
  componentId: string
  /** Resolved absolute value path; undefined for a literal value. */
  valuePath: string | undefined
  /** Currently failing check messages, e.g. `api.validation.errors`. */
  checks: readonly string[]
  elementRef: RefObject<HTMLElement | null>
  /** Default true. */
  visible?: boolean | undefined
  /** Default false. */
  disabled?: boolean | undefined
  /** Default false. */
  readOnly?: boolean | undefined
  /** Default false. */
  excludeFromSubmit?: boolean | undefined
  /** The field's own server error prop. */
  error?: string | undefined
}

export interface FormFieldState extends FieldDisplay {
  readonly inForm: boolean
  readonly validationMode: ValidationMode
  readonly tab: number | undefined
  /** Call on blur. */
  markTouched(): void
  /** Call on a user value change; the current server error becomes stale (D29). */
  markEdited(): void
  /** Reports a committed value to the nearest Form; outside a Form nobody is notified. */
  notifyCommit(value: JsonValue): void
  /** Renames the keys of the Form's server errors map; a no-op outside a Form (see `FormApi`). */
  moveErrors(rename: (pointer: string) => string | undefined): void
  /** Counts a pending upload on the Form; returns its release (a no-op outside a Form). */
  beginUpload(): () => void
}

const noop = (): void => {}

export function useFormField(options: UseFormFieldOptions): FormFieldState {
  const {
    componentId,
    valuePath,
    checks,
    elementRef,
    visible = true,
    disabled = false,
    readOnly = false,
    excludeFromSubmit = false,
    error,
  } = options
  const ctx = useContext(FormContext)
  const tab = useContext(FormTabContext)
  const [own] = useState(() => createFormStore())
  const store = ctx?.store ?? own
  const config = ctx?.config ?? DEFAULT_FORM_CONFIG
  const inForm = ctx !== null

  // Compared by content, so a new array with the same messages keeps the registration.
  const checksKey = JSON.stringify(checks)
  const stableChecks = useMemo(() => JSON.parse(checksKey) as string[], [checksKey])
  const reg = useMemo<FieldRegistration>(
    () => ({
      componentId,
      valuePath,
      checks: stableChecks,
      elementRef,
      tab,
      visible,
      disabled,
      readOnly,
      excludeFromSubmit,
      error,
    }),
    [
      componentId,
      valuePath,
      stableChecks,
      elementRef,
      tab,
      visible,
      disabled,
      readOnly,
      excludeFromSubmit,
      error,
    ]
  )

  // biome-ignore lint/correctness/useExhaustiveDependencies: registration lifetime follows the store and id only; later changes go through `update` below
  useLayoutEffect(() => store.register(reg), [store, componentId])
  useLayoutEffect(() => {
    store.update(reg)
  }, [store, reg])

  useSyncExternalStore(
    store.subscribeFieldState,
    store.getFieldStateVersion,
    store.getFieldStateVersion
  )

  const display = computeFieldDisplay({
    field: reg,
    config,
    touched: store.isTouched(componentId),
    submitAttempted: store.submitAttempted,
    stale: store.isStaleFor(componentId, reg.error, config.errorsKey),
  })

  const markTouched = useCallback(() => store.markTouched(componentId), [store, componentId])
  const markEdited = useCallback(() => store.markEdited(componentId), [store, componentId])
  const notifyCommit = useCallback(
    (value: JsonValue) => {
      if (ctx === null) {
        own.markEdited(componentId)
        return
      }
      ctx.store.notifyCommit({ componentId, path: valuePath, value })
    },
    [ctx, own, componentId, valuePath]
  )
  const moveErrors = useCallback(
    (rename: (pointer: string) => string | undefined) => ctx?.store.moveErrors(rename),
    [ctx]
  )
  const beginUpload = useCallback(() => (ctx === null ? noop : ctx.store.beginUpload()), [ctx])

  const {
    touched,
    submitAttempted,
    disabled: effDisabled,
    readOnly: effReadOnly,
    showClientErrors,
    clientError,
    serverError,
    message,
    invalid,
  } = display
  return useMemo<FormFieldState>(
    () => ({
      touched,
      submitAttempted,
      disabled: effDisabled,
      readOnly: effReadOnly,
      showClientErrors,
      clientError,
      serverError,
      message,
      invalid,
      inForm,
      validationMode: config.validationMode,
      tab,
      markTouched,
      markEdited,
      notifyCommit,
      moveErrors,
      beginUpload,
    }),
    [
      touched,
      submitAttempted,
      effDisabled,
      effReadOnly,
      showClientErrors,
      clientError,
      serverError,
      message,
      invalid,
      inForm,
      config.validationMode,
      tab,
      markTouched,
      markEdited,
      notifyCommit,
      moveErrors,
      beginUpload,
    ]
  )
}
