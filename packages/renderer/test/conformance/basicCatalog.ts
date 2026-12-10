/**
 * Shared basic-catalog helpers of the renderer conformance runners.
 *
 * - `basicCatalog()` derives a binding map from the vendored basic catalog: every prop whose
 *   `$ref` is a `Dynamic*` type is `dynamic`, `ChildList` is `childList`, `Child`/`ComponentId` is
 *   `childId`, `Action` is `action`; `checks` and `accessibility.label|description|hidden` exist on
 *   every component. The map applies to the internal (normalized) shape the store keeps.
 * - `resolvedView()` walks a surface from `root`, expands ChildList templates into instance ids
 *   (`<componentId>_<index>`; a static child inside a template instance inherits the suffix,
 *   nested templates append theirs) and resolves the dynamic props in the instance scope.
 * - `checkView()` evaluates the `checks` of the same instances.
 */
/// <reference types="node" />
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import {
  type BindingMap,
  defineBindingMap,
  type PropBinding,
  parsePropPath,
  pathsOfKind,
} from "@tswebui/protocol/bindingMap"
import { ROOT_COMPONENT_ID } from "@tswebui/protocol/integrity"
import type { ComponentDef } from "@tswebui/protocol/types"
import { type CheckFailure, evaluateChecks } from "../../src/core/checks"
import type { FunctionScope } from "../../src/core/functions/registry"
import {
  type ResolveContext,
  readData,
  resolveDataPath,
  resolveProps,
} from "../../src/core/resolve"
import type { Surface } from "../../src/core/surface"

type Obj = { readonly [key: string]: unknown }

const isObject = (value: unknown): value is Obj =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const CATALOG_FILE = fileURLToPath(
  new URL("../../../protocol/schemas/a2ui/v1_0/catalogs/basic/catalog.json", import.meta.url)
)

/** The binding map of the basic catalog plus the `DynamicString` paths per component. */
export interface BasicCatalog {
  readonly bindingMap: BindingMap
  /** Component → prop paths typed `DynamicString` (a resolved number shows as a string). */
  readonly stringPaths: ReadonlyMap<string, ReadonlySet<string>>
}

const kindOfRef = (ref: string): PropBinding["kind"] | "string" | undefined => {
  const name = ref.split("/").at(-1) ?? ""
  if (name === "DynamicString") return "string"
  if (/^Dynamic(Number|Boolean|StringList|Value)$/.test(name)) return "dynamic"
  if (name === "ChildList") return "childList"
  if (name === "Child" || name === "ComponentId") return "childId"
  if (name === "Action") return "action"
  return undefined
}

/** Property schemas of a component, through `allOf` branches. */
function propertiesOf(schema: Obj): [string, Obj][] {
  const out: [string, Obj][] = []
  if (isObject(schema.properties)) {
    for (const [key, value] of Object.entries(schema.properties)) {
      if (isObject(value)) out.push([key, value])
    }
  }
  if (Array.isArray(schema.allOf)) {
    for (const branch of schema.allOf) if (isObject(branch)) out.push(...propertiesOf(branch))
  }
  return out
}

function collect(path: string, schema: Obj, bindings: PropBinding[], strings: Set<string>): void {
  if (typeof schema.$ref === "string") {
    const kind = kindOfRef(schema.$ref)
    if (kind === "string") {
      bindings.push({ path, kind: "dynamic" })
      strings.add(path)
    } else if (kind !== undefined) {
      bindings.push({ path, kind })
    }
    return
  }
  if (schema.type === "array" && isObject(schema.items)) {
    for (const [key, value] of propertiesOf(schema.items)) {
      collect(`${path}.*.${key}`, value, bindings, strings)
    }
  }
}

let cached: BasicCatalog | undefined

/** Reads the vendored basic catalog once. */
export function basicCatalog(): BasicCatalog {
  if (cached !== undefined) return cached
  const catalog = JSON.parse(readFileSync(CATALOG_FILE, "utf8")) as Obj
  const components = isObject(catalog.components) ? catalog.components : {}
  const map: Record<string, PropBinding[]> = {}
  const stringPaths = new Map<string, Set<string>>()
  for (const [name, schema] of Object.entries(components)) {
    if (!isObject(schema)) continue
    const bindings: PropBinding[] = []
    const strings = new Set<string>()
    for (const [key, value] of propertiesOf(schema)) {
      if (key === "component") continue
      collect(key, value, bindings, strings)
    }
    // ComponentCommon and Checkable after normalization (`@checks` → `checks`, `@accessibility`
    // → `accessibility`).
    bindings.push({ path: "checks", kind: "checks" })
    for (const key of ["label", "description"]) {
      bindings.push({ path: `accessibility.${key}`, kind: "dynamic" })
      strings.add(`accessibility.${key}`)
    }
    bindings.push({ path: "accessibility.hidden", kind: "dynamic" })
    map[name] = bindings
    stringPaths.set(name, strings)
  }
  cached = { bindingMap: defineBindingMap(map), stringPaths }
  return cached
}

