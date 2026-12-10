/**
 * Agent-side validation of A2UI server messages for the TSWebUI catalog.
 *
 * `validateAgentMessages(input, opts)` runs, in order: JSON parse, the official
 * `agent_to_renderer` schema with the TSWebUI and basic catalogs, the strict topology check and the
 * composition constraints (`allowedParents`, `allowedChildren`) of every surface after all its components (inline in `createSurface` or in `updateComponents`), and catalog lint rules (warnings: C1, C2/R13,
 * D17, D23). Every finding carries a JSON Pointer into the input and, where possible, a concrete
 * fix hint. Pure, deterministic and React-free (runs in Node); `pnpm a2ui:validate` wraps it.
 */
import {
  ARRAY_WILDCARD,
  type BindingMap,
  bindingsFor,
  pathsOfKind,
} from "@tswebui/protocol/bindingMap"
import type { CompositionIssue } from "@tswebui/protocol/composition"
import { BASIC_CATALOG_ID, PROTOCOL_VERSION, TSWEBUI_CATALOG_ID } from "@tswebui/protocol/constants"
import { ERROR_CODES } from "@tswebui/protocol/errors"
import {
  basicChildRefs,
  type ChildRef,
  type ChildRefs,
  checkMessageIntegrity,
  checkTopology,
  INTEGRITY_ISSUE_CODES,
  type IntegrityIssue,
  type IntegrityIssueCode,
} from "@tswebui/protocol/integrity"
import { deleteAtPath, getAtPath, setAtPath } from "@tswebui/protocol/pointer"
import { a2uiSchemas } from "@tswebui/protocol/schemas"
import {
  AGENT_TO_RENDERER_KINDS,
  type ComponentDef,
  isDataBinding,
  type JsonObject,
  type JsonValue,
} from "@tswebui/protocol/types"
import {
  type A2uiValidator,
  CATALOG_PLACEHOLDER_ID,
  type CatalogJson,
  createAjv,
  createValidator,
} from "@tswebui/protocol/validate"
import { buildBindingMap } from "../build/bindingMap"
import { buildCatalog } from "../build/catalog"
import type { DiscoveredSchema } from "../schema/discovery"

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export const AGENT_FINDING_CODES = {
  INVALID_JSON: "INVALID_JSON",
  INVALID_INPUT: "INVALID_INPUT",
  SCHEMA_INVALID: "SCHEMA_INVALID",
  UNKNOWN_CATALOG: "UNKNOWN_CATALOG",
  UNKNOWN_COMPONENT: "UNKNOWN_COMPONENT",
  UNKNOWN_PROP: "UNKNOWN_PROP",
  MISSING_REQUIRED_PROP: "MISSING_REQUIRED_PROP",
  INVALID_ENUM: "INVALID_ENUM",
  INVALID_VALUE: "INVALID_VALUE",
  ...INTEGRITY_ISSUE_CODES,
  UNALLOWED_PARENT: ERROR_CODES.UNALLOWED_PARENT,
  UNALLOWED_CHILD: ERROR_CODES.UNALLOWED_CHILD,
  COLLECTION_ACTION_LITERAL: "COLLECTION_ACTION_LITERAL",
  OUTPUT_PROP_LITERAL: "OUTPUT_PROP_LITERAL",
  MODAL_WITHOUT_TRIGGER: "MODAL_WITHOUT_TRIGGER",
  DATE_WITHOUT_OFFSET: "DATE_WITHOUT_OFFSET",
} as const

export type AgentFindingCode = (typeof AGENT_FINDING_CODES)[keyof typeof AGENT_FINDING_CODES]

export type AgentFindingSeverity = "error" | "warning"

export type AgentFinding = {
  readonly severity: AgentFindingSeverity
  readonly code: AgentFindingCode
  /** JSON Pointer into the input ("" is the whole input). */
  readonly path: string
  /** Component type of the finding, when it belongs to a component. */
  readonly component?: string
  readonly componentId?: string
  /** One English sentence. */
  readonly message: string
  /** A concrete fix suggestion. */
  readonly hint?: string
}

/** Prebuilt catalog data; build once with `createAgentValidationContext` and reuse. */
export type AgentValidationContext = {
  readonly catalog: CatalogJson
  readonly bindingMap: BindingMap
  /** Supported catalogIds (TSWebUI and basic). */
  readonly catalogIds: readonly string[]
  /** Compiled validators, created on first use. */
  readonly compiled: CompiledCatalogs
}

export type AgentValidationSource =
  | { readonly components: readonly DiscoveredSchema[] }
  | { readonly catalog: CatalogJson; readonly bindingMap: BindingMap }

/** A prebuilt context, or the source to build one from (cached per components array or catalog). */
export type AgentValidationOptions =
  | { readonly context: AgentValidationContext }
  | AgentValidationSource

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

type Obj = { readonly [key: string]: unknown }

const isObject = (value: unknown): value is Obj =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/** A data binding of `path` as JSON text. */
const bindingText = (path: string): string => `{"@path": ${quote(path)}}`

const escapeToken = (token: string): string => token.replaceAll("~", "~0").replaceAll("/", "~1")

const unescapeToken = (token: string): string => token.replaceAll("~1", "/").replaceAll("~0", "~")

/** Appends segments to a JSON Pointer ("" is the root). */
const ptr = (base: string, ...segments: readonly (string | number)[]): string =>
  base + segments.map((segment) => `/${escapeToken(String(segment))}`).join("")

const splitPointer = (pointer: string): string[] =>
  pointer === "" ? [] : pointer.slice(1).split("/").map(unescapeToken)

const quote = (value: unknown): string => JSON.stringify(value)

/** Levenshtein distance (two-row dynamic programming). */
export function levenshtein(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index)
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i]
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      current[j] = Math.min(
        (previous[j] ?? 0) + 1,
        (current[j - 1] ?? 0) + 1,
        (previous[j - 1] ?? 0) + cost
      )
    }
    previous = current
  }
  return previous[b.length] ?? 0
}

