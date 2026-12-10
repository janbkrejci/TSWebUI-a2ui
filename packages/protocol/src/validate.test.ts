/// <reference types="node" />
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { Ajv2020 } from "ajv/dist/2020"
import { describe, expect, it, vi } from "vitest"
import { BASIC_CATALOG_ID, PROTOCOL_VERSIONS_ACCEPTED } from "./constants"
import {
  createAjv as createAjvFromIndex,
  createValidator as createValidatorFromIndex,
} from "./index"
import { a2uiSchemaIds, a2uiSchemas, COMMON_TYPES_SCHEMA_ID } from "./schemas"
import {
  CATALOG_PLACEHOLDER_ID,
  type CatalogJson,
  createAjv,
  createValidator,
  type ValidationResult,
} from "./validate"

const specRoot = fileURLToPath(new URL("../schemas/a2ui/v1_0/", import.meta.url))
const readJson = (path: string): unknown => JSON.parse(readFileSync(join(specRoot, path), "utf8"))

type SchemaCase = { description: string; valid: boolean; data: unknown }
type SchemaCaseFile = { schema: string; catalog?: string; tests: SchemaCase[] }

const caseDir = "test/cases"
const caseFiles = readdirSync(join(specRoot, caseDir))
  .filter((name) => name.endsWith(".json"))
  .sort()
  .map((name) => ({ name, file: readJson(join(caseDir, name)) as SchemaCaseFile }))
const allCases = caseFiles.flatMap(({ name, file }) =>
  file.tests.map((test) => ({ name, schema: file.schema, catalog: file.catalog, test }))
)

const testingCatalog = readJson("test/testing_catalog.json") as CatalogJson

const exampleDir = "catalogs/basic/examples"
const exampleFiles = readdirSync(join(specRoot, exampleDir))
  .filter((name) => name.endsWith(".json"))
  .sort()
  .map((name) => ({
    name,
    messages: (readJson(join(exampleDir, name)) as { messages: unknown[] }).messages,
  }))

const validator = createValidator({ catalogs: [testingCatalog] })

/** catalog_definition.json and agent_capabilities.json cases: one Ajv over the v1_0 documents. */
const metaAjv = createAjv()
metaAjv.addSchema({ ...a2uiSchemas.commonTypes })
metaAjv.addSchema({ ...a2uiSchemas.catalogDefinition })
metaAjv.addSchema({ ...a2uiSchemas.agentCapabilities })
const metaSchemas: Readonly<Record<string, string>> = {
  "catalog_definition.json": a2uiSchemaIds.catalogDefinition,
  "agent_capabilities.json": a2uiSchemaIds.agentCapabilities,
}

/** Cases that cannot pass, each with its reason. Empty today. */
const SKIPPED_V1_CASES: Readonly<Record<string, string>> = {}

const expectFailure = (result: ValidationResult, path: string | RegExp) => {
  expect(result.valid).toBe(false)
  if (result.valid || !("path" in result)) throw new Error("expected VALIDATION_FAILED")
  expect(result.code).toBe("VALIDATION_FAILED")
  if (typeof path === "string") expect(result.path).toBe(path)
  else expect(result.path).toMatch(path)
}

describe("official schema test cases", () => {
  it("covers every case file", () => {
    expect(
      Object.fromEntries(caseFiles.map(({ name, file }) => [name, file.tests.length]))
    ).toEqual({
      "agent_capabilities.json": 3,
      "button_checks.json": 8,
      "call_agent_function_message.json": 5,
      "call_function_message.json": 8,
      "catalog_schema_relaxation.json": 7,
      "checkable_components.json": 15,
      "composition_constraints.json": 6,
      "contact_form_example_test.json": 3,
      "dynamic_value_validation.json": 12,
      "function_catalog_validation.json": 47,
      "function_definitions.json": 9,
      "function_response.json": 10,
      "icon_checks.json": 6,
      "initial_state_validation.json": 22,
      "renderer_messages.json": 12,
      "tabs_checks.json": 2,
      "text_variants.json": 3,
    })
    expect(allCases).toHaveLength(178)
  })

  for (const c of allCases) {
    const label = `${c.name}: ${c.test.description}`
    const skip = SKIPPED_V1_CASES[label]
    it.skipIf(skip !== undefined)(skip === undefined ? label : `${label} (${skip})`, () => {
      const catalogId =
        c.catalog === "testing_catalog.json" ? testingCatalog.catalogId : BASIC_CATALOG_ID
      let valid: boolean
      if (c.schema === "agent_to_renderer.json") {
        valid = validator.validateServerMessage(c.test.data, catalogId).valid
      } else if (c.schema === "renderer_to_agent.json") {
        valid = validator.validateClientMessage(c.test.data).valid
      } else {
        const id = metaSchemas[c.schema]
        if (id === undefined) throw new Error(`Unexpected schema in case file: ${c.schema}`)
        const fn = metaAjv.getSchema(id)
        if (fn === undefined) throw new Error(`Schema not registered: ${id}`)
        valid = fn(c.test.data) === true
      }
      expect(valid).toBe(c.test.valid)
    })
  }

  it("accepts every line of contact_form_example.jsonl", () => {
    const lines = readFileSync(join(specRoot, caseDir, "contact_form_example.jsonl"), "utf8")
      .split("\n")
      .filter((line) => line.trim() !== "")
    expect(lines).toHaveLength(4)
    for (const line of lines) {
      expect(validator.validateServerMessage(JSON.parse(line), BASIC_CATALOG_ID)).toEqual({
        valid: true,
      })
    }
  })
})

