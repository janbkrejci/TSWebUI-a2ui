/// <reference types="node" />
/**
 * Component discovery for Node (the server under `tsx`): reads `components/` with `fs` and
 * imports only each folder's `schema.ts` (never `index.ts` or `.tsx`, so no React is loaded).
 * A folder counts as a component only when it contains `schema.ts`; helper-only folders are skipped.
 * In the built package (`dist/js`, D40) the same files are `schema.js`.
 * Must not import `discover.ts` (`import.meta.glob` is Vite-only).
 */
import { readdir, stat } from "node:fs/promises"
import { dirname, join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import {
  type DiscoveredSchema,
  type DiscoverOptions,
  selectComponents,
} from "./schema/discovery.ts"

const COMPONENTS_DIR = join(dirname(fileURLToPath(import.meta.url)), "components")

/** `schema.ts` from the sources, `schema.js` from the built package. */
export const SCHEMA_FILE: string = import.meta.url.endsWith(".js") ? "schema.js" : "schema.ts"

function errorCode(error: unknown): unknown {
  return typeof error === "object" && error !== null && "code" in error ? error.code : undefined
}

async function hasSchemaFile(folder: string): Promise<boolean> {
  try {
    return (await stat(join(folder, SCHEMA_FILE))).isFile()
  } catch (error) {
    const code = errorCode(error)
    if (code === "ENOENT" || code === "ENOTDIR") return false
    throw error
  }
}

/**
 * Names of the component folders in `dir`: subdirectories that contain a `schema.ts` file.
 * Helper-only folders (no `schema.ts`) are skipped, matching Vite discovery, which globs
 * `components/<name>/schema.ts` files. Unsorted and unfiltered; `selectComponents` does that.
 */
export async function listComponentFolders(dir: string): Promise<string[]> {
  const entries = (await readdir(dir, { withFileTypes: true })).filter((e) => e.isDirectory())
  const keep = await Promise.all(entries.map((entry) => hasSchemaFile(join(dir, entry.name))))
  return entries.filter((_, index) => keep[index]).map((entry) => entry.name)
}

async function loadSchema(name: string): Promise<DiscoveredSchema> {
  const file = join(COMPONENTS_DIR, name, SCHEMA_FILE)
  let module: { schema?: unknown }
  try {
    module = (await import(pathToFileURL(file).href)) as { schema?: unknown }
  } catch (cause) {
    throw new Error(`components/${name}/schema.ts could not be loaded`, { cause })
  }
  const { schema } = module
  if (typeof schema !== "object" || schema === null) {
    throw new Error(`components/${name}/schema.ts has no exported object "schema"`)
  }
  return { name, schema }
}

/** `{name, schema}` of every component folder, sorted by name; `_` folders only with `includeInternal`. */
export async function discoverNode(options?: DiscoverOptions): Promise<DiscoveredSchema[]> {
  const folders = await listComponentFolders(COMPONENTS_DIR)
  const names = selectComponents(
    folders.map((name) => ({ name })),
    options
  )
  return Promise.all(names.map(({ name }) => loadSchema(name)))
}
