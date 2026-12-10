/**
 * RFC 6901 JSON Pointer with the A2UI relative-path extension and the pointer
 * rules of the official conformance suites (`data_model.yaml`,
 * `data_model_pointers.yaml`, `data_context.yaml`; architecture.md §1.3, §1.6).
 *
 * All functions are pure: writes are copy-on-write and never mutate their input.
 */
import type { JsonObject, JsonValue } from "./types"

/** Largest array index a write may target (conformance: 10000 is accepted, 10001 rejected). */
export const MAX_ARRAY_INDEX = 10_000

/** Segments rejected on read, write and delete (prototype pollution guard). */
export const FORBIDDEN_SEGMENTS: readonly string[] = ["__proto__", "constructor", "prototype"]

/** Thrown for invalid data-model access; `category` matches the conformance "DataError". */
export class PointerError extends Error {
  /** Error category used by the conformance suites. */
  readonly category = "DataError" as const
  /** The pointer that caused the error, as passed by the caller. */
  readonly path: string

  constructor(message: string, path: string) {
    super(message)
    this.name = "PointerError"
    this.path = path
  }
}

/** A canonical array index (RFC 6901 §4): no leading zeros, no sign, no `-`. */
const INDEX_RE = /^(0|[1-9]\d*)$/

function isContainer(value: JsonValue | undefined): value is JsonObject | JsonValue[] {
  return typeof value === "object" && value !== null
}

/**
 * Splits a pointer into unescaped segments.
 *
 * The leading `/` is optional, so relative paths (`"a/b"`) parse too. Empty
 * segments are dropped: `""`, `"/"` and `"///"` all mean the root, and
 * `"//a///b//"` equals `"/a/b"`. This deliberately deviates from RFC 6901 (an
 * empty-string key cannot be addressed) because conformance
 * `test_data_model_normalizes_empty_path_segments` requires the normalization.
 * `~1` is decoded before `~0`, so `~01` becomes `~1`. Other `~` sequences stay literal.
 */
export function parsePointer(path: string): string[] {
  return path
    .split("/")
    .filter((segment) => segment !== "")
    .map((segment) => segment.replaceAll("~1", "/").replaceAll("~0", "~"))
}

/** Joins segments into a normalized absolute pointer; `[]` formats as the root `"/"`. */
export function formatPointer(segments: readonly string[]): string {
  return `/${segments.map((segment) => segment.replaceAll("~", "~0").replaceAll("/", "~1")).join("/")}`
}

function segmentsOf(path: string): string[] {
  const segments = parsePointer(path)
  for (const segment of segments) {
    if (FORBIDDEN_SEGMENTS.includes(segment)) {
      throw new PointerError(`Forbidden path segment '${segment}' in '${path}'`, path)
    }
  }
  return segments
}

/**
 * Reads the value at `path`. Missing keys, out-of-range or non-canonical array
 * indices (`/items/01`, `/items/-1`) and paths through primitives give `undefined`.
 *
 * @throws {PointerError} when the path contains a forbidden segment.
 */
export function getAtPath(root: JsonValue | undefined, path: string): JsonValue | undefined {
  let node = root
  for (const segment of segmentsOf(path)) {
    if (!isContainer(node)) return undefined
    if (Array.isArray(node)) {
      if (!INDEX_RE.test(segment)) return undefined
      const index = Number(segment)
      if (index >= node.length) return undefined
      node = node[index]
    } else {
      if (!Object.hasOwn(node, segment)) return undefined
      node = node[segment]
    }
  }
  return node
}