/** The closest candidate within Levenshtein distance 2 (case-insensitive); first wins on ties. */
export function nearestName(name: string, candidates: readonly string[]): string | undefined {
  const lower = name.toLowerCase()
  let best: string | undefined
  let bestDistance = 3
  for (const candidate of candidates) {
    if (candidate === name) continue
    const distance = levenshtein(lower, candidate.toLowerCase())
    if (distance < bestDistance) {
      best = candidate
      bestDistance = distance
    }
  }
  return best
}

// ---------------------------------------------------------------------------
// Context and compiled validators
// ---------------------------------------------------------------------------

type ErrorObject = {
  readonly instancePath: string
  readonly schemaPath: string
  readonly keyword: string
  readonly params: Readonly<Record<string, unknown>>
  readonly message?: string
}

type BranchValidator = (value: unknown) => readonly ErrorObject[]

type CompiledCatalog = {
  readonly doc: CatalogJson
  readonly componentNames: readonly string[]
  readonly branch: (name: string) => BranchValidator | undefined
}

/** Lazily compiled validators of one context. */
export type CompiledCatalogs = {
  validator: () => A2uiValidator
  forCatalogId: (catalogId: string) => CompiledCatalog
}

const basicCatalog = a2uiSchemas.basicCatalog as CatalogJson
const commonTypes = a2uiSchemas.commonTypes as JsonObject

/**
 * The catalog with every component closed over ComponentCommon (`@accessibility`, `@metadata`, …),
 * as the message envelope does, so one component validates on its own.
 */
function closeComponents(catalog: CatalogJson): CatalogJson {
  const components = isObject(catalog.components) ? catalog.components : {}
  const closed = Object.entries(components).map(([name, schema]): [string, unknown] => {
    if (!isObject(schema)) return [name, schema]
    const allOf: readonly unknown[] = Array.isArray(schema.allOf) ? schema.allOf : []
    const common = { $ref: "common_types.json#/$defs/ComponentCommon" }
    return [name, { ...schema, allOf: [common, ...allOf], unevaluatedProperties: false }]
  })
  return { ...catalog, components: Object.fromEntries(closed) }
}

function compileBranches(catalog: CatalogJson): CompiledCatalog {
  const doc = closeComponents(catalog)
  const components = isObject(doc.components) ? doc.components : {}
  let ajv: ReturnType<typeof createAjv> | undefined
  const cache = new Map<string, BranchValidator | undefined>()
  const branch = (name: string): BranchValidator | undefined => {
    if (!Object.hasOwn(components, name)) return undefined
    if (!cache.has(name)) {
      if (ajv === undefined) {
        ajv = createAjv()
        ajv.addSchema({ ...doc, $id: CATALOG_PLACEHOLDER_ID })
        ajv.addSchema({ ...commonTypes })
      }
      const fn = ajv.getSchema(`${CATALOG_PLACEHOLDER_ID}#/components/${escapeToken(name)}`)
      cache.set(
        name,
        fn === undefined
          ? undefined
          : (value) => (fn(value) === true ? [] : [...((fn.errors ?? []) as ErrorObject[])])
      )
    }
    return cache.get(name)
  }
  return { doc, componentNames: Object.keys(components).sort(), branch }
}

/** Builds the reusable validation context from components or from a prebuilt catalog. */
export function createAgentValidationContext(
  source: AgentValidationSource
): AgentValidationContext {
  const catalog = "components" in source ? buildCatalog(source.components) : source.catalog
  const bindingMap = "components" in source ? buildBindingMap(source.components) : source.bindingMap
  let validator: A2uiValidator | undefined
  const own = compileBranches(catalog)
  let basic: CompiledCatalog | undefined
  const compiled: CompiledCatalogs = {
    validator: () => {
      validator ??= createValidator({ catalogs: [catalog] })
      return validator
    },
    forCatalogId: (catalogId) => {
      if (catalogId !== BASIC_CATALOG_ID) return own
      basic ??= compileBranches(basicCatalog)
      return basic
    },
  }
  return {
    catalog,
    bindingMap,
    catalogIds: [catalog.catalogId, BASIC_CATALOG_ID],
    compiled,
  }
}

const contextCache = new WeakMap<object, AgentValidationContext>()

function contextOf(opts: AgentValidationOptions): AgentValidationContext {
  if ("context" in opts) return opts.context
  const key = "components" in opts ? opts.components : opts.catalog
  let context = contextCache.get(key)
  if (context === undefined) {
    context = createAgentValidationContext(opts)
    contextCache.set(key, context)
  }
  return context
}

// ---------------------------------------------------------------------------
// Schema helpers (hints)
// ---------------------------------------------------------------------------

function atFragment(doc: unknown, fragment: string): unknown {
  let node = doc
  for (const token of splitPointer(fragment)) {
    if (Array.isArray(node)) node = node[Number(token)]
    else if (isObject(node)) node = node[token]
    else return undefined
  }
  return node
}

function resolveRef(ref: string, doc: CatalogJson): Obj | undefined {
  const hash = ref.indexOf("#")
  const base = hash === -1 ? ref : ref.slice(0, hash)
  const fragment = hash === -1 ? "" : ref.slice(hash + 1)
  const target = base === "" ? doc : base === "common_types.json" ? commonTypes : undefined
  const node = target === undefined ? undefined : atFragment(target, fragment)
  return isObject(node) ? node : undefined
}

/** Last `#/$defs/<Name>` of a `$ref`. */
const refName = (ref: string): string | undefined => /#\/\$defs\/([^/]+)$/.exec(ref)?.[1]

/** Every property schema an object schema declares, through `allOf` and `$ref`. */
function propertiesOf(
  schema: Obj,
  doc: CatalogJson,
  out = new Map<string, Obj>()
): Map<string, Obj> {
  if (typeof schema.$ref === "string") {
    const target = resolveRef(schema.$ref, doc)
    if (target !== undefined && target !== schema) propertiesOf(target, doc, out)
  }
  if (isObject(schema.properties)) {
    for (const [key, value] of Object.entries(schema.properties)) {
      if (!out.has(key)) out.set(key, isObject(value) ? value : {})
    }
  }
  if (Array.isArray(schema.allOf)) {
    for (const member of schema.allOf) if (isObject(member)) propertiesOf(member, doc, out)
  }
  return out
}

