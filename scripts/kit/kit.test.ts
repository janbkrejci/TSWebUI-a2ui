import { execFileSync } from "node:child_process"
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it, vi } from "vitest"
import {
  entriesOf,
  isExternal,
  isShipped,
  KIT_PACKAGES,
  type KitPackage,
  publicRootOf,
  ROOT,
  rewriteDeclaration,
} from "./build.ts"
import { createApp, wireManifest } from "./create.ts"
import {
  AUTHOR,
  KIT_VERSION,
  LICENSE_ID,
  PUBLIC_REPO,
  packKit,
  publishedExports,
  publishedManifest,
  type SourceManifest,
  tarballOf,
} from "./pack.ts"

/** The source manifest of a package in this repository. */
const sourceOf = (name: KitPackage): SourceManifest =>
  JSON.parse(readFileSync(join(ROOT, "packages", name, "package.json"), "utf8")) as SourceManifest

/** The public metadata every published manifest carries. */
const metadataOf = (name: KitPackage) => ({
  license: LICENSE_ID,
  author: AUTHOR,
  homepage: expect.stringMatching(new RegExp(`^${PUBLIC_REPO}/`)),
  bugs: { url: `${PUBLIC_REPO}/issues` },
  repository: { type: "git", url: `git+${PUBLIC_REPO}.git`, directory: `packages/${name}` },
  keywords: expect.arrayContaining(["a2ui"]),
  description: expect.stringMatching(/\S/),
  publishConfig: { access: "public", provenance: true },
  files: expect.arrayContaining(["dist", "CHANGELOG.md", "README.md", "LICENSE", "NOTICE"]),
})

describe("kit build", () => {
  it("ships source modules but no tests, test helpers or internal components", () => {
    expect(isShipped("index.ts")).toBe(true)
    expect(isShipped("components/Button/Button.tsx")).toBe(true)
    for (const path of [
      "index.test.ts",
      "components/Button/Button.test.tsx",
      "vitest-matchers.d.ts",
      "react/testing/renderA2UI.tsx",
      "testing/axe.ts",
      "conformance/load.ts",
      "components/Table/test-support.tsx",
      "components/Row/flexSuite.tsx",
      "components/_Probe/schema.ts",
      "http/testAgent.ts",
      "blueprints/testContext.ts",
      "standalone.ts",
      "styles/globals.css",
    ]) {
      expect(isShipped(path), path).toBe(false)
    }
  })

  it("lists the entries of a package", () => {
    const entries = entriesOf(`${ROOT}/packages/agent/src`)
    expect(entries["blueprints/shellApp"]).toBe(`${ROOT}/packages/agent/src/blueprints/shellApp.ts`)
    expect(entries.purity).toBeUndefined()
  })

  it("keeps bare imports external", () => {
    expect(isExternal("react")).toBe(true)
    expect(isExternal("@tswebui/catalog/runtime/theme")).toBe(true)
    expect(isExternal("./theme")).toBe(false)
    expect(isExternal("/abs/file.ts")).toBe(false)
    expect(isExternal("\0virtual")).toBe(false)
  })

  it("rewrites .ts specifiers of the declarations", () => {
    expect(
      rewriteDeclaration(
        'import { a } from "./theme.ts";\nexport { b } from "../x/y.tsx";\ntype T = import("./z.ts").Z;\nimport "react-dom/client.ts"'
      )
    ).toBe(
      'import { a } from "./theme.js";\nexport { b } from "../x/y.js";\ntype T = import("./z.js").Z;\nimport "react-dom/client.ts"'
    )
  })
})

