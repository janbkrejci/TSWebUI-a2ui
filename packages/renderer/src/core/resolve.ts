/**
 * Resolution of dynamic values (architecture.md §3.4, catalog.md S14/RF1).
 *
 * A dynamic value is a literal, a DataBinding (relative to the scope, or absolute) or a
 * FunctionCall. `resolveProps` resolves only the `dynamic` paths of the binding map, so an action
 * context or a check is never resolved by accident (no `isActionDef` heuristics). The walking
 * shape follows `resolveDeep`/`collectPaths` of the Omnibus client's bindings. DOM-free and
 * React-free.
 */
import {
  ARRAY_WILDCARD,
  type BindingMap,
  parsePropPath,
  pathsOfKind,
} from "@tswebui/protocol/bindingMap"
import { FORBIDDEN_SEGMENTS, parsePointer, resolvePath } from "@tswebui/protocol/pointer"
import {
  type ChildTemplate,
  type ComponentDef,
  type FunctionDependency,
  isDataBinding,
  isFunctionCall,
  type JsonValue,
} from "@tswebui/protocol/types"
import { isLiteralWrapper, unwrapLiterals } from "./dialect"
import {
  evaluateFunctionCall,
  type FunctionContext,
  type FunctionScope,
  findRegistry,
  isAgentCall,
} from "./functions/registry"
import { parseTemplate, TemplateParseError } from "./functions/template"
import type { Surface } from "./surface"

/** Evaluation context without the scope (the scope is passed per call). */
export interface ResolveContext extends Omit<FunctionContext, "scope"> {
  /** Receives binding failures (non-numeric index on an array, forbidden segment). Without it they are swallowed. */
  readonly reportResolveError?: (error: ResolveError) => void
}

/** A binding that cannot address the data model (conformance category DataError). */
export class ResolveError extends Error {
  override readonly name = "ResolveError"
  readonly category = "DataError"
  /** The absolute pointer that failed. */
  readonly path: string

  constructor(message: string, path: string, options?: { cause?: unknown }) {
    super(message, options)
    this.path = path
  }
}

export interface Dependencies {
  /** Absolute normalized data pointers, deduplicated, first-seen order. */
  readonly paths: readonly string[]
  /** Client-store dependencies declared by functions, deduplicated, first-seen order. */
  readonly deps: readonly FunctionDependency[]
}

/** Resolved props: the def without `id` and `component`, dynamic paths replaced by their values. */
export type ResolvedProps = Readonly<Record<string, unknown>>

/** The function whose `value` argument is a template embedding further expressions. */
const TEMPLATE_FUNCTION = "formatString"

/** A canonical array index (RFC 6901 §4). */
const INDEX_RE = /^(0|[1-9]\d*)$/

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/** `undefined` and `""` (the WidgetApi root scope) mean the root. */
function normalizeScope(scope: string | undefined): string {
  return scope === undefined || scope === "" ? "/" : scope
}

/** Resolves `path` against `scope` to a normalized absolute pointer (`data_context.yaml`). */
export function resolveDataPath(path: string, scope?: string): string {
  return resolvePath(path, normalizeScope(scope))
}

/**
 * Strict read of an absolute pointer. Missing data (missing key, index out of range, a path
 * through a primitive) gives `undefined`.
 *
 * @throws {ResolveError} on a forbidden segment or a non-numeric segment on an array.
 */
export function readData(surface: Surface, path: string): JsonValue | undefined {
  let node: JsonValue | undefined = surface.data.get("/")
  for (const segment of parsePointer(path)) {
    if (FORBIDDEN_SEGMENTS.includes(segment)) {
      throw new ResolveError(`Forbidden path segment '${segment}' in '${path}'`, path)
    }
    if (Array.isArray(node)) {
      if (!INDEX_RE.test(segment)) {
        throw new ResolveError(`Non-numeric segment '${segment}' on an array at '${path}'`, path)
      }
      node = node[Number(segment)]
    } else if (isPlainObject(node)) {
      node = Object.hasOwn(node, segment) ? node[segment] : undefined
    } else {
      return undefined
    }
    if (node === undefined) return undefined
  }
  return node
}

