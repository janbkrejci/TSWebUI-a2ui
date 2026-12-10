/// <reference types="node" />
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { TSWEBUI_CATALOG_ID } from "@tswebui/protocol/constants"
import { a2uiSchemaIds, a2uiSchemas } from "@tswebui/protocol/schemas"
import type { JsonObject } from "@tswebui/protocol/types"
import { CATALOG_PLACEHOLDER_ID, createAjv } from "@tswebui/protocol/validate"
import { Type } from "typebox"
import { describe, expect, it } from "vitest"
import { discoverSchemas } from "../discover"
import {
  CLIENT_FUNCTION_ALLOWED_CALLERS,
  CLIENT_FUNCTION_SPECS,
  type ClientFunctionName,
} from "../functions/schemas"
import { COMMON_TYPES_ID, componentSchema } from "../schema/common"
import { buildBindingMap } from "./bindingMap"
import { assertIdentifiers, buildCatalog, CATALOG_VERSION, type TswebuiCatalog } from "./catalog"
import { toCatalogSchema } from "./catalogRefs"
import { CatalogBuildError } from "./errors"
import { loadExamples } from "./examples"
import { BASIC_FUNCTION_NAMES, CLIENT_FUNCTION_NAMES, functionDefinition } from "./functions"
import { isJsonObject, propsMember, stringifyCatalog } from "./json"
import { buildRules } from "./rules"
import { createCatalogValidator } from "./validator"

const components = discoverSchemas()
const catalog = buildCatalog(components)
const text = stringifyCatalog(catalog)

const CASES_DIR = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../protocol/schemas/a2ui/v1_0/test/cases"
)

type SchemaCase = { description: string; valid: boolean; data: unknown }
const readCases = (name: string): SchemaCase[] =>
  (JSON.parse(readFileSync(join(CASES_DIR, name), "utf8")) as { tests: SchemaCase[] }).tests

/** The official meta-schema of a catalog (as protocol's validate.test.ts sets it up). */
const metaAjv = createAjv()
metaAjv.addSchema({ ...a2uiSchemas.commonTypes })
metaAjv.addSchema({ ...a2uiSchemas.catalogDefinition })
const metaValidate = (data: unknown): boolean => {
  const fn = metaAjv.getSchema(a2uiSchemaIds.catalogDefinition)
  if (fn === undefined) throw new Error("catalog_definition.json is not registered")
  return fn(data) === true
}

const collectRefs = (value: unknown, out: string[] = []): string[] => {
  if (Array.isArray(value)) for (const item of value) collectRefs(item, out)
  else if (isJsonObject(value)) {
    for (const [key, item] of Object.entries(value)) {
      if (key === "$ref" && typeof item === "string") out.push(item)
      else collectRefs(item, out)
    }
  }
  return out
}

/** Single-child props basic types as `Child` (Tabs `tabs[].child` is nested, checked below). */
const BASIC_CHILD_PROPS: ReadonlySet<string> = new Set([
  "Button.child",
  "Card.child",
  "Modal.trigger",
  "Modal.content",
])

const withProbe = () => discoverSchemas({ includeInternal: true })

function compile(catalog: TswebuiCatalog) {
  const ajv = createAjv()
  ajv.addSchema({ ...a2uiSchemas.commonTypes })
  expect(ajv.validateSchema(catalog)).toBe(true)
  ajv.addSchema({ ...catalog, $id: CATALOG_PLACEHOLDER_ID })
  const get = (pointer: string) => ajv.getSchema(`${CATALOG_PLACEHOLDER_ID}#${pointer}`)
  const anyComponent = get("/$defs/anyComponent")
  expect(anyComponent).toBeDefined()
  expect(get("/$defs/anyFunction")).toBeDefined()
  return { anyComponent, get }
}

function expectSortedDeep(value: unknown): void {
  if (Array.isArray(value)) {
    for (const item of value) expectSortedDeep(item)
    return
  }
  if (typeof value !== "object" || value === null) return
  const keys = Object.keys(value)
  expect(keys).toEqual([...keys].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)))
  for (const item of Object.values(value)) expectSortedDeep(item)
}