/** Candidate schemas for an instance path below a component schema (unions expand). */
function schemasAt(root: Obj, segments: readonly string[], doc: CatalogJson): Obj[] {
  let current: Obj[] = [root]
  for (const segment of segments) {
    const next: Obj[] = []
    const expand = (schema: Obj, depth: number): void => {
      if (depth > 8) return
      if (typeof schema.$ref === "string" && refName(schema.$ref) === undefined) {
        const target = resolveRef(schema.$ref, doc)
        if (target !== undefined) expand(target, depth + 1)
      }
      for (const key of ["anyOf", "oneOf", "allOf"]) {
        const members = schema[key]
        if (Array.isArray(members)) {
          for (const member of members) if (isObject(member)) expand(member, depth + 1)
        }
      }
      const property = propertiesOf(schema, doc).get(segment)
      if (property !== undefined && !/^\d+$/.test(segment)) next.push(property)
      if (/^\d+$/.test(segment) && isObject(schema.items)) next.push(schema.items)
    }
    for (const schema of current) expand(schema, 0)
    current = next
  }
  return current
}

const SHAPES: Readonly<Record<string, string>> = {
  DynamicString:
    'a string, a data binding {"@path": "/..."} or a function call {"@call": "...", "args": {...}}',
  DynamicNumber: 'a number, a data binding {"@path": "/..."} or a function call',
  DynamicBoolean: 'a boolean, a data binding {"@path": "/..."} or a function call',
  DynamicStringList: 'an array of strings, a data binding {"@path": "/..."} or a function call',
  DynamicValue: 'a JSON value, a data binding {"@path": "/..."} or a function call',
  DataBinding: 'a data binding {"@path": "/..."}',
  Action:
    'an action {"event": {"name": "...", "context": {...}}} or {"functionCall": {"@call": "...", "args": {...}}}',
  Child: "a component id string",
  ComponentId: "a component id string",
  ChildList: 'an array of component ids or a template {"componentId": "...", "path": "/..."}',
  FunctionCall: 'a function call {"@call": "...", "args": {...}}',
}

function shapeOf(schemas: readonly Obj[]): string | undefined {
  for (const schema of schemas) {
    const name = typeof schema.$ref === "string" ? refName(schema.$ref) : undefined
    if (name !== undefined && SHAPES[name] !== undefined) return SHAPES[name]
  }
  return undefined
}

const descriptionOf = (schemas: readonly Obj[]): string | undefined =>
  schemas.map((schema) => schema.description).find((d): d is string => typeof d === "string")

// ---------------------------------------------------------------------------
// Ajv error reduction
// ---------------------------------------------------------------------------

const COMPOSITE = new Set(["anyOf", "oneOf", "allOf", "if", "then", "else", "not"])

type Union = { readonly key: string; readonly branch: number }

type Located = {
  readonly error: ErrorObject
  readonly instance: readonly string[]
  /** Set when the schemaPath resolves inside the component schema (not through a $ref). */
  readonly local?: { readonly parent: Obj; readonly unions: readonly Union[] }
}

/** Resolves a local schemaPath and checks that it walks the same instance path as the error. */
function locate(error: ErrorObject, root: Obj): Located {
  const instance = splitPointer(error.instancePath)
  const plain: Located = { error, instance }
  if (!error.schemaPath.startsWith("#/")) return plain
  const tokens = error.schemaPath.slice(2).split("/").map(unescapeToken)
  let node: unknown = root
  let depth = 0
  const unions: Union[] = []
  const schemaTokens: string[] = []
  for (let i = 0; i < tokens.length - 1; i += 1) {
    const token = tokens[i] as string
    if (!isObject(node)) return plain
    schemaTokens.push(token)
    if (token === "properties") {
      const key = tokens[i + 1] as string
      if (instance[depth] !== key) return plain
      const properties = node.properties
      node = isObject(properties) ? properties[key] : undefined
      schemaTokens.push(key)
      depth += 1
      i += 1
    } else if (token === "items") {
      if (!/^\d+$/.test(instance[depth] ?? "")) return plain
      node = node.items
      depth += 1
    } else if (token === "anyOf" || token === "oneOf" || token === "allOf") {
      const index = Number(tokens[i + 1])
      const members = node[token]
      node = Array.isArray(members) ? members[index] : undefined
      if (token !== "allOf") {
        unions.push({
          key: `${instance.slice(0, depth).join("/")}|${schemaTokens.join("/")}`,
          branch: index,
        })
      }
      schemaTokens.push(String(index))
      i += 1
    } else if (token === "if" || token === "then" || token === "else" || token === "not") {
      node = node[token]
    } else {
      return plain
    }
  }
  if (!isObject(node) || depth !== instance.length) return plain
  return { error, instance, local: { parent: node, unions } }
}

/** Keeps, per local union, only the branch with the fewest errors. */
function pruneBranches(errors: readonly Located[]): Located[] {
  const counts = new Map<string, Map<number, number>>()
  for (const { local } of errors) {
    for (const union of local?.unions ?? []) {
      const branches = counts.get(union.key) ?? new Map<number, number>()
      branches.set(union.branch, (branches.get(union.branch) ?? 0) + 1)
      counts.set(union.key, branches)
    }
  }
  const chosen = new Map<string, number>()
  for (const [key, branches] of counts) {
    let best = -1
    let bestCount = Number.POSITIVE_INFINITY
    for (const [branch, count] of [...branches].sort((a, b) => a[0] - b[0])) {
      if (count < bestCount) {
        best = branch
        bestCount = count
      }
    }
    chosen.set(key, best)
  }
  return errors.filter(({ local }) =>
    (local?.unions ?? []).every((union) => chosen.get(union.key) === union.branch)
  )
}

/** Drops errors at a path when more specific errors exist below it. */
function dropShallow(errors: readonly Located[]): Located[] {
  const paths = errors.map(({ error }) => error.instancePath)
  return errors.filter(({ error, local }) => {
    const deeper = paths.some((path) => path.startsWith(`${error.instancePath}/`))
    if (!deeper) return true
    if (COMPOSITE.has(error.keyword) || error.keyword === "type") return false
    return local !== undefined
  })
}

type ComponentScope = {
  readonly base: string
  readonly name: string
  readonly id?: string
  readonly schema: Obj
  readonly doc: CatalogJson
  /** The component definition being validated. */
  readonly value: Obj
}

