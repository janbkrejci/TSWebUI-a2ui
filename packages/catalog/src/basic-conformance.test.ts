/// <reference types="vite/client" />
/// <reference types="node" />
/**
 * Basic parity of the TSWebUI catalog with the official basic catalog.
 *
 * 1. Drift: each of the 18 basic components in our catalog is an additive superset of the
 *    basic schema (props, required, types, defaults, refs, the Checkable member).
 * 2. Payloads: every official basic example (catalogId swapped to the TSWebUI id) validates
 *    against our catalog and renders without errors.
 * 3. The official component cases of `v1_0/test/cases/` give their expected verdict on our catalog.
 */
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { BASIC_CATALOG_ID, TSWEBUI_CATALOG_ID } from "@tswebui/protocol/constants"
import { a2uiSchemas } from "@tswebui/protocol/schemas"
import type { JsonObject, JsonValue } from "@tswebui/protocol/types"
import { expectNoRenderErrors } from "@tswebui/renderer/react/testing"
import { buildCatalog } from "@tswebui/schemas/build/catalog"
import { discoverSchemas } from "@tswebui/schemas/discover"
import { describe, expect, it } from "vitest"
import { type DriftAllowlists, driftIssues, isJsonObject } from "./testing/basicDrift"
import { componentHarness, renderComponent } from "./testing/renderComponent"

const h = componentHarness()

const BASIC_COMPONENT_COUNT = 18
const OFFICIAL_EXAMPLE_COUNT = 43

const basicCatalog = a2uiSchemas.basicCatalog as unknown as {
  readonly components: Record<string, JsonObject>
  readonly $defs: Record<string, JsonObject>
}
const BASIC_NAMES = Object.keys(basicCatalog.components)

const ours = buildCatalog(discoverSchemas())

// ---------------------------------------------------------------------------------------------
// Part 1: schema drift
// ---------------------------------------------------------------------------------------------

/**
 * Basic literal string enums ours widens to a DynamicString keeping the enum (G3):
 * - Text variant: bindable for Omnibus; its literal form is exactly caption, body.
 */
const ALLOW: DriftAllowlists = {
  dynamicEnums: new Set(["Text/properties/variant"]),
}

const CHECKABLE = "checkable"

/**
 * One component in a canonical flat form, so the basic shape (a flat object, or
 * `allOf [Checkable, props]`) and ours (`allOf [CatalogComponentCommon, Checkable?, props]`)
 * compare: the members' `properties` and `required` merged, `#/$defs/CatalogComponentCommon`
 * and `#/$defs/Weight` replaced by their definitions from `defs`, and the Checkable member kept
 * as a `checkable: true` marker.
 */
function flatten(schema: JsonObject, defs: Readonly<Record<string, JsonValue>>): JsonObject {
  const properties: JsonObject = {}
  const required: string[] = []
  let checkable = false
  const visit = (node: JsonValue | undefined): void => {
    if (!isJsonObject(node)) return
    const ref = node.$ref
    if (typeof ref === "string") {
      if (ref.endsWith("#/$defs/Checkable")) checkable = true
      else if (ref === "#/$defs/CatalogComponentCommon") visit(defs.CatalogComponentCommon)
      else throw new Error(`unexpected member $ref ${ref}`)
      return
    }
    if (isJsonObject(node.properties)) Object.assign(properties, node.properties)
    if (Array.isArray(node.required)) required.push(...node.required.map(String))
    if (Array.isArray(node.allOf)) for (const member of node.allOf) visit(member)
  }
  visit(schema)
  for (const [name, prop] of Object.entries(properties)) {
    if (isJsonObject(prop) && prop.$ref === "#/$defs/Weight") properties[name] = defs.Weight ?? null
  }
  return {
    type: "object",
    properties,
    required: [...new Set(required)],
    ...(checkable ? { [CHECKABLE]: true } : {}),
  }
}

const basicFlat = (name: string): JsonObject => {
  const schema = basicCatalog.components[name]
  if (schema === undefined) throw new Error(`no basic component ${name}`)
  return flatten(schema, basicCatalog.$defs)
}

