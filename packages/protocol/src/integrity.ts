/**
 * Strict integrity checks for A2UI component trees and messages (AD9).
 *
 * Used by the demo server (dev/test) and by tests, never by the renderer: the renderer is
 * lenient (M03). Everything here is DOM-free and iterative, so adversarial input cannot
 * overflow the stack.
 */
import { ERROR_CODES } from "./errors"
import { formatPointer, parsePointer } from "./pointer"
import { COMPONENT_RESERVED_KEYS, type ComponentDef, type ComponentId } from "./types"

/** Default limit for component nesting depth and data model nesting depth. */
export const MAX_NESTING_DEPTH = 50
export const ROOT_COMPONENT_ID = "root"

export const INTEGRITY_ISSUE_CODES = {
  MISSING_ROOT: "MISSING_ROOT",
  MULTIPLE_ROOTS: "MULTIPLE_ROOTS",
  DUPLICATE_ID: "DUPLICATE_ID",
  /** Includes self-reference. */
  CYCLE: "CYCLE",
  DANGLING_REFERENCE: "DANGLING_REFERENCE",
  ORPHAN: "ORPHAN",
  TEMPLATE_MISSING_PATH: "TEMPLATE_MISSING_PATH",
  COMPONENT_DEPTH_EXCEEDED: "COMPONENT_DEPTH_EXCEEDED",
  DATA_MODEL_DEPTH_EXCEEDED: "DATA_MODEL_DEPTH_EXCEEDED",
  FUNCTION_CALL_DEPTH_EXCEEDED: "FUNCTION_CALL_DEPTH_EXCEEDED",
  INVALID_PATH: "INVALID_PATH",
  /** A key with a single `@` outside the reserved ones (`@@` starts a literal key). */
  INVALID_RESERVED_KEY: "INVALID_RESERVED_KEY",
  /** `createSurface` for a surfaceId that exists and was not deleted (checkSurfaceLifecycle). */
  SURFACE_ID_REUSED: "SURFACE_ID_REUSED",
  /** `@path` where the protocol keeps the unprefixed `path` (ChildList template, updateDataModel). */
  PREFIXED_PATH: "PREFIXED_PATH",
  /** A component id or type name that is not a UAX #31 identifier. */
  INVALID_IDENTIFIER: "INVALID_IDENTIFIER",
} as const

export type IntegrityIssueCode = (typeof INTEGRITY_ISSUE_CODES)[keyof typeof INTEGRITY_ISSUE_CODES]

/** The renderer error code of each issue, for building the error with errors.ts. */
export const INTEGRITY_WIRE_CODES: Readonly<
  Record<
    IntegrityIssueCode,
    | typeof ERROR_CODES.INTEGRITY_ERROR
    | typeof ERROR_CODES.VALIDATION_FAILED
    | typeof ERROR_CODES.INVALID_RESERVED_KEY
  >
> = {
  MISSING_ROOT: ERROR_CODES.INTEGRITY_ERROR,
  MULTIPLE_ROOTS: ERROR_CODES.INTEGRITY_ERROR,
  DUPLICATE_ID: ERROR_CODES.INTEGRITY_ERROR,
  CYCLE: ERROR_CODES.INTEGRITY_ERROR,
  DANGLING_REFERENCE: ERROR_CODES.INTEGRITY_ERROR,
  ORPHAN: ERROR_CODES.INTEGRITY_ERROR,
  TEMPLATE_MISSING_PATH: ERROR_CODES.VALIDATION_FAILED,
  COMPONENT_DEPTH_EXCEEDED: ERROR_CODES.INTEGRITY_ERROR,
  DATA_MODEL_DEPTH_EXCEEDED: ERROR_CODES.INTEGRITY_ERROR,
  FUNCTION_CALL_DEPTH_EXCEEDED: ERROR_CODES.INTEGRITY_ERROR,
  INVALID_PATH: ERROR_CODES.VALIDATION_FAILED,
  INVALID_RESERVED_KEY: ERROR_CODES.INVALID_RESERVED_KEY,
  SURFACE_ID_REUSED: ERROR_CODES.INTEGRITY_ERROR,
  PREFIXED_PATH: ERROR_CODES.VALIDATION_FAILED,
  INVALID_IDENTIFIER: ERROR_CODES.VALIDATION_FAILED,
}