function finding(
  scope: ComponentScope,
  code: AgentFindingCode,
  path: string,
  message: string,
  hint?: string
): AgentFinding {
  return {
    severity: "error",
    code,
    path,
    component: scope.name,
    ...(scope.id === undefined ? {} : { componentId: scope.id }),
    message,
    ...(hint === undefined ? {} : { hint }),
  }
}

function where(scope: ComponentScope, instance: readonly string[]): string {
  return instance.length === 0 ? scope.name : `${scope.name} ${instance.join(".")}`
}

function unknownPropFinding(
  scope: ComponentScope,
  located: Located,
  prop: string,
  allowed: readonly string[]
): AgentFinding {
  const near = nearestName(prop, allowed)
  const listLabel =
    located.instance.length === 0 ? `Allowed props of ${scope.name}` : "Allowed keys here"
  const hint = `${near === undefined ? "" : `Did you mean "${near}"? `}${listLabel}: ${allowed.join(", ")}.`
  return finding(
    scope,
    AGENT_FINDING_CODES.UNKNOWN_PROP,
    ptr(scope.base, ...located.instance, prop),
    `Unknown prop "${prop}" on ${where(scope, located.instance)}.`,
    hint
  )
}

function reduceErrors(errors: readonly ErrorObject[], scope: ComponentScope): AgentFinding[] {
  const located = dropShallow(pruneBranches(errors.map((error) => locate(error, scope.schema))))
  const groups = new Map<string, Located[]>()
  for (const item of located) {
    const group = groups.get(item.error.instancePath) ?? []
    group.push(item)
    groups.set(item.error.instancePath, group)
  }
  const out: AgentFinding[] = []
  for (const [instancePath, group] of groups) {
    const instance = splitPointer(instancePath)
    const path = ptr(scope.base, ...instance)
    const enums = group.filter(({ error }) => error.keyword === "enum")
    if (enums.length > 0) {
      const allowed = [
        ...new Set(enums.flatMap(({ error }) => (error.params.allowedValues as unknown[]) ?? [])),
      ]
      out.push(
        finding(
          scope,
          AGENT_FINDING_CODES.INVALID_ENUM,
          path,
          `Invalid value ${quote(valueAt(scope, instance))} for ${where(scope, instance)}.`,
          `Allowed values: ${allowed.map(quote).join(", ")}.`
        )
      )
      continue
    }
    const collapse =
      group.some(({ error }) => error.keyword === "type") ||
      group.every(({ local }) => local === undefined)
    if (collapse) {
      out.push(invalidValue(scope, instance, group))
      continue
    }
    for (const item of group) {
      const { error, local } = item
      if (local === undefined || COMPOSITE.has(error.keyword)) continue
      if (error.keyword === "additionalProperties" || error.keyword === "unevaluatedProperties") {
        const prop = String(error.params.additionalProperty ?? error.params.unevaluatedProperty)
        const allowed = [...propertiesOf(local.parent, scope.doc).keys()].sort()
        out.push(unknownPropFinding(scope, item, prop, allowed))
      } else if (error.keyword === "required") {
        const prop = String(error.params.missingProperty)
        const description = propertiesOf(local.parent, scope.doc).get(prop)?.description
        out.push(
          finding(
            scope,
            AGENT_FINDING_CODES.MISSING_REQUIRED_PROP,
            ptr(path, prop),
            `Missing required prop "${prop}" on ${where(scope, instance)}.`,
            `Add "${prop}"${typeof description === "string" ? `: ${description}` : "."}`
          )
        )
      } else {
        out.push(invalidValue(scope, instance, [item]))
      }
    }
  }
  return out
}

const valueAt = (scope: ComponentScope, instance: readonly string[]): unknown =>
  atFragment(scope.value, ptr("", ...instance))

function invalidValue(
  scope: ComponentScope,
  instance: readonly string[],
  group: readonly Located[]
): AgentFinding {
  const schemas = schemasAt(scope.schema, instance, scope.doc)
  const types = [
    ...new Set(
      group
        .filter(({ error }) => error.keyword === "type")
        .map(({ error }) => String(error.params.type))
    ),
  ]
  const first = group.find(({ error }) => !COMPOSITE.has(error.keyword))?.error ?? group[0]?.error
  const expected =
    shapeOf(schemas) ??
    (types.length > 0 ? types.join(" or ") : undefined) ??
    (first?.keyword === "const" ? quote(first.params.allowedValue) : undefined)
  const detail = expected === undefined ? (first?.message ?? "is invalid") : `expected ${expected}`
  const description = descriptionOf(schemas)
  return finding(
    scope,
    AGENT_FINDING_CODES.INVALID_VALUE,
    ptr(scope.base, ...instance),
    `Invalid value for ${where(scope, instance)}: ${detail}.`,
    description
  )
}

// ---------------------------------------------------------------------------
// Input shape and JSON parse
// ---------------------------------------------------------------------------

type Messages = {
  readonly items: readonly unknown[]
  readonly base: string
  readonly single: boolean
}

function lineColumn(text: string, position: number): { line: number; column: number } {
  const before = text.slice(0, Math.max(0, Math.min(position, text.length)))
  const lines = before.split("\n")
  return { line: lines.length, column: (lines[lines.length - 1]?.length ?? 0) + 1 }
}

function parseJson(text: string): { value: unknown } | { error: AgentFinding } {
  try {
    return { value: JSON.parse(text) as unknown }
  } catch (cause) {
    const raw = cause instanceof Error ? cause.message : String(cause)
    const match = /position (\d+)/.exec(raw)
    const { line, column } = lineColumn(text, match ? Number(match[1]) : text.length)
    const reason = raw
      .replace(/\s*\(line \d+ column \d+\)/, "")
      .replace(/ in JSON at position \d+/, "")
    return {
      error: {
        severity: "error",
        code: AGENT_FINDING_CODES.INVALID_JSON,
        path: "",
        message: `Invalid JSON at line ${line}, column ${column}: ${reason}.`,
        hint: "Send plain JSON: double-quoted keys and strings, no trailing commas, no comments.",
      },
    }
  }
}