const oursFlat = (name: string): JsonObject => {
  const schema = ours.components[name]
  if (schema === undefined) throw new Error(`no component ${name} in our catalog`)
  return flatten(schema, ours.$defs as Readonly<Record<string, JsonValue>>)
}

const propOf = (flat: JsonObject, name: string): JsonObject => {
  const props = flat.properties as JsonObject
  const prop = props[name]
  if (!isJsonObject(prop)) throw new Error(`no prop ${name}`)
  return prop
}

describe("basic schema drift (VD6)", () => {
  it(`covers all ${BASIC_COMPONENT_COUNT} basic components`, () => {
    expect(BASIC_NAMES).toHaveLength(BASIC_COMPONENT_COUNT)
    for (const name of BASIC_NAMES) expect(Object.keys(ours.components)).toContain(name)
  })

  it.each(BASIC_NAMES)("%s matches the basic schema", (name) => {
    expect(driftIssues(basicFlat(name), oursFlat(name), name, ALLOW)).toEqual([])
  })

  it("Text variant is exactly caption and body (headings are Markdown in text)", () => {
    const variant = propOf(oursFlat("Text"), "variant")
    expect((variant.then as JsonObject).enum).toEqual(["caption", "body"])
    expect(variant.default).toBe("body")
  })

  it("TextField has no validationRegexp and requires value", () => {
    const flat = oursFlat("TextField")
    expect(Object.keys(flat.properties as JsonObject)).not.toContain("validationRegexp")
    expect(flat.required).toEqual(expect.arrayContaining(["component", "label", "value"]))
    expect(Object.keys(flat.properties as JsonObject)).toContain("placeholder")
  })

  it("Video has posterUrl and no poster; Slider has steps", () => {
    const video = Object.keys(oursFlat("Video").properties as JsonObject)
    expect(video).toContain("posterUrl")
    expect(video).not.toContain("poster")
    expect(propOf(oursFlat("Slider"), "steps")).toMatchObject({ type: "integer", minimum: 1 })
  })

  describe("negative controls", () => {
    const withProp = (name: string, prop: string, value: JsonValue): JsonObject => {
      const flat = structuredClone(oursFlat(name))
      ;(flat.properties as JsonObject)[prop] = value
      return flat
    }

    it("lets an extended Text enum through drift, so the exact-enum check guards it", () => {
      const variant = structuredClone(propOf(oursFlat("Text"), "variant"))
      ;(variant.then as JsonObject).enum = ["h1", "caption", "body"]
      const flat = withProp("Text", "variant", variant)
      // An extended enum is a superset, so drift alone accepts it; the exact-enum check above
      // is what refuses it.
      expect(driftIssues(basicFlat("Text"), flat, "Text", ALLOW)).toEqual([])
      expect((propOf(flat, "variant").then as JsonObject).enum).not.toEqual(["caption", "body"])
    })

    it("reports a missing Checkable member", () => {
      const { [CHECKABLE]: _checkable, ...flat } = oursFlat("TextField")
      expect(driftIssues(basicFlat("TextField"), flat, "TextField", ALLOW)).not.toEqual([])
    })

    it("reports a dropped required value", () => {
      const flat = { ...oursFlat("TextField"), required: ["component", "label"] }
      expect(driftIssues(basicFlat("TextField"), flat, "TextField", ALLOW)).not.toEqual([])
    })

    it("reports a ComponentId where basic has Child", () => {
      const flat = withProp("Card", "child", { $ref: "common_types.json#/$defs/ComponentId" })
      expect(driftIssues(basicFlat("Card"), flat, "Card", ALLOW)).not.toEqual([])
    })

    it("reports a missing posterUrl", () => {
      const flat = structuredClone(oursFlat("Video"))
      delete (flat.properties as JsonObject).posterUrl
      expect(driftIssues(basicFlat("Video"), flat, "Video", ALLOW)).not.toEqual([])
    })
  })
})