export type IntegrityIssue = {
  readonly code: IntegrityIssueCode
  /** Component the issue belongs to; null for issues without a component (MISSING_ROOT, updateDataModel). */
  readonly componentId: ComponentId | null
  /** One English sentence. */
  readonly message: string
  /** JSON Pointer of the offending value inside the message, when known. */
  readonly pointer?: string
}

/** One child reference found in a component definition. */
export type ChildRef = {
  readonly id: ComponentId
  /** JSON Pointer of the reference inside the component, e.g. "/children/1" or "/tabs/0/child". */
  readonly at: string
  /** Set for a ChildList template `{componentId, path}`; `path` is the raw value (undefined when missing). */
  readonly template?: { readonly path: unknown }
}

/** Finds the child references of one component. Until the catalog binding map exists (M04), callers pass their own. */
export type ChildRefs = (def: ComponentDef) => readonly ChildRef[]

export type IntegrityOptions = {
  /** Component and data model nesting limit; default MAX_NESTING_DEPTH. */
  readonly maxDepth?: number
  /** Function call nesting limit (checkMessageIntegrity only); default MAX_NESTING_DEPTH. */
  readonly maxFunctionCallDepth?: number
}

const { MISSING_ROOT, MULTIPLE_ROOTS, DUPLICATE_ID, CYCLE, DANGLING_REFERENCE, ORPHAN } =
  INTEGRITY_ISSUE_CODES
const {
  TEMPLATE_MISSING_PATH,
  COMPONENT_DEPTH_EXCEEDED,
  DATA_MODEL_DEPTH_EXCEEDED,
  FUNCTION_CALL_DEPTH_EXCEEDED,
  INVALID_PATH,
  INVALID_RESERVED_KEY,
  SURFACE_ID_REUSED,
  PREFIXED_PATH,
  INVALID_IDENTIFIER,
} = INTEGRITY_ISSUE_CODES

type Obj = { readonly [key: string]: unknown }

const isObject = (value: unknown): value is Obj =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const SINGLE_CHILD_KEYS = ["child", "content", "trigger"] as const

/**
 * Default child references for the official basic catalog: `child` (Card, Button), `content` and
 * `trigger` (Modal), `children` (Row, Column, List; array or template) and `tabs[].child` (Tabs).
 * Plain strings in other props are never references.
 */
export const basicChildRefs: ChildRefs = (def) => {
  const refs: ChildRef[] = []
  for (const key of SINGLE_CHILD_KEYS) {
    const value = def[key]
    if (typeof value === "string") refs.push({ id: value, at: formatPointer([key]) })
  }
  const children = def.children
  if (Array.isArray(children)) {
    children.forEach((item: unknown, index) => {
      if (typeof item === "string") {
        refs.push({ id: item, at: formatPointer(["children", String(index)]) })
      }
    })
  } else if (isObject(children) && typeof children.componentId === "string") {
    refs.push({
      id: children.componentId,
      at: formatPointer(["children", "componentId"]),
      template: { path: children.path },
    })
  }
  const tabs = def.tabs
  if (Array.isArray(tabs)) {
    tabs.forEach((tab: unknown, index) => {
      if (isObject(tab) && typeof tab.child === "string") {
        refs.push({ id: tab.child, at: formatPointer(["tabs", String(index), "child"]) })
      }
    })
  }
  return refs
}

/** False when the path contains a `~` that is not part of a `~0` or `~1` escape (RFC 6901). */
export function isValidPathSyntax(path: string): boolean {
  return !/~(?![01])/.test(path)
}

/** Applies an `updateComponents` list to a surface state: the same id replaces the entry. Returns a new map. */
export function mergeComponents(
  current: ReadonlyMap<ComponentId, ComponentDef>,
  updates: readonly ComponentDef[]
): Map<ComponentId, ComponentDef> {
  const next = new Map(current)
  for (const def of updates) next.set(def.id, def)
  return next
}

/** One issue per extra occurrence of an id; `root` gets MULTIPLE_ROOTS. */
const duplicateIssues = (ids: readonly unknown[]): IntegrityIssue[] => {
  const seen = new Set<string>()
  const issues: IntegrityIssue[] = []
  for (const id of ids) {
    if (typeof id !== "string") continue
    if (!seen.has(id)) {
      seen.add(id)
      continue
    }
    issues.push(
      id === ROOT_COMPONENT_ID
        ? {
            code: MULTIPLE_ROOTS,
            componentId: id,
            message: `Duplicate component ID '${id}': the root component is defined more than once.`,
          }
        : { code: DUPLICATE_ID, componentId: id, message: `Duplicate component ID '${id}'.` }
    )
  }
  return issues
}