function messagesOf(input: unknown): Messages | AgentFinding {
  if (Array.isArray(input)) return { items: input, base: "", single: false }
  if (isObject(input) && Array.isArray(input.messages)) {
    return { items: input.messages, base: "/messages", single: false }
  }
  if (isObject(input)) return { items: [input], base: "", single: true }
  return {
    severity: "error",
    code: AGENT_FINDING_CODES.INVALID_INPUT,
    path: "",
    message: 'Input must be an array of server messages, {"messages": [...]} or one message.',
    hint: 'Wrap the messages in an array: [{"version": "1.0", "createSurface": {...}}, ...].',
  }
}

// ---------------------------------------------------------------------------
// Surfaces
// ---------------------------------------------------------------------------

type ComponentAt = {
  readonly def: ComponentDef
  readonly path: string
}

type Surface = {
  catalogId: string
  readonly components: Map<string, ComponentAt>
  lastComponentsPath?: string
  dataModel: JsonValue | undefined
}

function kindOf(message: unknown): string | undefined {
  if (!isObject(message)) return undefined
  return AGENT_TO_RENDERER_KINDS.find((kind) => isObject(message[kind]))
}

function surfaceIdOf(message: unknown): string | undefined {
  const kind = kindOf(message)
  if (kind === undefined || !isObject(message)) return undefined
  const payload = message[kind]
  return isObject(payload) && typeof payload.surfaceId === "string" ? payload.surfaceId : undefined
}

/** The payload that carries components: `updateComponents`, or an inline `createSurface`. */
function componentsPayload(
  message: unknown
):
  | { readonly kind: string; readonly payload: Obj; readonly components: readonly unknown[] }
  | undefined {
  const kind = kindOf(message)
  if (kind !== "createSurface" && kind !== "updateComponents") return undefined
  const payload = (message as Obj)[kind] as Obj
  return Array.isArray(payload.components)
    ? { kind, payload, components: payload.components }
    : undefined
}

// ---------------------------------------------------------------------------
// Step 2: schema
// ---------------------------------------------------------------------------

function unknownComponent(
  compiled: CompiledCatalog,
  path: string,
  def: Obj,
  name: string
): AgentFinding {
  const near = nearestName(name, compiled.componentNames)
  return {
    severity: "error",
    code: AGENT_FINDING_CODES.UNKNOWN_COMPONENT,
    path: ptr(path, "component"),
    component: name,
    ...(typeof def.id === "string" ? { componentId: def.id } : {}),
    message: `Unknown component "${name}" in catalog ${compiled.doc.catalogId}.`,
    hint:
      near === undefined
        ? `Available components: ${compiled.componentNames.join(", ")}.`
        : `Did you mean "${near}"?`,
  }
}

function componentFindings(compiled: CompiledCatalog, path: string, def: unknown): AgentFinding[] {
  if (!isObject(def)) {
    return [
      {
        severity: "error",
        code: AGENT_FINDING_CODES.INVALID_VALUE,
        path,
        message: "A component must be an object with id and component.",
        hint: 'Example: {"id": "root", "component": "Text", "text": "Hello"}.',
      },
    ]
  }
  const name = def.component
  if (typeof name !== "string") {
    return [
      {
        severity: "error",
        code:
          name === undefined
            ? AGENT_FINDING_CODES.MISSING_REQUIRED_PROP
            : AGENT_FINDING_CODES.INVALID_VALUE,
        path: ptr(path, "component"),
        ...(typeof def.id === "string" ? { componentId: def.id } : {}),
        message: 'Every component needs "component", the name of a catalog component.',
        hint: `Available components: ${compiled.componentNames.join(", ")}.`,
      },
    ]
  }
  const branch = compiled.branch(name)
  const schema = isObject(compiled.doc.components)
    ? (compiled.doc.components as Obj)[name]
    : undefined
  if (branch === undefined || !isObject(schema))
    return [unknownComponent(compiled, path, def, name)]
  const errors = branch(def)
  if (errors.length === 0) return []
  const scope: ComponentScope = {
    base: path,
    name,
    ...(typeof def.id === "string" ? { id: def.id } : {}),
    schema,
    doc: compiled.doc,
    value: def,
  }
  return reduceErrors(errors, scope)
}

/** The catalog a component names, else the surface's. */
const catalogIdOf = (def: unknown, surfaceCatalogId: string): string =>
  isObject(def) && typeof def["@catalogId"] === "string" ? def["@catalogId"] : surfaceCatalogId

function envelopeFinding(
  message: unknown,
  path: string,
  result: { readonly message: string; readonly path?: string }
): AgentFinding {
  const kind = kindOf(message)
  const keys = isObject(message) ? Object.keys(message).filter((key) => key !== "version") : []
  const unknownKind = kind === undefined ? keys[0] : undefined
  const near =
    unknownKind === undefined ? undefined : nearestName(unknownKind, AGENT_TO_RENDERER_KINDS)
  const kinds = AGENT_TO_RENDERER_KINDS.join(", ")
  const hint =
    near !== undefined
      ? `Did you mean "${near}"? A message has "version" and exactly one of ${kinds}.`
      : kind === undefined
        ? `A message has "version": "1.0" and exactly one of ${kinds}.`
        : undefined
  const sub = result.path === undefined || result.path === "/" ? "" : result.path
  return {
    severity: "error",
    code: AGENT_FINDING_CODES.SCHEMA_INVALID,
    path: path + sub,
    message: result.message,
    ...(hint === undefined ? {} : { hint }),
  }
}