function readReported(path: string, ctx: ResolveContext): JsonValue | undefined {
  try {
    return readData(ctx.surface, path)
  } catch (error) {
    if (!(error instanceof ResolveError)) throw error
    ctx.reportResolveError?.(error)
    return undefined
  }
}

/** The context of a function call in `scope`. */
export const functionContext = (ctx: ResolveContext, scope: string): FunctionContext => ({
  ...ctx,
  scope: normalizeScope(scope),
})

/**
 * Resolves one dynamic value in `scope`; never throws. Plain objects are literals and are not
 * descended (AD11: deeper dynamic values are declared by the binding map).
 */
export function resolveDynamic(
  value: unknown,
  scope: string,
  ctx: ResolveContext
): JsonValue | undefined {
  if (value === undefined) return undefined
  if (isLiteralWrapper(value)) return unwrapLiterals(value) as JsonValue
  if (isFunctionCall(value)) {
    // The registry reads arguments leniently; validate every data path strictly first.
    try {
      for (const path of collectDependencies(value, scope, ctx).paths) {
        readData(ctx.surface, path)
      }
    } catch (error) {
      if (!(error instanceof ResolveError)) throw error
      ctx.reportResolveError?.(error)
      return undefined
    }
    return evaluateFunctionCall(value, functionContext(ctx, scope))
  }
  if (isDataBinding(value)) return readReported(resolveDataPath(value["@path"], scope), ctx)
  if (Array.isArray(value)) return value.map((item) => resolveDynamic(item, scope, ctx) ?? null)
  // Component defs come from validated JSON messages, so a remaining value is JSON. A literal
  // object may hold wrapped literals deeper down.
  return unwrapLiterals(value) as JsonValue
}

/** True for a node `updateAt`/`valuesAt` may descend into by key. */
const isDescendable = (node: unknown): node is Record<string, unknown> =>
  isPlainObject(node) && !isDataBinding(node) && !isFunctionCall(node) && !isLiteralWrapper(node)

/** Copy-on-write update of the values at `segments`; unchanged subtrees keep their identity. */
function updateAt(
  node: unknown,
  segments: readonly string[],
  index: number,
  fn: (raw: unknown) => unknown
): unknown {
  if (index === segments.length) return fn(node)
  const segment = segments[index] as string
  if (segment === ARRAY_WILDCARD) {
    if (!Array.isArray(node)) return node
    let changed = false
    const next = node.map((item: unknown) => {
      const updated = updateAt(item, segments, index + 1, fn)
      if (updated !== item) changed = true
      return updated
    })
    return changed ? next : node
  }
  if (!isDescendable(node) || !Object.hasOwn(node, segment)) return node
  const child = node[segment]
  const updated = updateAt(child, segments, index + 1, fn)
  return updated === child ? node : { ...node, [segment]: updated }
}

/** Raw values at `segments` (read-only counterpart of `updateAt`). */
function valuesAt(node: unknown, segments: readonly string[], index: number, out: unknown[]): void {
  if (index === segments.length) {
    if (node !== undefined) out.push(node)
    return
  }
  const segment = segments[index] as string
  if (segment === ARRAY_WILDCARD) {
    if (Array.isArray(node)) for (const item of node) valuesAt(item, segments, index + 1, out)
    return
  }
  if (isDescendable(node) && Object.hasOwn(node, segment)) {
    valuesAt(node[segment], segments, index + 1, out)
  }
}

function propsOf(def: ComponentDef): Record<string, unknown> {
  const { id: _id, component: _component, ...props } = def
  return props
}

/** Dynamic paths parsed and sorted deepest first (stable), so `options.*.label` runs before `options`. */
function dynamicSegments(def: ComponentDef, map: BindingMap): readonly (readonly string[])[] {
  return pathsOfKind(map, def.component, "dynamic")
    .map(parsePropPath)
    .sort((a, b) => b.length - a.length)
}