describe("buildCatalog", () => {
  it("has the catalog shape", () => {
    expect(catalog.protocolVersion).toBe("1.0")
    expect(catalog.catalogId).toBe(TSWEBUI_CATALOG_ID)
    expect(catalog).not.toHaveProperty(["x-tswebui-version"])
    expect(catalog.metadata.extensions.tswebui.version).toBe(CATALOG_VERSION)
    expect(Object.keys(catalog.$defs).sort()).toEqual([
      "CatalogComponentCommon",
      "anyComponent",
      "anyFunction",
    ])
    expect(catalog.instructions).toBe(buildRules(components))
  })

  it("inlines all 23 functions with allowedCallers and returnType", () => {
    const names = Object.keys(catalog.functions)
    expect(names).toHaveLength(23)
    expect(new Set(names)).toEqual(new Set([...BASIC_FUNCTION_NAMES, ...CLIENT_FUNCTION_NAMES]))
    for (const [name, definition] of Object.entries(catalog.functions)) {
      expect(definition.allowedCallers).toBe(
        CLIENT_FUNCTION_ALLOWED_CALLERS[name as ClientFunctionName] ?? "rendererOnly"
      )
      expect(typeof definition.returnType).toBe("string")
      const properties = definition.properties as JsonObject
      expect((properties["@call"] as JsonObject).const).toBe(name)
    }
    expect(catalog.functions.openUrl?.requiresUserActivation).toBe(true)
    const oneOf = catalog.$defs.anyFunction.oneOf as JsonObject[]
    expect(oneOf.map(({ $ref }) => $ref)).toEqual([
      ...BASIC_FUNCTION_NAMES.map((name) => `#/functions/${name}`),
      ...CLIENT_FUNCTION_NAMES.map((name) => `#/functions/${name}`),
    ])
  })

  it("uses only relative common_types refs and local refs", () => {
    for (const ref of collectRefs(catalog)) {
      expect(ref).toMatch(/^(common_types\.json#\/\$defs\/\w+|#\/.+)$/)
    }
    for (const [name, schema] of Object.entries(catalog.components)) {
      expect(schema, name).not.toHaveProperty(["unevaluatedProperties"])
      expect(JSON.stringify(schema.allOf), name).not.toContain('$defs/ComponentCommon"')
    }
  })

  it("refers child props to ComponentId and ChildList", () => {
    const map = buildBindingMap(components)
    let checked = 0
    for (const [name, bindings] of Object.entries(map)) {
      const schema = catalog.components[name]
      if (schema === undefined) continue
      const properties = propsMember(schema, name).properties as JsonObject
      for (const binding of bindings) {
        if (binding.kind !== "childId" && binding.kind !== "childList") continue
        if (binding.path.includes(".")) continue
        const prop = properties[binding.path] as JsonObject
        // The single-child props of the basic components use `Child` (an alias of ComponentId).
        const expected =
          binding.kind === "childList"
            ? ["ChildList"]
            : BASIC_CHILD_PROPS.has(`${name}.${binding.path}`)
              ? ["Child"]
              : ["ComponentId"]
        expect(
          expected.map((type) => `common_types.json#/$defs/${type}`),
          `${name}.${binding.path}`
        ).toContain(prop.$ref)
        checked++
      }
    }
    expect(checked).toBeGreaterThan(0)
  })

  it("uses Child for the tabs, as basic does", () => {
    const tabs = propsMember(catalog.components.Tabs as JsonObject, "Tabs").properties as JsonObject
    const items = (tabs.tabs as JsonObject).items as JsonObject
    expect(((items.properties as JsonObject).child as JsonObject).$ref).toBe(
      "common_types.json#/$defs/Child"
    )
    expect(text).toContain("common_types.json#/$defs/Child")
  })

  it("speaks the wire format in its descriptions", () => {
    expect(text).not.toContain('{\\"path\\":')
    expect(text).not.toContain('{\\"call\\":')
    expect(text).not.toContain('\\"returnType\\"')
  })

  it("is valid against the official catalog_definition.json", () => {
    expect(metaValidate(catalog)).toBe(true)
    expect(metaValidate(buildCatalog([]))).toBe(true)
  })
})

describe("buildCatalog input", () => {
  it("is byte-identical across calls and independent of input order", () => {
    for (const list of [withProbe(), []]) {
      const first = stringifyCatalog(buildCatalog(list))
      expect(stringifyCatalog(buildCatalog(list))).toBe(first)
      expect(stringifyCatalog(buildCatalog([...list].reverse()))).toBe(first)
    }
  })

  it("with _Probe is a valid JSON Schema whose defs compile", () => {
    const { anyComponent } = compile(buildCatalog(withProbe()))
    const minimal = loadExamples(withProbe()).find(
      ({ component, name }) => component === "_Probe" && name === "minimal"
    )
    const component = (
      minimal?.messages[1] as { updateComponents?: { components?: unknown[] } } | undefined
    )?.updateComponents?.components?.[0]
    expect(component).toBeDefined()
    expect(anyComponent?.(component)).toBe(true)
    expect(anyComponent?.({ id: "x", component: "Nope" })).toBe(false)
  })

  it("without components is a valid JSON Schema rejecting every component", () => {
    const catalog = buildCatalog([])
    const { anyComponent } = compile(catalog)
    expect(catalog.$defs.anyComponent).toMatchObject({ not: {} })
    expect(anyComponent?.({ id: "x", component: "_Probe", label: "P" })).toBe(false)
  })

  it("has sorted keys and every component", () => {
    const catalog = buildCatalog(withProbe())
    expect(CATALOG_VERSION).toBe("1.0.0")
    expect(catalog.$id).toBe(TSWEBUI_CATALOG_ID)
    expect(Object.keys(catalog.components)).toEqual(
      withProbe()
        .map(({ name }) => name)
        .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    )
    expect(Object.keys(catalog.components)).toContain("_Probe")
    expect(catalog.$defs.anyComponent.discriminator).toEqual({ propertyName: "component" })
    expectSortedDeep(catalog)
  })

  it("throws on duplicate names and on a mismatching component const", () => {
    const probe = withProbe()
    expect(() => buildCatalog([...probe, ...probe])).toThrow(CatalogBuildError)
    const schema = componentSchema(Type.Object({ component: Type.Literal("Other") }))
    expect(() => buildCatalog([{ name: "Mine", schema }])).toThrow(CatalogBuildError)
  })
})

describe("official catalog_definition.json cases", () => {
  for (const file of ["catalog_schema_relaxation.json", "function_definitions.json"]) {
    for (const test of readCases(file)) {
      it(`${file}: ${test.description}`, () => {
        expect(metaValidate(test.data)).toBe(test.valid)
      })
    }
  }
})

/** function_catalog_validation.json cases that cannot pass yet, with the reason. */
const SKIPPED: Readonly<Record<string, string>> = {}

describe("official function_catalog_validation.json cases on the TSWebUI catalog", () => {
  const validator = createCatalogValidator(components)
  for (const test of readCases("function_catalog_validation.json")) {
    const skip = SKIPPED[test.description]
    it.skipIf(skip !== undefined)(test.description, () => {
      expect(validator.validateServerMessage(test.data, TSWEBUI_CATALOG_ID).valid).toBe(test.valid)
    })
  }
})

describe("the catalog format", () => {
  const Bad = (name: string, props: Record<string, ReturnType<typeof Type.String>>) =>
    componentSchema(Type.Object({ component: Type.Literal(name), ...props }))

  it("refuses names that are not UAX #31 identifiers", () => {
    const badName = [{ name: "Bad-Name", schema: Bad("Bad-Name", {}) }]
    expect(() => buildCatalog(badName)).toThrow(CatalogBuildError)
    const badProp = [{ name: "Good", schema: Bad("Good", { "a-b": Type.String() }) }]
    expect(() => buildCatalog(badProp)).toThrow(/prop "a-b"/)
    const badArg = {
      f: functionDefinition("focus", {
        ...CLIENT_FUNCTION_SPECS.focus,
        args: Type.Object({ "x-y": Type.String() }),
      }),
    }
    expect(() => assertIdentifiers({}, badArg)).toThrow(/argument "x-y"/)
  })

  it("carries the composition constraints, naming only known components", () => {
    const constraints = Object.entries(catalog.components).flatMap(([name, schema]) =>
      ["allowedParents", "allowedChildren"]
        .filter((key) => key in schema)
        .map((key) => [name, key, schema[key]] as const)
    )
    expect(constraints).toEqual([
      ["AppShell", "allowedParents", ["Surface"]],
      ["Sidebar", "allowedParents", ["AppShell"]],
      ["TopBar", "allowedParents", ["AppShell"]],
    ])
    for (const [, , names] of constraints) {
      for (const name of names as string[]) {
        expect(["Surface", ...Object.keys(catalog.components)]).toContain(name)
      }
    }
    expect(buildRules(components)).toContain("Allowed parents: AppShell")
  })

  it("refuses a component named Surface", () => {
    const schema = componentSchema(Type.Object({ component: Type.Literal("Surface") }))
    expect(() => buildCatalog([{ name: "Surface", schema }])).toThrow(/"Surface" is reserved/)
  })

  it("takes the agent's functions, under names of their own", () => {
    const stockOf: JsonObject = {
      type: "object",
      returnType: "number",
      allowedCallers: "rendererOrAgent",
      properties: { "@call": { const: "stockOf" } },
      required: ["@call"],
    }
    const catalog = buildCatalog([], { stockOf })
    expect(catalog.functions.stockOf).toEqual(stockOf)
    expect(catalog.$defs.anyFunction.oneOf).toContainEqual({ $ref: "#/functions/stockOf" })
    expect(() => buildCatalog([], { focus: stockOf })).toThrow(/"focus" is already in the catalog/)
    expect(() => buildCatalog([], { "stock-of": stockOf })).toThrow(/UAX #31/)
  })

  it("refuses refs a catalog cannot carry, and never mutates its input", () => {
    expect(() => toCatalogSchema({ $ref: "https://example.com/x.json" })).toThrow(CatalogBuildError)
    expect(() => toCatalogSchema({ $ref: `${COMMON_TYPES_ID}#/$defs/Nope` })).toThrow(/Nope/)
    const source = { $ref: `${COMMON_TYPES_ID}#/$defs/DynamicString` }
    expect(toCatalogSchema(source)).toEqual({ $ref: "common_types.json#/$defs/DynamicString" })
    expect(source.$ref).toContain(COMMON_TYPES_ID)
  })
})
