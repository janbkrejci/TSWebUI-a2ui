import { a2uiSchemas, COMMON_TYPES_SCHEMA_ID } from "@tswebui/protocol/schemas"
import { Type } from "typebox"
import { describe, expect, it } from "vitest"
import {
  ActionRef,
  BASIC_ICON_NAMES,
  CATALOG_COMPONENT_COMMON_REF,
  CatalogComponentCommon,
  Checkable,
  Child,
  ChildList,
  COMMON_TYPES_ID,
  ComponentCommonRef,
  ComponentId,
  componentSchema,
  DataBinding,
  DynamicBoolean,
  DynamicNumber,
  DynamicString,
  DynamicStringList,
  DynamicValue,
  EXTENSION_ICON_NAMES,
  fieldBaseProps,
  ICON_NAMES,
  IconName,
  Options,
  Tone,
} from "./common"
import { compileComponentSchema } from "./testing"

type Json = Record<string, unknown>

const plain = (value: unknown): Json => JSON.parse(JSON.stringify(value)) as Json

const commonDefs = a2uiSchemas.commonTypes.$defs as Json
const basicCatalog = a2uiSchemas.basicCatalog as Json & {
  components: Record<string, Json>
  $defs: { Weight: { description: string } }
}

const Props = Type.Object({
  component: Type.Literal("_Test"),
  label: DynamicString({ description: "Label." }),
})

const base = { id: "root", component: "_Test", label: "x" }

const errorKeywords = (validate: ReturnType<typeof compileComponentSchema>): string[] =>
  (validate.errors ?? []).map((e) => e.keyword)

describe("componentSchema", () => {
  it("produces allOf + unevaluatedProperties: false (checkable)", () => {
    const json = plain(componentSchema(Props, { checkable: true, description: "A test." }))
    expect(json.type).toBe("object")
    expect(json.description).toBe("A test.")
    expect(json.unevaluatedProperties).toBe(false)
    expect(json.allOf).toEqual([
      { $ref: `${COMMON_TYPES_ID}#/$defs/ComponentCommon` },
      { $ref: CATALOG_COMPONENT_COMMON_REF },
      { $ref: `${COMMON_TYPES_ID}#/$defs/Checkable` },
      plain(Props),
    ])
  })

  it("omits Checkable unless checkable", () => {
    const json = plain(componentSchema(Props))
    expect(json.allOf).toHaveLength(3)
    expect(json.allOf).not.toContainEqual(Checkable)
    expect(json).not.toHaveProperty("description")
  })

  it("lifts the props description to the top level", () => {
    const described = Type.Object({ component: Type.Literal("_D") }, { description: "Props." })
    expect(componentSchema(described).description).toBe("Props.")
  })

  it("Ajv accepts common props and rejects unknown ones", () => {
    const validate = compileComponentSchema(componentSchema(Props, { checkable: true }))
    const ok = {
      ...base,
      weight: 1,
      visible: { "@path": "/v" },
      "@accessibility": { label: "a" },
      "@checks": [{ condition: { "@path": "/ok" }, message: "Bad" }],
    }
    expect(validate(ok), JSON.stringify(validate.errors)).toBe(true)

    expect(validate({ ...base, bogus: 1 })).toBe(false)
    expect(errorKeywords(validate)).toContain("unevaluatedProperties")

    expect(validate({ id: "root", component: "_Test" })).toBe(false)
    expect(errorKeywords(validate)).toContain("required")

    expect(validate({ ...base, component: "Other" })).toBe(false)
    expect(errorKeywords(validate)).toContain("const")

    expect(validate({ ...base, visible: "yes" })).toBe(false)
  })

  it("a non-checkable schema rejects checks", () => {
    const validate = compileComponentSchema(componentSchema(Props))
    expect(validate(base)).toBe(true)
    expect(
      validate({
        ...base,
        "@checks": [{ condition: { "@call": "not", args: { value: false } }, message: "m" }],
      })
    ).toBe(false)
    expect(errorKeywords(validate)).toContain("unevaluatedProperties")
  })

  it("rejects props with additionalProperties: false", () => {
    const closed = Type.Object({ component: Type.Literal("_X") }, { additionalProperties: false })
    expect(() => componentSchema(closed)).toThrow(/additionalProperties/)
  })

  it("rejects props without a component literal", () => {
    expect(() => componentSchema(Type.Object({ label: Type.String() }))).toThrow(/component/)
  })

  it("emits plain JSON without TypeBox keys", () => {
    const schema = componentSchema(Props, { checkable: true })
    expect(plain(schema)).toEqual(schema)
    expect(JSON.stringify(schema)).not.toContain("~")
  })
})

