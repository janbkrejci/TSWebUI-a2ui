import { describe, expect, it } from "vitest"
import { BASIC_CATALOG_ID } from "./constants"
import {
  createClientErrorMessage,
  createFunctionCallErrorMessage,
  createGenericErrorMessage,
  createValidationFailedMessage,
  ERROR_CODES,
  type GenericErrorCode,
  toValidationFailed,
} from "./errors"
import { createValidator } from "./validate"

const validator = createValidator()

const root = { id: "root", component: "Column", children: ["a", "b", "c"] }
const ok = (id: string) => ({ id, component: "Text", text: "ok" })
const msg = (bad: object) => ({
  version: "1.0",
  updateComponents: { surfaceId: "main", components: [root, ok("a"), ok("b"), bad] },
})
const fail = (m: unknown) => {
  const r = validator.validateServerMessage(m, BASIC_CATALOG_ID)
  if (r.valid || r.code !== "VALIDATION_FAILED") throw new Error("expected VALIDATION_FAILED")
  return r
}

const textWithoutText = { id: "c", component: "Text" }

describe("toValidationFailed via validateServerMessage", () => {
  it("accepts the valid baseline message", () => {
    expect(validator.validateServerMessage(msg(ok("c")), BASIC_CATALOG_ID)).toEqual({
      valid: true,
    })
  })

  it("reports a missing required prop", () => {
    const r = fail(msg(textWithoutText))
    expect(r.path).toBe("/updateComponents/components/3/text")
    expect(r.message).toContain('Missing required property "text"')
    expect(r.message).toContain("Text")
  })

  it("reports an unknown prop", () => {
    const r = fail(msg({ id: "c", component: "Text", text: "x", foo: 1 }))
    expect(r.path).toBe("/updateComponents/components/3/foo")
    expect(r.message).toContain('Unknown property "foo"')
  })

  it("reports a wrong enum variant", () => {
    const r = fail(msg({ id: "c", component: "Text", text: "x", variant: "huge" }))
    expect(r.path).toBe("/updateComponents/components/3/variant")
    expect(r.message).toContain('"huge"')
    expect(r.message).toContain("caption")
  })

  it("reports Button with text instead of child (F7)", () => {
    const r = fail(
      msg({ id: "c", component: "Button", text: "Go", action: { event: { name: "go" } } })
    )
    expect(r.path).toBe("/updateComponents/components/3/text")
    expect(r.message).toContain('Unknown property "text"')
    expect(r.message).toContain('Missing required property "child"')
  })

  it("reports a wrong type in DynamicString", () => {
    const r = fail(msg({ id: "c", component: "Text", text: 42 }))
    expect(r.path).toBe("/updateComponents/components/3/text")
    expect(r.message).toContain("expected string")
    expect(r.message).toContain("got number")
  })

  it("reports an invalid DynamicString object", () => {
    const r = fail(msg({ id: "c", component: "Text", text: { foo: "x" } }))
    expect(r.path).toBe("/updateComponents/components/3/text")
    expect(r.message).toContain("does not match any allowed form")
  })

  it("reports an unknown component", () => {
    const r = fail(msg({ id: "c", component: "Foo" }))
    expect(r.path).toBe("/updateComponents/components/3/component")
    expect(r.message).toContain('Unknown component "Foo"')
  })

  it("reports a missing component name", () => {
    const r = fail(msg({ id: "c", text: "x" }))
    expect(r.path).toBe("/updateComponents/components/3/component")
  })

  it("reports a nested Action error", () => {
    const r = fail(msg({ id: "c", component: "Button", child: "a", action: { event: {} } }))
    expect(r.path).toBe("/updateComponents/components/3/action/event/name")
    expect(r.message).toContain('Missing required property "action/event/name" on Button')
  })

  it("reports the first broken component", () => {
    const m = {
      version: "1.0",
      updateComponents: {
        surfaceId: "main",
        components: [root, ok("a"), { id: "b", component: "Text" }, { ...ok("c"), foo: 1 }],
      },
    }
    expect(fail(m).path).toBe("/updateComponents/components/2/text")
  })

  it("reports envelope errors", () => {
    const noSurface = { version: "1.0", updateComponents: { components: [root] } }
    expect(fail(noSurface).path).toBe("/updateComponents/surfaceId")
    const badVersion = { version: "1.1", deleteSurface: { surfaceId: "main" } }
    expect(fail(badVersion).path).toBe("/version")
  })

  it("reports batch paths", () => {
    const create = {
      version: "1.0",
      createSurface: { surfaceId: "main", catalogId: BASIC_CATALOG_ID },
    }
    const r = validator.validateServerBatch([create, msg(textWithoutText)], BASIC_CATALOG_ID)
    expect(r.valid).toBe(false)
    if (r.valid || r.code !== "VALIDATION_FAILED") return
    expect(r.path).toBe("/1/updateComponents/components/3/text")
  })
})