// ---------------------------------------------------------------------------------------------
// Part 2: official basic examples
// ---------------------------------------------------------------------------------------------

const modules = import.meta.glob<{ name: string; messages: readonly unknown[] }>(
  "../../protocol/schemas/a2ui/v1_0/catalogs/basic/examples/*.json",
  { eager: true, import: "default" }
)

const EXAMPLES = Object.entries(modules)
  .map(([path, mod]) => ({ file: path.slice(path.lastIndexOf("/") + 1), messages: mod.messages }))
  .sort((a, b) => a.file.localeCompare(b.file))

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/** A copy of `messages` with every `createSurface.catalogId` replaced by the TSWebUI id. */
function onTswebui(messages: readonly unknown[]): unknown[] {
  return messages.map((message) => {
    const copy: unknown = structuredClone(message)
    if (!isRecord(copy) || !isRecord(copy.createSurface)) return copy
    expect(copy.createSurface.catalogId).toBe(BASIC_CATALOG_ID)
    return { ...copy, createSurface: { ...copy.createSurface, catalogId: TSWEBUI_CATALOG_ID } }
  })
}

/** Official examples that cannot pass yet, with the reason (out of this task's scope). */
const SKIPPED_EXAMPLES: Readonly<Record<string, string>> = {}

describe("official basic examples on the TSWebUI catalog", () => {
  it(`loads all ${OFFICIAL_EXAMPLE_COUNT} examples`, () => {
    expect(EXAMPLES).toHaveLength(OFFICIAL_EXAMPLE_COUNT)
  })

  describe.each(EXAMPLES.map((e) => [e.file, e] as const))("%s", (file, example) => {
    const skip = SKIPPED_EXAMPLES[file] !== undefined

    it.skipIf(skip)("validates", () => {
      const result = h.validator.validateServerBatch(
        onTswebui(example.messages),
        TSWEBUI_CATALOG_ID
      )
      const detail = result.valid
        ? ""
        : `${result.code}${"path" in result ? ` at ${result.path}` : ""}: ${result.message}`
      expect(result.valid, detail).toBe(true)
    })

    it.skipIf(skip)("renders", async () => {
      const view = await renderComponent(onTswebui(example.messages))
      expectNoRenderErrors(view)
      const surfaces = view.container.querySelectorAll("[data-a2ui-surface]")
      expect(surfaces.length).toBeGreaterThan(0)
      expect(surfaces[0]?.childElementCount ?? 0).toBeGreaterThan(0)
    })
  })
})

// ---------------------------------------------------------------------------------------------
// Part 3: official component cases
// ---------------------------------------------------------------------------------------------

const CASES_DIR = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../protocol/schemas/a2ui/v1_0/test/cases"
)

type SchemaCase = { description: string; valid: boolean; data: unknown }
const readCases = (name: string): SchemaCase[] =>
  (JSON.parse(readFileSync(join(CASES_DIR, name), "utf8")) as { tests: SchemaCase[] }).tests

const CASE_FILES = [
  "text_variants.json",
  "checkable_components.json",
  "button_checks.json",
  "icon_checks.json",
  "tabs_checks.json",
] as const

/** Cases that cannot pass yet, with the reason; the goal is none. */
const SKIPPED_CASES: Readonly<Record<string, string>> = {}

describe("official component cases on the TSWebUI catalog", () => {
  it("skips none", () => {
    expect(SKIPPED_CASES).toEqual({})
    expect(SKIPPED_EXAMPLES).toEqual({})
  })

  for (const file of CASE_FILES) {
    const cases = readCases(file)
    it(`${file} has cases`, () => {
      expect(cases.length).toBeGreaterThan(0)
    })
    for (const test of cases) {
      const key = `${file}: ${test.description}`
      it.skipIf(SKIPPED_CASES[key] !== undefined)(key, () => {
        const result = h.validator.validateServerMessage(test.data, TSWEBUI_CATALOG_ID)
        expect(result.valid, JSON.stringify(result)).toBe(test.valid)
      })
    }
  }
})
