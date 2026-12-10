/**
 * `pnpm catalog:build` writes the committed catalog snapshot `catalogs/tswebui/v1/`
 * (catalog.json, rules.txt, binding-map.json, llms.txt, components.md, examples/) deterministically
 * and copies components.md to the Agent Skill (`skills/tswebui-a2ui/references/components.md`).
 * `pnpm catalog:check` (`--check`) regenerates both in memory and fails when they differ from the
 * files on disk. It compares with the working tree only, never with the git index, so a correctly
 * regenerated but uncommitted snapshot passes.
 *
 * Runs with Node type stripping. The catalog sources use extensionless imports, so they are
 * loaded through Vite's module runner (`generate.ts`); this file imports only `node:*` and `vite`.
 */
import { mkdir, readdir, readFile, rm, rmdir, writeFile } from "node:fs/promises"
import { dirname, join, relative, sep } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { runnerImport } from "vite"

type Files = Readonly<Record<string, string>>
type Diff = {
  readonly missing: readonly string[]
  readonly extra: readonly string[]
  readonly changed: readonly string[]
}
export type GeneratedModule = {
  readonly files: Files
  readonly diff: (actual: Files) => Diff
}

const SCRIPTS_DIR = dirname(fileURLToPath(import.meta.url))
const CATALOG_DIR = join(SCRIPTS_DIR, "..")
const REPO_ROOT = join(CATALOG_DIR, "..", "..")
const SNAPSHOT_ABS = join(CATALOG_DIR, "catalogs", "tswebui", "v1")
/** The snapshot file copied verbatim into the Agent Skill. */
const SKILL_REFERENCE = "components.md"
const SKILL_REFERENCE_ABS = join(REPO_ROOT, "skills", "tswebui-a2ui", "references", SKILL_REFERENCE)
/** Where `--check` reads the files it compares with the generated content. */
export type CheckPaths = {
  /** The snapshot directory (`catalogs/tswebui/v1`). */
  readonly snapshotDir: string
  /** The skill's copy of components.md. */
  readonly skillReference: string
  /** Base for the skill path in messages. */
  readonly repoRoot: string
}
const DEFAULT_PATHS: CheckPaths = {
  snapshotDir: SNAPSHOT_ABS,
  skillReference: SKILL_REFERENCE_ABS,
  repoRoot: REPO_ROOT,
}
const USAGE = "Usage: build-catalog.ts [--check]"

const isMissing = (error: unknown): boolean =>
  typeof error === "object" && error !== null && (error as { code?: unknown }).code === "ENOENT"

/** Every file under `dir` (recursive), keyed by POSIX path relative to `root`. */
async function readSnapshot(
  dir: string,
  root: string = dir,
  into: Record<string, string> = {}
): Promise<Record<string, string>> {
  let entries: import("node:fs").Dirent[]
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch (error) {
    if (isMissing(error)) return into
    throw error
  }
  for (const entry of entries) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) await readSnapshot(path, root, into)
    else into[relative(root, path).split(sep).join("/")] = await readFile(path, "utf8")
  }
  return into
}

/** Removes empty directories below `dir` (not `dir` itself). */
async function pruneEmptyDirs(dir: string): Promise<void> {
  let entries: import("node:fs").Dirent[]
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch (error) {
    if (isMissing(error)) return
    throw error
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const path = join(dir, entry.name)
    await pruneEmptyDirs(path)
    if ((await readdir(path)).length === 0) await rmdir(path)
  }
}

/** The generated skill reference (the snapshot's components.md). */
function skillReference(generated: GeneratedModule): string {
  const content = generated.files[SKILL_REFERENCE]
  if (content === undefined) throw new Error(`The snapshot has no ${SKILL_REFERENCE}`)
  return content
}

async function readOptional(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, "utf8")
  } catch (error) {
    if (isMissing(error)) return undefined
    throw error
  }
}

async function write(generated: GeneratedModule, actual: Files): Promise<number> {
  const { missing, extra, changed } = generated.diff(actual)
  for (const path of extra) await rm(join(SNAPSHOT_ABS, ...path.split("/")))
  await pruneEmptyDirs(SNAPSHOT_ABS)
  const toWrite = [...missing, ...changed]
  for (const path of toWrite) {
    const file = join(SNAPSHOT_ABS, ...path.split("/"))
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, generated.files[path] ?? "", "utf8")
  }
  const total = Object.keys(generated.files).length
  console.log(
    `catalog snapshot: ${total} files, ${toWrite.length} written, ${extra.length} deleted`
  )
  const reference = skillReference(generated)
  if ((await readOptional(SKILL_REFERENCE_ABS)) !== reference) {
    await mkdir(dirname(SKILL_REFERENCE_ABS), { recursive: true })
    await writeFile(SKILL_REFERENCE_ABS, reference, "utf8")
    console.log(`skill reference: ${relative(REPO_ROOT, SKILL_REFERENCE_ABS)} written`)
  }
  return 0
}

/**
 * Regenerated content vs the files on disk: 0 when the snapshot in `paths.snapshotDir` and the
 * skill copy in `paths.skillReference` match `generated`, else 1 with the differences on stderr.
 * Reads the working tree only; the git index plays no part.
 */
export async function checkCatalog(
  generated: GeneratedModule,
  paths: CheckPaths = DEFAULT_PATHS
): Promise<number> {
  const actual = await readSnapshot(paths.snapshotDir)
  const skill = await readOptional(paths.skillReference)
  const { missing, extra, changed } = generated.diff(actual)
  const skillPath = relative(paths.repoRoot, paths.skillReference).split(sep).join("/")
  const skillDiffers = skill !== skillReference(generated)
  if (missing.length + extra.length + changed.length === 0 && !skillDiffers) return 0
  for (const path of missing) console.error(`missing: ${path}`)
  for (const path of extra) console.error(`extra: ${path}`)
  for (const path of changed) console.error(`changed: ${path}`)
  if (skillDiffers) console.error(`${skill === undefined ? "missing" : "changed"}: ${skillPath}`)
  console.error(
    'Catalog snapshot is out of date: run "pnpm catalog:build", update packages/catalog/CHANGELOG.md and commit both.'
  )
  return 1
}

async function main(args: readonly string[]): Promise<number> {
  const checkMode = args.length === 1 && args[0] === "--check"
  if (args.length > 0 && !checkMode) {
    console.error(USAGE)
    return 2
  }
  const { module } = await runnerImport<GeneratedModule>(join(SCRIPTS_DIR, "generate.ts"), {
    root: REPO_ROOT,
    configFile: false,
    logLevel: "error",
  })
  return checkMode ? checkCatalog(module) : write(module, await readSnapshot(SNAPSHOT_ABS))
}

/** True when this file is the entry point (`node build-catalog.ts`), false when imported. */
const isEntryPoint =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href

if (isEntryPoint) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code
    },
    (error: unknown) => {
      console.error(error)
      process.exitCode = 1
    }
  )
}
