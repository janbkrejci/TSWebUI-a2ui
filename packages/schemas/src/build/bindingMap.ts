/**
 * Generates the renderer binding map (architecture.md §3.4, §4.5) from the component schemas.
 * Pure: never imports `discover.ts`.
 *
 * Walk rules: `$ref`s onto common_types are classified by name (Dynamic*, DataBinding: dynamic;
 * Action: action; Child and ComponentId: childId; ChildList: childList); unions merge their branches at
 * the same path; objects recurse into `path.key`; arrays of structured items recurse into
 * `path.*`; everything else is literal. Unknown `$ref`s and conflicting kinds throw.
 */
import {
  ARRAY_WILDCARD,
  type BindingMap,
  defineBindingMap,
  type PropBinding,
  type PropKind,
} from "@tswebui/protocol/bindingMap"
import type { JsonObject, JsonValue } from "@tswebui/protocol/types"
import { CATALOG_COMPONENT_COMMON_REF } from "../schema/common"
import type { DiscoveredSchema } from "../schema/discovery"
import { CatalogBuildError } from "./errors"
import {
  compareCodeUnits,
  isJsonObject,
  normalizeComponents,
  propsMember,
  toPlainObject,
} from "./json"

const REF_KINDS: Readonly<Record<string, PropKind>> = {
  DynamicString: "dynamic",
  DynamicNumber: "dynamic",
  DynamicBoolean: "dynamic",
  DynamicStringList: "dynamic",
  DynamicValue: "dynamic",
  DataBinding: "dynamic",
  Action: "action",
  Child: "childId",
  ComponentId: "childId",
  ChildList: "childList",
}

type Bindings = Map<string, PropKind>

function add(target: Bindings, path: string, kind: PropKind, component: string): void {
  const existing = target.get(path)
  if (existing === undefined || existing === kind || existing === "literal") {
    target.set(path, kind)
    return
  }
  if (kind === "literal") return
  throw new CatalogBuildError(
    `Component "${component}": prop "${path}" is both ${existing} and ${kind}`
  )
}

const join = (path: string, key: string): string => (path === "" ? key : `${path}.${key}`)

function checkKey(key: string, component: string): void {
  if (key === "" || key === ARRAY_WILDCARD || key.includes(".")) {
    throw new CatalogBuildError(`Component "${component}": invalid prop name "${key}"`)
  }
}

const defName = (ref: string): string | undefined => {
  const index = ref.indexOf("#/$defs/")
  return index === -1 ? undefined : ref.slice(index + "#/$defs/".length)
}

const isStructured = (schema: JsonObject): boolean =>
  typeof schema.$ref === "string" ||
  isJsonObject(schema.properties) ||
  Array.isArray(schema.anyOf) ||
  Array.isArray(schema.oneOf)

function walk(schema: JsonValue | undefined, path: string, out: Bindings, component: string): void {
  if (!isJsonObject(schema)) {
    add(out, path, "literal", component)
    return
  }
  if (typeof schema.$ref === "string") {
    const name = defName(schema.$ref)
    const kind = name === undefined ? undefined : REF_KINDS[name]
    if (kind === undefined) {
      throw new CatalogBuildError(
        `Component "${component}": prop "${path}" has unclassified $ref "${schema.$ref}"`
      )
    }
    add(out, path, kind, component)
    return
  }
  const union = Array.isArray(schema.anyOf) ? schema.anyOf : schema.oneOf
  if (Array.isArray(union)) {
    for (const branch of union) walk(branch, path, out, component)
    return
  }
  if (isJsonObject(schema.properties)) {
    for (const [key, child] of Object.entries(schema.properties)) {
      checkKey(key, component)
      walk(child, join(path, key), out, component)
    }
    return
  }
  if (schema.type === "array" && isJsonObject(schema.items) && isStructured(schema.items)) {
    walk(schema.items, join(path, ARRAY_WILDCARD), out, component)
    return
  }
  add(out, path, "literal", component)
}

function componentBindings(name: string, schema: object): PropBinding[] {
  const props = toPlainObject(propsMember(schema, name))
  const out: Bindings = new Map()
  const allOf = (schema as { readonly allOf?: unknown }).allOf as readonly unknown[]
  for (const member of allOf) {
    if (isJsonObject(member) && typeof member.$ref === "string") {
      const ref = member.$ref
      if (ref.endsWith("#/$defs/ComponentCommon")) {
        add(out, "accessibility.label", "dynamic", name)
        add(out, "accessibility.description", "dynamic", name)
      } else if (ref === CATALOG_COMPONENT_COMMON_REF) {
        add(out, "visible", "dynamic", name)
        add(out, "weight", "literal", name)
      } else if (ref.endsWith("#/$defs/Checkable")) {
        add(out, "checks", "checks", name)
      } else {
        throw new CatalogBuildError(`Component "${name}": unknown allOf member $ref "${ref}"`)
      }
      continue
    }
    if (
      isJsonObject(member) &&
      isJsonObject(member.properties) &&
      "component" in member.properties
    ) {
      continue
    }
    throw new CatalogBuildError(`Component "${name}": unexpected allOf member`)
  }
  const properties = props.properties
  if (isJsonObject(properties)) {
    for (const [key, child] of Object.entries(properties)) {
      if (key === "component") continue
      checkKey(key, name)
      walk(child, key, out, name)
    }
  }
  return [...out.entries()]
    .map(([path, kind]) => ({ path, kind }))
    .sort((a, b) => compareCodeUnits(a.path, b.path))
}

/** Builds and freezes the binding map of the given components (keys in name order). */
export function buildBindingMap(components: readonly DiscoveredSchema[]): BindingMap {
  const result: Record<string, readonly PropBinding[]> = {}
  for (const { name, schema } of normalizeComponents(components)) {
    result[name] = componentBindings(name, schema)
  }
  return defineBindingMap(result)
}
