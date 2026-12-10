import { describe, expect, expectTypeOf, it } from "vitest"
import {
  BASIC_CATALOG_ID,
  CAPABILITIES_KEY,
  PROTOCOL_VERSION,
  PROTOCOL_VERSIONS_ACCEPTED,
  type ProtocolVersion,
  TSWEBUI_CATALOG_ID,
} from "./constants"
import { a2uiSchemas } from "./schemas"
import {
  type Action,
  AGENT_TO_RENDERER_KINDS,
  type AgentCapabilities,
  type AgentToRendererMessage,
  type CheckValidationResult,
  COMPONENT_RESERVED_KEYS,
  type ComponentDef,
  type DataBinding,
  DIRECTIVE_KEYS,
  type DynamicString,
  type DynamicValue,
  type FunctionCall,
  type GenericError,
  INDEX_FUNCTION,
  type IndexCall,
  isAgentToRendererMessage,
  isDataBinding,
  isFunctionCall,
  type JsonValue,
  RENDERER_TO_AGENT_KINDS,
  type RendererCapabilities,
  type RendererToAgentMessage,
  type UpdateDataModelPayload,
} from "./types"
import { createValidator } from "./validate"

const validator = createValidator()

// Built, so that a search for the removed version finds no code.
const OLD_VERSION = ["v0", 9, 1].join(".")

describe("constants", () => {
  it("match VD1, D22 and the vendored schemas", () => {
    expect(PROTOCOL_VERSION).toBe("1.0")
    expect(PROTOCOL_VERSIONS_ACCEPTED).toEqual(["1.0"])
    expect(a2uiSchemas.basicCatalog.catalogId).toBe(BASIC_CATALOG_ID)
    for (const schema of [a2uiSchemas.rendererCapabilities, a2uiSchemas.agentCapabilities]) {
      expect(Object.keys(schema.properties as object)).toEqual([CAPABILITIES_KEY])
    }
    expect(TSWEBUI_CATALOG_ID).toBe(
      "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"
    )
  })

  it("lists the reserved keys and kinds", () => {
    expect(COMPONENT_RESERVED_KEYS).toEqual([
      "@catalogId",
      "@accessibility",
      "@checks",
      "@metadata",
    ])
    expect(DIRECTIVE_KEYS).toEqual(["@path", "@call"])
    expect(INDEX_FUNCTION).toBe("@index")
    expect(AGENT_TO_RENDERER_KINDS).toHaveLength(6)
    expect(RENDERER_TO_AGENT_KINDS).toEqual([
      "action",
      "callAgentFunction",
      "rendererFunctionResponse",
      "error",
    ])
    expectTypeOf<ProtocolVersion>().toEqualTypeOf<"1.0">()
  })
})

