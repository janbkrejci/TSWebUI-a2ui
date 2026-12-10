/**
 * Rules text for LLMs (architecture.md §4.3): protocol header, binding rules C1–C3, functions and
 * per-component requirements. Pure and deterministic; never imports `discover.ts`.
 */
import { bindingsFor } from "@tswebui/protocol/bindingMap"
import { PROTOCOL_VERSION, TSWEBUI_CATALOG_ID } from "@tswebui/protocol/constants"
import type { JsonObject } from "@tswebui/protocol/types"
import type { DiscoveredSchema } from "../schema/discovery"
import { buildBindingMap } from "./bindingMap"
import {
  BASIC_FUNCTION_NAMES,
  CLIENT_FUNCTION_DEFINITIONS,
  CLIENT_FUNCTION_NAMES,
} from "./functions"
import { isJsonObject, normalizeComponents, placementOf, propsMember, toPlainObject } from "./json"

/** Common props every component accepts; listed once instead of per component. */
const COMMON_PATHS: readonly string[] = [
  "accessibility.description",
  "accessibility.label",
  "visible",
  "weight",
]

const header = (): string[] => [
  "# TSWebUI A2UI catalog rules",
  "",
  `Catalog id: ${TSWEBUI_CATALOG_ID}`,
  `Every message carries "version": "${PROTOCOL_VERSION}".`,
  `createSurface.catalogId is ${TSWEBUI_CATALOG_ID}.`,
  'A component of another supported catalog names it in "@catalogId", a function call in "catalogId".',
  "The catalog is a superset of the basic catalog: every basic component and function is available.",
]

const bindingRules = (): string[] => [
  "# Binding and outputs",
  "",
  'Dynamic props take a literal, {"@path": "/absolute/path"} (or a relative path inside templates) or a function call {"@call": name, "args": {...}}.',
  "Common props of every component: @accessibility.label and @accessibility.description (dynamic), visible (dynamic, default true) and weight (literal number, only inside Row or Column). Checks go under @checks as {condition, message}.",
  'C1: anything a component produces that must outlive one event is written through a two-way bound prop (bind it to a path). Actions read it with {"@path": ...} in their context. Per-event facts are added to the action context by the component.',
  "C2: item actions (Table row actions, Kanban, Calendar, Sidebar navigation) resolve relative paths against the item, which requires the collection prop to be bound to a path.",
  'C3: values are plain JSON; dates are ISO 8601 (YYYY-MM-DD, HH:mm, YYYY-MM-DDTHH:mm:ss±hh:mm); empty is "".',
  'Placement: a component with "Allowed parents" may stand only directly under those types, one with "Allowed children" may contain only those; "Surface" as a parent means the component with id "root".',
]

function describeArgs(schema: JsonObject): string {
  const properties = isJsonObject(schema.properties) ? schema.properties : {}
  const args = isJsonObject(properties.args) ? properties.args : {}
  const argProps = isJsonObject(args.properties) ? args.properties : {}
  const required = Array.isArray(args.required) ? args.required : []
  const parts = Object.entries(argProps).map(([name, arg]) => {
    const values = isJsonObject(arg) && Array.isArray(arg.enum) ? ` (${arg.enum.join(" | ")})` : ""
    return `${name}${required.includes(name) ? "" : "?"}${values}`
  })
  return `args: ${parts.length === 0 ? "none" : parts.join(", ")}; returns ${String(schema.returnType)}`
}

const functionRules = (): string[] => [
  "# Functions",
  "",
  `The ${BASIC_FUNCTION_NAMES.length} basic functions are available: ${BASIC_FUNCTION_NAMES.join(", ")}.`,
  "Client functions:",
  ...CLIENT_FUNCTION_NAMES.map((name) => {
    const schema = CLIENT_FUNCTION_DEFINITIONS[name]
    return `- ${name}: ${String(schema.description)} (${describeArgs(schema)})`
  }),
]

function componentRules(
  name: string,
  schema: object,
  bindings: ReturnType<typeof bindingsFor>
): string[] {
  const props = toPlainObject(propsMember(schema, name))
  const lines = [`## ${name}`]
  const description = (schema as { readonly description?: unknown }).description
  if (typeof description === "string" && description !== "") {
    lines.push(description)
  }
  const required = Array.isArray(props.required)
    ? props.required.filter((key): key is string => typeof key === "string" && key !== "component")
    : []
  lines.push(`Required: ${["id", ...required].join(", ")}`)
  const own = bindings.filter((binding) => !COMMON_PATHS.includes(binding.path))
  const of = (...kinds: string[]) =>
    own.filter((binding) => kinds.includes(binding.kind)).map((binding) => binding.path)
  const dynamic = of("dynamic")
  const actions = of("action")
  const children = of("childId", "childList")
  if (dynamic.length > 0) lines.push(`Bindable (dynamic): ${dynamic.join(", ")}`)
  if (actions.length > 0) lines.push(`Actions: ${actions.join(", ")}`)
  if (children.length > 0) lines.push(`Children: ${children.join(", ")}`)
  for (const { label, names } of placementOf(schema)) lines.push(`${label}: ${names.join(", ")}`)
  return lines
}

/** Builds the rules text for the given components, the catalog's `instructions`; ends with a newline. */
export function buildRules(components: readonly DiscoveredSchema[]): string {
  const list = normalizeComponents(components)
  const map = buildBindingMap(list)
  const sections: string[][] = [header(), bindingRules(), functionRules()]
  const componentSection = ["# Components", ""]
  if (list.length === 0) {
    componentSection.push("(no components)")
  } else {
    list.forEach(({ name, schema }, index) => {
      if (index > 0) componentSection.push("")
      componentSection.push(...componentRules(name, schema, bindingsFor(map, name)))
    })
  }
  sections.push(componentSection)
  return `${sections.map((lines) => lines.join("\n")).join("\n\n")}\n`
}