/**
 * Resolves the `dynamic` paths of `def` per the binding map. Every other value stays raw (same
 * reference); a missing prop stays missing; an unknown component type resolves nothing.
 */
export function resolveProps(
  def: ComponentDef,
  map: BindingMap,
  scope: string,
  ctx: ResolveContext
): ResolvedProps {
  let props: unknown = propsOf(def)
  const resolve = (raw: unknown): unknown =>
    raw === undefined ? undefined : resolveDynamic(raw, scope, ctx)
  for (const segments of dynamicSegments(def, map)) {
    props = updateAt(props, segments, 0, resolve)
  }
  return props as ResolvedProps
}

class DependencySet {
  readonly paths = new Set<string>()
  readonly deps = new Set<FunctionDependency>()

  toDependencies(): Dependencies {
    return { paths: [...this.paths], deps: [...this.deps] }
  }
}

function walkDependencies(
  value: unknown,
  scope: string,
  functions: FunctionScope,
  out: DependencySet,
  /** Template parts never call the agent. */
  inTemplate = false
): void {
  const walk = (item: unknown) => walkDependencies(item, scope, functions, out, inTemplate)
  if (isLiteralWrapper(value)) return
  if (isFunctionCall(value)) {
    const registry = findRegistry(value, functions)
    if (!inTemplate && isAgentCall(value, registry)) out.deps.add("agent")
    for (const dep of registry?.get(value["@call"])?.deps ?? []) out.deps.add(dep)
    const args = value.args ?? {}
    // Lazy args are walked too: `and`/`or` may read them.
    for (const arg of Object.values(args)) walk(arg)
    const template = args.value
    if (value["@call"] === TEMPLATE_FUNCTION && typeof template === "string") {
      try {
        // A template's calls run in the catalog of the function.
        const inner: FunctionScope = { ...functions, registry }
        for (const part of parseTemplate(template)) walkDependencies(part, scope, inner, out, true)
      } catch (error) {
        // Evaluation reports the parse error; the template has no dependencies to add.
        if (!(error instanceof TemplateParseError)) throw error
      }
    }
    return
  }
  if (isDataBinding(value)) {
    out.paths.add(resolveDataPath(value["@path"], scope))
    return
  }
  if (Array.isArray(value)) {
    for (const item of value) walk(item)
  }
}

/**
 * Data paths (bindings, nested function args, formatString templates) and function `deps` of a
 * value; a function its catalog does not have depends on the agent.
 */
export function collectDependencies(
  value: unknown,
  scope: string,
  functions: FunctionScope
): Dependencies {
  const out = new DependencySet()
  walkDependencies(value, scope, functions, out)
  return out.toDependencies()
}

const isChildTemplate = (value: unknown): value is ChildTemplate =>
  isPlainObject(value) && typeof value.componentId === "string" && typeof value.path === "string"

/**
 * Dependencies of a def: every `dynamic` path plus the data path of a `childList` template.
 * `action` and `checks` paths contribute nothing (they resolve at dispatch / in the check engine).
 */
export function collectPropDependencies(
  def: ComponentDef,
  map: BindingMap,
  scope: string,
  functions: FunctionScope
): Dependencies {
  const props = propsOf(def)
  const out = new DependencySet()
  for (const path of pathsOfKind(map, def.component, "dynamic")) {
    const values: unknown[] = []
    valuesAt(props, parsePropPath(path), 0, values)
    for (const value of values) walkDependencies(value, scope, functions, out)
  }
  for (const path of pathsOfKind(map, def.component, "childList")) {
    const values: unknown[] = []
    valuesAt(props, parsePropPath(path), 0, values)
    for (const value of values) {
      if (isChildTemplate(value)) out.paths.add(resolveDataPath(value.path, scope))
    }
  }
  return out.toDependencies()
}
