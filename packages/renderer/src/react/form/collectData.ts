/**
 * Removal of `excludeFromSubmit` paths from collected form data (catalog.md §5.5.3; port of the
 * TSWebUI `filterExcludeFromSubmit`). Property keys are removed first, then array items are spliced
 * out, deepest array first and within an array from the highest index down, so earlier removals
 * never shift later ones.
 */
import { formatPointer, isAncestorPath, parsePointer } from "@tswebui/protocol/pointer"
import type { JsonValue } from "@tswebui/protocol/types"

type JsonContainer = JsonValue[] | { [key: string]: JsonValue }

function isContainer(value: JsonValue | undefined): value is JsonContainer {
  return value !== null && typeof value === "object"
}

function walk(root: JsonValue, segments: readonly string[]): JsonValue | undefined {
  let node: JsonValue | undefined = root
  for (const segment of segments) {
    if (!isContainer(node)) return undefined
    if (Array.isArray(node)) {
      if (!/^\d+$/.test(segment)) return undefined
      node = node[Number(segment)]
    } else {
      node = Object.hasOwn(node, segment) ? node[segment] : undefined
    }
  }
  return node
}

/**
 * Returns a deep copy of `value` (the data at `rootPath`) without the given absolute `paths`.
 * Paths outside `rootPath`, equal to it, missing or malformed are ignored. The input is not mutated.
 */
export function removeExcludedPaths(
  value: JsonValue | undefined,
  rootPath: string,
  paths: readonly string[]
): JsonValue | undefined {
  if (value === undefined) return undefined
  const copy = structuredClone(value)
  const relative = new Map<string, string[]>()
  for (const path of paths) {
    try {
      if (!isAncestorPath(rootPath, path)) continue
      const segments = parsePointer(path).slice(parsePointer(rootPath).length)
      relative.set(formatPointer(segments), segments)
    } catch {
      // A malformed pointer cannot address anything; skip it.
    }
  }

  const arrayGroups = new Map<
    string,
    { depth: number; parent: JsonValue[]; indices: Set<number> }
  >()
  for (const segments of relative.values()) {
    const parentSegments = segments.slice(0, -1)
    const last = segments[segments.length - 1] as string
    const parent = walk(copy, parentSegments)
    if (!isContainer(parent)) continue
    if (Array.isArray(parent)) {
      if (!/^\d+$/.test(last)) continue
      const key = formatPointer(parentSegments)
      let group = arrayGroups.get(key)
      if (group === undefined) {
        group = { depth: parentSegments.length, parent, indices: new Set() }
        arrayGroups.set(key, group)
      }
      group.indices.add(Number(last))
    } else if (Object.hasOwn(parent, last)) {
      delete parent[last]
    }
  }

  const groups = [...arrayGroups.values()].sort((a, b) => b.depth - a.depth)
  for (const group of groups) {
    const indices = [...group.indices].sort((a, b) => b - a)
    for (const index of indices) {
      if (index < group.parent.length) group.parent.splice(index, 1)
    }
  }
  return copy
}
