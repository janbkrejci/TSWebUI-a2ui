/** Publishing with the real npm client to the local registry. */
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { KitPackage } from "./build.ts"
import { KIT_VERSION, tarballOf } from "./pack.ts"
import { changelogHasVersion, checkReleaseTag, npmrcFor, publishKit } from "./publish.ts"
import { type LocalRegistry, startRegistry } from "./registry.ts"

let kitDir: string
let registry: LocalRegistry

/** Writes the tarball of a tiny package into `kitDir`; returns its bytes. */
function pack(name: KitPackage, content: string): Buffer {
  const stage = join(kitDir, name)
  mkdirSync(stage, { recursive: true })
  // The real tarballs ask for provenance; a local publish must still pass (`provenance: false`).
  const manifest = {
    name: `@tswebui/${name}`,
    version: KIT_VERSION,
    license: "Apache-2.0",
    publishConfig: { access: "public", provenance: true },
  }
  writeFileSync(join(stage, "package.json"), JSON.stringify(manifest))
  writeFileSync(join(stage, "index.js"), content)
  execFileSync("npm", ["pack", "--silent", "--pack-destination", kitDir], { cwd: stage })
  return readFileSync(tarballOf(name, kitDir))
}

const publish = (packages: KitPackage[], token = registry.token) =>
  publishKit({ registry: registry.url, token, packages, kitDir })
const stored = (name: KitPackage) => registry.tarballs.get(`@tswebui/${name}@${KIT_VERSION}`)

describe("kit publish", { timeout: 60_000 }, () => {
  beforeEach(async () => {
    vi.spyOn(console, "log").mockImplementation(() => {})
    kitDir = mkdtempSync(join(tmpdir(), "kit-publish-test-"))
    registry = await startRegistry()
  })
  afterEach(async () => {
    vi.restoreAllMocks()
    await registry.close()
    rmSync(kitDir, { recursive: true, force: true })
  })

  it("never overwrites a published version", async () => {
    const original = pack("protocol", "export const a = 1")
    expect(await publish(["protocol"])).toEqual({ published: ["protocol"], skipped: [] })
    expect(stored("protocol")?.equals(original)).toBe(true)

    expect(pack("protocol", "export const a = 2").equals(original)).toBe(false)
    expect(await publish(["protocol"])).toEqual({ published: [], skipped: ["protocol"] })
    expect(stored("protocol")?.equals(original)).toBe(true)
  })

  it("publishes only what a failed run left out", async () => {
    pack("protocol", "")
    pack("schemas", "")
    await publish(["protocol"])
    expect(await publish(["protocol", "schemas"])).toEqual({
      published: ["schemas"],
      skipped: ["protocol"],
    })
  })

  it("fails on a refused token instead of taking the package for missing", async () => {
    pack("protocol", "")
    await expect(publish(["protocol"], "wrong")).rejects.toThrow("the registry answered 401")
    expect(registry.tarballs.size).toBe(0)
  })

  it("keeps the token out of the npm configuration", () => {
    expect(npmrcFor("https://registry.example.com/api/packages/me/npm")).toBe(
      [
        "@tswebui:registry=https://registry.example.com/api/packages/me/npm/",
        "//registry.example.com/api/packages/me/npm/:_authToken=${KIT_REGISTRY_TOKEN}",
        "",
      ].join("\n")
    )
  })
})

describe("kit publish changelog check", () => {
  it("wants the section of the version, not only Unreleased", () => {
    expect(changelogHasVersion("# Changelog\n\n## [0.2.0]\n\n### Breaking\n", "0.2.0")).toBe(true)
    expect(changelogHasVersion("# Changelog\n\n## [Unreleased]\n\n## [0.1.0]\n", "0.2.0")).toBe(
      false
    )
    expect(changelogHasVersion("# Changelog\n\n## [0.1.0]\n", "0.2.0")).toBe(false)
  })
})

describe("kit release tag check", () => {
  let root: string
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "kit-tag-"))
    mkdirSync(join(root, "packages"))
  })
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  const changelog = (text: string): void => writeFileSync(join(root, "packages/CHANGELOG.md"), text)

  it("accepts the tag of the kit version with the prefix of its repository", () => {
    changelog(`# Changelog\n\n## [${KIT_VERSION}]\n`)
    expect(checkReleaseTag(`v${KIT_VERSION}`, "v", root)).toBe(KIT_VERSION)
    expect(checkReleaseTag(`kit-v${KIT_VERSION}`, "kit-v", root)).toBe(KIT_VERSION)
  })

  it("refuses another version, another prefix and a missing tag", () => {
    changelog(`# Changelog\n\n## [${KIT_VERSION}]\n`)
    expect(() => checkReleaseTag("v9.9.9", "v", root)).toThrow(`the tag v${KIT_VERSION}`)
    expect(() => checkReleaseTag(`kit-v${KIT_VERSION}`, "v", root)).toThrow("the tag is")
    expect(() => checkReleaseTag(undefined, "v", root)).toThrow('the tag is ""')
  })

  it("refuses a version the changelog has no section for", () => {
    changelog("# Changelog\n\n## [Unreleased]\n")
    expect(() => checkReleaseTag(`v${KIT_VERSION}`, "v", root)).toThrow(
      `has no section [${KIT_VERSION}]`
    )
  })
})
