/**
 * Public types of the Form context and field registry (catalog.md RF4, §5.1).
 */
import type { JsonValue } from "@tswebui/protocol/types"
import type { RefObject } from "react"

/** When client check messages are shown (catalog.md §5.2). */
export type ValidationMode = "touched" | "submit"

/** Role of a button inside a Form (catalog.md §5.4). */
export type FormRole = "submit" | "cancel" | "reset" | "none"

/** What a field registers with the nearest Form (catalog.md §5.1). */
export interface FieldRegistration {
  readonly componentId: string
  /** Resolved absolute value path; undefined for a literal `value` (no errors, not in data). */
  readonly valuePath: string | undefined
  /** Currently failing check messages (explicit and implicit), e.g. `api.validation.errors`. */
  readonly checks: readonly string[]
  readonly elementRef: RefObject<HTMLElement | null>
  /** Index of the containing Form tab (from `FormTabContext`); undefined outside tabs. */
  readonly tab: number | undefined
  readonly visible: boolean
  /** The field's own flag, before inheritance from the Form. */
  readonly disabled: boolean
  /** The field's own flag, before inheritance from the Form. */
  readonly readOnly: boolean
  readonly excludeFromSubmit: boolean
  /** The field's own `error` prop (server error); `""` or undefined means none. */
  readonly error: string | undefined
}

/** A two-way boolean Form output bound to a data path (catalog.md C35 `dirty`, `touched`). */
export interface FormFlagBinding {
  /** Current value at the bound path, read at event time (not a render snapshot). */
  read(): JsonValue | undefined
  /** Writes the value to the bound path (local two-way write). */
  write(value: boolean): void
}

/** The Form's `errors` map in the data model (catalog.md §5.6). */
export interface FormErrorsBinding {
  /** Current value at the bound path, read at event time (not a render snapshot). */
  read(): JsonValue | undefined
  /** Writes the whole map to the bound path (local two-way write). */
  write(value: JsonValue): void
}

/** Form-level settings the fields inherit. */
export interface FormConfig {
  readonly componentId: string
  readonly disabled: boolean
  readonly readOnly: boolean
  readonly validationMode: ValidationMode
  /** Normalized `errors` map: only string values of a plain object are kept. */
  readonly errors: Readonly<Record<string, string>>
  /** Canonical key of `errors`; it changes exactly when the map content changes. */
  readonly errorsKey: string
}

/** A committed field value (catalog.md §5.8). */
export interface CommitEvent {
  readonly componentId: string
  readonly path: string | undefined
  readonly value: JsonValue
}

export type CommitListener = (event: CommitEvent) => void

/** Outcome of `requestSubmit` (catalog.md §5.4). */
export type SubmitResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: "invalid"; readonly invalid: readonly string[] }
  | { readonly ok: false; readonly reason: "uploadPending"; readonly pending: number }

/** Display state of one field, computed in render. */
export interface FieldDisplay {
  readonly touched: boolean
  readonly submitAttempted: boolean
  /** Effective flag: inherited OR own. */
  readonly disabled: boolean
  /** Effective flag: inherited OR own. */
  readonly readOnly: boolean
  /** True when client check messages may be shown under the validation mode. */
  readonly showClientErrors: boolean
  /** First failing check message when shown, else undefined. */
  readonly clientError: string | undefined
  /** Non-stale server error: the own `error` if non-empty, else `errors[valuePath]`. */
  readonly serverError: string | undefined
  /** `clientError ?? serverError`: the message the field shows. */
  readonly message: string | undefined
  /** `message !== undefined`. */
  readonly invalid: boolean
}

/** Public API of a Form registry. */
export interface FormApi {
  readonly config: FormConfig
  readonly submitAttempted: boolean
  readonly pendingUploads: number
  /** Adds or replaces a field; returns its unregister function. */
  register(reg: FieldRegistration): () => void
  /** Replaces a registered field when anything differs. */
  update(reg: FieldRegistration): void
  /** Registered fields in registration order. */
  fields(): readonly FieldRegistration[]
  isTouched(componentId: string): boolean
  markTouched(componentId: string): void
  /**
   * A user edit (every keystroke): the field's current server error becomes stale (D29) and the
   * Form's `dirty` output turns true (§5.10).
   */
  markEdited(componentId: string): void
  /** Whether a member field changed: the bound `dirty` value is `true`, else any local edit. */
  isDirty(): boolean
  /** Whether a member field lost focus: the bound `touched` value is `true`, else any local blur. */
  isAnyTouched(): boolean
  isStale(componentId: string): boolean
  getFieldDisplay(componentId: string): FieldDisplay | undefined
  isValid(): boolean
  /** Ids of visible, enabled, writable fields with failing checks, in tab then DOM order. */
  invalidFields(): string[]
  tabsWithErrors(): ReadonlySet<number>
  firstServerErrorTab(): number | undefined
  /** Activates the tab of and focuses the first visible field showing a server error; returns its id. */
  focusFirstServerError(): string | undefined
  /**
   * Renames the keys of the `errors` map after array items moved, so each server error stays with
   * its item; `undefined` drops the error. The result is written to the data model (catalog.md
   * §5.6). Does nothing when `errors` is not bound.
   */
  moveErrors(rename: (pointer: string) => string | undefined): void
  /** Counts the changes of the `errors` map that did not come from `moveErrors`. */
  readonly errorsRevision: number
  /** Keys of `errors` that match no registered value path (catalog.md §5.6.1). */
  unmatchedErrorKeys(): string[]
  requestSubmit(role: FormRole): SubmitResult
  /** Activates the tab of and focuses the first invalid field; returns its id. */
  focusFirstInvalid(): string | undefined
  /** Data under `dataPath` without the `excludeFromSubmit` paths (catalog.md §5.5.3). */
  collectData(dataPath: string): JsonValue | undefined
  /** Counts one pending upload; returns an idempotent release. */
  beginUpload(): () => void
  notifyCommit(event: CommitEvent): void
  subscribeCommit(listener: CommitListener): () => void
  /** All-changes channel (registration, field state, uploads, config). */
  subscribe(listener: () => void): () => void
  getVersion(): number
}