describe("kit pack", () => {
  it("publishes the exports into dist", () => {
    expect(publishedExports("react")).toMatchObject({
      ".": { types: "./dist/types/index.d.ts", import: "./dist/js/index.js" },
      "./styles.css": "./dist/styles.css",
      "./element": "./dist/element/tswebui-app.js",
    })
    expect(Object.keys(publishedExports("renderer"))).toEqual([".", "./react", "./core/*"])
    for (const name of ["schemas", "agent"] as const) {
      expect(publishedExports(name), name).toEqual({
        "./*": { types: "./dist/types/*.d.ts", import: "./dist/js/*.js" },
      })
    }
  })

  it("pins kit dependencies to the kit version and makes React a peer", () => {
    const manifest = publishedManifest("react", {
      ...sourceOf("react"),
      dependencies: { "@tswebui/catalog": "workspace:*", react: "19.3.1", clsx: "2.1.1" },
    })
    expect(manifest).toMatchObject({
      name: "@tswebui/react",
      version: KIT_VERSION,
      license: "Apache-2.0",
      dependencies: { "@tswebui/catalog": KIT_VERSION, clsx: "2.1.1" },
      peerDependencies: { react: "^19" },
    })
    expect(manifest).not.toHaveProperty("private")
    expect(publishedManifest("agent", sourceOf("agent"))).not.toHaveProperty("peerDependencies")
  })

  it.each(KIT_PACKAGES)("publishes %s with the public metadata", (name) => {
    expect(publishedManifest(name, sourceOf(name))).toMatchObject(metadataOf(name))
  })

  it("refuses a source manifest with missing or wrong metadata", () => {
    const source = sourceOf("agent")
    const { license: _license, ...unlicensed } = source
    expect(() => publishedManifest("agent", unlicensed)).toThrow(
      "agent: package.json lacks license"
    )
    expect(() => publishedManifest("agent", { ...source, keywords: [] })).toThrow("lacks keywords")
    expect(() => publishedManifest("agent", { ...source, license: "UNLICENSED" })).toThrow(
      "has license UNLICENSED"
    )
    expect(() =>
      publishedManifest("agent", {
        ...source,
        repository: { type: "git", url: `git+${PUBLIC_REPO}.git`, directory: "packages/react" },
      })
    ).toThrow("repository.directory")
    expect(() =>
      publishedManifest("agent", { ...source, publishConfig: { access: "public" } })
    ).toThrow("publishConfig")
  })

  it("has the full Apache-2.0 licence and the notice", () => {
    const license = readFileSync(join(publicRootOf(ROOT), "LICENSE"), "utf8")
    expect(license.trimStart().startsWith("Apache License")).toBe(true)
    expect(license).toContain("Version 2.0, January 2004")
    expect(license).toContain("END OF TERMS AND CONDITIONS")
    const notice = readFileSync(join(publicRootOf(ROOT), "NOTICE"), "utf8")
    for (const part of ["TSWebUI-a2ui", "Copyright 2026 Jan B. Krejčí", "A2UI"]) {
      expect(notice).toContain(part)
    }
  })

  it("packs LICENSE, NOTICE, the README and the metadata into every tarball", {
    timeout: 120_000,
  }, () => {
    vi.spyOn(console, "log").mockImplementation(() => {})
    const root = mkdtempSync(join(tmpdir(), "kit-pack-test-"))
    try {
      // The temporary tree has the source repository's layout, whichever layout this one has.
      for (const file of ["LICENSE", "NOTICE"]) {
        cpSync(join(publicRootOf(ROOT), file), join(root, "public", file))
      }
      cpSync(join(ROOT, "packages/CHANGELOG.md"), join(root, "packages/CHANGELOG.md"))
      for (const name of KIT_PACKAGES) {
        const pkg = join(root, "packages", name)
        mkdirSync(join(pkg, "dist/js"), { recursive: true })
        writeFileSync(join(pkg, "dist/js/index.js"), "export {}\n")
        for (const file of ["package.json", "README.md"]) {
          cpSync(join(ROOT, "packages", name, file), join(pkg, file))
        }
      }
      const kitDir = join(root, "dist-kit")
      expect(packKit({ root, kitDir })).toEqual(KIT_PACKAGES.map((name) => tarballOf(name, kitDir)))
      for (const name of KIT_PACKAGES) {
        const tarball = tarballOf(name, kitDir)
        const files = execFileSync("tar", ["-tzf", tarball], { encoding: "utf8" }).split("\n")
        for (const file of ["LICENSE", "NOTICE", "README.md", "CHANGELOG.md", "package.json"]) {
          expect(files, `${name}: ${file}`).toContain(`package/${file}`)
        }
        const manifest = JSON.parse(
          execFileSync("tar", ["-xzOf", tarball, "package/package.json"], { encoding: "utf8" })
        )
        expect(manifest, name).toMatchObject({ name: `@tswebui/${name}`, ...metadataOf(name) })
        const readme = execFileSync("tar", ["-xzOf", tarball, "package/README.md"], {
          encoding: "utf8",
        })
        expect(readme.startsWith(`# @tswebui/${name}\n`), name).toBe(true)
      }
    } finally {
      vi.restoreAllMocks()
      rmSync(root, { recursive: true, force: true })
    }
  })

  it("names a missing licence file", () => {
    const root = mkdtempSync(join(tmpdir(), "kit-pack-test-"))
    try {
      const pkg = join(root, "packages", KIT_PACKAGES[0])
      mkdirSync(join(pkg, "dist/js"), { recursive: true })
      cpSync(join(ROOT, "packages", KIT_PACKAGES[0], "package.json"), join(pkg, "package.json"))
      cpSync(join(ROOT, "packages/CHANGELOG.md"), join(root, "packages/CHANGELOG.md"))
      expect(() => packKit({ root, kitDir: join(root, "dist-kit") })).toThrow(
        `${join(root, "LICENSE")} is missing`
      )
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})

describe("kit version", () => {
  it("is the one the templates install", () => {
    const templates = join(ROOT, "templates")
    const versions = (readdirSync(templates, { recursive: true }) as string[])
      .filter((file) => file.endsWith("package.json") && !file.includes("node_modules"))
      .flatMap((file) => {
        const manifest = JSON.parse(readFileSync(join(templates, file), "utf8"))
        return Object.entries(manifest.dependencies as Record<string, string>)
      })
      .filter(([name]) => name.startsWith("@tswebui/"))
      .map(([, version]) => version)
    expect(versions.length).toBeGreaterThan(0)
    expect(new Set(versions)).toEqual(new Set([KIT_VERSION]))
  })

  it("is the version of every package's source manifest", () => {
    for (const name of KIT_PACKAGES) {
      const manifest = JSON.parse(
        readFileSync(join(ROOT, "packages", name, "package.json"), "utf8")
      ) as { name: string; version: string }
      expect(manifest, name).toMatchObject({ name: `@tswebui/${name}`, version: KIT_VERSION })
    }
  })

  it("has a section in the changelog, or is upcoming with its breaking changes in Unreleased", () => {
    const changelog = readFileSync(join(ROOT, "packages/CHANGELOG.md"), "utf8")
    if (changelog.includes(`\n## [${KIT_VERSION}]`)) return
    const unreleased = changelog.split("\n## [Unreleased]")[1]?.split("\n## [")[0] ?? ""
    expect(unreleased, "an Unreleased section with Breaking").toContain("\n### Breaking")
    const newest = /\n## \[(\d+\.\d+\.\d+)\]/.exec(changelog)?.[1]
    expect(newest, "the newest released version").not.toBe(KIT_VERSION)
  })
})

describe("kit create", () => {
  it("leaves the versions to a registry when one is given", () => {
    const dir = mkdtempSync(join(tmpdir(), "kit-create-test-"))
    try {
      createApp("client-server", join(dir, "app"), "https://registry.example.com/npm")
      for (const part of ["server", "web"]) {
        const read = (file: string) => readFileSync(join(dir, "app", part, file), "utf8")
        expect(read(".npmrc")).toBe("@tswebui:registry=https://registry.example.com/npm/\n")
        expect(read("package.json")).toBe(
          readFileSync(join(ROOT, "templates/client-server", part, "package.json"), "utf8")
        )
      }
      expect(existsSync(join(dir, "app/.npmrc"))).toBe(false)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("points the kit packages at the tarballs", () => {
    const wired = wireManifest(
      { name: "app", dependencies: { "@tswebui/react": "0.1.0", react: "19.3.1" } },
      "/kit"
    )
    expect(wired.dependencies).toMatchObject({
      "@tswebui/react": `file:/kit/tswebui-react-${KIT_VERSION}.tgz`,
      "@tswebui/protocol": `file:/kit/tswebui-protocol-${KIT_VERSION}.tgz`,
      react: "19.3.1",
    })
    expect(wired.overrides).toMatchObject({
      "@tswebui/protocol": "$@tswebui/protocol",
    })
    const plain = { name: "x", dependencies: { hono: "4" } }
    expect(wireManifest(plain, "/kit")).toBe(plain)
  })

  it.each([
    ["agent", ["agent", "protocol", "schemas"]],
    ["react", ["catalog", "protocol", "react", "renderer", "schemas"]],
  ])("wires only %s and the packages it depends on", (name, packages) => {
    const { dependencies, overrides } = wireManifest(
      { dependencies: { [`@tswebui/${name}`]: "0.1.0" } },
      "/kit"
    )
    const expected = packages.map((dep) => `@tswebui/${dep}`)
    expect(Object.keys(dependencies ?? {})).toEqual(expected)
    expect(Object.keys(overrides ?? {}).sort()).toEqual(expected)
  })
})
