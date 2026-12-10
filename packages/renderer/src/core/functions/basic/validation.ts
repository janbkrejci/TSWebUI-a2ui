/** Validation functions of the basic catalog (architecture.md §1.9). */
import type { JsonValue } from "@tswebui/protocol/types"
import { type A2uiFunction, FunctionError } from "../registry"
import { optionalNumber, toText } from "./coerce"
import { checkRegex, compileRegex, MAX_VALUE_CODE_POINTS } from "./regexDialect"

/** Code and default message of the `email` failure (`validation_result.yaml`). */
export const EMAIL_FAILURE = {
  code: "INVALID_EMAIL",
  message: "Please enter a valid email address (e.g. user@example.com).",
} as const

/**
 * A validation function returns a ValidationResult (`{valid, code?, message?}`). The codes and
 * messages come from the conformance cases: only `email` has one there.
 */
function outcome(
  valid: boolean,
  failure?: { readonly code: string; readonly message: string }
): JsonValue {
  return valid || failure === undefined ? { valid } : { valid, ...failure }
}

/** False for undefined, null, "" and []; true otherwise (false, 0 and {} included). */
export const required: A2uiFunction = {
  name: "required",
  returnType: "boolean",
  execute(args) {
    const value = args.value
    const empty =
      value === undefined ||
      value === null ||
      value === "" ||
      (Array.isArray(value) && value.length === 0)
    return outcome(!empty)
  },
}

/** Tests the text of `value` against `pattern` (the A2UI regex dialect). */
export const regex: A2uiFunction = {
  name: "regex",
  returnType: "boolean",
  execute(args) {
    const pattern = args.pattern
    if (typeof pattern !== "string") {
      throw new FunctionError({ functionName: "regex", message: "regex: pattern must be a string" })
    }
    // The A2UI regex dialect (basic catalog `regex.pattern`).
    checkRegex(pattern)
    const text = toText(args.value)
    if ([...text].length > MAX_VALUE_CODE_POINTS) return outcome(false)
    return outcome(compileRegex(pattern).test(text))
  },
}

function sizeOf(value: JsonValue | undefined): number {
  if (value === null || value === undefined) return 0
  if (typeof value === "string" || Array.isArray(value)) return value.length
  return toText(value).length
}

/** Length (string UTF-16 units, array elements) within the optional inclusive bounds. */
export const length: A2uiFunction = {
  name: "length",
  returnType: "boolean",
  execute(args) {
    const min = optionalNumber("length", "min", args.min, { integer: true, min: 0 })
    const max = optionalNumber("length", "max", args.max, { integer: true, min: 0 })
    const size = sizeOf(args.value)
    return outcome(!(min !== undefined && size < min) && !(max !== undefined && size > max))
  },
}

function parseNumber(value: JsonValue | undefined): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined
  if (typeof value !== "string") return undefined
  const trimmed = value.trim()
  if (trimmed === "") return undefined
  const parsed = Number(trimmed)
  return Number.isFinite(parsed) ? parsed : undefined
}

/** A finite number (or numeric string) within the optional inclusive bounds. */
export const numeric: A2uiFunction = {
  name: "numeric",
  returnType: "boolean",
  execute(args) {
    const min = optionalNumber("numeric", "min", args.min)
    const max = optionalNumber("numeric", "max", args.max)
    const parsed = parseNumber(args.value)
    if (parsed === undefined) return outcome(false)
    return outcome(!(min !== undefined && parsed < min) && !(max !== undefined && parsed > max))
  },
}

// Deviates from architecture §1.9 (`\.[^\s@]+$`): the official case
// `test_evaluate_function_email_invalid_single_char_tld` requires a TLD of at least 2 characters.
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

/** A string that looks like an e-mail address. */
export const email: A2uiFunction = {
  name: "email",
  returnType: "boolean",
  execute(args) {
    return outcome(typeof args.value === "string" && EMAIL.test(args.value), EMAIL_FAILURE)
  },
}
