/**
 * Binding map: for every component type, the prop paths and their kind (architecture.md §3.4,
 * AD11). Resolution is schema-driven: only `dynamic` paths are resolved, `action` paths resolve at
 * dispatch, `checks` have their own engine, `childId`/`childList` are structure and `literal`
 * stays raw. The catalog generates the map with `buildBindingMap()`; this module
 * only defines the shape and small pure helpers. DOM-free and React-free.
 */

export const PROP_KINDS = [
  "dynamic",
  "action",
  "checks",
  "childId",
  "childList",
  "literal",
] as const

export type PropKind = (typeof PROP_KINDS)[number]

/** One prop path of a component; `path` is dot-separated from the def root, `*` = every array item (`options.*.label`). */
export interface PropBinding {
  readonly path: string
  readonly kind: PropKind
}

/** Per component type (`ComponentDef.component`), its prop paths. */
export type BindingMap = Readonly<Record<string, readonly PropBinding[]>>

/** Path segment that stands for every item of an array. */
export const ARRAY_WILDCARD = "*"

/** Root segments that are structure of every def, never props. */
const RESERVED_ROOTS: readonly string[] = ["id", "component"]

/** An invalid binding map or prop path. */
export class BindingMapError extends Error {
  override readonly name = "BindingMapError"
}

export function isPropKind(value: unknown): value is PropKind {
  return typeof value === "string" && (PROP_KINDS as readonly string[]).includes(value)
}

/** Splits `options.*.label` into segments; throws BindingMapError on an empty path or an empty segment. */
export function parsePropPath(path: string): readonly string[] {
  if (path === "") throw new BindingMapError("Empty prop path")
  const segments = path.split(".")
  if (segments.some((segment) => segment === "")) {
    throw new BindingMapError(`Empty segment in prop path '${path}'`)
  }
  return segments
}

/**
 * Validates and freezes a map: known kinds, valid paths, no duplicate path within one component,
 * no `id`/`component` root segment. Throws BindingMapError.
 */
export function defineBindingMap(
  map: Readonly<Record<string, readonly PropBinding[]>>
): BindingMap {
  // Entries + fromEntries define own keys, so a `__proto__` component name cannot set the prototype.
  const result: [string, readonly PropBinding[]][] = []
  for (const [component, bindings] of Object.entries(map)) {
    const seen = new Set<string>()
    for (const binding of bindings) {
      if (!isPropKind(binding.kind)) {
        throw new BindingMapError(`Unknown prop kind '${String(binding.kind)}' in ${component}`)
      }
      const [root] = parsePropPath(binding.path)
      if (root !== undefined && RESERVED_ROOTS.includes(root)) {
        throw new BindingMapError(`Reserved prop path '${binding.path}' in ${component}`)
      }
      if (seen.has(binding.path)) {
        throw new BindingMapError(`Duplicate prop path '${binding.path}' in ${component}`)
      }
      seen.add(binding.path)
    }
    result.push([
      component,
      Object.freeze(bindings.map((b) => Object.freeze({ path: b.path, kind: b.kind }))),
    ])
  }
  return Object.freeze(Object.fromEntries(result))
}

/** Bindings of one component type; `[]` for an unknown type (no heuristics: nothing is resolved). */
export function bindingsFor(map: BindingMap, component: string): readonly PropBinding[] {
  return Object.hasOwn(map, component) ? (map[component] ?? []) : []
}

/** Paths of one kind for a component type, in map order. */
export function pathsOfKind(map: BindingMap, component: string, kind: PropKind): readonly string[] {
  return bindingsFor(map, component)
    .filter((binding) => binding.kind === kind)
    .map((binding) => binding.path)
}
