/** Publishing with the real npm client to the local registry. */
import { execFileSync } from "node:child_process"
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { KitPackage } from "./build.ts"
import { KIT_VERSION, tarballOf } from "./pack.ts"
import {
  changelogHasVersion,
  checkReleaseTag,
  npmrcFor,
  publishKit,
  publishNpmrc,
} from "./publish.ts"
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
    vi.unstubAllEnvs()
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

  it("signs in with a token, and without one leaves the sign-in to npm (trusted publishing)", () => {
    const url = "https://registry.npmjs.org/"
    expect(publishNpmrc(url, "x")).toBe(npmrcFor(url))
    expect(publishNpmrc(url, undefined)).toBe("@tswebui:registry=https://registry.npmjs.org/\n")
    expect(publishNpmrc(url, undefined)).not.toContain("_authToken")
  })

  it("publishes without a token through npm's own sign-in", async () => {
    // The tarball comes from the real npm, before the fake one takes its place on PATH.
    pack("protocol", "")
    const bin = join(kitDir, "bin")
    mkdirSync(bin)
    const log = join(kitDir, "npm.log")
    const npm = join(bin, "npm")
    writeFileSync(
      npm,
      '#!/bin/sh\necho "args: $*" >> "$FAKE_NPM_LOG"\necho "token: \${KIT_REGISTRY_TOKEN:-none}" >> "$FAKE_NPM_LOG"\ncat "$NPM_CONFIG_USERCONFIG" >> "$FAKE_NPM_LOG"\n'
    )
    chmodSync(npm, 0o755)
    vi.stubEnv("PATH", `${bin}:${process.env.PATH ?? ""}`)
    vi.stubEnv("FAKE_NPM_LOG", log)
    vi.stubEnv("KIT_REGISTRY_TOKEN", "inherited")

    // npmjs.org reads public packages anonymously; this one answers that nothing is published.
    const authorizations: (string | undefined)[] = []
    const server = createServer((request, response) => {
      authorizations.push(request.headers.authorization)
      response.writeHead(404).end()
    })
    await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening))
    const { port } = server.address() as AddressInfo
    try {
      const url = `http://127.0.0.1:${port}/`
      expect(
        await publishKit({ registry: url, packages: ["protocol"], kitDir, provenance: true })
      ).toEqual({ published: ["protocol"], skipped: [] })
    } finally {
      await new Promise((closed) => server.close(closed))
    }
    expect(authorizations).toEqual([undefined])
    const written = readFileSync(log, "utf8")
    expect(written).toContain(`args: publish ${tarballOf("protocol", kitDir)} --provenance=true`)
    expect(written).toContain(`@tswebui:registry=http://127.0.0.1:${port}/`)
    expect(written).not.toContain("_authToken")
    expect(written).toContain("token: none")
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
