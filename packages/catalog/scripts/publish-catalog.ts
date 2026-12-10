/**
 * `pnpm catalog:publish [--dry-run]` publishes the committed catalog snapshot
 * `catalogs/tswebui/v1/` to the user site repository `janbkrejci/janbkrejci.github.io` (D22), so
 * the catalog is served at its `catalogId` URL. Run by hand; it is not part of CI.
 *
 * 1. Runs the `catalog:check` logic (`build-catalog.ts --check`) and stops on drift.
 * 2. Derives the target folder in the site repository from the path of `catalogId`.
 * 3. Clones the site repository (`gh repo clone`) into a temporary directory, or uses the clone
 *    in `CATALOG_SITE_DIR`.
 * 4. Replaces the target folder with the snapshot and keeps `.nojekyll` at the site root.
 * 5. Commits (message with the catalog version and the short source SHA) and pushes, unless
 *    nothing changed. `--dry-run` only prints the changes.
 *
 * Runs with Node type stripping and imports only `node:*`. Git and gh calls go through an
 * injectable runner so the tests use a local bare repository instead of GitHub.
 */
import { spawnSync } from "node:child_process"
import { mkdir, mkdtemp, readdir, readFile, rm, rmdir, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join, relative, resolve, sep } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

export const SITE_REPO = "janbkrejci/janbkrejci.github.io"
export const SITE_ORIGIN = "https://janbkrejci.github.io/"
const CREATE_HINT = "gh repo create janbkrejci.github.io --public"
const NOJEKYLL = ".nojekyll"
const USAGE = "Usage: publish-catalog.ts [--dry-run]"

const SCRIPTS_DIR = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = join(SCRIPTS_DIR, "..", "..", "..")
const SNAPSHOT_ABS = join(SCRIPTS_DIR, "..", "catalogs", "tswebui", "v1")

export type CommandResult = {
  readonly status: number | null
  readonly stdout: string
  readonly stderr: string
}

/** Runs `command args` in `cwd` (git and gh only). */
export type Runner = (command: string, args: readonly string[], cwd: string) => CommandResult

export type PublishOptions = {
  /** Absolute path of the snapshot directory to publish. */
  readonly snapshotDir: string
  /** Existing clone of the site repository; cloned into a temporary directory when undefined. */
  readonly siteDir?: string | undefined
  readonly dryRun: boolean
  /** Short SHA of the source commit, used in the commit message. */
  readonly sourceSha: string
  /** The `catalog:check` logic; returns false on drift. */
  readonly checkSnapshot: () => boolean
  readonly run: Runner
  readonly log: (line: string) => void
}

export type PublishResult = {
  /** Target folder inside the site repository, POSIX, with a trailing slash. */
  readonly target: string
  readonly added: readonly string[]
  readonly changed: readonly string[]
  readonly removed: readonly string[]
  readonly committed: boolean
}

export const defaultRunner: Runner = (command, args, cwd) => {
  const result = spawnSync(command, [...args], { cwd, encoding: "utf8" })
  if (result.error !== undefined) {
    return { status: null, stdout: "", stderr: result.error.message }
  }
  return { status: result.status, stdout: result.stdout, stderr: result.stderr }
}

/**
 * Folder in the site repository derived from the catalogId URL path, for example
 * `https://janbkrejci.github.io/TSWebUI-a2ui/tswebui/v1/catalog.json` → `TSWebUI-a2ui/tswebui/v1/`.
 */
export function targetPath(catalogId: string): string {
  if (!catalogId.startsWith(SITE_ORIGIN)) {
    throw new Error(`catalogId "${catalogId}" is not on the user site ${SITE_ORIGIN}`)
  }
  const segments = new URL(catalogId).pathname.split("/").filter((s) => s !== "")
  segments.pop()
  if (segments.length === 0 || segments.some((s) => s === "." || s === "..")) {
    throw new Error(`catalogId "${catalogId}" has no usable folder path`)
  }
  return `${segments.map((s) => decodeURIComponent(s)).join("/")}/`
}

const isMissing = (error: unknown): boolean =>
  typeof error === "object" && error !== null && (error as { code?: unknown }).code === "ENOENT"

/** Every file under `dir` (recursive), keyed by POSIX path relative to `dir`. */
async function readTree(dir: string): Promise<Record<string, string>> {
  const files: Record<string, string> = {}
  const walk = async (current: string): Promise<void> => {
    let entries: import("node:fs").Dirent[]
    try {
      entries = await readdir(current, { withFileTypes: true })
    } catch (error) {
      if (isMissing(error)) return
      throw error
    }
    for (const entry of entries) {
      const path = join(current, entry.name)
      if (entry.isDirectory()) await walk(path)
      else files[relative(dir, path).split(sep).join("/")] = await readFile(path, "utf8")
    }
  }
  await walk(dir)
  return files
}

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

