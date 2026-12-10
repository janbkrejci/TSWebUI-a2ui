/**
 * React layer of the Form registry (catalog.md RF4, §5.1): `FormProvider`, the tab context and
 * the hooks the Form component uses. Fields use `useFormField`.
 */
import type { JsonValue } from "@tswebui/protocol/types"
import {
  createContext,
  createElement,
  Fragment,
  type ReactNode,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react"
import { SurfaceContext } from "../hooks"
import { normalizeErrors } from "./display"
import { createFormStore, type FormStore } from "./formStore"
import type {
  FormApi,
  FormConfig,
  FormErrorsBinding,
  FormFlagBinding,
  ValidationMode,
} from "./types"

export interface FormContextValue {
  readonly store: FormStore
  /** Current config; fields read inherited flags and errors from it in render. */
  readonly config: FormConfig
}

/** The nearest Form; null outside any Form. */
export const FormContext = createContext<FormContextValue | null>(null)

/** Index of the Form tab that contains a field; undefined outside tabs. */
export const FormTabContext = createContext<number | undefined>(undefined)

/** Marks its children as belonging to Form tab `tab`. */
export function FormTabProvider(props: { tab: number; children?: ReactNode }): ReactNode {
  return createElement(FormTabContext.Provider, { value: props.tab }, props.children)
}

export interface FormProviderProps {
  componentId: string
  disabled?: boolean | undefined
  readOnly?: boolean | undefined
  validationMode?: ValidationMode | undefined
  /** Resolved `errors` value (any JSON; normalized). */
  errors?: JsonValue | undefined
  /** Called by `focusFirstInvalid` with the tab to show; must apply synchronously. */
  onActivateTab?: ((tab: number) => void) | undefined
  /** Data reader for `collectData`; default: the data model of the surface in `SurfaceContext`. */
  readData?: ((path: string) => JsonValue | undefined) | undefined
  /**
   * The `dirty` output (catalog.md §5.10): written `true` once per false→true cycle on the first
   * user change of a member field. The client never writes `false`. Keep the object stable.
   */
  dirty?: FormFlagBinding | undefined
  /** The `touched` output (§5.10): written `true` once per false→true cycle on the first blur. */
  touched?: FormFlagBinding | undefined
  /** Access to the bound `errors` map for `moveErrors`. Keep the object stable. */
  errorsBinding?: FormErrorsBinding | undefined
  children?: ReactNode
}

/**
 * Provides a Form registry to its subtree. A Form nested in another Form logs a warning and behaves
 * as a plain container: its fields register with the outer Form and its props are ignored.
 */
export function FormProvider(props: FormProviderProps): ReactNode {
  const {
    componentId,
    disabled = false,
    readOnly = false,
    validationMode = "touched",
    errors,
    onActivateTab,
    readData,
    dirty,
    touched,
    errorsBinding,
    children,
  } = props
  const outer = useContext(FormContext)
  const surface = useContext(SurfaceContext)
  const [store] = useState(() => createFormStore())
  const nested = outer !== null

  const { errorsKey } = normalizeErrors(errors)
  // Rebuilt from the canonical key, so the map identity changes only with its content.
  const stableErrors = useMemo(
    () => normalizeErrors(Object.fromEntries(JSON.parse(errorsKey) as [string, string][])).errors,
    [errorsKey]
  )
  const config = useMemo<FormConfig>(
    () => ({
      componentId,
      disabled,
      readOnly,
      validationMode,
      errors: stableErrors,
      errorsKey,
    }),
    [componentId, disabled, readOnly, validationMode, stableErrors, errorsKey]
  )

  useLayoutEffect(() => {
    store.setOptions({
      activateTab: onActivateTab,
      readData: readData ?? (surface ? (path) => surface.data.get(path) : undefined),
      dirty,
      touched,
      errors: errorsBinding,
    })
    store.configure(config)
  }, [store, config, onActivateTab, readData, surface, dirty, touched, errorsBinding])

  useEffect(() => {
    if (nested) {
      console.warn(
        `Nested Form '${componentId}' is not supported; it behaves as a plain container (catalog.md §5.1)`
      )
    }
  }, [nested, componentId])

  const value = useMemo<FormContextValue>(() => ({ store, config }), [store, config])
  if (nested) return createElement(Fragment, null, children)
  return createElement(FormContext.Provider, { value }, children)
}

/** The nearest Form's API, or null outside any Form. */
export function useFormApi(): FormApi | null {
  return useContext(FormContext)?.store ?? null
}

const noopSubscribe = (): (() => void) => () => {}
const zero = (): number => 0

/** Re-renders on any change of the Form; returns its version (0 for null). */
export function useFormSnapshot(api: FormApi | null): number {
  return useSyncExternalStore(
    api ? api.subscribe : noopSubscribe,
    api ? api.getVersion : zero,
    api ? api.getVersion : zero
  )
}