describe("$ref factories", () => {
  it("use the official common_types id", () => {
    expect(COMMON_TYPES_ID).toBe(COMMON_TYPES_SCHEMA_ID)
    expect(a2uiSchemas.commonTypes.$id).toBe(COMMON_TYPES_ID)
  })

  const factories = {
    DynamicString,
    DynamicNumber,
    DynamicBoolean,
    DynamicStringList,
    DynamicValue,
    DataBinding,
    ComponentId,
    Child,
    ChildList,
    Action: ActionRef,
  }

  it.each(Object.entries(factories))("%s points to an existing $defs entry", (name, factory) => {
    const schema = plain(factory({ description: "d" }))
    expect(schema).toEqual({ $ref: `${COMMON_TYPES_ID}#/$defs/${name}`, description: "d" })
    expect(Object.keys(commonDefs)).toContain(name)
  })

  it("ComponentCommonRef and Checkable point to existing $defs entries", () => {
    for (const ref of [ComponentCommonRef, Checkable]) {
      const name = ref.$ref.split("#/$defs/")[1] ?? ""
      expect(ref.$ref.startsWith(`${COMMON_TYPES_ID}#/$defs/`)).toBe(true)
      expect(Object.keys(commonDefs)).toContain(name)
    }
  })
})

describe("IconName", () => {
  it("basic names equal the official Icon enum", () => {
    const icon = basicCatalog.components.Icon as {
      properties: { name: { oneOf: { enum?: string[] }[] } }
    }
    const officialNames = icon.properties.name.oneOf[0]?.enum
    expect(BASIC_ICON_NAMES).toHaveLength(59)
    expect([...BASIC_ICON_NAMES]).toEqual(officialNames)
  })

  it("extension names are 45, unique and disjoint from basic", () => {
    expect(EXTENSION_ICON_NAMES).toHaveLength(45)
    expect(new Set(ICON_NAMES).size).toBe(ICON_NAMES.length)
    expect(ICON_NAMES).toHaveLength(104)
    const basic = new Set<string>(BASIC_ICON_NAMES)
    expect(EXTENSION_ICON_NAMES.filter((n) => basic.has(n))).toEqual([])
  })

  it("emits a string enum", () => {
    const json = plain(IconName({ description: "i" }))
    expect(json).toEqual({ type: "string", enum: [...ICON_NAMES], description: "i" })
  })
})

describe("Tone and Options", () => {
  it("Tone emits a string enum of 5 values", () => {
    expect(plain(Tone())).toEqual({
      type: "string",
      enum: ["neutral", "info", "success", "warning", "danger"],
    })
  })

  it("Options accepts Option[], string[] and a binding", () => {
    const validate = compileComponentSchema(Options())
    for (const ok of [
      ["a", "b"],
      [{ label: "A", value: 1 }],
      [{ label: { "@path": "/x" }, value: true, disabled: true, description: "d" }],
      { "@path": "/opts" },
    ]) {
      expect(validate(ok), JSON.stringify(validate.errors)).toBe(true)
    }
    expect(validate([{ label: "A" }])).toBe(false)
    expect(validate([{ label: "A", value: "a", extra: 1 }])).toBe(false)
  })
})

describe("fieldBaseProps", () => {
  it("contains the FB props", () => {
    expect(Object.keys(fieldBaseProps)).toEqual([
      "required",
      "disabled",
      "readOnly",
      "placeholder",
      "hint",
      "error",
      "hideLabel",
      "autofocus",
      "changeAction",
      "enterBehavior",
      "enterAction",
      "escapeAction",
      "excludeFromSubmit",
    ])
  })

  it("validates enterBehavior", () => {
    const schema = componentSchema(
      Type.Object({ component: Type.Literal("_Field"), ...fieldBaseProps })
    )
    const validate = compileComponentSchema(schema)
    const def = { id: "f", component: "_Field" }
    expect(validate({ ...def, enterBehavior: "next", disabled: { "@path": "/d" } })).toBe(true)
    expect(validate({ ...def, enterBehavior: "tab" })).toBe(false)
    expect(validate({ ...def, changeAction: { event: { name: "changed" } } })).toBe(true)
    expect(validate({ ...def, changeAction: { name: "changed" } })).toBe(false)
  })
})

describe("CatalogComponentCommon", () => {
  it("keeps the basic weight verbatim and adds visible", () => {
    expect(CatalogComponentCommon.properties.weight).toEqual({
      type: "number",
      description: basicCatalog.$defs.Weight.description,
    })
    expect(plain(CatalogComponentCommon.properties.visible)).toMatchObject({
      $ref: `${COMMON_TYPES_ID}#/$defs/DynamicBoolean`,
      default: true,
    })
  })
})