function schemaFindings(
  message: unknown,
  path: string,
  catalogId: string,
  context: AgentValidationContext
): AgentFinding[] {
  const validator = context.compiled.validator()
  const result = validator.validateServerMessage(message, catalogId)
  if (result.valid) return []
  const out: AgentFinding[] = []
  const carrier = componentsPayload(message)
  let envelope: unknown = message
  if (carrier !== undefined) {
    const { kind, payload, components } = carrier
    const { surfaceId } = payload
    components.forEach((def, index) => {
      const at = ptr(path, kind, "components", index)
      const alone = validator.validateServerMessageByComponent(
        { version: PROTOCOL_VERSION, updateComponents: { surfaceId, components: [def] } },
        catalogId
      )
      if (alone.valid) return
      if (alone.code === ERROR_CODES.CATALOG_NOT_FOUND) {
        out.push({
          severity: "error",
          code: AGENT_FINDING_CODES.UNKNOWN_CATALOG,
          path: at + alone.path.replace("/updateComponents/components/0", ""),
          ...(isObject(def) && typeof def.component === "string"
            ? { component: def.component }
            : {}),
          ...(isObject(def) && typeof def.id === "string" ? { componentId: def.id } : {}),
          message: alone.message,
          hint: `Supported catalogIds: ${context.catalogIds.join(", ")}.`,
        })
        return
      }
      const own = context.compiled.forCatalogId(catalogIdOf(def, catalogId))
      out.push(...componentFindings(own, at, def))
    })
    if (out.length > 0) {
      // Re-check the envelope with valid placeholder components so its own errors still show.
      const placeholders = components.map((def, index) => ({
        id: isObject(def) && typeof def.id === "string" ? def.id : `c${index}`,
        component: "Text",
        text: "",
        // A surface without a catalog needs one named here.
        ...(catalogId === "" ? { "@catalogId": BASIC_CATALOG_ID } : {}),
      }))
      envelope = { ...(message as Obj), [kind]: { ...payload, components: placeholders } }
    }
  }
  const rest = envelope === message ? result : validator.validateServerMessage(envelope, catalogId)
  if (!rest.valid) out.push(envelopeFinding(message, path, rest))
  return out
}

// ---------------------------------------------------------------------------
// Step 3: topology
// ---------------------------------------------------------------------------

/** Child references of our catalog, read from the binding map (`childId` and `childList`). */
export function bindingMapChildRefs(map: BindingMap): ChildRefs {
  const collect = (
    node: unknown,
    segments: readonly string[],
    at: readonly string[],
    kind: "childId" | "childList",
    refs: ChildRef[]
  ): void => {
    const [head, ...tail] = segments
    if (head === undefined) {
      if (kind === "childId") {
        if (typeof node === "string") refs.push({ id: node, at: ptr("", ...at) })
      } else if (Array.isArray(node)) {
        node.forEach((item: unknown, index) => {
          if (typeof item === "string") refs.push({ id: item, at: ptr("", ...at, index) })
        })
      } else if (isObject(node) && typeof node.componentId === "string") {
        refs.push({
          id: node.componentId,
          at: ptr("", ...at, "componentId"),
          template: { path: node.path },
        })
      }
      return
    }
    if (head === ARRAY_WILDCARD) {
      if (Array.isArray(node)) {
        node.forEach((item: unknown, index) => {
          collect(item, tail, [...at, String(index)], kind, refs)
        })
      }
      return
    }
    if (isObject(node)) collect(node[head], tail, [...at, head], kind, refs)
  }
  return (def) => {
    const refs: ChildRef[] = []
    for (const binding of bindingsFor(map, def.component)) {
      if (binding.kind === "childId" || binding.kind === "childList") {
        collect(def, binding.path.split("."), [], binding.kind, refs)
      }
    }
    return refs
  }
}

const INTEGRITY_HINTS: Readonly<Record<IntegrityIssueCode, string>> = {
  MISSING_ROOT: 'Add a component with "id": "root"; the surface renders from it.',
  MULTIPLE_ROOTS: 'Define "root" once per message.',
  DUPLICATE_ID: "Give every component in one message a unique id.",
  CYCLE: "A component must not contain itself; remove the reference back to an ancestor.",
  DANGLING_REFERENCE: "Define the referenced component on the surface or fix the id.",
  ORPHAN: "Reference the component from a parent (child, children, content, ...) or remove it.",
  TEMPLATE_MISSING_PATH: 'Add the data path: {"componentId": "item", "path": "/items"}.',
  COMPONENT_DEPTH_EXCEEDED: "Flatten the component tree.",
  DATA_MODEL_DEPTH_EXCEEDED: "Flatten the data model value.",
  FUNCTION_CALL_DEPTH_EXCEEDED: "Nest at most 50 function calls.",
  INVALID_PATH: 'Escape "~" as "~0" and "/" inside a key as "~1" (RFC 6901).',
  INVALID_RESERVED_KEY: 'A single "@" is reserved; write "@@key" for a literal key.',
  SURFACE_ID_REUSED: "Delete the surface before creating it again, or use a new surfaceId.",
  PREFIXED_PATH: 'Use "path", not "@path", in a child list template and in updateDataModel.',
  INVALID_IDENTIFIER: 'Use a Unicode identifier such as "user_card" (letters, digits, "_").',
}

function integrityFinding(
  issue: IntegrityIssue,
  path: string,
  component: string | undefined
): AgentFinding {
  return {
    severity: "error",
    code: issue.code,
    path,
    ...(component === undefined ? {} : { component }),
    ...(issue.componentId === null ? {} : { componentId: issue.componentId }),
    message: issue.message,
    hint: INTEGRITY_HINTS[issue.code],
  }
}

const COMPOSITION_HINTS: Readonly<Record<CompositionIssue["code"], string>> = {
  UNALLOWED_PARENT:
    'Move the component under an allowed parent ("Surface" is the parent of the component "root").',
  UNALLOWED_CHILD: "Reference only components of the allowed types.",
}

function compositionFindings(surface: Surface, validator: A2uiValidator): AgentFinding[] {
  const defs = [...surface.components.values()].map((entry) => entry.def)
  const { catalogId } = surface
  return validator.checkComposition(defs, { catalogId, components: [] }).map((issue) => {
    const entry = surface.components.get(issue.componentId)
    return {
      severity: "error",
      code: issue.code,
      path: entry?.path ?? "",
      ...(entry === undefined ? {} : { component: entry.def.component }),
      componentId: issue.componentId,
      message: issue.message,
      hint: COMPOSITION_HINTS[issue.code],
    }
  })
}

function messageIntegrity(message: unknown, path: string): AgentFinding[] {
  const { kind = "updateComponents", components = [] } = componentsPayload(message) ?? {}
  const dataKind = kindOf(message) === "createSurface" ? "createSurface" : "updateDataModel"
  return checkMessageIntegrity(message).map((issue) => {
    if (issue.componentId === null) {
      return integrityFinding(issue, ptr(path, dataKind), undefined)
    }
    const indices = components
      .map((def, index) => (isObject(def) && def.id === issue.componentId ? index : -1))
      .filter((index) => index !== -1)
    const duplicate = issue.code === "DUPLICATE_ID" || issue.code === "MULTIPLE_ROOTS"
    const index = duplicate ? indices[indices.length - 1] : indices[0]
    const def = index === undefined ? undefined : components[index]
    return integrityFinding(
      issue,
      index === undefined ? ptr(path, kind) : ptr(path, kind, "components", index),
      isObject(def) && typeof def.component === "string" ? def.component : undefined
    )
  })
}

