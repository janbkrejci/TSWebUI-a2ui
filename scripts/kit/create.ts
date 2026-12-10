/**
 * Creates an app from a template (D40):
 * `pnpm kit:create <client-only|client-server> <dir> [--registry <url>]`.
 *
 * With `--registry` the app installs the versions the template names from that npm registry: an
 * `.npmrc` with the scope's registry (and no token) goes next to each manifest that uses the kit.
 *
 * Without it every `@tswebui/*` dependency points to the local tarballs of `pnpm kit:pack`
 * (`dist-kit/`): the kit packages a manifest names and those they depend on become direct `file:`
 * dependencies, and npm `overrides` make the packages' own kit dependencies use the same tarballs.
 * No other kit package is added, so a server installs no React.
 */
import { cpSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { parseArgs } from "node:util"
import { KIT_PACKAGES, type KitPackage, ROOT } from "./build.ts"
import { KIT_DIR, type SourceManifest, tarballOf } from "./pack.ts"
import { scopeRegistry } from "./publish.ts"

export const TEMPLATES = ["client-only", "client-server"] as const
export type Template = (typeof TEMPLATES)[number]

const SCOPE = "@tswebui/"

interface Manifest {
  dependencies?: Record<string, string>
  overrides?: Record<string, string>
  [key: string]: unknown
}

/** The kit packages among `dependencies` and, transitively, those they depend on. */
export function kitClosure(dependencies: readonly string[]): KitPackage[] {
  const found = new Set<KitPackage>()
  const visit = (names: readonly string[]): void => {
    for (const name of KIT_PACKAGES) {
      if (found.has(name) || !names.includes(SCOPE + name)) continue
      found.add(name)
      const file = join(ROOT, "packages", name, "package.json")
      const manifest = JSON.parse(readFileSync(file, "utf8")) as SourceManifest
      visit(Object.keys(manifest.dependencies ?? {}))
    }
  }
  visit(dependencies)
  return KIT_PACKAGES.filter((name) => found.has(name))
}

/** The manifest wired to the tarballs in `kitDir` (when it uses any kit package). */
export function wireManifest(manifest: Manifest, kitDir: string): Manifest {
  const dependencies = { ...manifest.dependencies }
  const packages = kitClosure(Object.keys(dependencies))
  if (packages.length === 0) return manifest
  const overrides: Record<string, string> = { ...manifest.overrides }
  for (const name of packages) {
    dependencies[`${SCOPE}${name}`] = `file:${tarballOf(name, kitDir)}`
    overrides[`${SCOPE}${name}`] = `$${SCOPE}${name}`
  }
  const sorted = Object.fromEntries(
    Object.entries(dependencies).sort(([a], [b]) => (a < b ? -1 : 1))
  )
  return { ...manifest, dependencies: sorted, overrides }
}

const manifestsIn = (dir: string): string[] =>
  (readdirSync(dir, { recursive: true }) as string[])
    .filter((file) => file.endsWith("package.json") && !file.includes("node_modules"))
    .map((file) => join(dir, file))

/** Copies the template; the kit comes from `registry` when given, else from the tarballs. */
export function createApp(template: Template, target: string, registry?: string): void {
  if (existsSync(target) && readdirSync(target).length > 0) {
    throw new Error(`${target} is not empty`)
  }
  cpSync(join(ROOT, "templates", template), target, { recursive: true })
  for (const file of manifestsIn(target)) {
    const manifest = JSON.parse(readFileSync(file, "utf8")) as Manifest
    if (registry === undefined) {
      writeFileSync(file, `${JSON.stringify(wireManifest(manifest, KIT_DIR), null, 2)}\n`)
    } else if (kitClosure(Object.keys(manifest.dependencies ?? {})).length > 0) {
      writeFileSync(join(dirname(file), ".npmrc"), `${scopeRegistry(registry)}\n`)
    }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { registry: { type: "string" } },
  })
  const [template, dir] = positionals
  if (!TEMPLATES.includes(template as Template) || dir === undefined) {
    console.error(`usage: pnpm kit:create <${TEMPLATES.join("|")}> <dir> [--registry <url>]`)
    process.exit(1)
  }
  const target = resolve(process.env.INIT_CWD ?? process.cwd(), dir)
  createApp(template as Template, target, values.registry)
  console.log(`created ${template} in ${target}`)
}