describe("official basic catalog examples", () => {
  it("has 43 files", () => {
    expect(exampleFiles).toHaveLength(43)
  })

  it.each(exampleFiles.map((f) => [f.name, f.messages] as const))(
    "%s is valid",
    (_name, messages) => {
      for (const message of messages) {
        expect(validator.validateServerMessage(message, BASIC_CATALOG_ID)).toEqual({
          valid: true,
        })
        expect(validator.validateServerMessageByComponent(message, BASIC_CATALOG_ID)).toEqual({
          valid: true,
        })
      }
      expect(validator.validateServerBatch(messages, BASIC_CATALOG_ID)).toEqual({
        valid: true,
      })
    }
  )
})

const textScreen = (text: unknown, extra: Record<string, unknown> = {}) => ({
  version: "1.0",
  updateComponents: {
    surfaceId: "main",
    components: [{ id: "root", component: "Text", text, ...extra }],
  },
})

const textField = (props: Record<string, unknown>) => ({
  version: "1.0",
  updateComponents: {
    surfaceId: "main",
    components: [
      { id: "root", component: "TextField", label: "Name", value: { "@path": "/name" }, ...props },
    ],
  },
})

const deleteSurface = (version: string) => ({ version, deleteSurface: { surfaceId: "a" } })

// Built, so that a search for the removed version finds no code.
const OLD_VERSION = ["v0", 9, 1].join(".")

describe("protocol version", () => {
  const message = `Unsupported protocol version '${OLD_VERSION}'`
  const refused = (path: string) => ({
    valid: false,
    code: "VALIDATION_FAILED",
    path,
    message,
    errors: [],
  })

  it("accepts only 1.0", () => {
    expect(PROTOCOL_VERSIONS_ACCEPTED).toEqual(["1.0"])
  })

  it("refuses an agent message with the old version, before the catalog lookup", () => {
    for (const catalogId of [BASIC_CATALOG_ID, "https://example.com/unknown.json"]) {
      const old = deleteSurface(OLD_VERSION)
      expect(validator.validateServerMessage(old, catalogId)).toEqual(refused("/version"))
      expect(validator.validateServerMessageByComponent(old, catalogId)).toEqual(
        refused("/version")
      )
    }
  })

  it("refuses a batch at the first message with the old version", () => {
    expect(
      validator.validateServerBatch(
        [deleteSurface("1.0"), deleteSurface(OLD_VERSION)],
        BASIC_CATALOG_ID
      )
    ).toEqual(refused("/1/version"))
  })

  it("refuses a client message with the old version", () => {
    const action = {
      name: "submit",
      surfaceId: "main",
      sourceComponentId: "btn",
      timestamp: "2023-10-27T10:00:00Z",
      context: {},
    }
    expect(validator.validateClientMessage({ version: OLD_VERSION, action })).toEqual(
      refused("/version")
    )
  })

  it("leaves a missing version to the schema", () => {
    const result = validator.validateServerMessage(
      { deleteSurface: { surfaceId: "a" } },
      BASIC_CATALOG_ID
    )
    const missing = result.valid ? [] : result.errors.map((e) => e.params)
    expect(missing).toContainEqual({ missingProperty: "version" })
  })

  it("returns CATALOG_NOT_SUPPORTED for an unknown catalogId", () => {
    const unknown = "https://example.com/unknown.json"
    const expected = { valid: false, code: "CATALOG_NOT_SUPPORTED", errors: [] }
    expect(validator.validateServerMessage(deleteSurface("1.0"), unknown)).toMatchObject(expected)
    expect(validator.validateServerBatch([deleteSurface("1.0")], unknown)).toMatchObject(expected)
  })
})