// ---------------------------------------------------------------------------
// Step 4: lint (warnings)
// ---------------------------------------------------------------------------

/**
 * C2 item actions and the collection prop they resolve against (architecture §4.6, R13).
 * An action is a top-level prop or the binding-map form `<arrayProp>.*.<member>`.
 */
const COLLECTION_ACTIONS: readonly {
  readonly component: string
  readonly collection: string
  readonly actions: readonly string[]
}[] = [
  {
    component: "Table",
    collection: "rows",
    actions: ["rowAction", "rowActions.*.action", "rowMenuAction"],
  },
  { component: "Kanban", collection: "cards", actions: ["moveAction", "openAction"] },
  { component: "Calendar", collection: "events", actions: ["openAction"] },
  { component: "Sidebar", collection: "items", actions: ["navigateAction"] },
]

/** C1 two-way bound props (catalog.md "2W"): a literal value is never written anywhere. */
const OUTPUT_PROPS: Readonly<Record<string, readonly string[]>> = {
  Accordion: ["value"],
  AddressAutocomplete: ["value"],
  AppShell: ["sidebarOpen", "sidebarCollapsed", "sidePanelOpen", "sidePanelWidth"],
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
  Table: ["selection", "query", "columnLayout"],
  Tabs: ["value"],
  TextField: ["value"],
  Toaster: ["items"],
  Window: ["open", "state"],
}

/** A date-time without `Z` or `±hh:mm` (D17 requires the local offset). */
const NAIVE_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/

function warning(
  at: ComponentAt,
  code: AgentFindingCode,
  path: string,
  message: string,
  hint: string
): AgentFinding {
  return {
    severity: "warning",
    code,
    path,
    component: at.def.component,
    componentId: at.def.id,
    message,
    hint,
  }
}

/** Pointers of the action `action` set on `def`: a top-level prop or `<arrayProp>.*.<member>`. */
function itemActionPaths(def: ComponentDef, action: string, path: string): string[] {
  const [arrayProp = action, wildcard, member] = action.split(".")
  if (wildcard === undefined) return def[action] === undefined ? [] : [ptr(path, action)]
  const items = def[arrayProp]
  if (wildcard !== "*" || member === undefined || !Array.isArray(items)) return []
  return items.flatMap((item, i) =>
    isObject(item) && item[member] !== undefined ? [ptr(path, arrayProp, i, member)] : []
  )
}