type Graph = {
  /** Component ids in list order (first occurrence), last definition wins. */
  readonly order: readonly ComponentId[]
  readonly refs: ReadonlyMap<ComponentId, readonly ChildRef[]>
}

const buildGraph = (components: readonly ComponentDef[], childRefs: ChildRefs): Graph => {
  const defs = new Map<ComponentId, ComponentDef>()
  for (const def of components) defs.set(def.id, def)
  const refs = new Map<ComponentId, readonly ChildRef[]>()
  for (const [id, def] of defs) refs.set(id, childRefs(def))
  return { order: [...defs.keys()], refs }
}

/** Refs of `id` that point to existing components. */
const edgesOf = (graph: Graph, id: ComponentId): readonly ChildRef[] =>
  (graph.refs.get(id) ?? []).filter((ref) => graph.refs.has(ref.id))

const cycleIssues = (graph: Graph): IntegrityIssue[] => {
  const issues: IntegrityIssue[] = []
  const colour = new Map<ComponentId, "grey" | "black">()
  for (const start of graph.order) {
    if (colour.has(start)) continue
    const stack: { id: ComponentId; edges: readonly ChildRef[]; next: number }[] = [
      { id: start, edges: edgesOf(graph, start), next: 0 },
    ]
    colour.set(start, "grey")
    while (stack.length > 0) {
      const frame = stack[stack.length - 1]
      if (frame === undefined) break
      const edge = frame.edges[frame.next]
      if (edge === undefined) {
        colour.set(frame.id, "black")
        stack.pop()
        continue
      }
      frame.next += 1
      const state = colour.get(edge.id)
      if (state === undefined) {
        colour.set(edge.id, "grey")
        stack.push({ id: edge.id, edges: edgesOf(graph, edge.id), next: 0 })
      } else if (state === "grey") {
        if (edge.id === frame.id) {
          issues.push({
            code: CYCLE,
            componentId: edge.id,
            message: `Self-reference detected: component '${edge.id}' references itself at '${edge.at}'.`,
          })
        } else {
          const from = stack.findIndex((entry) => entry.id === edge.id)
          const path = [...stack.slice(from).map((entry) => entry.id), edge.id]
          issues.push({
            code: CYCLE,
            componentId: edge.id,
            message: `Circular reference detected: Circular component reference ${path.join(" -> ")}.`,
          })
        }
      }
    }
  }
  return issues
}

/** Reachable ids from root in DFS pre-order, plus a topological order that ignores back edges. */
const traverseFromRoot = (graph: Graph): { reachable: Set<ComponentId>; topo: ComponentId[] } => {
  const reachable = new Set<ComponentId>([ROOT_COMPONENT_ID])
  const postOrder: ComponentId[] = []
  const stack: { id: ComponentId; edges: readonly ChildRef[]; next: number }[] = [
    { id: ROOT_COMPONENT_ID, edges: edgesOf(graph, ROOT_COMPONENT_ID), next: 0 },
  ]
  while (stack.length > 0) {
    const frame = stack[stack.length - 1]
    if (frame === undefined) break
    const edge = frame.edges[frame.next]
    if (edge === undefined) {
      postOrder.push(frame.id)
      stack.pop()
      continue
    }
    frame.next += 1
    if (!reachable.has(edge.id)) {
      reachable.add(edge.id)
      stack.push({ id: edge.id, edges: edgesOf(graph, edge.id), next: 0 })
    }
  }
  return { reachable, topo: postOrder.reverse() }
}

/** The nesting below `root`: root is depth 0 (conformance `validator_v1_0.yaml`). */
const depthIssue = (graph: Graph, topo: readonly ComponentId[], maxDepth: number) => {
  const position = new Map(topo.map((id, index) => [id, index]))
  const depth = new Map<ComponentId, number>([[ROOT_COMPONENT_ID, 0]])
  for (const id of topo) {
    const own = depth.get(id) ?? 0
    if (own > maxDepth) {
      return {
        code: COMPONENT_DEPTH_EXCEEDED,
        componentId: id,
        message: `Global recursion limit exceeded: component '${id}' is nested at depth ${own} (limit ${maxDepth}).`,
      } satisfies IntegrityIssue
    }
    const here = position.get(id) ?? 0
    for (const edge of edgesOf(graph, id)) {
      // Edges backwards in the topological order are back edges (cycles); ignore them.
      if ((position.get(edge.id) ?? -1) <= here) continue
      depth.set(edge.id, Math.max(depth.get(edge.id) ?? 0, own + 1))
    }
  }
  return undefined
}

