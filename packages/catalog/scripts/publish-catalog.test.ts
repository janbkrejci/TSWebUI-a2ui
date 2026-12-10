import { spawnSync } from "node:child_process"
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { readSnapshotDir } from "./fsSnapshot"
import {
  type CommandResult,
  type PublishOptions,
  publishCatalog,
  type Runner,
  SITE_REPO,
  targetPath,
} from "./publish-catalog"

const CATALOG_ID = "https://janbkrejci.github.io/TSWebUI-a2ui/tswebui/v1/catalog.json"
const TARGET = "TSWebUI-a2ui/tswebui/v1/"

const GIT_ENV = {
  ...process.env,
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.com",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.com",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
}

function git(args: readonly string[], cwd: string): CommandResult {
  const result = spawnSync("git", [...args], { cwd, encoding: "utf8", env: GIT_ENV })
  return { status: result.status, stdout: result.stdout, stderr: result.stderr }
}

let root: string
let bare: string
let snapshotDir: string
let calls: string[]

/** Real git; `gh repo clone` clones the local bare repository instead of GitHub. */
const runner =
  (remote: () => string): Runner =>
  (command, args, cwd) => {
    calls.push(`${command} ${args.join(" ")}`)
    if (command === "gh") {
      expect(args.slice(0, 3)).toEqual(["repo", "clone", SITE_REPO])
      const dest = args[3]
      if (dest === undefined) throw new Error("no clone destination")
      return git(["clone", remote(), dest], cwd)
    }
    return git(args, cwd)
  }

async function writeSnapshot(files: Record<string, string>): Promise<void> {
  await rm(snapshotDir, { recursive: true, force: true })
  for (const [path, content] of Object.entries(files)) {
    const file = join(snapshotDir, path)
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, content, "utf8")
  }
}

const catalogJson = (catalogId: string, version = "1.0.0"): string =>
  `${JSON.stringify({ catalogId, metadata: { extensions: { tswebui: { version } } } })}\n`

const baseFiles = (): Record<string, string> => ({
  "catalog.json": catalogJson(CATALOG_ID),
  "rules.txt": "rules\n",
  "binding-map.json": "{}\n",
  "examples/index.json": "[]\n",
  "examples/Text/minimal.json": "[1]\n",
})

function options(overrides: Partial<PublishOptions> = {}): PublishOptions {
  return {
    snapshotDir,
    dryRun: false,
    sourceSha: "abc1234",
    checkSnapshot: () => true,
    run: runner(() => bare),
    log: () => {},
    ...overrides,
  }
}

/** Fresh clone of the bare repository (what GitHub would serve). */
async function published(): Promise<string> {
  const dir = await mkdtemp(join(root, "check-"))
  expect(git(["clone", bare, dir], root).status).toBe(0)
  return dir
}

const commitCount = (): number => {
  const result = git(["rev-list", "--all", "--count"], bare)
  return Number(result.stdout.trim())
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "publish-catalog-test-"))
  bare = join(root, "site.git")
  snapshotDir = join(root, "snapshot")
  calls = []
  expect(git(["init", "--bare", bare], root).status).toBe(0)
  await writeSnapshot(baseFiles())
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

describe("targetPath", () => {
  it("derives the site folder from the catalogId URL path", () => {
    expect(targetPath(CATALOG_ID)).toBe(TARGET)
    expect(
      targetPath("https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json")
    ).toBe("TSWebUI-a2ui/catalogs/tswebui/v1/")
  })

  it("rejects a catalogId outside the user site", () => {
    expect(() => targetPath("https://example.com/TSWebUI-a2ui/tswebui/v1/catalog.json")).toThrow(
      /not on the user site/
    )
    expect(() => targetPath("https://janbkrejci.github.io.evil.com/x/catalog.json")).toThrow(
      /not on the user site/
    )
    expect(() => targetPath("https://janbkrejci.github.io/catalog.json")).toThrow(/folder path/)
  })

  it("maps the committed snapshot's catalogId", async () => {
    const snapshot = await readSnapshotDir()
    const { catalogId } = JSON.parse(snapshot["catalog.json"] ?? "{}") as { catalogId: string }
    expect(targetPath(catalogId)).toBe("TSWebUI-a2ui/catalogs/tswebui/v1/")
  })
})

