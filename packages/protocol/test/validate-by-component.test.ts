/**
 * Validation of a component by the schema its `component` names, the dev/test
 * path of outgoing batches. No `oneOf` over the catalog: one failure, named after the component.
 */
import { describe, expect, it } from "vitest"
import { BASIC_CATALOG_ID } from "../src/constants"
import { ERROR_CODES } from "../src/errors"
import { type CatalogJson, createValidator, type ValidationResult } from "../src/validate"

const catalogId = BASIC_CATALOG_ID
const validator = createValidator()

const update = (components: unknown[], surfaceId: string | null = "s") => ({
  version: "1.0",
  updateComponents: { ...(surfaceId === null ? {} : { surfaceId }), components },
})

const failure = (result: ValidationResult) => {
  if (result.valid || result.code !== ERROR_CODES.VALIDATION_FAILED) {
    throw new Error(`expected VALIDATION_FAILED, got ${JSON.stringify(result)}`)
  }
  return result
}

describe("validateComponent", () => {
  it("accepts a valid component", () => {
    expect(
      validator.validateComponent({ id: "t", component: "Text", text: "Hi" }, catalogId)
    ).toEqual({
      valid: true,
    })
  })

  it("reports an unknown component as exactly one failure", () => {
    expect(validator.validateComponent({ id: "a", component: "Nope" }, catalogId)).toEqual({
      valid: false,
      code: ERROR_CODES.VALIDATION_FAILED,
      path: "/component",
      message: 'Unknown component "Nope".',
      errors: [],
    })
  })

  it("reports a missing component name", () => {
    const r = failure(validator.validateComponent({ id: "a" }, catalogId))
    expect(r.path).toBe("/component")
    expect(r.message).toBe('Missing or invalid property "component"; expected a component name.')
  })

  it("names the id, the component and the property", () => {
    const r = failure(
      validator.validateComponent({ id: "t", component: "Text", text: "Hi", bogus: 1 }, catalogId)
    )
    expect(r.path).toBe("/bogus")
    expect(r.message).toBe('Component "t" (Text): Unknown property "bogus".')
    expect(r.errors.length).toBeGreaterThan(0)
  })

  it("picks the schema by name, not by the best-matching branch", () => {
    // `text` belongs to Text; a Button carrying it is still checked as a Button.
    const r = failure(
      validator.validateComponent({ id: "b", component: "Button", text: "Hi" }, catalogId)
    )
    expect(r.message).toContain('Component "b" (Button):')
    expect(r.message).not.toContain("exactly one")
    expect(r.errors.every((e) => e.keyword !== "oneOf")).toBe(true)
  })

  it("refuses an unknown catalog", () => {
    const r = validator.validateComponent(
      { id: "t", component: "Text", text: "Hi" },
      "no/such-catalog"
    )
    expect(r.valid).toBe(false)
    expect(!r.valid && r.code).toBe(ERROR_CODES.CATALOG_NOT_SUPPORTED)
  })
})

describe("validateServerMessageByComponent", () => {
  it("accepts a valid message", () => {
    const m = update([{ id: "root", component: "Text", text: "Hi" }])
    expect(validator.validateServerMessageByComponent(m, catalogId)).toEqual({ valid: true })
    expect(validator.validateServerMessage(m, catalogId)).toEqual({ valid: true })
  })

  it("accepts messages without components", () => {
    const m = { version: "1.0", deleteSurface: { surfaceId: "s" } }
    expect(validator.validateServerMessageByComponent(m, catalogId)).toEqual({ valid: true })
  })

  it("prefixes a component failure with its position", () => {
    const ok = { id: "root", component: "Text", text: "Hi" }
    const r = failure(
      validator.validateServerMessageByComponent(
        update([ok, { id: "x", component: "Nope" }]),
        catalogId
      )
    )
    expect(r.path).toBe("/updateComponents/components/1/component")
    expect(r.message).toBe('Unknown component "Nope".')
    expect(r.errors).toEqual([])
  })

  it("names the property of an invalid component", () => {
    const m = update([{ id: "root", component: "Text", text: "Hi", bogus: 1 }])
    const r = failure(validator.validateServerMessageByComponent(m, catalogId))
    expect(r.path).toBe("/updateComponents/components/0/bogus")
    expect(r.message).toBe('Component "root" (Text): Unknown property "bogus".')
  })

  it("checks the envelope without the component union", () => {
    const r = failure(
      validator.validateServerMessageByComponent(
        update([{ id: "root", component: "Text", text: "Hi" }], null),
        catalogId
      )
    )
    expect(r.path).toBe("/updateComponents/surfaceId")
  })

  it("still requires id and component on every element of the envelope", () => {
    const r = failure(
      validator.validateServerMessageByComponent(
        update([{ component: "Text", text: "Hi" }]),
        catalogId
      )
    )
    expect(r.path).toBe("/updateComponents/components/0/id")
  })

  it("refuses an unknown catalog", () => {
    const r = validator.validateServerMessageByComponent(
      update([{ id: "root", component: "Text", text: "Hi" }]),
      "x"
    )
    expect(!r.valid && r.code).toBe(ERROR_CODES.CATALOG_NOT_SUPPORTED)
  })
})