/**
 * Strict topology check of one surface's merged component state: duplicate ids, missing root,
 * template without path, dangling references, cycles, orphans and the nesting depth limit.
 */
export function checkTopology(
  components: readonly ComponentDef[],
  childRefs: ChildRefs = basicChildRefs,
  options: IntegrityOptions = {}
): IntegrityIssue[] {
  const maxDepth = options.maxDepth ?? MAX_NESTING_DEPTH
  const issues = duplicateIssues(components.map((def) => def.id))
  const graph = buildGraph(components, childRefs)
  const hasRoot = graph.refs.has(ROOT_COMPONENT_ID)
  if (!hasRoot) {
    issues.push({
      code: MISSING_ROOT,
      componentId: null,
      message: `Missing root component: no component has id '${ROOT_COMPONENT_ID}'.`,
    })
  }
  for (const id of graph.order) {
    for (const ref of graph.refs.get(id) ?? []) {
      if (ref.template !== undefined && typeof ref.template.path !== "string") {
        issues.push({
          code: TEMPLATE_MISSING_PATH,
          componentId: id,
          message: `Child list template of component '${id}' at '${ref.at}' has no data 'path'.`,
        })
      }
    }
  }
  for (const id of graph.order) {
    for (const ref of graph.refs.get(id) ?? []) {
      if (!graph.refs.has(ref.id)) {
        issues.push({
          code: DANGLING_REFERENCE,
          componentId: id,
          message: `Dangling reference: component '${id}' references non-existent component '${ref.id}' at '${ref.at}'.`,
        })
      }
    }
  }
  issues.push(...cycleIssues(graph))
  if (!hasRoot) return issues
  const { reachable, topo } = traverseFromRoot(graph)
  for (const id of graph.order) {
    if (!reachable.has(id)) {
      issues.push({
        code: ORPHAN,
        componentId: id,
        message: `Component '${id}' is not reachable from '${ROOT_COMPONENT_ID}'.`,
      })
    }
  }
  const depth = depthIssue(graph, topo, maxDepth)
  if (depth !== undefined) issues.push(depth)
  return issues
}

/** Nesting depth of a JSON value: primitives 0, an object or array 1 + the deepest child. */
const valueDepth = (value: unknown): number => {
  let max = 0
  const stack: { value: unknown; depth: number }[] = [{ value, depth: 0 }]
  while (stack.length > 0) {
    const item = stack.pop()
    if (item === undefined) break
    if (typeof item.value !== "object" || item.value === null) continue
    const depth = item.depth + 1
    if (depth > max) max = depth
    for (const child of Object.values(item.value)) stack.push({ value: child, depth })
  }
  return max
}

/** A key with a single leading `@` (also the bare `@`); `@@` starts a literal key. */
const SINGLE_AT_KEY = /^@([^@]|$)/u

/** A UAX #31 identifier, the pattern of `common_types.json#/$defs/Extensions`. */
const IDENTIFIER = /^[\p{XID_Start}_][\p{XID_Continue}]*$/u

/** True when `value` is a UAX #31 identifier (component ids and type names). */
export function isValidIdentifier(value: string): boolean {
  return IDENTIFIER.test(value)
}

const COMPONENT_ROOT_KEYS: readonly string[] = COMPONENT_RESERVED_KEYS
const FUNCTION_CALL_KEYS: readonly string[] = ["@call", "args", "catalogId"]

const isDataBindingObject = (value: Obj): boolean => {
  const keys = Object.keys(value)
  return keys.length === 1 && keys[0] === "@path"
}

const isFunctionCallObject = (value: Obj): boolean =>
  "@call" in value && Object.keys(value).every((key) => FUNCTION_CALL_KEYS.includes(key))

