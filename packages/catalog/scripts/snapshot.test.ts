import { TSWEBUI_CATALOG_ID } from "@tswebui/protocol/constants"
import type { ComponentExample } from "@tswebui/schemas/build/exampleSet"
import { loadExamplesNode } from "@tswebui/schemas/build/examples.node"
import { compareCodeUnits, isJsonObject, propsMember } from "@tswebui/schemas/build/json"
import { discoverNode } from "@tswebui/schemas/discover.node"
import type { DiscoveredSchema } from "@tswebui/schemas/schema/discovery"
import { beforeAll, describe, expect, it } from "vitest"
import { readSnapshotDir } from "./fsSnapshot"
import { diffSnapshot, isCleanDiff, type SnapshotFiles, snapshotFiles } from "./snapshot"

const D22_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"

let components: DiscoveredSchema[]
let examples: ComponentExample[]
let onDisk: SnapshotFiles

beforeAll(async () => {
  components = await discoverNode()
  examples = await loadExamplesNode(components)
  onDisk = await readSnapshotDir()
})

describe("committed catalog snapshot", () => {
  it("is up to date with the catalog sources", () => {
    expect(diffSnapshot(snapshotFiles(components, examples), onDisk)).toEqual({
      missing: [],
      extra: [],
      changed: [],
    })
  })

  it("has 54 components and $id = catalogId = the D22 URL", () => {
    const catalog = JSON.parse(onDisk["catalog.json"] ?? "{}") as {
      $id?: unknown
      catalogId?: unknown
      components?: Record<string, unknown>
    }
    expect(Object.keys(catalog.components ?? {})).toHaveLength(54)
    expect(TSWEBUI_CATALOG_ID).toBe(D22_ID)
    expect(catalog.$id).toBe(D22_ID)
    expect(catalog.catalogId).toBe(D22_ID)
  })

  it("is an A2UI 1.0 catalog", () => {
    const catalog = JSON.parse(onDisk["catalog.json"] ?? "{}") as { protocolVersion?: unknown }
    expect(catalog.protocolVersion).toBe("1.0")
  })

  it("does not contain internal (_) components", () => {
    expect(Object.keys(onDisk).some((path) => path.includes("/_"))).toBe(false)
  })

  it("detects a changed description in a component schema", () => {
    const [first, ...rest] = components
    if (first === undefined) throw new Error("no components discovered")
    const schema = structuredClone(first.schema)
    const member = propsMember(schema, first.name)
    const properties = member.properties
    const prop = isJsonObject(properties)
      ? Object.values(properties).find(
          (value) => isJsonObject(value) && typeof value.description === "string"
        )
      : undefined
    if (isJsonObject(prop)) prop.description = "changed"
    else member.description = "changed"

    const regenerated = snapshotFiles([{ name: first.name, schema }, ...rest], examples)
    const diff = diffSnapshot(regenerated, onDisk)
    expect(regenerated["catalog.json"]).not.toBe(onDisk["catalog.json"])
    expect(diff.changed).toContain("catalog.json")
    expect(diff.changed).toContain("components.md")
    expect(isCleanDiff(diff)).toBe(false)
  })

  it("is deterministic, sorted and has one file per example", () => {
    const a = snapshotFiles(components, examples)
    const b = snapshotFiles(components, examples)
    expect(a).toEqual(b)
    const keys = Object.keys(a)
    expect(keys).toEqual([...keys].sort(compareCodeUnits))
    for (const key of keys) {
      expect(key).toMatch(
        /^(catalog\.json|rules\.txt|binding-map\.json|llms\.txt|components\.md|examples\/.+\.json)$/
      )
    }
    expect(examples).toHaveLength(110)
    const exampleFiles = keys.filter(
      (key) => key.startsWith("examples/") && key !== "examples/index.json"
    )
    expect(exampleFiles).toHaveLength(examples.length)
    for (const example of examples) {
      expect(a).toHaveProperty([`examples/${example.component}/${example.name}.json`])
    }
    expect(a).toHaveProperty(["examples/index.json"])
  })

  it("rejects unsafe example names", () => {
    const [example] = examples
    if (example === undefined) throw new Error("no examples")
    expect(() => snapshotFiles(components, [{ ...example, name: "../x" }])).toThrow(/Unsafe/)
    expect(() => snapshotFiles(components, [{ ...example, component: "" }])).toThrow(/Unsafe/)
  })
})

describe("diffSnapshot", () => {
  it("reports missing, extra and changed paths, sorted", () => {
    const expected = { b: "1", a: "1", c: "1", d: "1" }
    const actual = { c: "2", a: "2", d: "1", z: "1", y: "1" }
    const diff = diffSnapshot(expected, actual)
    expect(diff).toEqual({ missing: ["b"], extra: ["y", "z"], changed: ["a", "c"] })
    expect(isCleanDiff(diff)).toBe(false)
  })

  it("is clean for identical input", () => {
    const files = { "catalog.json": "{}\n", "rules.txt": "x\n" }
    expect(isCleanDiff(diffSnapshot(files, { ...files }))).toBe(true)
  })
})
