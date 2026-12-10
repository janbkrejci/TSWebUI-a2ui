/// <reference types="node" />
/** Reads the committed snapshot from disk (tests only; `build-catalog.ts` has its own copy). */
import { readdir, readFile } from "node:fs/promises"
import { dirname, join, relative, sep } from "node:path"
import { fileURLToPath } from "node:url"
import { SNAPSHOT_DIR, type SnapshotFiles } from "./snapshot"

export const SNAPSHOT_ABS = join(dirname(fileURLToPath(import.meta.url)), "..", SNAPSHOT_DIR)

async function walk(dir: string, into: Record<string, string>): Promise<void> {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) await walk(path, into)
    else into[relative(SNAPSHOT_ABS, path).split(sep).join("/")] = await readFile(path, "utf8")
  }
}

/** Every committed snapshot file, keyed by POSIX path relative to the snapshot directory. */
export async function readSnapshotDir(): Promise<SnapshotFiles> {
  const files: Record<string, string> = {}
  await walk(SNAPSHOT_ABS, files)
  return files
}