const reservedKeyIssue = (
  key: string,
  componentId: ComponentId | null,
  at: readonly string[]
): IntegrityIssue => {
  const where = componentId === null ? "" : ` in component '${componentId}'`
  return {
    code: INVALID_RESERVED_KEY,
    componentId,
    message: `Invalid reserved key '${key}'${where} at '${formatPointer(at)}': a single '@' is reserved for the protocol; write '@${key}' for a literal key.`,
    pointer: formatPointer(at),
  }
}

/**
 * The value scan of one component (or a function call, with `atRoot` false): reserved keys,
 * `@path` syntax, prefixed template paths and the nesting of `@call`. Iterative.
 */
const valueIssues = (
  root: Obj,
  componentId: ComponentId | null,
  maxCalls: number,
  base: readonly string[],
  atRoot: boolean
): IntegrityIssue[] => {
  const issues: IntegrityIssue[] = []
  let callReported = false
  const stack: { value: unknown; at: readonly string[]; calls: number }[] = []
  if (atRoot) {
    for (const [key, value] of Object.entries(root)) {
      if (key === "id" || key === "component") continue
      if (SINGLE_AT_KEY.test(key) && !COMPONENT_ROOT_KEYS.includes(key)) {
        issues.push(reservedKeyIssue(key, componentId, [...base, key]))
      }
      stack.push({ value, at: [...base, key], calls: 0 })
    }
    stack.reverse()
  } else {
    stack.push({ value: root, at: base, calls: 0 })
  }
  const where = componentId === null ? "" : ` in component '${componentId}'`
  while (stack.length > 0) {
    const item = stack.pop()
    if (item === undefined) break
    const { value, at } = item
    if (typeof value !== "object" || value === null) continue
    let calls = item.calls
    if (isObject(value)) {
      const template = typeof value.componentId === "string"
      if (template && "@path" in value) {
        issues.push({
          code: PREFIXED_PATH,
          componentId,
          message: `Child list template${where} at '${formatPointer(at)}' uses '@path'; A2UI keeps the unprefixed 'path' there.`,
          pointer: formatPointer([...at, "@path"]),
        })
      }
      const binding = isDataBindingObject(value)
      const call = isFunctionCallObject(value)
      for (const key of Object.keys(value)) {
        if (!SINGLE_AT_KEY.test(key)) continue
        if ((key === "@path" && (binding || template)) || (key === "@call" && call)) continue
        issues.push(reservedKeyIssue(key, componentId, [...at, key]))
      }
      const path = binding ? value["@path"] : template ? value.path : undefined
      if (typeof path === "string" && !isValidPathSyntax(path)) {
        issues.push({
          code: INVALID_PATH,
          componentId,
          message: `Invalid path syntax: '${path}'${where} at '${formatPointer(at)}'.`,
          pointer: formatPointer(at),
        })
      }
      if (call && typeof value["@call"] === "string") {
        calls += 1
        if (calls > maxCalls && !callReported) {
          callReported = true
          issues.push({
            code: FUNCTION_CALL_DEPTH_EXCEEDED,
            componentId,
            message: `Global recursion limit exceeded: function call depth ${calls} exceeds ${maxCalls}${where} at '${formatPointer(at)}'.`,
            pointer: formatPointer(at),
          })
        }
      }
    }
    const entries = Object.entries(value)
    for (let index = entries.length - 1; index >= 0; index -= 1) {
      const entry = entries[index]
      if (entry !== undefined) stack.push({ value: entry[1], at: [...at, entry[0]], calls })
    }
  }
  return issues
}

const identifierIssues = (def: Obj, at: readonly string[]): IntegrityIssue[] => {
  const issues: IntegrityIssue[] = []
  const id = typeof def.id === "string" ? def.id : null
  if (id !== null && !isValidIdentifier(id)) {
    issues.push({
      code: INVALID_IDENTIFIER,
      componentId: id,
      message: `Component id '${id}' must be a valid Unicode identifier (UAX #31).`,
      pointer: formatPointer([...at, "id"]),
    })
  }
  if (typeof def.component === "string" && !isValidIdentifier(def.component)) {
    issues.push({
      code: INVALID_IDENTIFIER,
      componentId: id,
      message: `Component type '${def.component}' must be a valid Unicode identifier (UAX #31).`,
      pointer: formatPointer([...at, "component"]),
    })
  }
  return issues
}

/**
 * Per-message rules the JSON Schema cannot express: duplicate ids, reserved `@` keys, UAX #31
 * identifiers, unprefixed `path`, JSON Pointer syntax, and the data model and function call nesting
 * limits. Tolerant of any input.
 */
