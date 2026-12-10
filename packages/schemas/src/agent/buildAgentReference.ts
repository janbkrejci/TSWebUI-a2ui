/**
 * Agent reference of the TSWebUI catalog: `llms.txt` (a short index following the
 * llms.txt convention) and `components.md` (one section per component with its props table, C1
 * outputs, actions with their context (X5), the C2 item scope and the minimal example).
 *
 * Pure and deterministic: built from `buildCatalog()`, `buildBindingMap()` and the component
 * examples, sorted by code unit, without dates. `build-catalog.ts` writes both files into the
 * catalog snapshot and copies `components.md` into `skills/tswebui-a2ui/references/`.
 */
import { ARRAY_WILDCARD, bindingsFor } from "@tswebui/protocol/bindingMap"
import { PROTOCOL_VERSION, TSWEBUI_CATALOG_ID } from "@tswebui/protocol/constants"
import type { JsonObject, JsonValue } from "@tswebui/protocol/types"
import { buildBindingMap } from "../build/bindingMap"
import { buildCatalog } from "../build/catalog"
import type { ComponentExample } from "../build/exampleSet"
import { compareCodeUnits, isJsonObject, placementOf, propsMember } from "../build/json"
import type { DiscoveredSchema } from "../schema/discovery"

/** Base URL of the published snapshot (the directory of the D22 catalogId). */
export const SNAPSHOT_BASE_URL = TSWEBUI_CATALOG_ID.slice(
  0,
  TSWEBUI_CATALOG_ID.lastIndexOf("/") + 1
)

export const AGENT_GUIDE_URL =
  "https://github.com/janbkrejci/TSWebUI-a2ui/blob/main/tswebui-docs/guide/agent-guide.md"

/**
 * C1 two-way outputs (catalog.md "2W"): a literal value is never written anywhere. Mirrors the
 * `OUTPUT_PROP_LITERAL` lint of `validateMessages.ts`; a test keeps both in sync.
 */
export const C1_OUTPUT_PROPS: Readonly<Record<string, readonly string[]>> = {
  Accordion: ["value"],
  AddressAutocomplete: ["value"],
  AppShell: ["sidePanelOpen", "sidePanelWidth", "sidebarCollapsed", "sidebarOpen"],
  ButtonGroup: ["value"],
  Calendar: ["date", "month", "view"],
  CheckBox: ["value"],
  ChoicePicker: ["value"],
  Combobox: ["value"],
  DateTimeInput: ["value"],
  FileUpload: ["value"],
  Form: ["activeTab", "dirty", "touched"],
  ImageUpload: ["value"],
  Modal: ["open"],
  MoneyField: ["value"],
  LineItems: ["value"],
  MultiSelect: ["value"],
  NumberField: ["value"],
  RadioGroup: ["value"],
  RelationshipPicker: ["value"],
  Select: ["value"],
  Sidebar: ["activeItem"],
  Slider: ["value"],
  Switch: ["value"],
  Table: ["columnLayout", "query", "selection"],
  Tabs: ["value"],
  TextField: ["value"],
  Toaster: ["items"],
  Window: ["open", "state"],
}

/**
 * C2 item actions and the collection prop they resolve against (R13). Mirrors the
 * `COLLECTION_ACTION_LITERAL` lint of `validateMessages.ts`; a test keeps both in sync.
 */
export const C2_ITEM_ACTIONS: Readonly<
  Record<string, { readonly collection: string; readonly actions: readonly string[] }>
> = {
  Calendar: { collection: "events", actions: ["openAction"] },
  Kanban: { collection: "cards", actions: ["moveAction", "openAction"] },
  Sidebar: { collection: "items", actions: ["navigateAction"] },
  Table: { collection: "rows", actions: ["rowAction", "rowActions.*.action", "rowMenuAction"] },
}

/** Enums longer than this are summarised instead of listed in the props table. */
const MAX_LISTED_ENUM = 12

/** A component as the reference describes it. */
export type ReferenceComponent = {
  readonly name: string
  readonly schema: JsonObject
  readonly props: JsonObject
}

/** The catalog components with their props schemas, alphabetical. */
export function componentsOf(components: readonly DiscoveredSchema[]): ReferenceComponent[] {
  const catalog = buildCatalog(components)
  return Object.keys(catalog.components)
    .sort(compareCodeUnits)
    .map((name) => {
      const schema = catalog.components[name] as JsonObject
      return { name, schema, props: propsMember(schema, name) }
    })
}

export const descriptionOf = (component: ReferenceComponent): string => {
  const own = component.props.description
  if (typeof own === "string" && own !== "") return own
  const top = component.schema.description
  return typeof top === "string" ? top : ""
}

/** The first sentence of a description (up to the first ". " or the end). */
export function firstSentence(text: string): string {
  const flat = oneLine(text)
  const index = flat.indexOf(". ")
  return index === -1 ? flat : flat.slice(0, index + 1)
}