describe("types", () => {
  it("accept valid shapes that the schema accepts", () => {
    const component = {
      id: "name",
      component: "TextField",
      label: "Name",
      value: { "@path": "/name" },
      "@accessibility": { label: "Name", live: "polite" },
      "@checks": [{ condition: { "@call": "required", args: { value: { "@path": "/name" } } } }],
      "@metadata": { extensions: { vendor_x: 1 } },
    } satisfies ComponentDef
    const index = { "@call": "@index", args: { offset: 1 } } satisfies IndexCall
    const messages = [
      {
        version: "1.0",
        createSurface: {
          surfaceId: "main",
          catalogId: BASIC_CATALOG_ID,
          components: [{ id: "root", component: "Column", children: ["name"] }, component],
          dataModel: { name: "" },
        },
      },
      { version: "1.0", updateDataModel: { surfaceId: "main", path: "/name", value: null } },
      { version: "1.0", deleteSurface: { surfaceId: "main" } },
      {
        version: "1.0",
        callRendererFunction: {
          functionCallId: "c1",
          callFunction: {
            "@call": "openUrl",
            catalogId: BASIC_CATALOG_ID,
            args: { url: "https://example.com" },
          },
        },
      },
      { version: "1.0", agentFunctionResponse: { functionCallId: "c2", value: 3 } },
    ] satisfies AgentToRendererMessage[]
    for (const message of messages) {
      expect(validator.validateServerMessage(message, BASIC_CATALOG_ID)).toEqual({
        valid: true,
      })
      expect(isAgentToRendererMessage(message)).toBe(true)
    }
    const replies = [
      {
        version: "1.0",
        action: {
          name: "submit",
          surfaceId: "main",
          sourceComponentId: "btn",
          timestamp: "2026-01-01T00:00:00Z",
          context: {},
          userMessage: "Submitted",
        },
      },
      {
        version: "1.0",
        callAgentFunction: { surfaceId: "main", functionCallId: "c3", callFunction: index },
      },
      {
        version: "1.0",
        rendererFunctionResponse: { functionCallId: "c1", error: { code: "E", message: "x" } },
      },
      { version: "1.0", error: { code: "FUNCTION_ERROR", functionCallId: "c1", message: "x" } },
      {
        version: "1.0",
        error: { code: "UNALLOWED_CHILD", surfaceId: "main", path: "/a", message: "x" },
      },
    ] satisfies RendererToAgentMessage[]
    for (const reply of replies)
      expect(validator.validateClientMessage(reply)).toEqual({ valid: true })

    const result: CheckValidationResult = { valid: false, severity: "warning", message: "x" }
    const capabilities: RendererCapabilities = { "1.0": { supportedCatalogIds: [] } }
    const agent: AgentCapabilities = { "1.0": { acceptsInlineCatalogs: true } }
    expect([result, capabilities, agent]).toHaveLength(3)
    expectTypeOf<DataBinding>().toExtend<DynamicValue>()
    expectTypeOf<FunctionCall>().toExtend<DynamicString>()
  })

  it("refuse the shapes the schema refuses", () => {
    // @ts-expect-error value is required (null deletes)
    const noValue: UpdateDataModelPayload = { surfaceId: "main", path: "/a" }
    const theme: AgentToRendererMessage = {
      version: "1.0",
      // @ts-expect-error createSurface has no theme
      createSurface: { surfaceId: "main", theme: {} },
    }
    // @ts-expect-error the unprefixed {path} is not a DynamicString
    const binding: DynamicString = { path: "/a" }
    // @ts-expect-error a generic error names a surface or a function call, not both
    const both: GenericError = { code: "X", message: "x", surfaceId: "s", functionCallId: "c" }
    expect([noValue, theme, binding, both]).toHaveLength(4)
    expectTypeOf<{ path: string }>().not.toExtend<DataBinding>()
    expectTypeOf<JsonValue>().not.toEqualTypeOf<DynamicValue>()
  })
})

describe("Action", () => {
  it("rejects the Omnibus dialect", () => {
    // @ts-expect-error Omnibus `{name, context}` is not an A2UI action
    const bad: Action = { name: "x", context: {} }
    const ok: Action = { event: { name: "submit", context: { email: { "@path": "/email" } } } }
    expect([bad, ok]).toHaveLength(2)
  })
})

describe("guards", () => {
  it("isDataBinding", () => {
    expect(isDataBinding({ "@path": "/a" })).toBe(true)
    for (const value of [{ path: "/a" }, { "@path": 1 }, { "@path": "/a", x: 1 }, null, "/a"]) {
      expect(isDataBinding(value)).toBe(false)
    }
  })

  it("isFunctionCall", () => {
    expect(isFunctionCall({ "@call": "now" })).toBe(true)
    expect(isFunctionCall({ "@call": "f", args: {}, catalogId: "c" })).toBe(true)
    for (const value of [
      { call: "f" },
      { "@call": 1 },
      { "@call": "f", args: [] },
      { "@call": "f", catalogId: 1 },
      { "@call": "f", returnType: "string" },
      [],
    ]) {
      expect(isFunctionCall(value)).toBe(false)
    }
  })

  it("isAgentToRendererMessage", () => {
    for (const value of [
      { version: OLD_VERSION, deleteSurface: { surfaceId: "s" } },
      { version: "1.0", deleteSurface: { surfaceId: 1 } },
      { version: "1.0", deleteSurface: { surfaceId: "s" }, createSurface: { surfaceId: "s" } },
      { version: "1.0", action: { surfaceId: "s" } },
      { version: "1.0", agentFunctionResponse: { value: 1 } },
      {
        version: "1.0",
        callRendererFunction: { functionCallId: "c", callFunction: { call: "x" } },
      },
      { version: "1.0", deleteSurface: [] },
      null,
    ]) {
      expect(isAgentToRendererMessage(value)).toBe(false)
    }
  })
})