describe("publishCatalog", () => {
  it("fails on a foreign catalogId before cloning", async () => {
    await writeSnapshot({
      ...baseFiles(),
      "catalog.json": catalogJson("https://example.com/c.json"),
    })
    await expect(publishCatalog(options())).rejects.toThrow(/not on the user site/)
    expect(calls).toEqual([])
  })

  it("fails on snapshot drift before cloning", async () => {
    await expect(publishCatalog(options({ checkSnapshot: () => false }))).rejects.toThrow(
      /out of date/
    )
    expect(calls).toEqual([])
  })

  it("fails with the create hint when the site repository cannot be cloned", async () => {
    const missing = join(root, "missing.git")
    await expect(publishCatalog(options({ run: runner(() => missing) }))).rejects.toThrow(
      /gh repo create janbkrejci\.github\.io --public/
    )
  })

  it("first publication commits the snapshot and .nojekyll and pushes", async () => {
    const lines: string[] = []
    const result = await publishCatalog(options({ log: (line) => lines.push(line) }))
    expect(result.committed).toBe(true)
    expect(result.target).toBe(TARGET)
    expect(commitCount()).toBe(1)

    const site = await published()
    for (const [path, content] of Object.entries(baseFiles())) {
      expect(await readFile(join(site, TARGET, path), "utf8")).toBe(content)
    }
    expect(await readFile(join(site, ".nojekyll"), "utf8")).toBe("")
    const message = git(["log", "-1", "--format=%s"], site).stdout.trim()
    expect(message).toContain("1.0.0")
    expect(message).toContain("abc1234")
    expect(lines).toContain(`add ${TARGET}catalog.json`)
    expect(lines).toContain("add .nojekyll")
  })

  it("repeated publication without changes makes no commit", async () => {
    await publishCatalog(options())
    const lines: string[] = []
    const result = await publishCatalog(options({ log: (line) => lines.push(line) }))
    expect(result.committed).toBe(false)
    expect(commitCount()).toBe(1)
    expect(lines.some((line) => line.includes("nothing changed"))).toBe(true)
    expect(calls.filter((call) => call.startsWith("git commit"))).toHaveLength(1)
  })

  it("replaces the target folder: changed, removed and other site files", async () => {
    await publishCatalog(options())
    const siteDir = await published()
    await writeFile(join(siteDir, "index.html"), "home\n", "utf8")
    expect(git(["add", "-A"], siteDir).status).toBe(0)
    expect(git(["commit", "-m", "home"], siteDir).status).toBe(0)

    const files = baseFiles()
    delete files["examples/Text/minimal.json"]
    files["catalog.json"] = catalogJson(CATALOG_ID, "1.1.0")
    await writeSnapshot(files)
    const result = await publishCatalog(options({ siteDir }))
    expect(result.changed).toEqual(["catalog.json"])
    expect(result.removed).toEqual(["examples/Text/minimal.json"])
    expect(result.committed).toBe(true)

    const site = await published()
    await expect(stat(join(site, TARGET, "examples", "Text"))).rejects.toThrow()
    expect(await readFile(join(site, "index.html"), "utf8")).toBe("home\n")
    expect(git(["log", "-1", "--format=%s"], site).stdout).toContain("1.1.0")
  })

  it("restores a missing .nojekyll even when the catalog is unchanged", async () => {
    await publishCatalog(options())
    const siteDir = await published()
    expect(git(["rm", "-q", ".nojekyll"], siteDir).status).toBe(0)
    expect(git(["commit", "-m", "drop"], siteDir).status).toBe(0)
    expect(git(["push", "origin", "HEAD"], siteDir).status).toBe(0)

    const result = await publishCatalog(options({ siteDir }))
    expect(result.committed).toBe(true)
    expect(await readFile(join(await published(), ".nojekyll"), "utf8")).toBe("")
  })

  it("--dry-run lists the changes without writing, committing or pushing", async () => {
    const siteDir = await published()
    const lines: string[] = []
    const result = await publishCatalog(
      options({ siteDir, dryRun: true, log: (line) => lines.push(line) })
    )
    expect(result.committed).toBe(false)
    expect(result.added).toContain("catalog.json")
    expect(lines).toContain(`add ${TARGET}rules.txt`)
    expect(lines).toContain("add .nojekyll")
    expect(calls).toEqual([])
    expect(commitCount()).toBe(0)
    await expect(stat(join(siteDir, ".nojekyll"))).rejects.toThrow()
    await expect(stat(join(siteDir, TARGET))).rejects.toThrow()
  })
})