const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim()

/** Text safe inside a Markdown table cell. */
const cell = (text: string): string => oneLine(text).replaceAll("|", "\\|")

const code = (text: string): string => `\`${text}\``

const defName = (ref: string): string => {
  const index = ref.lastIndexOf("/")
  return index === -1 ? ref : ref.slice(index + 1)
}

/** A short type expression of a JSON Schema. */
export function typeLabel(schema: JsonValue | undefined): string {
  if (!isJsonObject(schema)) return "any"
  if (typeof schema.$ref === "string") return defName(schema.$ref)
  if ("const" in schema) return JSON.stringify(schema.const)
  if (Array.isArray(schema.enum)) {
    if (schema.enum.length > MAX_LISTED_ENUM) {
      return `${String(schema.type ?? "enum")} (one of ${schema.enum.length} values, see catalog.json)`
    }
    return schema.enum.map((value) => JSON.stringify(value)).join(" | ")
  }
  const union = Array.isArray(schema.anyOf) ? schema.anyOf : schema.oneOf
  if (Array.isArray(union)) return [...new Set(union.map(typeLabel))].join(" | ")
  if (schema.type === "array") {
    const item = typeLabel(schema.items)
    return item.includes(" ") ? `(${item})[]` : `${item}[]`
  }
  if (Array.isArray(schema.type)) return schema.type.map(String).join(" | ")
  if (typeof schema.type === "string") return schema.type
  if (isJsonObject(schema.properties)) return "object"
  return "any"
}

/** The sub-schema at a binding-map path (`a.*.b`), following unions, items and properties. */
function schemaAt(root: JsonObject, path: string): JsonObject | undefined {
  let current: JsonValue | undefined = root
  for (const segment of path.split(".")) {
    current = step(current, segment)
    if (current === undefined) return undefined
  }
  return isJsonObject(current) ? current : undefined
}

function step(schema: JsonValue | undefined, segment: string): JsonValue | undefined {
  if (!isJsonObject(schema)) return undefined
  const union = Array.isArray(schema.anyOf) ? schema.anyOf : schema.oneOf
  if (Array.isArray(union)) {
    for (const branch of union) {
      const found = step(branch, segment)
      if (found !== undefined) return found
    }
    return undefined
  }
  if (segment === ARRAY_WILDCARD) return schema.type === "array" ? schema.items : undefined
  return isJsonObject(schema.properties) ? schema.properties[segment] : undefined
}

const requiredOf = (props: JsonObject): readonly string[] =>
  Array.isArray(props.required)
    ? props.required.filter((key): key is string => typeof key === "string" && key !== "component")
    : []

/** The fixed texts of a props table. */
export type PropsTableLabels = {
  readonly prop: string
  readonly type: string
  readonly required: string
  readonly default: string
  readonly description: string
  readonly yes: string
  readonly no: string
  /** Stands instead of the table when a component has no own props. */
  readonly none: string
}

const ENGLISH_LABELS: PropsTableLabels = {
  prop: "Prop",
  type: "Type",
  required: "Required",
  default: "Default",
  description: "Description",
  yes: "yes",
  no: "no",
  none: "No own props besides the common ones.",
}

/** The lines of a component's props table in Markdown. */
export function propsTable(
  component: ReferenceComponent,
  labels: PropsTableLabels = ENGLISH_LABELS
): string[] {
  const properties = isJsonObject(component.props.properties) ? component.props.properties : {}
  const required = requiredOf(component.props)
  const names = Object.keys(properties)
    .filter((name) => name !== "component")
    .sort(compareCodeUnits)
  if (names.length === 0) return [labels.none]
  const rows = names.map((name) => {
    const prop = properties[name]
    const schema = isJsonObject(prop) ? prop : {}
    const fallback = "default" in schema ? code(JSON.stringify(schema.default)) : ""
    const description = typeof schema.description === "string" ? schema.description : ""
    return `| ${code(name)} | ${cell(typeLabel(schema))} | ${required.includes(name) ? labels.yes : labels.no} | ${cell(fallback)} | ${cell(description)} |`
  })
  return [
    `| ${labels.prop} | ${labels.type} | ${labels.required} | ${labels.default} | ${labels.description} |`,
    "|---|---|---|---|---|",
    ...rows,
  ]
}

