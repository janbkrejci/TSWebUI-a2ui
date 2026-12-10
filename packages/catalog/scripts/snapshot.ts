/**
 * Pure content of the committed catalog snapshot `catalogs/tswebui/v1/` (architecture.md §4.3):
 * relative path → exact file text, including the agent reference `llms.txt` and `components.md`. No I/O; `build-catalog.ts` writes and checks it.
 */
import { buildComponentsReference, buildLlmsTxt } from "@tswebui/schemas/agent/buildAgentReference"
import { buildBindingMap } from "@tswebui/schemas/build/bindingMap"
import { buildCatalog } from "@tswebui/schemas/build/catalog"
import type { ComponentExample } from "@tswebui/schemas/build/exampleSet"
import { compareCodeUnits, stringifyCatalog } from "@tswebui/schemas/build/json"
import { buildRules } from "@tswebui/schemas/build/rules"
import type { DiscoveredSchema } from "@tswebui/schemas/schema/discovery"

/** Snapshot directory relative to packages/catalog. */
export const SNAPSHOT_DIR = "catalogs/tswebui/v1"

/** Relative POSIX path inside SNAPSHOT_DIR → exact file content. Keys sorted by code unit. */
export type SnapshotFiles = Readonly<Record<string, string>>

/** Paths missing on disk, extra on disk and with different content; each list sorted. */
export type SnapshotDiff = {
  readonly missing: readonly string[]
  readonly extra: readonly string[]
  readonly changed: readonly string[]
}

function safeSegment(kind: string, value: string): string {
  if (
    value === "" ||
    value === "." ||
    value.includes("/") ||
    value.includes("\\") ||
    value.includes("..")
  ) {
    throw new Error(`Unsafe ${kind} name for a snapshot path: "${value}"`)
  }
  return value
}

function sortedRecord(entries: readonly (readonly [string, string])[]): SnapshotFiles {
  const sorted = [...entries].sort(([a], [b]) => compareCodeUnits(a, b))
  return Object.fromEntries(sorted)
}

/** The snapshot files of the given components and examples (same bytes as the server routes). */
export function snapshotFiles(
  components: readonly DiscoveredSchema[],
  examples: readonly ComponentExample[]
): SnapshotFiles {
  const entries: [string, string][] = [
    ["catalog.json", stringifyCatalog(buildCatalog(components))],
    ["rules.txt", buildRules(components)],
    ["binding-map.json", stringifyCatalog(buildBindingMap(components))],
    ["examples/index.json", stringifyCatalog(examples)],
    ["llms.txt", buildLlmsTxt(components)],
    ["components.md", buildComponentsReference(components, examples)],
  ]
  const seen = new Set(entries.map(([path]) => path))
  for (const example of examples) {
    const path = `examples/${safeSegment("component", example.component)}/${safeSegment("example", example.name)}.json`
    if (seen.has(path)) throw new Error(`Duplicate snapshot path "${path}"`)
    seen.add(path)
    entries.push([path, stringifyCatalog(example.messages)])
  }
  return sortedRecord(entries)
}

/** Compares the expected snapshot with the actual one (for example read from disk). */
export function diffSnapshot(expected: SnapshotFiles, actual: SnapshotFiles): SnapshotDiff {
  const missing: string[] = []
  const changed: string[] = []
  for (const [path, content] of Object.entries(expected)) {
    if (!Object.hasOwn(actual, path)) missing.push(path)
    else if (actual[path] !== content) changed.push(path)
  }
  const extra = Object.keys(actual).filter((path) => !Object.hasOwn(expected, path))
  return {
    missing: missing.sort(compareCodeUnits),
    extra: extra.sort(compareCodeUnits),
    changed: changed.sort(compareCodeUnits),
  }
}

export const isCleanDiff = (diff: SnapshotDiff): boolean =>
  diff.missing.length === 0 && diff.extra.length === 0 && diff.changed.length === 0
