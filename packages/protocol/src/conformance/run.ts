/**
 * Framework-agnostic runner for the vendored A2UI conformance cases (architecture.md §10.3).
 *
 * An adapter maps one case to the implementation under test and returns its result (or throws).
 * The runner compares that result with the case's top-level expectation (`expect`, `expectSelected`,
 * `expectDispatched`, `expectError`, `expect_error`). Cases without a top-level expectation carry
 * step-level expectations in `input.steps`; the adapter checks those and throws on a mismatch.
 * Node-only through `./load`; do not re-export it from `src/index.ts`.
 */
import {
  type ConformanceAction,
  type ConformanceCase,
  casesFor,
  type JsonObject,
  type LoadOptions,
} from "./load"

/** Returns the actual result for a case (value, dispatched action, ...) or throws. May be async. */
export type ConformanceAdapter = (testCase: ConformanceCase) => unknown

export interface CaseFailure {
  readonly file: string
  readonly name: string
  readonly id: string
  /** Human-readable reason; always starts with `${file}#${name}: `. */
  readonly message: string
}

export type CaseResult =
  | { readonly status: "passed"; readonly testCase: ConformanceCase }
  | { readonly status: "skipped"; readonly testCase: ConformanceCase; readonly reason: string }
  | { readonly status: "failed"; readonly testCase: ConformanceCase; readonly failure: CaseFailure }

export interface SkippedCase {
  readonly id: string
  readonly reason: string
}

export interface ConformanceReport {
  readonly action: ConformanceAction
  /** Selected cases, including skipped ones. */
  readonly total: number
  readonly passed: number
  readonly skipped: readonly SkippedCase[]
  readonly failures: readonly CaseFailure[]
}

export interface RunOptions {
  /** Cases to run instead of `casesFor(action, load)`; used as given. */
  readonly cases?: readonly ConformanceCase[]
  readonly load?: LoadOptions
}

export interface ExpectedError {
  readonly category?: string
  readonly code?: string
  /** Case-sensitive substring of the actual error message. */
  readonly message?: string
}

const VALUE_KEYS: readonly string[] = ["expect", "expectDispatched", "expectSelected"]
const ERROR_KEYS: readonly string[] = ["expectError", "expect_error"]

const isPlainObject = (value: unknown): value is JsonObject => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false
  const proto: unknown = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

/** Structural JSON equality; key order is ignored and `undefined`-valued keys count as absent. */
export function jsonEqual(actual: unknown, expected: unknown): boolean {
  if (actual === expected) return true
  if (Array.isArray(actual) || Array.isArray(expected)) {
    if (!Array.isArray(actual) || !Array.isArray(expected)) return false
    if (actual.length !== expected.length) return false
    return actual.every((item, index) => jsonEqual(item, expected[index]))
  }
  if (!isPlainObject(actual) || !isPlainObject(expected)) return false
  const keysOf = (object: JsonObject) => Object.keys(object).filter((k) => object[k] !== undefined)
  const actualKeys = keysOf(actual)
  const expectedKeys = keysOf(expected)
  if (actualKeys.length !== expectedKeys.length) return false
  return expectedKeys.every(
    (key) => Object.hasOwn(actual, key) && jsonEqual(actual[key], expected[key])
  )
}

/** Formats a value for a failure message. */
export function formatValue(value: unknown): string {
  if (value === undefined) return "undefined"
  try {
    const text = JSON.stringify(value)
    return text === undefined ? String(value) : text
  } catch {
    return String(value)
  }
}

const errorField = (error: unknown, key: string): unknown =>
  typeof error === "object" && error !== null ? (error as JsonObject)[key] : undefined

const errorCategory = (error: unknown): string | undefined => {
  const category = errorField(error, "category")
  if (typeof category === "string") return category
  return error instanceof Error ? error.name : undefined
}

const errorMessage = (error: unknown): string => {
  const message = errorField(error, "message")
  return typeof message === "string" ? message : String(error)
}

const describeError = (error: unknown): string => {
  const category = errorCategory(error)
  const message = errorMessage(error)
  return category === undefined ? message : `${category}: ${message}`
}

/**
 * Compares a thrown error with an expected error (`{category?, code?, message?}`); returns null when
 * it matches, else the reason. A non-object expectation only requires that something was thrown.
 */
