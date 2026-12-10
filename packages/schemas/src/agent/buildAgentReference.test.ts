import { pathsOfKind } from "@tswebui/protocol/bindingMap"
import { TSWEBUI_CATALOG_ID } from "@tswebui/protocol/constants"
import { beforeAll, describe, expect, it } from "vitest"
import { buildBindingMap } from "../build/bindingMap"
import { buildCatalog } from "../build/catalog"
import type { ComponentExample } from "../build/exampleSet"
import { loadExamplesNode } from "../build/examples.node"
import { isJsonObject, propsMember } from "../build/json"
import { discoverNode } from "../discover.node"
import type { DiscoveredSchema } from "../schema/discovery"
import {
  buildComponentsReference,
  buildLlmsTxt,
  C1_OUTPUT_PROPS,
  C2_ITEM_ACTIONS,
  componentsOf,
  firstSentence,
  propsTable,
  SNAPSHOT_BASE_URL,
  typeLabel,
} from "./buildAgentReference"
import { AGENT_FINDING_CODES, validateAgentMessages } from "./validateMessages"

const D22_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json"

let components: DiscoveredSchema[]
let examples: ComponentExample[]
let reference: string
let names: string[]

beforeAll(async () => {
  components = await discoverNode()
  examples = await loadExamplesNode(components)
  reference = buildComponentsReference(components, examples)
  names = Object.keys(buildCatalog(components).components)
})

/** The `## <Name>` sections of components.md keyed by component name. */
function sections(markdown: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const part of markdown.split(/^## /m).slice(1)) {
    const name = part.slice(0, part.indexOf("\n"))
    out.set(name, part)
  }
  return out
}

describe("propsTable", () => {
  it("uses the given labels and the English ones by default", () => {
    const badge = componentsOf(components).find((component) => component.name === "Badge")
    if (badge === undefined) throw new Error("no Badge")
    const labels = {
      prop: "Vlastnost",
      type: "Typ",
      required: "Povinná",
      default: "Výchozí",
      description: "Popis",
      yes: "ano",
      no: "ne",
      none: "Nic",
    }
    const table = propsTable(badge, labels)
    expect(table[0]).toBe("| Vlastnost | Typ | Povinná | Výchozí | Popis |")
    expect(table.find((line) => line.startsWith("| `text`"))).toContain("| ano |")
    expect(table.find((line) => line.startsWith("| `tone`"))).toContain("| ne |")
    expect(propsTable(badge)[0]).toBe("| Prop | Type | Required | Default | Description |")
    expect(propsTable({ ...badge, props: {} }, labels)).toEqual(["Nic"])
  })
})

describe("buildComponentsReference", () => {
  it("has one section per catalog component, alphabetical", () => {
    const found = [...sections(reference).keys()]
    expect(found).toHaveLength(54)
    expect(found).toEqual([...names].sort())
  })

  it("marks every required prop of catalog.json as required and the others as not", () => {
    const catalog = buildCatalog(components)
    const bySection = sections(reference)
    let requiredCount = 0
    for (const name of names) {
      const props = propsMember(catalog.components[name] ?? {}, name)
      const required = Array.isArray(props.required) ? props.required : []
      const section = bySection.get(name) ?? ""
      const properties = isJsonObject(props.properties) ? props.properties : {}
      for (const prop of Object.keys(properties)) {
        if (prop === "component") continue
        const row = section.split("\n").find((line) => line.startsWith(`| \`${prop}\` |`))
        expect(row, `${name}.${prop}`).toBeDefined()
        const columns = (row ?? "").split(/(?<!\\)\|/).map((cell) => cell.trim())
        const isRequired = required.includes(prop)
        if (isRequired) requiredCount += 1
        expect(columns[3], `${name}.${prop}`).toBe(isRequired ? "yes" : "no")
      }
    }
    expect(requiredCount).toBeGreaterThan(20)
  })

  it("lists C1 outputs, actions with their context and the C2 item scope", () => {
    const table = sections(reference).get("Table") ?? ""
    expect(table).toContain(
      "**Outputs to bind to a path (C1):** `columnLayout`, `query`, `selection`."
    )
    expect(sections(reference).get("Form") ?? "").toContain(
      "**Outputs to bind to a path (C1):** `activeTab`, `dirty`, `touched`."
    )
    expect(sections(reference).get("Calendar") ?? "").toContain(
      "**Outputs to bind to a path (C1):** `date`, `month`, `view`."
    )
    expect(sections(reference).get("AppShell") ?? "").toContain(
      "**Outputs to bind to a path (C1):** `sidePanelOpen`, `sidePanelWidth`, `sidebarCollapsed`, `sidebarOpen`."
    )
    expect(table).toMatch(/- `rowAction`: .*The context gets `rowKey`, `row`/)
    expect(table).toContain(
      "**Item scope (C2):** `rowAction`, `rowActions.*.action`, `rowMenuAction`"
    )
    expect(table).toContain("```json a-2-ui\n")
    const text = sections(reference).get("Text") ?? ""
    expect(text).not.toContain("(C1)")
    expect(text).not.toContain("(C2)")
  })

  it("embeds the minimal example of every component", () => {
    for (const example of examples.filter((item) => item.name === "minimal")) {
      expect(sections(reference).get(example.component)).toContain(
        JSON.stringify(example.messages, null, 2)
      )
    }
  })

  it("changes when a prop description changes and is deterministic", () => {
    expect(buildComponentsReference(components, examples)).toBe(reference)
    const [first, ...rest] = components
    if (first === undefined) throw new Error("no components discovered")
    const schema = structuredClone(first.schema)
    const properties = propsMember(schema, first.name).properties
    const prop = isJsonObject(properties)
      ? Object.values(properties).find(
          (value) => isJsonObject(value) && typeof value.description === "string"
        )
      : undefined
    if (!isJsonObject(prop)) throw new Error("no prop with a description")
    prop.description = "A changed description."
    const changed = buildComponentsReference([{ name: first.name, schema }, ...rest], examples)
    expect(changed).not.toBe(reference)
    expect(changed).toContain("A changed description.")
  })
})