describe("mixed catalogs", () => {
  const CUSTOM = "https://example.com/custom.json"
  const custom: CatalogJson = {
    catalogId: CUSTOM,
    components: {
      Badge: {
        type: "object",
        properties: {
          component: { const: "Badge" },
          label: { $ref: "common_types.json#/$defs/DynamicString" },
        },
        required: ["component", "label"],
      },
    },
    functions: {
      shout: {
        type: "object",
        properties: {
          "@call": { const: "shout" },
          args: {
            type: "object",
            properties: { phrase: { $ref: "common_types.json#/$defs/DynamicString" } },
            required: ["phrase"],
            additionalProperties: false,
          },
        },
        required: ["@call", "args"],
      },
    },
    $defs: {
      anyComponent: { oneOf: [{ $ref: "#/components/Badge" }] },
      anyFunction: { oneOf: [{ $ref: "#/functions/shout" }] },
    },
  }
  const mixed = createValidator({ catalogs: [custom] })
  const badge = (label: unknown) => ({
    id: "root",
    component: "Badge",
    "@catalogId": CUSTOM,
    label,
  })
  const shout = (phrase: unknown) => ({ "@call": "shout", catalogId: CUSTOM, args: { phrase } })
  const format = (value: unknown) => ({ "@call": "formatString", args: { value } })
  /** The result of both entry points and of a batch, which agree. */
  const check = (component: unknown, surfaceCatalogId = catalogId) => {
    const message = update([component])
    const result = mixed.validateServerMessageByComponent(message, surfaceCatalogId)
    expect(mixed.validateServerMessage(message, surfaceCatalogId)).toEqual(result)
    const batch = mixed.validateServerBatch([message], surfaceCatalogId)
    expect(batch).toEqual("path" in result ? { ...result, path: `/0${result.path}` } : result)
    return result
  }
  const at = "/updateComponents/components/0"

  it("checks a component and each call against the catalog it names", () => {
    expect(check(badge("New"))).toEqual({ valid: true })
    // The call names no catalog, so it is the surface's, not the component's.
    expect(check(badge(format("New")))).toEqual({ valid: true })
    expect(check(badge(shout(format("New"))))).toEqual({ valid: true })
    expect(check({ id: "root", component: "Text", text: shout("Hi") })).toEqual({ valid: true })
    expect(failure(check(badge(1))).path).toBe(`${at}/label`)
    expect(failure(check({ ...badge("New"), component: "Text", text: "x" })).message).toBe(
      'Unknown component "Text".'
    )
  })

  it("reports a wrong call at the call or its argument", () => {
    const unknown = failure(check(badge({ "@call": "shout", args: { phrase: "x" } })))
    expect(unknown).toMatchObject({ path: `${at}/label`, message: "Unrecognized function 'shout'" })
    expect(failure(check(badge(shout(3)))).path).toBe(`${at}/label/args/phrase`)
    const nested = failure(check(badge(shout({ "@call": "formatString", args: {} }))))
    expect(nested.path).toBe(`${at}/label/args/phrase/args/value`)
  })

  it("reports a component or a call without a catalog", () => {
    const basicText = { id: "root", component: "Text", "@catalogId": catalogId }
    for (const [component, surfaceCatalogId, path, message] of [
      [{ ...badge("x"), "@catalogId": "nope" }, catalogId, at, "'nope' is not supported"],
      [badge({ ...format("x"), catalogId: "nope" }), catalogId, `${at}/label`, "not found: nope"],
      [{ id: "root", component: "Text", text: "x" }, "", at, "has no default catalogId"],
      [{ ...basicText, text: format("x") }, "", `${at}/text`, "has no default catalogId"],
    ] as const) {
      const result = check(component, surfaceCatalogId)
      expect(result).toMatchObject({ valid: false, code: ERROR_CODES.CATALOG_NOT_FOUND, path })
      expect(result.valid ? "" : result.message).toContain(message)
    }
    expect(check({ ...basicText, text: "x" }, "")).toEqual({ valid: true })
  })
})
