/**
 * Kit pack (D40): stages every built package with a publishable `package.json` (exports into
 * `dist`, `workspace:*` replaced by the kit version, React as a peer, the public metadata of the
 * source manifest) together with `LICENSE`, `NOTICE` (from `public/` in the source repository, from
 * the root in the public one), the package's `README.md` and the changelog, and packs it with
 * `npm pack` into `dist-kit/`. Run `pnpm kit:build` first.
 * The source `package.json` files stay unchanged, so the monorepo keeps consuming the TypeScript
 * sources.
 */
import { execFileSync } from "node:child_process"
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { KIT_PACKAGES, type KitPackage, publicRootOf, ROOT } from "./build.ts"

/** Version of every kit package (`packages/CHANGELOG.md` has the rules). */
export const KIT_VERSION = "0.2.0"
export const KIT_DIR: string = join(ROOT, "dist-kit")
/** The public repository the packages are published from. */
export const PUBLIC_REPO = "https://github.com/janbkrejci/TSWebUI-a2ui"
export const AUTHOR = "Jan B. Krejčí"
export const LICENSE_ID = "Apache-2.0"

/** The tarball `packKit` writes for a package. */
export const tarballOf = (name: KitPackage, kitDir: string = KIT_DIR): string =>
  join(kitDir, `tswebui-${name}-${KIT_VERSION}.tgz`)

type Exports = Record<string, string | Record<string, string>>

const both = (types: string, js: string): Record<string, string> => ({ types, import: js })

/** The published `exports` of a package (mirrors the source exports, P8). */
export function publishedExports(name: KitPackage): Exports {
  const wildcard = both("./dist/types/*.d.ts", "./dist/js/*.js")
  switch (name) {
    case "protocol":
      return { ".": both("./dist/types/index.d.ts", "./dist/js/index.js"), "./*": wildcard }
    case "renderer":
      return {
        ".": both("./dist/types/index.d.ts", "./dist/js/index.js"),
        "./react": both("./dist/types/react/index.d.ts", "./dist/js/react/index.js"),
        "./core/*": both("./dist/types/core/*.d.ts", "./dist/js/core/*.js"),
      }
    case "catalog":
      return {
        ".": both("./dist/types/index.d.ts", "./dist/js/index.js"),
        "./*.css": "./dist/css/*.css",
        "./*": wildcard,
      }
    case "react":
      return {
        ".": both("./dist/types/index.d.ts", "./dist/js/index.js"),
        "./styles.css": "./dist/styles.css",
        "./element": "./dist/element/tswebui-app.js",
        "./*": wildcard,
      }
    case "schemas":
    case "agent":
      return { "./*": wildcard }
  }
}

const PEERS = new Set(["react", "react-dom"])

export interface SourceManifest {
  readonly name: string
  readonly description?: string
  readonly keywords?: readonly string[]
  readonly license?: string
  readonly author?: string
  readonly homepage?: string
  readonly bugs?: { readonly url: string }
  readonly repository?: { readonly type: string; readonly url: string; readonly directory?: string }
  readonly publishConfig?: { readonly access?: string; readonly provenance?: boolean }
  readonly dependencies?: Readonly<Record<string, string>>
}

/** The metadata every published manifest takes from its source manifest. */
const METADATA = [
  "description",
  "keywords",
  "license",
  "author",
  "homepage",
  "bugs",
  "repository",
  "publishConfig",
] as const

/** The public metadata of a source manifest; throws when a field is missing or wrong. */
function metadataOf(name: KitPackage, source: SourceManifest): Record<string, unknown> {
  const fail = (problem: string): never => {
    throw new Error(`${name}: package.json ${problem}`)
  }
  for (const field of METADATA) {
    const value = source[field]
    if (value === undefined || value === "" || (Array.isArray(value) && value.length === 0)) {
      fail(`lacks ${field}`)
    }
  }
  if (source.license !== LICENSE_ID) fail(`has license ${source.license}, not ${LICENSE_ID}`)
  if (source.repository?.directory !== `packages/${name}`) {
    fail(`has repository.directory ${source.repository?.directory}, not packages/${name}`)
  }
  if (source.publishConfig?.access !== "public" || source.publishConfig.provenance !== true) {
    fail("needs publishConfig { access: public, provenance: true }")
  }
  return Object.fromEntries(METADATA.map((field) => [field, source[field]]))
}

/** The published manifest of a package. */
export function publishedManifest(
  name: KitPackage,
  source: SourceManifest
): Record<string, unknown> {
  const dependencies: Record<string, string> = {}
  const peerDependencies: Record<string, string> = {}
  for (const [dep, version] of Object.entries(source.dependencies ?? {})) {
    if (PEERS.has(dep)) peerDependencies[dep] = `^${version.split(".")[0]}`
    else dependencies[dep] = version.startsWith("workspace:") ? KIT_VERSION : version
  }
  const { description, ...metadata } = metadataOf(name, source)
  return {
    name: source.name,
    version: KIT_VERSION,
    description,
    ...metadata,
    type: "module",
    exports: publishedExports(name),
    files: [
      "dist",
      "CHANGELOG.md",
      "README.md",
      "LICENSE",
      "NOTICE",
      "!dist/**/*.test.d.ts",
      "!dist/**/*.tsbuildinfo",
      "!dist/types-scripts",
    ],
    sideEffects: name === "react" ? ["./dist/element/*.js", "*.css"] : ["*.css"],
    dependencies,
    ...(Object.keys(peerDependencies).length > 0 ? { peerDependencies } : {}),
  }
}

/** Copies a file into the stage; a missing source is an error that names it. */
function copyFile(from: string, to: string): void {
  if (!existsSync(from)) throw new Error(`kit: ${from} is missing`)
  cpSync(from, to)
}

export interface PackOptions {
  /** The repository root (a temporary tree in tests). */
  readonly root?: string
  readonly kitDir?: string
}

/** Packs every kit package; returns the tarball paths. */
export function packKit({ root = ROOT, kitDir = KIT_DIR }: PackOptions = {}): string[] {
  rmSync(kitDir, { recursive: true, force: true })
  mkdirSync(kitDir, { recursive: true })
  const tarballs: string[] = []
  const publicRoot = publicRootOf(root)
  for (const name of KIT_PACKAGES) {
    const pkgDir = join(root, "packages", name)
    if (!existsSync(join(pkgDir, "dist/js"))) throw new Error(`${name}: run pnpm kit:build first`)
    const source = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8")) as SourceManifest
    const stage = join(kitDir, "stage", name)
    cpSync(join(pkgDir, "dist"), join(stage, "dist"), { recursive: true })
    copyFile(join(root, "packages/CHANGELOG.md"), join(stage, "CHANGELOG.md"))
    copyFile(join(publicRoot, "LICENSE"), join(stage, "LICENSE"))
    copyFile(join(publicRoot, "NOTICE"), join(stage, "NOTICE"))
    copyFile(join(pkgDir, "README.md"), join(stage, "README.md"))
    writeFileSync(
      join(stage, "package.json"),
      `${JSON.stringify(publishedManifest(name, source), null, 2)}\n`
    )
    const file = execFileSync("npm", ["pack", "--silent", "--pack-destination", kitDir], {
      cwd: stage,
      encoding: "utf8",
    }).trim()
    tarballs.push(join(kitDir, file))
    console.log(`kit: packed ${file}`)
  }
  rmSync(join(kitDir, "stage"), { recursive: true, force: true })
  return tarballs
}

if (process.argv[1] === fileURLToPath(import.meta.url)) packKit()