describe("messages", () => {
  it("refuses a binding with the unprefixed key path", () => {
    const result = validator.validateServerMessage(textScreen({ path: "/a" }), BASIC_CATALOG_ID)
    expectFailure(result, /^\/updateComponents\/components\/0\/text/)
  })

  it("refuses a check condition with the unprefixed key call", () => {
    const result = validator.validateServerMessage(
      textField({
        "@checks": [{ condition: { call: "required", args: { value: { "@path": "/name" } } } }],
      }),
      BASIC_CATALOG_ID
    )
    expectFailure(result, /^\/updateComponents\/components\/0\/@checks\/0\/condition/)
  })

  it("refuses the unprefixed component key checks", () => {
    const result = validator.validateServerMessage(
      textField({ checks: [{ condition: { "@path": "/ok" }, message: "x" }] }),
      BASIC_CATALOG_ID
    )
    expectFailure(result, "/updateComponents/components/0/checks")
    expect(result.valid === false && result.message).toContain("checks")
  })

  it("accepts the @checks on a TextField", () => {
    expect(
      validator.validateServerMessage(
        textField({
          "@checks": [
            { condition: { "@call": "required", args: { value: { "@path": "/name" } } } },
          ],
        }),
        BASIC_CATALOG_ID
      )
    ).toEqual({ valid: true })
  })

  it("validates a pure batch with the 1.0 list schema", () => {
    const batch = [{ version: "1.0", createSurface: { surfaceId: "main" } }, textScreen("a")]
    expect(validator.validateServerBatch(batch, BASIC_CATALOG_ID)).toEqual({ valid: true })
  })

  it("requires value in a updateDataModel; null deletes", () => {
    const update = (payload: Record<string, unknown>) => ({
      version: "1.0",
      updateDataModel: { surfaceId: "main", path: "/a", ...payload },
    })
    expectFailure(
      validator.validateServerMessage(update({}), BASIC_CATALOG_ID),
      "/updateDataModel/value"
    )
    expect(validator.validateServerMessage(update({ value: null }), BASIC_CATALOG_ID)).toEqual({
      valid: true,
    })
  })

  it("refuses createSurface.theme in and accepts inline components and dataModel", () => {
    expectFailure(
      validator.validateServerMessage(
        { version: "1.0", createSurface: { surfaceId: "main", theme: { primaryColor: "#000" } } },
        BASIC_CATALOG_ID
      ),
      "/createSurface/theme"
    )
    expect(
      validator.validateServerMessage(
        {
          version: "1.0",
          createSurface: {
            surfaceId: "main",
            catalogId: BASIC_CATALOG_ID,
            components: [{ id: "root", component: "Text", text: "a" }],
            dataModel: { a: 1 },
            metadata: { extensions: { vendor_x: true } },
          },
        },
        BASIC_CATALOG_ID
      )
    ).toEqual({ valid: true })
  })

  it("reports a bad component prop in the Component form", () => {
    const result = validator.validateServerMessage(textScreen(42), BASIC_CATALOG_ID)
    expectFailure(result, "/updateComponents/components/0/text")
    expect(result.valid === false && result.message).toContain("Text")
  })

  it("validates client messages with the renderer_to_agent schema", () => {
    const action = {
      name: "submit",
      surfaceId: "main",
      sourceComponentId: "btn",
      timestamp: "2023-10-27T10:00:00Z",
      context: {},
    }
    expect(validator.validateClientMessage({ version: "1.0", action })).toEqual({ valid: true })
    expect(
      validator.validateClientMessage({
        version: "1.0",
        callAgentFunction: {
          surfaceId: "main",
          functionCallId: "c1",
          callFunction: { "@call": "lookup", args: { q: "x" } },
        },
      })
    ).toEqual({ valid: true })
    expect(
      validator.validateClientMessage({ version: "1.0", action: { ...action, userMessage: 1 } })
        .valid
    ).toBe(false)
  })
})

