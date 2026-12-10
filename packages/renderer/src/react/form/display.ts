/**
 * Pure display rule of a form field (catalog.md §5.1, §5.2, §5.6). Shared by the registry and the
 * field shell so both decide the same way.
 */
import type { JsonValue } from "@tswebui/protocol/types"
import type { FieldDisplay, FieldRegistration, FormConfig } from "./types"

/** Canonical key of an errors map: JSON of its entries sorted by key. */
function errorsKeyOf(errors: Readonly<Record<string, string>>): string {
  return JSON.stringify(Object.entries(errors).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
}

/** Normalizes a resolved `errors` value: non-objects give `{}`, non-string values are dropped. */
export function normalizeErrors(value: JsonValue | undefined): {
  errors: Readonly<Record<string, string>>
  errorsKey: string
} {
  const errors: Record<string, string> = {}
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    for (const [key, entry] of Object.entries(value)) {
      if (typeof entry === "string") errors[key] = entry
    }
  }
  return { errors, errorsKey: errorsKeyOf(errors) }
}

const EMPTY_ERRORS: Readonly<Record<string, string>> = Object.freeze({})

/** Config used outside any Form. */
export const DEFAULT_FORM_CONFIG: FormConfig = Object.freeze({
  componentId: "",
  disabled: false,
  readOnly: false,
  validationMode: "touched",
  errors: EMPTY_ERRORS,
  errorsKey: errorsKeyOf(EMPTY_ERRORS),
})

type DisplayField = Pick<
  FieldRegistration,
  "valuePath" | "checks" | "disabled" | "readOnly" | "error"
>

/** The server error of a field ignoring staleness: own `error`, else `errors[valuePath]`. */
export function rawServerError(field: DisplayField, config: FormConfig): string | undefined {
  if (typeof field.error === "string" && field.error !== "") return field.error
  if (field.valuePath === undefined) return undefined
  const fromMap = Object.hasOwn(config.errors, field.valuePath)
    ? config.errors[field.valuePath]
    : undefined
  return fromMap === undefined || fromMap === "" ? undefined : fromMap
}

export interface FieldDisplayInput {
  readonly field: DisplayField
  readonly config: FormConfig
  readonly touched: boolean
  readonly submitAttempted: boolean
  readonly stale: boolean
}

/** Computes what a field shows. */
export function computeFieldDisplay(input: FieldDisplayInput): FieldDisplay {
  const { field, config, touched, submitAttempted, stale } = input
  const showClientErrors =
    config.validationMode === "touched" ? touched || submitAttempted : submitAttempted
  const clientError = showClientErrors ? field.checks[0] : undefined
  const serverError = stale ? undefined : rawServerError(field, config)
  const message = clientError ?? serverError
  return {
    touched,
    submitAttempted,
    disabled: config.disabled || field.disabled,
    readOnly: config.readOnly || field.readOnly,
    showClientErrors,
    clientError,
    serverError,
    message,
    invalid: message !== undefined,
  }
}