/** One rendered component instance. */
export interface Instance {
  /** `<componentId>` or `<componentId>_<index>[_<index>…]` inside templates. */
  readonly instanceId: string
  readonly def: ComponentDef
  /** Absolute data scope of the instance. */
  readonly scope: string
}

/** Raw values at a dot path with `*` wildcards (the binding map's path syntax). */
function valuesAt(node: unknown, segments: readonly string[], index: number, out: unknown[]): void {
  if (index === segments.length) {
    if (node !== undefined) out.push(node)
    return
  }
  const segment = segments[index] as string
  if (segment === "*") {
    if (Array.isArray(node)) for (const item of node) valuesAt(item, segments, index + 1, out)
    return
  }
  if (isObject(node) && Object.hasOwn(node, segment)) {
    valuesAt(node[segment], segments, index + 1, out)
  }
}

/** Every instance reachable from `root`, depth-first in child order; cycles are cut. */
export function instancesOf(surface: Surface, map: BindingMap): Instance[] {
  const out: Instance[] = []
  const visit = (id: string, scope: string, suffix: string, path: readonly string[]): void => {
    const def = surface.getComponent(id)
    if (def === undefined || path.includes(id)) return
    out.push({ instanceId: `${id}${suffix}`, def, scope })
    const next = [...path, id]
    for (const prop of pathsOfKind(map, def.component, "childId")) {
      const values: unknown[] = []
      valuesAt(def, parsePropPath(prop), 0, values)
      for (const child of values) if (typeof child === "string") visit(child, scope, suffix, next)
    }
    for (const prop of pathsOfKind(map, def.component, "childList")) {
      const values: unknown[] = []
      valuesAt(def, parsePropPath(prop), 0, values)
      for (const list of values) {
        if (Array.isArray(list)) {
          for (const child of list) if (typeof child === "string") visit(child, scope, suffix, next)
        } else if (
          isObject(list) &&
          typeof list.componentId === "string" &&
          typeof list.path === "string"
        ) {
          const base = resolveDataPath(list.path, scope)
          const items = readData(surface, base)
          if (!Array.isArray(items)) continue
          items.forEach((_item, index) => {
            const itemScope = base === "/" ? `/${index}` : `${base}/${index}`
            visit(list.componentId as string, itemScope, `${suffix}_${index}`, next)
          })
        }
      }
    }
  }
  visit(ROOT_COMPONENT_ID, "/", "", [])
  return out
}

/** Instance id → `{id, component, ...resolved props}`, numbers in DynamicString props as strings. */
export function resolvedView(
  surface: Surface,
  catalog: BasicCatalog,
  ctx: ResolveContext
): Map<string, Record<string, unknown>> {
  const view = new Map<string, Record<string, unknown>>()
  for (const { instanceId, def, scope } of instancesOf(surface, catalog.bindingMap)) {
    const props: Record<string, unknown> = { ...resolveProps(def, catalog.bindingMap, scope, ctx) }
    for (const path of catalog.stringPaths.get(def.component) ?? []) {
      if (path.includes(".")) continue
      if (typeof props[path] === "number") props[path] = String(props[path])
    }
    view.set(instanceId, { id: def.id, component: def.component, ...props })
  }
  return view
}

/** The checks outcome of one instance. */
export interface InstanceChecks {
  readonly isValid: boolean
  readonly validationErrors: readonly string[]
  readonly validationResults: readonly CheckFailure[]
}

/** Instance id → its checks outcome (`checks` of the normalized def). */
export function checkView(
  surface: Surface,
  catalog: BasicCatalog,
  ctx: ResolveContext
): Map<string, InstanceChecks> {
  const view = new Map<string, InstanceChecks>()
  for (const { instanceId, def, scope } of instancesOf(surface, catalog.bindingMap)) {
    const rules = Array.isArray(def.checks)
      ? (def.checks as Parameters<typeof evaluateChecks>[0])
      : []
    const result = evaluateChecks(rules, scope, ctx)
    view.set(instanceId, {
      isValid: result.valid,
      validationErrors: result.messages,
      validationResults: result.results,
    })
  }
  return view
}

/** A resolve context for `surface` that collects function and resolve errors. */
export function collectingContext(
  surface: Surface,
  functions: FunctionScope,
  errors: Error[]
): ResolveContext {
  return {
    ...functions,
    locale: "en-US",
    surface,
    reportError: (error) => {
      errors.push(error)
    },
    reportResolveError: (error) => {
      errors.push(error)
    },
  }
}