describe("buildLlmsTxt", () => {
  it("has the D22 catalogId, the links and one line per component", () => {
    const text = buildLlmsTxt(components)
    expect(TSWEBUI_CATALOG_ID).toBe(D22_ID)
    expect(text).toContain(D22_ID)
    expect(text.startsWith("# TSWebUI A2UI catalog\n\n> ")).toBe(true)
    for (const file of ["catalog.json", "rules.txt", "components.md"]) {
      expect(text).toContain(`(${SNAPSHOT_BASE_URL}${file})`)
    }
    expect(text).toContain("docs/guide/agent-guide.md")
    const lines = text.split("\n").filter((line) => /^- [A-Z][A-Za-z]+: /.test(line))
    expect(lines.map((line) => line.slice(2, line.indexOf(":")))).toEqual([...names].sort())
    expect(buildLlmsTxt(components)).toBe(text)
  })
})

describe("C1 and C2 tables match the validator lint", () => {
  const surface = { version: "1.0", createSurface: { surfaceId: "s", catalogId: D22_ID } }
  const lintOf = (component: Record<string, unknown>) =>
    validateAgentMessages(
      [surface, { version: "1.0", updateComponents: { surfaceId: "s", components: [component] } }],
      { components }
    )

  it("C1_OUTPUT_PROPS equals the props OUTPUT_PROP_LITERAL reports", () => {
    const map = buildBindingMap(components)
    const found: Record<string, string[]> = {}
    for (const name of names) {
      const dynamic = pathsOfKind(map, name, "dynamic").filter((path) => !path.includes("."))
      const def = Object.fromEntries(dynamic.map((prop) => [prop, "literal"]))
      const props = lintOf({ ...def, id: "root", component: name })
        .filter((item) => item.code === AGENT_FINDING_CODES.OUTPUT_PROP_LITERAL)
        .map((item) => item.path.slice(item.path.lastIndexOf("/") + 1))
        .sort()
      if (props.length > 0) found[name] = props
    }
    expect(found).toEqual(C1_OUTPUT_PROPS)
  })

  it("C2_ITEM_ACTIONS equals the actions COLLECTION_ACTION_LITERAL reports", () => {
    const map = buildBindingMap(components)
    const found: Record<string, { collection: string; actions: string[] }> = {}
    for (const name of names) {
      const actions = pathsOfKind(map, name, "action").filter(
        (path) => !path.includes(".") || /^[^.]+\.\*\.[^.]+$/.test(path)
      )
      if (actions.length === 0) continue
      const dynamic = pathsOfKind(map, name, "dynamic").filter((path) => !path.includes("."))
      const def: Record<string, unknown> = { id: "root", component: name }
      for (const prop of dynamic) def[prop] = []
      for (const action of actions) {
        const [prop = action, , member] = action.split(".")
        def[prop] =
          member === undefined ? { event: { name: "x" } } : [{ [member]: { event: { name: "x" } } }]
      }
      for (const item of lintOf(def)) {
        if (item.code !== AGENT_FINDING_CODES.COLLECTION_ACTION_LITERAL) continue
        const collection = /but "([^"]+)" is a literal list/.exec(item.message)?.[1] ?? ""
        const entry = found[name] ?? { collection, actions: [] }
        const segments = item.path.split("/updateComponents/components/0/")[1]?.split("/") ?? []
        entry.actions.push(segments.map((s) => (/^\d+$/.test(s) ? "*" : s)).join("."))
        found[name] = entry
      }
    }
    for (const entry of Object.values(found)) entry.actions.sort()
    expect(found).toEqual(C2_ITEM_ACTIONS)
  })
})

describe("helpers", () => {
  it("typeLabel renders refs, enums, unions, arrays and consts", () => {
    expect(typeLabel({ $ref: "common_types.json#/$defs/DynamicString" })).toBe("DynamicString")
    expect(typeLabel({ type: "string", enum: ["a", "b"] })).toBe('"a" | "b"')
    const many = Array.from({ length: 13 }, (_, index) => `v${index}`)
    expect(typeLabel({ type: "string", enum: many })).toBe(
      "string (one of 13 values, see catalog.json)"
    )
    expect(typeLabel({ anyOf: [{ type: "number" }, { type: "string" }] })).toBe("number | string")
    expect(typeLabel({ type: "array", items: { type: "integer" } })).toBe("integer[]")
    expect(typeLabel({ type: "array", items: { enum: ["x", "y"] } })).toBe('("x" | "y")[]')
    expect(typeLabel({ type: "array", items: { properties: {} } })).toBe("object[]")
    expect(typeLabel({ const: 1 })).toBe("1")
    expect(typeLabel({ type: ["string", "null"] })).toBe("string | null")
    expect(typeLabel(undefined)).toBe("any")
    expect(typeLabel({})).toBe("any")
  })

  it("firstSentence cuts at the first sentence end", () => {
    expect(firstSentence("One.  Two.")).toBe("One.")
    expect(firstSentence("No end")).toBe("No end")
  })
})