describe("toValidationFailed fallbacks", () => {
  it("stays inside the component without a component validator", () => {
    const m = msg(textWithoutText)
    const failure = toValidationFailed(fail(m).errors, m)
    expect(failure.path.startsWith("/updateComponents/components/3/")).toBe(true)
  })

  it("returns the root for an empty error list", () => {
    expect(toValidationFailed([], {}).path).toBe("/")
  })
})

describe("client error builders", () => {
  it("has exactly the codes of architecture §3.9", () => {
    expect(Object.values(ERROR_CODES).sort()).toEqual(
      [
        "CATALOG_NOT_SUPPORTED",
        "CATALOG_NOT_FOUND",
        "CYCLE_DETECTED",
        "FUNCTION_ERROR",
        "INVALID_MESSAGE",
        "RENDER_ERROR",
        "SURFACE_EXISTS",
        "SURFACE_NOT_FOUND",
        "VALIDATION_FAILED",
        "INTEGRITY_ERROR",
        "INVALID_RESERVED_KEY",
        "UNALLOWED_PARENT",
        "UNALLOWED_CHILD",
        "INVALID_FUNCTION_CALL",
        "INVALID_ACTION",
        "EXECUTION_ERROR",
        "EXPRESSION_ERROR",
        "UNKNOWN_FUNCTION",
      ].sort()
    )
  })

  it("keeps details but never lets them override required keys", () => {
    const m = createGenericErrorMessage(ERROR_CODES.RENDER_ERROR, "main", "Boom.", {
      componentId: "btn",
      code: "X",
    })
    expect(validator.validateClientMessage(m)).toEqual({ valid: true })
    expect(m.error.code).toBe("RENDER_ERROR")
    expect(m.error).toMatchObject({ componentId: "btn" })
  })

  it("builds a valid VALIDATION_FAILED message from a validation result", () => {
    const m = createValidationFailedMessage("main", fail(msg(textWithoutText)))
    expect(validator.validateClientMessage(m)).toEqual({ valid: true })
    expect(Object.keys(m.error).sort()).toEqual(["code", "message", "path", "surfaceId"])
    expect(m.error).toMatchObject({
      code: "VALIDATION_FAILED",
      path: "/updateComponents/components/3/text",
    })
  })
})

describe("client error builder variants", () => {
  const failure = { path: "/updateComponents/components/0/text", message: "Bad text." }
  const generic = Object.values(ERROR_CODES).filter(
    (c): c is GenericErrorCode =>
      c !== "VALIDATION_FAILED" && c !== "UNALLOWED_PARENT" && c !== "UNALLOWED_CHILD"
  )

  it("wraps a error with version 1.0", () => {
    const m = createClientErrorMessage({
      code: "FUNCTION_ERROR",
      functionCallId: "c1",
      message: "Failed.",
    })
    expect(m.version).toBe("1.0")
    expect(validator.validateClientMessage(m)).toEqual({ valid: true })
  })

  it.each(["VALIDATION_FAILED", "UNALLOWED_PARENT", "UNALLOWED_CHILD"] as const)(
    "builds a valid %s message",
    (code) => {
      const m = createValidationFailedMessage("main", failure, code)
      expect(m).toEqual({
        version: "1.0",
        error: { code, surfaceId: "main", path: failure.path, message: failure.message },
      })
      expect(validator.validateClientMessage(m)).toEqual({ valid: true })
    }
  )

  it.each(generic)("builds a valid generic %s message about a surface", (code) => {
    const m = createGenericErrorMessage(code, "main", "Something failed.")
    expect(m.version).toBe("1.0")
    expect(validator.validateClientMessage(m)).toEqual({ valid: true })
  })

  it("drops functionCallId from the details of a surface error", () => {
    const m = createGenericErrorMessage("RENDER_ERROR", "main", "Boom.", {
      functionCallId: "c1",
      componentId: "btn",
    })
    expect(m.error).toEqual({
      code: "RENDER_ERROR",
      surfaceId: "main",
      message: "Boom.",
      componentId: "btn",
    })
    expect(validator.validateClientMessage(m)).toEqual({ valid: true })
  })

  it.each(generic)("builds a valid function call %s error", (code) => {
    const m = createFunctionCallErrorMessage(code, "call-1", "Failed.", {
      surfaceId: "main",
      detail: "x",
    })
    expect(m).toEqual({
      version: "1.0",
      error: { code, functionCallId: "call-1", message: "Failed.", detail: "x" },
    })
    expect(validator.validateClientMessage(m)).toEqual({ valid: true })
  })

  it("refuses a error with both surfaceId and functionCallId", () => {
    const both = {
      version: "1.0",
      error: { code: "FUNCTION_ERROR", surfaceId: "main", functionCallId: "c1", message: "x" },
    }
    expect(validator.validateClientMessage(both).valid).toBe(false)
  })

  it("refuses a validation code in the generic variant", () => {
    const m = createFunctionCallErrorMessage(
      // @ts-expect-error the validation codes are not generic
      "UNALLOWED_CHILD",
      "c1",
      "x"
    )
    expect(validator.validateClientMessage(m).valid).toBe(false)
  })
})
