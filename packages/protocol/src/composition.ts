/**
 * Composition constraints of a catalog (protocol "Composition validation rules", VD10): the
 * `allowedParents` and `allowedChildren` of a component type. They are not JSON Schema, so they are
 * checked after it, on the surface's components with the message's applied on top. Loads no schema.
 */
import { ERROR_CODES } from "./errors"
import { ROOT_COMPONENT_ID } from "./integrity"
import { formatPointer } from "./pointer"

/** The reserved type name of the surface itself, the parent of its `root` component. */
export const SURFACE_COMPONENT = "Surface"

export type CompositionIssue = {
  readonly code: typeof ERROR_CODES.UNALLOWED_PARENT | typeof ERROR_CODES.UNALLOWED_CHILD
  /** The component the issue belongs to: the child, or the container for `UNALLOWED_CHILD`. */
  readonly componentId: string
  /** JSON Pointer relative to the component list of the message. */
  readonly path: string
  readonly message: string
}

type Obj = { readonly [key: string]: unknown }

/** A component in wire form, with the fields the check reads. */
export type ComposedComponent = Obj & { readonly id: string; readonly component: string }

/** The catalog schema of a component; undefined for an unknown component or catalog. */
export type ComponentSchemaOf = (component: ComposedComponent) => unknown

const isObject = (value: unknown): value is Obj =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const isComponent = (value: unknown): value is ComposedComponent =>
  isObject(value) && typeof value.id === "string" && typeof value.component === "string"

/** Where a schema keeps component references: in the value itself, its properties or its items. */
type Slots = {
  child?: boolean
  list?: boolean
  properties?: Map<string, Slots>
  items?: Slots
}

const COMBINATORS = ["allOf", "anyOf", "oneOf"] as const

/** Adds the references below `schema` to `slots`; true when there are any. */
function addSlots(schema: unknown, slots: Slots, top = false): boolean {
  if (!isObject(schema)) return false
  let found = false
  if (typeof schema.$ref === "string") {
    if (/\/(Child|ComponentId)$/.test(schema.$ref)) slots.child = found = true
    else if (schema.$ref.endsWith("/ChildList")) slots.list = found = true
  }
  if (isObject(schema.properties)) {
    for (const [key, property] of Object.entries(schema.properties)) {
      // The component's own id is no reference.
      if (top && key === "id") continue
      const inner = slots.properties?.get(key) ?? {}
      if (!addSlots(property, inner)) continue
      slots.properties ??= new Map()
      slots.properties.set(key, inner)
      found = true
    }
  }
  if (schema.items !== undefined) {
    const inner = slots.items ?? {}
    if (addSlots(schema.items, inner)) {
      slots.items = inner
      found = true
    }
  }
  for (const key of COMBINATORS) {
    const members = schema[key]
    if (!Array.isArray(members)) continue
    for (const member of members) if (addSlots(member, slots, top)) found = true
  }
  return found
}

const slotsCache = new WeakMap<object, Slots>()

function slotsOf(schema: Obj): Slots {
  let slots = slotsCache.get(schema)
  if (slots === undefined) {
    slots = {}
    addSlots(schema, slots, true)
    slotsCache.set(schema, slots)
  }
  return slots
}

type Reference = { readonly id: string; readonly at: readonly string[] }

function* referencesIn(value: unknown, slots: Slots, at: readonly string[]): Generator<Reference> {
  if (slots.child === true && typeof value === "string") yield { id: value, at }
  if (Array.isArray(value)) {
    const { items } = slots
    for (const [i, item] of value.entries()) {
      const here = [...at, String(i)]
      if (slots.list === true && typeof item === "string") yield { id: item, at: here }
      else if (items !== undefined) yield* referencesIn(item, items, here)
    }
  } else if (isObject(value)) {
    if (slots.list === true && typeof value.componentId === "string") {
      yield { id: value.componentId, at: [...at, "componentId"] }
    }
    for (const [key, inner] of slots.properties ?? []) {
      if (Object.hasOwn(value, key)) yield* referencesIn(value[key], inner, [...at, key])
    }
  }
}

