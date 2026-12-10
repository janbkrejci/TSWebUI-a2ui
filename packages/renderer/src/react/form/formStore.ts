/**
 * React-free Form registry (catalog.md RF4, §5.1, §5.4–§5.6, §5.8).
 *
 * Fields register here; the store tracks touched state, `submitAttempted`, server-error staleness
 * (D29), pending uploads and commit listeners. It gates and reports; the Form component dispatches.
 *
 * Two notification channels exist: `subscribe` fires on any change (for the Form itself: tab dots,
 * footer), `subscribeFieldState` only on changes that alter a field's display (touched,
 * submitAttempted, staleness, config). A field's `checks` changing on every keystroke therefore
 * does not re-render every other field.
 *
 * Optional `dirty` and `touched` outputs (catalog.md C35, §5.10) are two-way bindings the Form
 * passes in. On the first user change (`markEdited`, every keystroke) or blur (`markTouched`) the
 * store reads the bound value at event time and writes `true` only when it is not already `true`.
 * The server re-arms an output by writing `false`; the client never writes `false`. Neither output
 * emits: they alter no field display, so fields do not re-render per keystroke. Only an unbound
 * Form's local dirty flag notifies `subscribe`, once, when it first turns true.
 */
import type { JsonValue } from "@tswebui/protocol/types"
import { removeExcludedPaths } from "./collectData"
import {
  computeFieldDisplay,
  DEFAULT_FORM_CONFIG,
  normalizeErrors,
  rawServerError,
} from "./display"
import type {
  CommitEvent,
  CommitListener,
  FieldDisplay,
  FieldRegistration,
  FormApi,
  FormConfig,
  FormErrorsBinding,
  FormFlagBinding,
  FormRole,
  SubmitResult,
} from "./types"

export interface FormStoreOptions {
  /**
   * Shows a tab before `focusFirstInvalid` focuses a field in it. It must apply synchronously
   * (the Form uses `flushSync`): panels are force-mounted but hidden, and a hidden element
   * cannot take focus.
   */
  readonly activateTab?: ((tab: number) => void) | undefined
  /** Reads the data model for `collectData`. */
  readonly readData?: ((path: string) => JsonValue | undefined) | undefined
  /** The Form's `dirty` output; written `true` once per false→true cycle (§5.10). */
  readonly dirty?: FormFlagBinding | undefined
  /** The Form's `touched` output; written `true` once per false→true cycle (§5.10). */
  readonly touched?: FormFlagBinding | undefined
  /** The Form's `errors` map; `moveErrors` renames its keys. */
  readonly errors?: FormErrorsBinding | undefined
}

/** Writes `true` to a bound output unless the data model already holds `true`. */
function raise(binding: FormFlagBinding | undefined): void {
  if (binding !== undefined && binding.read() !== true) binding.write(true)
}

/** The registry: `FormApi` plus the methods the React layer uses. */
export interface FormStore extends FormApi {
  configure(config: FormConfig): void
  setOptions(options: FormStoreOptions): void
  /** Field-display channel (touched, submitAttempted, staleness, config). */
  subscribeFieldState(listener: () => void): () => void
  getFieldStateVersion(): number
  /** Staleness of a field for a given own `error` and errors key (render-time values). */
  isStaleFor(componentId: string, error: string | undefined, errorsKey: string): boolean
}

interface StaleEntry {
  readonly errorsKey: string
  readonly error: string | undefined
}

function sameStrings(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((value, i) => value === b[i])
}

function sameRegistration(a: FieldRegistration, b: FieldRegistration): boolean {
  return (
    a.componentId === b.componentId &&
    a.valuePath === b.valuePath &&
    sameStrings(a.checks, b.checks) &&
    a.elementRef === b.elementRef &&
    a.tab === b.tab &&
    a.visible === b.visible &&
    a.disabled === b.disabled &&
    a.readOnly === b.readOnly &&
    a.excludeFromSubmit === b.excludeFromSubmit &&
    a.error === b.error
  )
}

function sameConfig(a: FormConfig, b: FormConfig): boolean {
  return (
    a.componentId === b.componentId &&
    a.disabled === b.disabled &&
    a.readOnly === b.readOnly &&
    a.validationMode === b.validationMode &&
    a.errorsKey === b.errorsKey
  )
}

