/**
 * Loaded by `build-catalog.ts` through Vite's `runnerImport`. The runner closes as soon as the
 * import resolves, so all work happens in top-level await and the module exports plain data.
 */
import { loadExamplesNode } from "@tswebui/schemas/build/examples.node"
import { discoverNode } from "@tswebui/schemas/discover.node"
import { diffSnapshot, type SnapshotDiff, type SnapshotFiles, snapshotFiles } from "./snapshot"

const components = await discoverNode()

/** The generated snapshot (production components only, no `_` folders). */
export const files: SnapshotFiles = snapshotFiles(components, await loadExamplesNode(components))

/** Pure diff helper re-exported as data-only function (it does not need the runner). */
export const diff = (actual: SnapshotFiles): SnapshotDiff => diffSnapshot(files, actual)