export function describeErrorMismatch(expected: unknown, error: unknown): string | null {
  if (!isPlainObject(expected)) return null
  const message = errorMessage(error)
  if (expected.category !== undefined) {
    const actual = errorCategory(error)
    if (actual !== expected.category) {
      return `expected error category ${formatValue(expected.category)}, got ${formatValue(actual)} (message: ${message})`
    }
  }
  if (expected.code !== undefined) {
    const actual = errorField(error, "code")
    if (actual !== expected.code) {
      return `expected error code ${formatValue(expected.code)}, got ${formatValue(actual)} (message: ${message})`
    }
  }
  if (expected.message !== undefined && !message.includes(String(expected.message))) {
    return `expected error message to contain ${formatValue(expected.message)}, got ${formatValue(message)}`
  }
  return null
}

type Expectation =
  | { readonly kind: "value"; readonly value: unknown }
  | { readonly kind: "error"; readonly value: unknown }
  | { readonly kind: "none" }
  | { readonly kind: "invalid"; readonly reason: string }

const expectationOf = (testCase: ConformanceCase): Expectation => {
  const keys = Object.keys(testCase.expected)
  if (keys.length > 1)
    return { kind: "invalid", reason: `conflicting expectations: ${keys.join(", ")}` }
  const [key] = keys
  if (key === undefined) return { kind: "none" }
  const value = testCase.expected[key]
  if (VALUE_KEYS.includes(key)) return { kind: "value", value }
  if (ERROR_KEYS.includes(key)) return { kind: "error", value }
  return { kind: "invalid", reason: `unsupported expectation key ${key}` }
}

const fail = (testCase: ConformanceCase, reason: string): CaseResult => ({
  status: "failed",
  testCase,
  failure: {
    file: testCase.file,
    name: testCase.name,
    id: testCase.id,
    message: `${testCase.file}#${testCase.name}: ${reason}`,
  },
})

/** Runs one case through the adapter and compares the result with its expectation. */
export async function runCase(
  testCase: ConformanceCase,
  adapter: ConformanceAdapter
): Promise<CaseResult> {
  if (testCase.skipReason !== null) {
    return { status: "skipped", testCase, reason: testCase.skipReason }
  }
  const expectation = expectationOf(testCase)
  if (expectation.kind === "invalid") return fail(testCase, expectation.reason)

  let outcome:
    | { readonly threw: false; readonly value: unknown }
    | { readonly threw: true; readonly error: unknown }
  try {
    outcome = { threw: false, value: await adapter(testCase) }
  } catch (error) {
    outcome = { threw: true, error }
  }

  if (expectation.kind === "error") {
    if (!outcome.threw) {
      return fail(
        testCase,
        `expected error ${formatValue(expectation.value)}, got value ${formatValue(outcome.value)}`
      )
    }
    const mismatch = describeErrorMismatch(expectation.value, outcome.error)
    return mismatch === null ? { status: "passed", testCase } : fail(testCase, mismatch)
  }
  if (outcome.threw) return fail(testCase, `unexpected error: ${describeError(outcome.error)}`)
  if (expectation.kind === "value" && !jsonEqual(outcome.value, expectation.value)) {
    return fail(
      testCase,
      `expected ${formatValue(expectation.value)}, got ${formatValue(outcome.value)}`
    )
  }
  return { status: "passed", testCase }
}

/** Runs every selected case of `action` sequentially and aggregates the results. */
export async function runConformance(
  action: ConformanceAction,
  adapter: ConformanceAdapter,
  options: RunOptions = {}
): Promise<ConformanceReport> {
  const cases = options.cases ?? casesFor(action, options.load)
  let passed = 0
  const skipped: SkippedCase[] = []
  const failures: CaseFailure[] = []
  for (const testCase of cases) {
    const result = await runCase(testCase, adapter)
    if (result.status === "passed") passed += 1
    else if (result.status === "skipped") skipped.push({ id: testCase.id, reason: result.reason })
    else failures.push(result.failure)
  }
  return { action, total: cases.length, passed, skipped, failures }
}

/** One summary line with the counts, then one line per skipped and per failed case. */
export function formatReport(report: ConformanceReport): string {
  const lines = [
    `conformance ${report.action}: ${report.total} selected, ${report.passed} passed, ${report.skipped.length} skipped, ${report.failures.length} failed`,
  ]
  for (const skip of report.skipped) lines.push(`  skip ${skip.id}: ${skip.reason}`)
  for (const failure of report.failures) lines.push(`  FAIL ${failure.message}`)
  return lines.join("\n")
}
