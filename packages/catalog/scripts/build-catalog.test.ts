import { spawnSync } from "node:child_process"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { type CheckPaths, checkCatalog, type GeneratedModule } from "./build-catalog"
import { diffSnapshot } from "./snapshot"

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "build-catalog.ts")

const FILES = {
  "catalog.json": '{"components":{}}\n',
  "components.md": "# Components\n",
  "examples/Button.json": "[]\n",
}
const GENERATED: GeneratedModule = {
  files: FILES,
  diff: (actual) => diffSnapshot(FILES, actual),
}

const GIT_ENV = {
  ...process.env,
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.com",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.com",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
}

function git(args: readonly string[], cwd: string): void {
  const result = spawnSync("git", [...args], { cwd, encoding: "utf8", env: GIT_ENV })
  if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`)
}

let root: string
let paths: CheckPaths
let errors: string[]

async function put(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, content, "utf8")
}

async function writeGenerated(): Promise<void> {
  for (const [path, content] of Object.entries(FILES)) {
    await put(join(paths.snapshotDir, ...path.split("/")), content)
  }
  await put(paths.skillReference, FILES["components.md"])
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "build-catalog-"))
  paths = {
    snapshotDir: join(root, "packages", "catalog", "catalogs", "tswebui", "v1"),
    skillReference: join(root, "skills", "tswebui-a2ui", "references", "components.md"),
    repoRoot: root,
  }
  errors = []
  vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
    errors.push(args.join(" "))
  })
})

afterEach(async () => {
  vi.restoreAllMocks()
  await rm(root, { recursive: true, force: true })
})

describe("build-catalog --check", () => {
  it("passes when the files on disk match the generated content (no git repository)", async () => {
    await writeGenerated()
    expect(await checkCatalog(GENERATED, paths)).toBe(0)
    expect(errors).toEqual([])
  })

  it("passes on a regenerated snapshot and skill copy that are not committed", async () => {
    git(["init", "-q"], root)
    await put(join(paths.snapshotDir, "catalog.json"), "{}\n")
    await put(join(paths.snapshotDir, "components.md"), "# Old\n")
    await put(paths.skillReference, "# Old\n")
    git(["add", "-A"], root)
    git(["commit", "-q", "-m", "old snapshot"], root)

    await writeGenerated()

    const diff = spawnSync("git", ["diff", "--quiet"], { cwd: root, env: GIT_ENV })
    expect(diff.status).toBe(1)
    expect(await checkCatalog(GENERATED, paths)).toBe(0)
    expect(errors).toEqual([])
  })

  it("fails when a snapshot file is out of date", async () => {
    await writeGenerated()
    await put(join(paths.snapshotDir, "catalog.json"), "{}\n")
    expect(await checkCatalog(GENERATED, paths)).toBe(1)
    expect(errors).toContain("changed: catalog.json")
  })

  it("fails when a snapshot file is missing or extra", async () => {
    await writeGenerated()
    await rm(join(paths.snapshotDir, "examples", "Button.json"))
    await put(join(paths.snapshotDir, "examples", "Gone.json"), "[]\n")
    expect(await checkCatalog(GENERATED, paths)).toBe(1)
    expect(errors).toContain("missing: examples/Button.json")
    expect(errors).toContain("extra: examples/Gone.json")
  })

  it("fails when the skill copy of components.md is out of date", async () => {
    await writeGenerated()
    await put(paths.skillReference, "# Old\n")
    expect(await checkCatalog(GENERATED, paths)).toBe(1)
    expect(errors).toContain("changed: skills/tswebui-a2ui/references/components.md")
  })

  it("fails when the skill copy of components.md is missing", async () => {
    await writeGenerated()
    await rm(paths.skillReference)
    expect(await checkCatalog(GENERATED, paths)).toBe(1)
    expect(errors).toContain("missing: skills/tswebui-a2ui/references/components.md")
  })

  it("fails even when the stale skill copy is the committed one", async () => {
    git(["init", "-q"], root)
    await writeGenerated()
    await put(paths.skillReference, "# Old\n")
    git(["add", "-A"], root)
    git(["commit", "-q", "-m", "stale skill copy"], root)
    expect(await checkCatalog(GENERATED, paths)).toBe(1)
    expect(errors).toContain("changed: skills/tswebui-a2ui/references/components.md")
  })

  it("runs as a CLI entry point and rejects unknown arguments", () => {
    const result = spawnSync(process.execPath, ["--experimental-strip-types", SCRIPT, "--nope"], {
      encoding: "utf8",
    })
    expect(result.status).toBe(2)
    expect(result.stderr).toContain("Usage: build-catalog.ts [--check]")
  })
})