function componentSection(
  component: ReferenceComponent,
  bindings: ReturnType<typeof bindingsFor>,
  minimal: ComponentExample | undefined
): string[] {
  const { name } = component
  const lines = [`## ${name}`, "", oneLine(descriptionOf(component)), "", ...propsTable(component)]
  const kindOf = new Map(bindings.map((binding) => [binding.path, binding.kind]))

  const outputs = (C1_OUTPUT_PROPS[name] ?? []).filter((prop) => kindOf.get(prop) === "dynamic")
  if (outputs.length > 0) {
    lines.push(
      "",
      `**Outputs to bind to a path (C1):** ${outputs.map(code).join(", ")}. A literal value is never written back; bind it, for example ${code(`{"@path": "/ui/<id>/${outputs[0]}"}`)}, and set the initial value with updateDataModel.`
    )
  }

  const actions = bindings
    .filter((binding) => binding.kind === "action")
    .map((binding) => binding.path)
  if (actions.length > 0) {
    lines.push("", "**Actions and their context (X5):**", "")
    for (const action of actions) {
      const description = schemaAt(component.props, action)?.description
      const text = typeof description === "string" ? ` ${oneLine(description)}` : ""
      lines.push(`- ${code(action)}:${text}`)
    }
  }

  const item = C2_ITEM_ACTIONS[name]
  if (item !== undefined) {
    lines.push(
      "",
      `**Item scope (C2):** ${item.actions.map(code).join(", ")} resolve relative paths in their context against the clicked item of ${code(item.collection)}, so ${code(item.collection)} must be bound to a path (for example ${code(`{"@path": "/${item.collection}"}`)}), never a literal list (R13). ${code(`{"@path": "id"}`)} then reads the item's id.`
    )
  }

  const children = bindings
    .filter((binding) => binding.kind === "childId" || binding.kind === "childList")
    .map((binding) => binding.path)
  if (children.length > 0) {
    lines.push("", `**Children:** ${children.map(code).join(", ")} (component ids).`)
  }
  for (const { label, names } of placementOf(component.schema)) {
    lines.push("", `**${label}:** ${names.map(code).join(", ")}.`)
  }

  if (minimal !== undefined) {
    lines.push(
      "",
      "**Minimal example:**",
      "",
      "```json a-2-ui",
      JSON.stringify(minimal.messages, null, 2),
      "```"
    )
  }
  return lines
}

/** `components.md`: one section per component, alphabetical, ending with a newline. */
export function buildComponentsReference(
  components: readonly DiscoveredSchema[],
  examples: readonly ComponentExample[]
): string {
  const list = componentsOf(components)
  const map = buildBindingMap(components)
  const header = [
    "# TSWebUI A2UI components",
    "",
    "Generated by `pnpm catalog:build` from the component schemas; do not edit by hand.",
    "",
    `Catalog id: ${code(TSWEBUI_CATALOG_ID)}. Every message carries ${code(`"version": "${PROTOCOL_VERSION}"`)}.`,
    "",
    `Common props of every component: ${code("id")} (required, a Unicode identifier such as ${code("orderTable")} or ${code("field_name")} with no ${code("-")}, unique per surface, one component has id ${code("root")}), ${code("@accessibility")} (${code("label")}, ${code("description")}), ${code("visible")} (dynamic boolean, default true) and ${code("weight")} (only inside Row or Column). Unknown props are invalid.`,
    "",
    `Dynamic props (types starting with ${code("Dynamic")}) take a literal, ${code(`{"@path": "/absolute/path"}`)} or a function call ${code(`{"@call": "<name>", "args": {…}}`)}. Nested shapes are in ${code("catalog.json")} and in the ${code("full")} examples. Rules: ${code("rules.txt")}.`,
    "",
    `A component with allowed parents may stand only directly under those types; ${code("Surface")} means the component with id ${code("root")}.`,
    "",
    `${list.length} components: ${list.map((component) => component.name).join(", ")}.`,
  ]
  const sections = list.map((component) =>
    componentSection(
      component,
      bindingsFor(map, component.name),
      examples.find((example) => example.component === component.name && example.name === "minimal")
    ).join("\n")
  )
  return `${[header.join("\n"), ...sections].join("\n\n")}\n`
}

/** `llms.txt`: a short index in the llms.txt format, ending with a newline. */
export function buildLlmsTxt(components: readonly DiscoveredSchema[]): string {
  const list = componentsOf(components)
  const lines = [
    "# TSWebUI A2UI catalog",
    "",
    `> A component catalog for the official A2UI ${PROTOCOL_VERSION} protocol: a superset of the basic catalog with forms, tables, an app shell and extras, rendered by a React client.`,
    "",
    `Catalog id (createSurface.catalogId): ${TSWEBUI_CATALOG_ID}`,
    "",
    "## Docs",
    "",
    `- [catalog.json](${SNAPSHOT_BASE_URL}catalog.json): JSON Schema of all components and functions`,
    `- [rules.txt](${SNAPSHOT_BASE_URL}rules.txt): binding rules C1–C3, functions and per-component requirements`,
    `- [components.md](${SNAPSHOT_BASE_URL}components.md): props, outputs, actions and a minimal example per component`,
    `- [Agent guide](${AGENT_GUIDE_URL}): how an agent drives the client, with validated examples`,
    "",
    "## Components",
    "",
    ...list.map((component) => `- ${component.name}: ${firstSentence(descriptionOf(component))}`),
  ]
  return `${lines.join("\n")}\n`
}