/** Creates an empty Form registry. */
export function createFormStore(initialOptions: FormStoreOptions = {}): FormStore {
  let options = initialOptions
  let config: FormConfig = DEFAULT_FORM_CONFIG
  const fields = new Map<string, FieldRegistration>()
  const order = new Map<string, number>()
  /** Identity of the current registration per id; `update` keeps it, `register` replaces it. */
  const tokens = new Map<string, object>()
  let nextOrder = 0
  const touched = new Set<string>()
  const stale = new Map<string, StaleEntry>()
  let submitAttempted = false
  let pendingUploads = 0
  let errorsRevision = 0
  /** Local fallbacks for `isDirty`/`isAnyTouched` when the output is not bound. */
  let dirty = false
  let anyTouched = false
  const commitListeners = new Set<CommitListener>()

  const allListeners = new Set<() => void>()
  const fieldListeners = new Set<() => void>()
  let version = 0
  let fieldVersion = 0

  const emit = (fieldState: boolean): void => {
    version++
    if (fieldState) fieldVersion++
    for (const listener of [...allListeners]) listener()
    if (fieldState) for (const listener of [...fieldListeners]) listener()
  }

  const isStaleFor = (
    componentId: string,
    error: string | undefined,
    errorsKey: string
  ): boolean => {
    const entry = stale.get(componentId)
    return entry !== undefined && entry.errorsKey === errorsKey && entry.error === error
  }

  const isStale = (componentId: string): boolean => {
    const field = fields.get(componentId)
    return field !== undefined && isStaleFor(componentId, field.error, config.errorsKey)
  }

  const displayOf = (field: FieldRegistration): FieldDisplay =>
    computeFieldDisplay({
      field,
      config,
      touched: touched.has(field.componentId),
      submitAttempted,
      stale: isStale(field.componentId),
    })

  const compareFields = (a: FieldRegistration, b: FieldRegistration): number => {
    const tabA = a.tab ?? -1
    const tabB = b.tab ?? -1
    if (tabA !== tabB) return tabA - tabB
    const elA = a.elementRef.current
    const elB = b.elementRef.current
    if (elA && elB && elA !== elB && elA.isConnected && elB.isConnected) {
      const position = elA.compareDocumentPosition(elB)
      if (position & Node.DOCUMENT_POSITION_FOLLOWING) return -1
      if (position & Node.DOCUMENT_POSITION_PRECEDING) return 1
    }
    return (order.get(a.componentId) ?? 0) - (order.get(b.componentId) ?? 0)
  }

  const sortedFields = (): FieldRegistration[] => [...fields.values()].sort(compareFields)

  const isEnabled = (field: FieldRegistration): boolean =>
    field.visible && !(config.disabled || field.disabled)

  const invalidFields = (): string[] =>
    sortedFields()
      .filter(
        (field) =>
          isEnabled(field) && !(config.readOnly || field.readOnly) && field.checks.length > 0
      )
      .map((field) => field.componentId)

  const markEdited = (componentId: string): void => {
    const field = fields.get(componentId)
    if (field === undefined) return
    if (!dirty) {
      dirty = true
      // Without a bound output the local flag is the only dirty signal: notify once, on the
      // first edit, so a subscriber (the Form leave guard) sees the Form turn dirty.
      if (options.dirty === undefined) emit(false)
    }
    raise(options.dirty)
    if (rawServerError(field, config) === undefined) return
    if (isStaleFor(componentId, field.error, config.errorsKey)) return
    stale.set(componentId, { errorsKey: config.errorsKey, error: field.error })
    emit(true)
  }

  const store: FormStore = {
    get config() {
      return config
    },
    get submitAttempted() {
      return submitAttempted
    },
    get pendingUploads() {
      return pendingUploads
    },
    get errorsRevision() {
      return errorsRevision
    },

    register(reg) {
      const token = {}
      fields.set(reg.componentId, reg)
      tokens.set(reg.componentId, token)
      order.set(reg.componentId, nextOrder++)
      emit(false)
      return () => {
        if (tokens.get(reg.componentId) !== token) return
        fields.delete(reg.componentId)
        tokens.delete(reg.componentId)
        order.delete(reg.componentId)
        touched.delete(reg.componentId)
        stale.delete(reg.componentId)
        emit(false)
      }
    },

    update(reg) {
      const current = fields.get(reg.componentId)
      if (current === undefined || sameRegistration(current, reg)) return
      if (current.error !== reg.error) stale.delete(reg.componentId)
      fields.set(reg.componentId, reg)
      emit(false)
    },

    fields: () => [...fields.values()],
    isTouched: (componentId) => touched.has(componentId),

    markTouched(componentId) {
      if (fields.has(componentId)) {
        anyTouched = true
        raise(options.touched)
      }
      if (touched.has(componentId)) return
      touched.add(componentId)
      emit(true)
    },

    markEdited,
    isDirty: () => (options.dirty === undefined ? dirty : options.dirty.read() === true),
    isAnyTouched: () =>
      options.touched === undefined ? anyTouched : options.touched.read() === true,
    isStale,
    isStaleFor,

    getFieldDisplay(componentId) {
      const field = fields.get(componentId)
      return field === undefined ? undefined : displayOf(field)
    },

    isValid: () => invalidFields().length === 0,
    invalidFields,

    tabsWithErrors() {
      const tabs = new Set<number>()
      for (const field of fields.values()) {
        if (field.tab === undefined || !isEnabled(field)) continue
        if (displayOf(field).message !== undefined) tabs.add(field.tab)
      }
      return tabs
    },

    firstServerErrorTab() {
      for (const field of sortedFields()) {
        if (!field.visible) continue
        if (displayOf(field).serverError !== undefined) return field.tab
      }
      return undefined
    },

    focusFirstServerError() {
      for (const field of sortedFields()) {
        if (!field.visible || displayOf(field).serverError === undefined) continue
        if (field.tab !== undefined) options.activateTab?.(field.tab)
        const element = field.elementRef.current
        element?.focus()
        element?.scrollIntoView?.({ block: "nearest" })
        return field.componentId
      }
      return undefined
    },

    moveErrors(rename) {
      const binding = options.errors
      const current = binding?.read()
      if (binding === undefined || current === null || typeof current !== "object") return
      if (Array.isArray(current)) return
      const moved: Record<string, JsonValue> = {}
      for (const [pointer, message] of Object.entries(current)) {
        const next = rename(pointer)
        if (next !== undefined) moved[next] = message
      }
      const before = normalizeErrors(current).errorsKey
      const after = normalizeErrors(moved)
      if (after.errorsKey === before) return
      // An error the user already edited away stays hidden under the new key.
      for (const [id, entry] of stale) {
        if (entry.errorsKey === before) stale.set(id, { ...entry, errorsKey: after.errorsKey })
      }
      // The store must not wait for the render: an edit in the same event is stale for the new map.
      config = { ...config, ...after }
      binding.write(moved)
      emit(true)
    },

    unmatchedErrorKeys() {
      const paths = new Set<string>()
      for (const field of fields.values()) {
        if (field.valuePath !== undefined) paths.add(field.valuePath)
      }
      return Object.keys(config.errors).filter((key) => !paths.has(key))
    },

    requestSubmit(role: FormRole): SubmitResult {
      switch (role) {
        case "submit": {
          if (!submitAttempted) {
            submitAttempted = true
            emit(true)
          }
          const invalid = invalidFields()
          if (invalid.length > 0) return { ok: false, reason: "invalid", invalid }
          if (pendingUploads > 0)
            return { ok: false, reason: "uploadPending", pending: pendingUploads }
          return { ok: true }
        }
        case "cancel":
        case "reset": {
          // The `dirty`/`touched` outputs stay as they are: resetting them is the server's (§5.10).
          const changed =
            touched.size > 0 || submitAttempted || (role === "reset" && stale.size > 0)
          touched.clear()
          submitAttempted = false
          if (role === "reset") stale.clear()
          if (changed) emit(true)
          return { ok: true }
        }
        default:
          return { ok: true }
      }
    },

    focusFirstInvalid() {
      const id = invalidFields()[0]
      if (id === undefined) return undefined
      const field = fields.get(id)
      if (field?.tab !== undefined) options.activateTab?.(field.tab)
      const element = field?.elementRef.current
      element?.focus()
      element?.scrollIntoView?.({ block: "nearest" })
      return id
    },

    collectData(dataPath) {
      const excluded: string[] = []
      for (const field of fields.values()) {
        if (field.excludeFromSubmit && field.valuePath !== undefined) excluded.push(field.valuePath)
      }
      return removeExcludedPaths(options.readData?.(dataPath), dataPath, excluded)
    },

    beginUpload() {
      pendingUploads++
      emit(false)
      let released = false
      return () => {
        if (released) return
        released = true
        pendingUploads--
        emit(false)
      }
    },

    notifyCommit(event: CommitEvent) {
      markEdited(event.componentId)
      for (const listener of [...commitListeners]) listener(event)
    },

    subscribeCommit(listener) {
      commitListeners.add(listener)
      return () => {
        commitListeners.delete(listener)
      }
    },

    subscribe(listener) {
      allListeners.add(listener)
      return () => {
        allListeners.delete(listener)
      }
    },
    getVersion: () => version,

    subscribeFieldState(listener) {
      fieldListeners.add(listener)
      return () => {
        fieldListeners.delete(listener)
      }
    },
    getFieldStateVersion: () => fieldVersion,

    configure(next) {
      if (sameConfig(config, next)) {
        config = next
        return
      }
      if (config.errorsKey !== next.errorsKey) errorsRevision++
      config = next
      emit(true)
    },

    setOptions(next) {
      options = next
    },
  }
  return store
}