/** A constraint list; undefined when the type has none. */
const namesOf = (schema: unknown, key: "allowedParents" | "allowedChildren") => {
  const names = isObject(schema) ? schema[key] : undefined
  return Array.isArray(names) ? (names as readonly unknown[]) : undefined
}

/** True when a component schema restricts its parents or its children. */
export const hasConstraints = (schema: unknown): boolean =>
  namesOf(schema, "allowedParents") !== undefined ||
  namesOf(schema, "allowedChildren") !== undefined

const listed = (names: readonly unknown[]): string =>
  `[${names.map((name) => `'${String(name)}'`).join(", ")}]`

/**
 * The violations a message causes: `components` is its component list, `existing` the surface's
 * components before it. Only a pair with a component of the message is reported. Every parent of a
 * component is checked, in surface order; the component `root` also has the parent `Surface`. A
 * reference to a component that has not arrived is ignored.
 */
export function checkComposition(
  components: readonly unknown[],
  existing: Iterable<unknown>,
  schemaOf: ComponentSchemaOf
): readonly CompositionIssue[] {
  const merged = new Map<string, ComposedComponent>()
  for (const component of existing) if (isComponent(component)) merged.set(component.id, component)
  /** The index of each component of the message. */
  const changed = new Map<string, number>()
  let restricted = false
  for (const [i, component] of components.entries()) {
    if (!isComponent(component)) continue
    merged.set(component.id, component)
    changed.set(component.id, i)
    restricted ||= namesOf(schemaOf(component), "allowedParents") !== undefined
  }
  const issues: CompositionIssue[] = []
  const unallowedParent = (
    child: ComposedComponent,
    parent: { readonly id: string; readonly component: string },
    allowed: readonly unknown[],
    path: string
  ): void => {
    issues.push({
      code: ERROR_CODES.UNALLOWED_PARENT,
      componentId: child.id,
      path,
      message: `Component '${child.id}' (${child.component}) cannot be placed under parent '${parent.id}' (${parent.component}). Allowed parents: ${listed(allowed)}.`,
    })
  }

  const root = merged.get(ROOT_COMPONENT_ID)
  const rootIndex = changed.get(ROOT_COMPONENT_ID)
  if (root !== undefined && rootIndex !== undefined) {
    const allowed = namesOf(schemaOf(root), "allowedParents")
    if (allowed !== undefined && !allowed.includes(SURFACE_COMPONENT)) {
      const surface = { id: SURFACE_COMPONENT, component: SURFACE_COMPONENT }
      unallowedParent(root, surface, allowed, `/${rootIndex}`)
    }
  }

  for (const parent of merged.values()) {
    const parentIndex = changed.get(parent.id)
    const schema = schemaOf(parent)
    if (!isObject(schema)) continue
    const allowedChildren = namesOf(schema, "allowedChildren")
    if (parentIndex === undefined && allowedChildren === undefined && !restricted) continue
    for (const { id, at } of referencesIn(parent, slotsOf(schema), [])) {
      const child = merged.get(id)
      const childIndex = changed.get(id)
      if (child === undefined || (parentIndex === undefined && childIndex === undefined)) continue
      const reference =
        parentIndex === undefined ? undefined : formatPointer([String(parentIndex), ...at])
      const own = childIndex === undefined ? undefined : `/${childIndex}`
      const allowedParents = namesOf(schemaOf(child), "allowedParents")
      if (allowedParents !== undefined && !allowedParents.includes(parent.component)) {
        unallowedParent(child, parent, allowedParents, own ?? reference ?? "")
      }
      if (allowedChildren !== undefined && !allowedChildren.includes(child.component)) {
        issues.push({
          code: ERROR_CODES.UNALLOWED_CHILD,
          componentId: parent.id,
          path: reference ?? own ?? "",
          message: `Container '${parent.id}' (${parent.component}) cannot contain child '${child.id}' (${child.component}). Allowed children: ${listed(allowedChildren)}.`,
        })
      }
    }
  }
  return issues
}
