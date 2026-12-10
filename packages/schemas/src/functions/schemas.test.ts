/// <reference types="node" />
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { TSWEBUI_CATALOG_ID } from "@tswebui/protocol/constants"
import { describe, expect, it } from "vitest"
import { buildCatalog } from "../build/catalog"
import { CLIENT_FUNCTION_DEFINITIONS } from "../build/functions"
import { createCatalogValidator } from "../build/validator"
import { discoverSchemas } from "../discover"
import {
  CLIENT_FUNCTION_ARG_NAMES,
  CLIENT_FUNCTION_DEPS,
  CLIENT_FUNCTION_NAMES,
  CLIENT_FUNCTION_RETURN_TYPES,
  CLIENT_FUNCTION_SPECS,
} from "./schemas"

const here = dirname(fileURLToPath(import.meta.url))

describe("client function schemas", () => {
  it("names the client functions with return types and deps", () => {
    expect(CLIENT_FUNCTION_NAMES).toEqual([
      "getLocale",
      "getTheme",
      "setLocale",
      "setTheme",
      "getTimeZone",
      "setTimeZone",
      "navigate",
      "download",
      "focus",
    ])
    expect(CLIENT_FUNCTION_RETURN_TYPES).toEqual({
      getLocale: "string",
      getTheme: "string",
      setLocale: "void",
      setTheme: "void",
      getTimeZone: "string",
      setTimeZone: "void",
      navigate: "void",
      download: "void",
      focus: "void",
    })
    expect(CLIENT_FUNCTION_DEPS).toEqual({
      getLocale: ["locale"],
      getTheme: ["theme"],
      getTimeZone: ["timeZone"],
    })
  })

  it("lists the argument names of every function", () => {
    for (const name of CLIENT_FUNCTION_NAMES) {
      const { properties } = CLIENT_FUNCTION_SPECS[name].args as { properties?: object }
      expect(CLIENT_FUNCTION_ARG_NAMES[name], name).toEqual(Object.keys(properties ?? {}))
    }
  })

  it("stays free of React, the DOM runtime and the implementations", () => {
    for (const file of ["schemas.ts", join("..", "build", "functions.ts")]) {
      const source = readFileSync(join(here, file), "utf8")
      expect(source).not.toMatch(/from "react"|runtime\/|\.\/impl"|\.\/clientState"/)
    }
  })

  it("emits closed function definitions", () => {
    expect(CLIENT_FUNCTION_DEFINITIONS.setTheme).toEqual({
      type: "object",
      description:
        "Sets the client's theme preference. Use it in `action.functionCall`; it returns nothing.",
      returnType: "void",
      allowedCallers: "rendererOnly",
      properties: {
        "@call": { const: "setTheme" },
        args: {
          type: "object",
          properties: {
            preference: {
              type: "string",
              enum: ["light", "dark", "system"],
              description: "The theme preference; `system` follows the operating system.",
            },
          },
          required: ["preference"],
          additionalProperties: false,
        },
      },
      required: ["@call", "args"],
    })
    expect(CLIENT_FUNCTION_DEFINITIONS.getLocale.required).toEqual(["@call"])
    const setLocaleArgs = (
      CLIENT_FUNCTION_DEFINITIONS.setLocale.properties as Record<string, unknown>
    ).args
    expect(setLocaleArgs).toMatchObject({
      properties: { locale: { type: "string", enum: ["cs", "en"] } },
      required: ["locale"],
    })
  })
})

describe("catalog functions", () => {
  const catalog = buildCatalog([])

  it("contains the client functions with returnType", () => {
    const expected = {
      getLocale: "string",
      getTheme: "string",
      setLocale: "void",
      setTheme: "void",
      navigate: "void",
      download: "void",
      focus: "void",
    }
    for (const [name, returnType] of Object.entries(expected)) {
      const fn = catalog.functions[name]
      expect(fn, name).toBeDefined()
      const properties = fn?.properties as Record<string, { const?: unknown }>
      expect(fn?.returnType, name).toBe(returnType)
      expect(properties["@call"]?.const, name).toBe(name)
    }
  })

  it("lists every client function in $defs.anyFunction", () => {
    const anyFunction = catalog.$defs.anyFunction as { oneOf: unknown[] }
    for (const name of CLIENT_FUNCTION_NAMES) {
      expect(anyFunction.oneOf).toContainEqual({ $ref: `#/functions/${name}` })
    }
  })
})