function must(run: Runner, args: readonly string[], cwd: string): string {
  const result = run("git", args, cwd)
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${result.stderr.trim()}`)
  }
  return result.stdout
}

function catalogInfo(catalogJson: string | undefined): { catalogId: string; version: string } {
  if (catalogJson === undefined) throw new Error("The snapshot has no catalog.json")
  const catalog = JSON.parse(catalogJson) as {
    catalogId?: unknown
    metadata?: { extensions?: { tswebui?: { version?: unknown } } }
  }
  if (typeof catalog.catalogId !== "string") throw new Error("catalog.json has no catalogId")
  const version = catalog.metadata?.extensions?.tswebui?.version
  if (typeof version !== "string")
    throw new Error("catalog.json has no metadata.extensions.tswebui.version")
  return { catalogId: catalog.catalogId, version }
}

export async function publishCatalog(options: PublishOptions): Promise<PublishResult> {
  const { run, log } = options
  if (!options.checkSnapshot()) {
    throw new Error('Catalog snapshot is out of date: run "pnpm catalog:build" and commit it.')
  }
  const snapshot = await readTree(options.snapshotDir)
  const { catalogId, version } = catalogInfo(snapshot["catalog.json"])
  const target = targetPath(catalogId)

  let tempDir: string | undefined
  let siteDir = options.siteDir
  try {
    if (siteDir === undefined) {
      tempDir = await mkdtemp(join(tmpdir(), "tswebui-catalog-site-"))
      siteDir = join(tempDir, "site")
      const clone = run("gh", ["repo", "clone", SITE_REPO, siteDir], tempDir)
      if (clone.status !== 0) {
        throw new Error(
          `Cannot clone ${SITE_REPO}: ${clone.stderr.trim()}\nIf the repository does not exist, create it: ${CREATE_HINT}`
        )
      }
    }
    const targetDir = join(siteDir, ...target.split("/").filter((s) => s !== ""))
    const current = await readTree(targetDir)
    const added = Object.keys(snapshot).filter((path) => !Object.hasOwn(current, path))
    const changed = Object.keys(snapshot).filter(
      (path) => Object.hasOwn(current, path) && current[path] !== snapshot[path]
    )
    const removed = Object.keys(current).filter((path) => !Object.hasOwn(snapshot, path))
    const nojekyll = join(siteDir, NOJEKYLL)
    const hasNojekyll = await readFile(nojekyll, "utf8").then(
      () => true,
      (error: unknown) => {
        if (isMissing(error)) return false
        throw error
      }
    )

    const prefix = (paths: readonly string[], mark: string): void => {
      for (const path of paths) log(`${mark} ${target}${path}`)
    }
    prefix(added, "add")
    prefix(changed, "change")
    prefix(removed, "remove")
    if (!hasNojekyll) log(`add ${NOJEKYLL}`)

    const nothing = added.length + changed.length + removed.length === 0 && hasNojekyll
    if (nothing) {
      log(`catalog ${version} at ${target}: nothing changed, no commit`)
      return { target, added, changed, removed, committed: false }
    }
    if (options.dryRun) {
      log(`dry run: catalog ${version} at ${target} would be committed and pushed`)
      return { target, added, changed, removed, committed: false }
    }

    for (const path of removed) await rm(join(targetDir, ...path.split("/")))
    await pruneEmptyDirs(targetDir)
    for (const path of [...added, ...changed]) {
      const file = join(targetDir, ...path.split("/"))
      await mkdir(dirname(file), { recursive: true })
      await writeFile(file, snapshot[path] ?? "", "utf8")
    }
    if (!hasNojekyll) await writeFile(nojekyll, "", "utf8")

    must(run, ["add", "-A", "--", "."], siteDir)
    const message = `Publish TSWebUI catalog ${version} to ${target} (source ${options.sourceSha})`
    must(run, ["commit", "-m", message], siteDir)
    must(run, ["push", "origin", "HEAD"], siteDir)
    log(`published: ${message}`)
    return { target, added, changed, removed, committed: true }
  } finally {
    if (tempDir !== undefined) await rm(tempDir, { recursive: true, force: true })
  }
}

/** The `catalog:check` logic: `build-catalog.ts --check` in a child process. */
function checkSnapshot(): boolean {
  const result = spawnSync(
    process.execPath,
    ["--experimental-strip-types", join(SCRIPTS_DIR, "build-catalog.ts"), "--check"],
    { cwd: REPO_ROOT, stdio: "inherit" }
  )
  return result.error === undefined && result.status === 0
}

async function main(args: readonly string[]): Promise<number> {
  const dryRun = args.length === 1 && args[0] === "--dry-run"
  if (args.length > 0 && !dryRun) {
    console.error(USAGE)
    return 2
  }
  const siteDirEnv = process.env.CATALOG_SITE_DIR
  await publishCatalog({
    snapshotDir: SNAPSHOT_ABS,
    siteDir: siteDirEnv === undefined || siteDirEnv === "" ? undefined : resolve(siteDirEnv),
    dryRun,
    sourceSha: must(defaultRunner, ["rev-parse", "--short", "HEAD"], REPO_ROOT).trim(),
    checkSnapshot,
    run: defaultRunner,
    log: (line) => console.log(line),
  })
  return 0
}

const entry = process.argv[1]
if (entry !== undefined && import.meta.url === pathToFileURL(resolve(entry)).href) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code
    },
    (error: unknown) => {
      console.error(error instanceof Error ? error.message : error)
      process.exitCode = 1
    }
  )
}
