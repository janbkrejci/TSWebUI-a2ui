import { describe, expect, it } from "vitest"
import { computeFieldDisplay, DEFAULT_FORM_CONFIG, normalizeErrors } from "./display"
import type { FormConfig } from "./types"

const field = {
  valuePath: "/f/name" as string | undefined,
  checks: ["Required"] as readonly string[],
  disabled: false,
  readOnly: false,
  error: undefined as string | undefined,
}

function config(patch: Partial<FormConfig> = {}): FormConfig {
  return { ...DEFAULT_FORM_CONFIG, ...patch }
}

function show(patch: Partial<Parameters<typeof computeFieldDisplay>[0]> = {}) {
  return computeFieldDisplay({
    field,
    config: config(),
    touched: false,
    submitAttempted: false,
    stale: false,
    ...patch,
  })
}

describe("computeFieldDisplay", () => {
  it("mode touched: hidden before touch, shown after touch or submit", () => {
    expect(show().clientError).toBeUndefined()
    expect(show().invalid).toBe(false)
    expect(show({ touched: true }).clientError).toBe("Required")
    expect(show({ submitAttempted: true }).message).toBe("Required")
  })

  it("mode submit: hidden after touch, shown after submit", () => {
    const submit = config({ validationMode: "submit" })
    expect(show({ config: submit, touched: true }).clientError).toBeUndefined()
    expect(show({ config: submit, submitAttempted: true }).clientError).toBe("Required")
  })

  it("inherits disabled and readOnly", () => {
    expect(show({ config: config({ disabled: true }) }).disabled).toBe(true)
    expect(show({ config: config({ readOnly: true }) }).readOnly).toBe(true)
    expect(show({ field: { ...field, disabled: true } }).disabled).toBe(true)
    expect(show({ field: { ...field, readOnly: true } }).readOnly).toBe(true)
    expect(show().disabled).toBe(false)
  })

  it("server error priority, literal fields and staleness", () => {
    const errors = normalizeErrors({ "/f/name": "Taken" })
    const withErrors = config(errors)
    const noChecks = { ...field, checks: [] }
    expect(show({ field: noChecks, config: withErrors }).serverError).toBe("Taken")
    expect(show({ field: { ...noChecks, error: "Own" }, config: withErrors }).serverError).toBe(
      "Own"
    )
    expect(show({ field: { ...noChecks, error: "" }, config: withErrors }).serverError).toBe(
      "Taken"
    )
    expect(
      show({ field: { ...noChecks, valuePath: undefined }, config: withErrors }).serverError
    ).toBeUndefined()
    expect(show({ field: noChecks, config: withErrors, stale: true }).serverError).toBeUndefined()
    const both = show({ config: withErrors, touched: true })
    expect(both.message).toBe("Required")
    expect(both.serverError).toBe("Taken")
  })
})

describe("normalizeErrors", () => {
  it("normalizes values and gives an order-independent key", () => {
    expect(normalizeErrors(null).errors).toEqual({})
    expect(normalizeErrors(["a"]).errors).toEqual({})
    expect(normalizeErrors("x").errors).toEqual({})
    expect(normalizeErrors({ a: "1", b: 2, c: null }).errors).toEqual({ a: "1" })
    expect(normalizeErrors({ a: "1", b: "2" }).errorsKey).toBe(
      normalizeErrors({ b: "2", a: "1" }).errorsKey
    )
    expect(normalizeErrors(undefined).errorsKey).toBe(DEFAULT_FORM_CONFIG.errorsKey)
  })
})