describe("catalog validation of client function calls", () => {
  const withProbe = discoverSchemas({ includeInternal: true })
  const validator = createCatalogValidator(withProbe)
  const probe = (action: object) => [
    { version: "1.0", createSurface: { surfaceId: "s", catalogId: TSWEBUI_CATALOG_ID } },
    {
      version: "1.0",
      updateComponents: {
        surfaceId: "s",
        components: [{ id: "root", component: "_Probe", label: "P", action }],
      },
    },
  ]
  const functionCall = (call: object) => probe({ functionCall: call })
  const isValid = (messages: unknown[]) =>
    validator.validateServerBatch(messages, TSWEBUI_CATALOG_ID).valid

  it("accepts valid setter calls and getters", () => {
    expect(isValid(functionCall({ "@call": "setTheme", args: { preference: "dark" } }))).toBe(true)
    expect(isValid(functionCall({ "@call": "setTheme", args: { preference: "system" } }))).toBe(
      true
    )
    expect(isValid(functionCall({ "@call": "setLocale", args: { locale: "en" } }))).toBe(true)
    expect(
      isValid(
        probe({
          event: { name: "e", context: { theme: { "@call": "getTheme" } } },
        })
      )
    ).toBe(true)
  })

  it("accepts setTimeZone with a zone and getTimeZone; rejects setTimeZone without one", () => {
    expect(
      isValid(functionCall({ "@call": "setTimeZone", args: { timeZone: "Europe/Prague" } }))
    ).toBe(true)
    expect(
      isValid(
        probe({
          event: { name: "e", context: { zone: { "@call": "getTimeZone" } } },
        })
      )
    ).toBe(true)
    expect(isValid(functionCall({ "@call": "setTimeZone" }))).toBe(false)
    expect(isValid(functionCall({ "@call": "setTimeZone", args: { timeZone: "" } }))).toBe(false)
    expect(isValid(functionCall({ "@call": "setTimeZone", args: { timeZone: 1 } }))).toBe(false)
  })

  it("accepts navigate with a literal or bound path, and as an event context value", () => {
    expect(isValid(functionCall({ "@call": "navigate", args: { path: "/orders/42" } }))).toBe(true)
    expect(
      isValid(functionCall({ "@call": "navigate", args: { path: { "@path": "path" } } }))
    ).toBe(true)
    expect(
      isValid(
        probe({
          event: {
            name: "e",
            context: {
              moved: { "@call": "navigate", args: { path: { "@path": "path" } } },
            },
          },
        })
      )
    ).toBe(true)
  })

  it("rejects a literal navigate path that does not start with a slash", () => {
    expect(isValid(functionCall({ "@call": "navigate", args: { path: "orders" } }))).toBe(false)
    expect(isValid(functionCall({ "@call": "navigate", args: { path: 1 } }))).toBe(false)
  })

  it("rejects invalid arguments", () => {
    expect(isValid(functionCall({ "@call": "setTheme", args: { preference: "blue" } }))).toBe(false)
    expect(isValid(functionCall({ "@call": "setLocale", args: { locale: "cs-CZ" } }))).toBe(false)
    expect(isValid(functionCall({ "@call": "setLocale" }))).toBe(false)
    expect(
      isValid(functionCall({ "@call": "setTheme", args: { preference: "dark", extra: 1 } }))
    ).toBe(false)
    expect(
      isValid(
        probe({ event: { name: "e", context: { t: { "@call": "getTheme", args: { x: 1 } } } } })
      )
    ).toBe(false)
  })

  it("accepts download with content or url and focus with a componentId", () => {
    expect(
      isValid(functionCall({ "@call": "download", args: { filename: "a.csv", content: "x" } }))
    ).toBe(true)
    expect(
      isValid(
        functionCall({
          "@call": "download",
          args: { filename: "a.csv", content: "x", mimeType: "text/csv" },
        })
      )
    ).toBe(true)
    expect(
      isValid(
        functionCall({ "@call": "download", args: { filename: "a.csv", url: "/export.csv" } })
      )
    ).toBe(true)
    expect(isValid(functionCall({ "@call": "focus", args: { componentId: "q" } }))).toBe(true)
  })

  it("rejects invalid download and focus arguments", () => {
    expect(isValid(functionCall({ "@call": "download", args: { content: "x" } }))).toBe(false)
    expect(
      isValid(functionCall({ "@call": "download", args: { filename: "", content: "x" } }))
    ).toBe(false)
    expect(
      isValid(
        functionCall({ "@call": "download", args: { filename: "a", content: "x", extra: 1 } })
      )
    ).toBe(false)
    expect(isValid(functionCall({ "@call": "download" }))).toBe(false)
    expect(isValid(functionCall({ "@call": "focus", args: {} }))).toBe(false)
    expect(isValid(functionCall({ "@call": "focus", args: { componentId: "" } }))).toBe(false)
  })
})