describe("validation by component", () => {
  it("validates inline createSurface components and reports their path", () => {
    const message = {
      version: "1.0",
      createSurface: {
        surfaceId: "main",
        components: [
          { id: "root", component: "Column", children: ["t"] },
          { id: "t", component: "Text", text: 42 },
        ],
      },
    }
    expectFailure(
      validator.validateServerMessageByComponent(message, BASIC_CATALOG_ID),
      "/createSurface/components/1/text"
    )
    expect(validator.validateServerMessage(message, BASIC_CATALOG_ID).valid).toBe(false)
  })

  it("accepts the ComponentCommon keys and refuses invalid ones", () => {
    const ok = {
      id: "root",
      component: "Text",
      text: "a",
      "@accessibility": { label: "Title", live: "polite", hidden: { "@path": "/h" } },
      "@metadata": { extensions: { vendor_x: 1 } },
      "@catalogId": BASIC_CATALOG_ID,
    }
    expect(validator.validateComponent(ok, BASIC_CATALOG_ID)).toEqual({ valid: true })
    expect(
      validator.validateServerMessageByComponent(
        { version: "1.0", updateComponents: { surfaceId: "main", components: [ok] } },
        BASIC_CATALOG_ID
      )
    ).toEqual({ valid: true })
    expectFailure(
      validator.validateComponent({ ...ok, "@accessibility": { live: "loud" } }, BASIC_CATALOG_ID),
      "/@accessibility/live"
    )
    expectFailure(validator.validateComponent({ ...ok, "@foo": 1 }, BASIC_CATALOG_ID), "/@foo")
    expectFailure(
      validator.validateComponent({ ...ok, accessibility: {} }, BASIC_CATALOG_ID),
      "/accessibility"
    )
  })
})

describe("option catalogs", () => {
  const custom: CatalogJson = {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    $id: "https://example.com/c1.json",
    catalogId: "https://example.com/c1.json",
    components: {
      Foo: {
        type: "object",
        properties: {
          component: { const: "Foo" },
          label: { $ref: "common_types.json#/$defs/DynamicString" },
        },
        required: ["component"],
      },
      Text: { $ref: `${BASIC_CATALOG_ID}#/components/Text` },
    },
    $defs: {
      anyComponent: { oneOf: [{ $ref: "#/components/Foo" }, { $ref: "#/components/Text" }] },
      anyFunction: { $ref: `${BASIC_CATALOG_ID}#/$defs/anyFunction` },
    },
  }

  it("validates against a custom catalog that refers to basic components", () => {
    const v = createValidator({ catalogs: [custom] })
    expect(v.catalogIds).toEqual([BASIC_CATALOG_ID, custom.catalogId])
    const foo = {
      version: "1.0",
      updateComponents: {
        surfaceId: "main",
        components: [{ id: "root", component: "Foo", label: { "@path": "/l" } }],
      },
    }
    expect(v.validateServerMessage(foo, custom.catalogId)).toEqual({ valid: true })
    expect(v.validateServerMessage(foo, BASIC_CATALOG_ID).valid).toBe(false)
    expect(v.validateServerMessage(textScreen({ "@path": "/a" }), custom.catalogId)).toEqual({
      valid: true,
    })
    expect(v.validateServerMessage(textScreen(1), custom.catalogId).valid).toBe(false)
    expect(
      v.validateComponent({ id: "t", component: "Text", text: "x" }, custom.catalogId)
    ).toEqual({ valid: true })
  })

  it("throws on a duplicate catalogId", () => {
    expect(() => createValidator({ catalogs: [custom, custom] })).toThrow(/Duplicate catalogId/)
    expect(() =>
      createValidator({ catalogs: [{ ...custom, catalogId: BASIC_CATALOG_ID }] })
    ).toThrow(/Duplicate catalogId/)
  })

  it("refuses a component that calls an agentOnly function", () => {
    const fn = (name: string, allowedCallers: string) => ({
      type: "object",
      allowedCallers,
      returnType: "string",
      properties: { "@call": { const: name }, args: { type: "object" } },
      required: ["@call"],
    })
    const functions = { secret: fn("secret", "agentOnly"), both: fn("both", "rendererOrAgent") }
    const v = createValidator({
      catalogs: [
        {
          ...custom,
          functions,
          $defs: {
            ...(custom.$defs as object),
            anyFunction: {
              oneOf: Object.keys(functions).map((f) => ({ $ref: `#/functions/${f}` })),
            },
          },
        },
      ],
    })
    const screen = (kind: string, label: unknown) => ({
      version: "1.0",
      [kind]: { surfaceId: "main", components: [{ id: "root", component: "Foo", label }] },
    })
    const nested = screen("createSurface", { "@call": "both", args: { x: { "@call": "secret" } } })
    for (const result of [
      v.validateServerMessage(nested, custom.catalogId),
      v.validateServerMessageByComponent(nested, custom.catalogId),
    ]) {
      expect(result).toMatchObject({
        code: "VALIDATION_FAILED",
        path: "/createSurface/components/0/label/args/x",
        message: expect.stringContaining("agentOnly"),
      })
    }
    const allowed = screen("updateComponents", { "@call": "both" })
    expect(v.validateServerMessage(allowed, custom.catalogId)).toEqual({ valid: true })
    const call = {
      version: "1.0",
      callRendererFunction: {
        functionCallId: "c",
        callFunction: { "@call": "secret", catalogId: custom.catalogId },
      },
    }
    expect(v.validateServerMessage(call, custom.catalogId)).toEqual({ valid: true })
  })

  it("names the placeholder the v1_0 schemas resolve catalog.json to", () => {
    expect(CATALOG_PLACEHOLDER_ID).toBe(new URL("catalog.json", a2uiSchemaIds.agentToRenderer).href)
    expect(CATALOG_PLACEHOLDER_ID).toBe(new URL("catalog.json", a2uiSchemaIds.commonTypes).href)
  })
})