function setIn(
  node: JsonValue | undefined,
  segments: readonly string[],
  i: number,
  value: JsonValue,
  path: string
): JsonValue {
  if (i === segments.length) return value
  const segment = segments[i] as string
  let current = node
  if (current === null || current === undefined) {
    current = INDEX_RE.test(segment) ? [] : {}
  }
  if (!isContainer(current)) {
    throw new PointerError(
      `Cannot set path '${path}': segment '${segment}' is not a container`,
      path
    )
  }
  if (Array.isArray(current)) {
    if (!INDEX_RE.test(segment)) {
      throw new PointerError(
        `Cannot use non-numeric segment '${segment}' on an array in '${path}'`,
        path
      )
    }
    const index = Number(segment)
    if (index > MAX_ARRAY_INDEX) {
      throw new PointerError(
        `Array index ${index} exceeds maximum ${MAX_ARRAY_INDEX} in '${path}'`,
        path
      )
    }
    const copy = current.slice()
    while (copy.length < index) copy.push(null)
    copy[index] = setIn(copy[index], segments, i + 1, value, path)
    return copy
  }
  const copy: JsonObject = { ...current }
  copy[segment] = setIn(
    Object.hasOwn(current, segment) ? current[segment] : undefined,
    segments,
    i + 1,
    value,
    path
  )
  return copy
}

/**
 * Returns a copy of `root` with `value` at `path` (copy-on-write; untouched
 * siblings keep their identity). Missing and `null` intermediates become `{}`,
 * or `[]` when the next segment is an array index. Sparse array writes pad with `null`.
 * The root path replaces the whole value.
 *
 * @throws {PointerError} on a forbidden segment, a write through a primitive,
 * a non-numeric segment on an array, or an index above {@link MAX_ARRAY_INDEX}.
 */
export function setAtPath(root: JsonValue | undefined, path: string, value: JsonValue): JsonValue {
  return setIn(root, segmentsOf(path), 0, value, path)
}

function deleteIn(node: JsonValue, segments: readonly string[], i: number): JsonValue {
  if (!isContainer(node)) return node
  const segment = segments[i] as string
  const last = i === segments.length - 1
  if (Array.isArray(node)) {
    if (!INDEX_RE.test(segment)) return node
    const index = Number(segment)
    if (index >= node.length) return node
    const child = node[index] as JsonValue
    const next = last ? null : deleteIn(child, segments, i + 1)
    if (!last && next === child) return node
    const copy = node.slice()
    copy[index] = next
    return copy
  }
  if (!Object.hasOwn(node, segment)) return node
  if (last) {
    const { [segment]: _removed, ...rest } = node
    return rest
  }
  const child = node[segment] as JsonValue
  const next = deleteIn(child, segments, i + 1)
  if (next === child) return node
  return { ...node, [segment]: next }
}

/**
 * Returns a copy of `root` without the value at `path` (the omitted-`value`
 * removal of `updateDataModel`, architecture.md §1.3). Object keys are removed;
 * array items become `null` so the array keeps its length. A missing path
 * returns `root` itself (same reference, nothing is created). The root path gives `undefined`.
 *
 * @throws {PointerError} when the path contains a forbidden segment.
 */
export function deleteAtPath(root: JsonValue | undefined, path: string): JsonValue | undefined {
  const segments = segmentsOf(path)
  if (segments.length === 0) return undefined
  if (root === undefined) return root
  return deleteIn(root, segments, 0)
}

/**
 * Resolves an A2UI path against a scope (architecture.md §1.6, `data_context.yaml`).
 * An absolute path (leading `/`) ignores the scope; `""` and `"."` mean the scope
 * itself; any other path is appended to the scope. The scope defaults to the root.
 * The result is always a normalized absolute pointer.
 */
export function resolvePath(path: string, scope?: string): string {
  if (path.startsWith("/")) return formatPointer(parsePointer(path))
  const scopeSegments = parsePointer(scope ?? "/")
  if (path === "" || path === ".") return formatPointer(scopeSegments)
  return formatPointer([...scopeSegments, ...parsePointer(path)])
}

/**
 * True when `ancestor` is a proper ancestor of `path`, compared by parsed
 * segments (`/a` is not an ancestor of `/ab`; equal paths give false; the root is
 * an ancestor of every non-root path). Two normalized paths `a` and `b`
 * intersect when `a === b || isAncestorPath(a, b) || isAncestorPath(b, a)`.
 */
export function isAncestorPath(ancestor: string, path: string): boolean {
  const a = parsePointer(ancestor)
  const b = parsePointer(path)
  if (a.length >= b.length) return false
  return a.every((segment, i) => segment === b[i])
}