function lintComponent(at: ComponentAt, surface: Surface, map: BindingMap): AgentFinding[] {
  const { def, path } = at
  const name = def.component
  const out: AgentFinding[] = []
  for (const rule of COLLECTION_ACTIONS) {
    if (rule.component !== name) continue
    const collection = def[rule.collection]
    if (collection === undefined || isDataBinding(collection)) continue
    const actions = pathsOfKind(map, name, "action")
    for (const action of rule.actions) {
      if (!actions.includes(action)) continue
      for (const pointer of itemActionPaths(def, action, path)) {
        out.push(
          warning(
            at,
            AGENT_FINDING_CODES.COLLECTION_ACTION_LITERAL,
            pointer,
            `${name}.${action} is an item action, but "${rule.collection}" is a literal list; relative paths in its context resolve to nothing (C2, R13).`,
            `Put the list into the data model with updateDataModel and bind it: "${rule.collection}": ${bindingText(`/${rule.collection}`)}. Then ${bindingText("id")} in the action context reads the clicked item.`
          )
        )
      }
    }
  }
  const dynamic = pathsOfKind(map, name, "dynamic")
  for (const prop of OUTPUT_PROPS[name] ?? []) {
    const value = def[prop]
    if (value === undefined || isDataBinding(value) || !dynamic.includes(prop)) continue
    out.push(
      warning(
        at,
        AGENT_FINDING_CODES.OUTPUT_PROP_LITERAL,
        ptr(path, prop),
        `${name}.${prop} is a two-way output, but it is set to a literal, so user changes are not written anywhere (C1).`,
        `Bind it to a data path: "${prop}": ${bindingText(`/ui/${def.id}/${prop}`)}, and set the initial value with updateDataModel.`
      )
    )
  }
  if (name === "Modal" && typeof def.trigger !== "string") {
    out.push(
      warning(
        at,
        AGENT_FINDING_CODES.MODAL_WITHOUT_TRIGGER,
        path,
        "Modal has no trigger; a Modal only opens from its trigger button (D23).",
        `For a dialog the agent opens, use Window with "modal": true and a bound "open": {"id": "dialog", "component": "Window", "modal": true, "open": ${bindingText("/ui/dialogOpen")}, "title": "...", "child": "..."}.`
      )
    )
  }
  if (name === "DateTimeInput" && def.enableDate === true && def.enableTime === true) {
    for (const prop of ["value", "min", "max"]) {
      const raw = def[prop]
      let value: unknown = raw
      let source = "literal"
      const bound = isDataBinding(raw) ? raw["@path"] : undefined
      if (bound?.startsWith("/")) {
        source = `data path ${bound}`
        try {
          value = getAtPath(surface.dataModel, bound)
        } catch {
          value = undefined
        }
      }
      if (typeof value !== "string" || !NAIVE_DATE_TIME.test(value)) continue
      out.push(
        warning(
          at,
          AGENT_FINDING_CODES.DATE_WITHOUT_OFFSET,
          ptr(path, prop),
          `DateTimeInput.${prop} (${source}) is the date-time ${quote(value)} without an offset; date-time mode needs local time with an offset (D17).`,
          `Add the local offset, for example ${quote(`${value.slice(0, 19).padEnd(19, ":00")}+02:00`)}.`
        )
      )
    }
  }
  return out
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

const dedupe = (findings: readonly AgentFinding[]): AgentFinding[] => {
  const seen = new Set<string>()
  return findings.filter((item) => {
    const key = `${item.severity}|${item.code}|${item.path}|${item.message}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

function applyDataModel(surface: Surface, payload: Obj): void {
  const path = typeof payload.path === "string" ? payload.path : "/"
  try {
    surface.dataModel =
      payload.value === undefined || payload.value === null
        ? deleteAtPath(surface.dataModel, path)
        : setAtPath(surface.dataModel, path, payload.value as JsonValue)
  } catch {
    // An invalid path is reported by the integrity step; the lint keeps the previous model.
  }
}

/**
 * Validates agent output for the TSWebUI catalog. `input` is parsed JSON or JSON text (a
 * string is parsed first): an array of server messages, `{"messages": [...]}` or one message.
 * Returns errors (schema, catalog, topology) and warnings (catalog lint), deduplicated, in check
 * order. Deterministic; never throws on bad input.
 */
export function validateAgentMessages(
  input: unknown,
  opts: AgentValidationOptions
): AgentFinding[] {
  const context = contextOf(opts)
  let value = input
  if (typeof input === "string") {
    const parsed = parseJson(input)
    if ("error" in parsed) return [parsed.error]
    value = parsed.value
  }
  const messages = messagesOf(value)
  if (!("items" in messages)) return [messages]

  const schemaOut: AgentFinding[] = []
  const topologyOut: AgentFinding[] = []
  const lintOut: AgentFinding[] = []
  const surfaces = new Map<string, Surface>()
  const defaultCatalogId = context.catalog.catalogId

  const finalize = (surface: Surface): void => {
    const entries = [...surface.components.values()]
    if (surface.lastComponentsPath !== undefined) {
      const ownRefs = bindingMapChildRefs(context.bindingMap)
      const refs: ChildRefs = (def) =>
        (catalogIdOf(def, surface.catalogId) === BASIC_CATALOG_ID ? basicChildRefs : ownRefs)(def)
      const issues = checkTopology(
        entries.map((entry) => entry.def),
        refs
      )
      for (const issue of issues) {
        const entry =
          issue.componentId === null ? undefined : surface.components.get(issue.componentId)
        topologyOut.push(
          integrityFinding(issue, entry?.path ?? surface.lastComponentsPath, entry?.def.component)
        )
      }
      topologyOut.push(...compositionFindings(surface, context.compiled.validator()))
    }
    for (const entry of entries) lintOut.push(...lintComponent(entry, surface, context.bindingMap))
  }

  const surfaceFor = (surfaceId: string): Surface => {
    let surface = surfaces.get(surfaceId)
    if (surface === undefined) {
      surface = {
        catalogId: defaultCatalogId,
        components: new Map(),
        dataModel: undefined,
      }
      surfaces.set(surfaceId, surface)
    }
    return surface
  }

  messages.items.forEach((message, index) => {
    const path = messages.single ? messages.base : ptr(messages.base, index)
    const kind = kindOf(message)
    const surfaceId = surfaceIdOf(message)
    const payload = kind !== undefined && isObject(message) ? (message[kind] as Obj) : undefined
    if (kind === "createSurface" && payload !== undefined && surfaceId !== undefined) {
      const previous = surfaces.get(surfaceId)
      if (previous !== undefined) finalize(previous)
      // "" is a surface without a catalog: every component and call names its own.
      let catalogId = typeof payload.catalogId === "string" ? payload.catalogId : ""
      if (payload.catalogId !== undefined && !context.catalogIds.includes(catalogId)) {
        schemaOut.push({
          severity: "error",
          code: AGENT_FINDING_CODES.UNKNOWN_CATALOG,
          path: ptr(path, "createSurface", "catalogId"),
          message: `Unknown catalogId ${quote(payload.catalogId)}.`,
          hint: `Use ${TSWEBUI_CATALOG_ID}. Supported catalogIds: ${context.catalogIds.join(", ")}.`,
        })
        catalogId = defaultCatalogId
      }
      surfaces.set(surfaceId, {
        catalogId,
        components: new Map(),
        dataModel: isObject(payload.dataModel) ? (payload.dataModel as JsonObject) : undefined,
      })
    }
    const surface = surfaceId === undefined ? undefined : surfaceFor(surfaceId)
    schemaOut.push(
      ...schemaFindings(message, path, surface?.catalogId ?? defaultCatalogId, context)
    )
    topologyOut.push(...messageIntegrity(message, path))
    if (surface === undefined || payload === undefined || surfaceId === undefined) return
    const carrier = componentsPayload(message)
    if (carrier !== undefined) {
      carrier.components.forEach((def, position) => {
        if (isObject(def) && typeof def.id === "string" && typeof def.component === "string") {
          surface.components.set(def.id, {
            def: def as ComponentDef,
            path: ptr(path, carrier.kind, "components", position),
          })
        }
      })
      surface.lastComponentsPath = ptr(path, carrier.kind, "components")
    } else if (kind === "updateDataModel") {
      applyDataModel(surface, payload)
    } else if (kind === "deleteSurface") {
      finalize(surface)
      surfaces.delete(surfaceId)
    }
  })
  for (const surface of surfaces.values()) finalize(surface)
  return dedupe([...schemaOut, ...topologyOut, ...lintOut])
}

/** True when any finding is an error (warnings do not fail validation). */
export const hasErrors = (findings: readonly AgentFinding[]): boolean =>
  findings.some((item) => item.severity === "error")

/** One line per finding plus an indented hint line, and a summary line. */
export function formatFindings(findings: readonly AgentFinding[]): string {
  const lines: string[] = []
  for (const item of findings) {
    const subject =
      item.component === undefined
        ? ""
        : ` [${item.component}${item.componentId === undefined ? "" : `#${item.componentId}`}]`
    lines.push(`${item.severity} ${item.code} ${item.path || "/"}${subject}: ${item.message}`)
    if (item.hint !== undefined) lines.push(`  hint: ${item.hint}`)
  }
  const errors = findings.filter((item) => item.severity === "error").length
  const warnings = findings.length - errors
  lines.push(
    `${errors} error${errors === 1 ? "" : "s"}, ${warnings} warning${warnings === 1 ? "" : "s"}`
  )
  return `${lines.join("\n")}\n`
}