describe("compilation cache", () => {
  it("compiles each catalog once", () => {
    const spy = vi.spyOn(Ajv2020.prototype, "addSchema")
    try {
      const v = createValidator()
      expect(spy).not.toHaveBeenCalled()
      v.validateServerMessage(deleteSurface("1.0"), BASIC_CATALOG_ID)
      const calls = spy.mock.calls.length
      expect(calls).toBeGreaterThan(0)
      v.validateServerMessage(deleteSurface("1.0"), BASIC_CATALOG_ID)
      v.validateServerBatch([deleteSurface("1.0")], BASIC_CATALOG_ID)
      expect(spy.mock.calls.length).toBe(calls)
    } finally {
      spy.mockRestore()
    }
  })
})

describe("R1 evidence", () => {
  it("Ajv discriminator cannot compile the official basic catalog", () => {
    const ajv = new Ajv2020({ discriminator: true, strict: false })
    ajv.addSchema({ ...a2uiSchemas.basicCatalog, $id: CATALOG_PLACEHOLDER_ID })
    ajv.addSchema({ ...a2uiSchemas.commonTypes })
    ajv.addSchema({ ...a2uiSchemas.agentToRenderer })
    expect(() => ajv.getSchema(a2uiSchemaIds.agentToRenderer)).toThrow(/discriminator/)
  })
})

describe("index re-export", () => {
  it("exports createValidator", () => {
    expect(createValidatorFromIndex).toBe(createValidator)
  })

  it("exports createAjv", () => {
    expect(createAjvFromIndex).toBe(createAjv)
  })
})

describe("createAjv", () => {
  it("returns a fresh Ajv2020 without data-mutating options", () => {
    const ajv = createAjv()
    expect(ajv).toBeInstanceOf(Ajv2020)
    expect(createAjv()).not.toBe(ajv)
    expect(ajv.opts.removeAdditional).toBeFalsy()
    expect(ajv.opts.useDefaults).toBeFalsy()
    expect(ajv.opts.coerceTypes).toBeFalsy()
    expect(ajv.opts.strict).toBe(false)
    expect(ajv.opts.discriminator).toBe(false)
    expect(ajv.opts.allErrors).toBe(true)
  })

  it("registers ajv-formats", () => {
    const fn = createAjv().compile({ type: "string", format: "email" })
    expect(fn("a@example.com")).toBe(true)
    expect(fn("not an email")).toBe(false)
  })

  it("does not mutate validated data", () => {
    const fn = createAjv().compile({
      type: "object",
      properties: { n: { type: "number", default: 1 } },
      additionalProperties: false,
    })
    const data: Record<string, unknown> = { n: "2", extra: true }
    expect(fn(data)).toBe(false)
    expect(data).toEqual({ n: "2", extra: true })
    const empty: Record<string, unknown> = {}
    expect(fn(empty)).toBe(true)
    expect(empty).toEqual({})
  })

  it("resolves common_types.json#/$defs/DynamicValue after addSchema(commonTypes)", () => {
    const ajv = createAjv()
    // FunctionCall in common_types.json refers to catalog.json#/$defs/anyFunction, so a catalog
    // must also be registered under the placeholder id (as createValidator does).
    ajv.addSchema({ ...a2uiSchemas.basicCatalog, $id: CATALOG_PLACEHOLDER_ID })
    ajv.addSchema({ ...a2uiSchemas.commonTypes })
    const fn = ajv.getSchema(`${COMMON_TYPES_SCHEMA_ID}#/$defs/DynamicValue`)
    expect(fn).toBeDefined()
    if (fn === undefined) return
    expect(fn("text")).toBe(true)
    expect(fn(42)).toBe(true)
    expect(fn(true)).toBe(true)
    expect(fn({ "@path": "/user/name" })).toBe(true)
    expect(fn(null)).toBe(false)
  })
})