export function checkMessageIntegrity(
  message: unknown,
  options: IntegrityOptions = {}
): IntegrityIssue[] {
  if (!isObject(message)) return []
  const maxDepth = options.maxDepth ?? MAX_NESTING_DEPTH
  const maxCalls = options.maxFunctionCallDepth ?? MAX_NESTING_DEPTH
  const issues: IntegrityIssue[] = []
  for (const kind of ["createSurface", "updateComponents"]) {
    const payload = message[kind]
    if (!isObject(payload) || !Array.isArray(payload.components)) continue
    const components: readonly unknown[] = payload.components
    issues.push(...duplicateIssues(components.map((def) => (isObject(def) ? def.id : undefined))))
    components.forEach((def, index) => {
      if (!isObject(def)) return
      const at = [kind, "components", String(index)]
      issues.push(...identifierIssues(def, at))
      const id = typeof def.id === "string" ? def.id : null
      issues.push(...valueIssues(def, id, maxCalls, at, true))
    })
  }
  const created = message.createSurface
  if (isObject(created) && created.dataModel !== undefined) {
    const depth = valueDepth(created.dataModel)
    if (depth > maxDepth) {
      issues.push({
        code: DATA_MODEL_DEPTH_EXCEEDED,
        componentId: null,
        message: `Global recursion limit exceeded: createSurface dataModel is nested ${depth} levels deep (limit ${maxDepth}).`,
        pointer: "/createSurface/dataModel",
      })
    }
  }
  const data = message.updateDataModel
  if (isObject(data)) {
    if ("@path" in data) {
      issues.push({
        code: PREFIXED_PATH,
        componentId: null,
        message: "updateDataModel uses '@path'; A2UI keeps the unprefixed 'path' in the envelope.",
        pointer: "/updateDataModel/@path",
      })
    }
    const path = typeof data.path === "string" ? data.path : undefined
    // The envelope path is an absolute JSON Pointer: empty, or starting with '/' (RFC 6901).
    if (path !== undefined && (!isValidPathSyntax(path) || !/^(\/|$)/.test(path))) {
      issues.push({
        code: INVALID_PATH,
        componentId: null,
        message: `Invalid path syntax: '${path}' in updateDataModel; expected a JSON Pointer.`,
        pointer: "/updateDataModel/path",
      })
    }
    const depth = (path === undefined ? 0 : parsePointer(path).length) + valueDepth(data.value)
    if (depth > maxDepth) {
      issues.push({
        code: DATA_MODEL_DEPTH_EXCEEDED,
        componentId: null,
        message: `Global recursion limit exceeded: updateDataModel value is nested ${depth} levels deep (limit ${maxDepth}).`,
      })
    }
  }
  const call = message.callRendererFunction
  if (isObject(call) && isObject(call.callFunction)) {
    issues.push(
      ...valueIssues(
        call.callFunction,
        null,
        maxCalls,
        ["callRendererFunction", "callFunction"],
        false
      )
    )
  }
  return issues
}

/**
 * `createSurface` for a surfaceId that exists (and was not deleted since) is an
 * INTEGRITY_ERROR; re-creating after `deleteSurface` is allowed. Walks the messages in order from
 * `existing` and returns the issues and the resulting surface set, so callers chain batches.
 */
export function checkSurfaceLifecycle(
  messages: readonly unknown[],
  existing: ReadonlySet<string> = new Set()
): { issues: IntegrityIssue[]; surfaces: Set<string> } {
  const surfaces = new Set(existing)
  const issues: IntegrityIssue[] = []
  messages.forEach((message, index) => {
    if (!isObject(message)) return
    const create = message.createSurface
    if (isObject(create) && typeof create.surfaceId === "string") {
      if (surfaces.has(create.surfaceId)) {
        issues.push({
          code: SURFACE_ID_REUSED,
          componentId: null,
          message: `Surface '${create.surfaceId}' already exists; delete it first.`,
          pointer: formatPointer([String(index), "createSurface", "surfaceId"]),
        })
      }
      surfaces.add(create.surfaceId)
    }
    const remove = message.deleteSurface
    if (isObject(remove) && typeof remove.surfaceId === "string") surfaces.delete(remove.surfaceId)
  })
  return { issues, surfaces }
}
