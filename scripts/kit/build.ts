/**
 * Kit build (D40): builds the library packages for consumers outside the monorepo. Inside the
 * monorepo the packages stay TypeScript source; this writes, per package:
 *
 * - `dist/js/`: ESM, one module per source module (`preserveModules`), so the wildcard exports
 *   keep working. Every bare import stays external (sibling packages and third-party deps).
 * - `dist/types/`: the declarations of `tsc -b`, with `.ts` relative specifiers rewritten to `.js`.
 * - schemas: the component examples as JSON files next to the modules (read by `examples.node`).
 * - catalog: `dist/css/` with the source stylesheets (for consumers with their own Tailwind).
 * - react: `dist/styles.css` (Tailwind compiled over the catalog, renderer and react sources) and
 *   `dist/element/tswebui-app.js`, the custom element with React bundled in (D42).
 *
 * Usage: `pnpm kit:build` (then `pnpm kit:pack` for tarballs).
 */
import { execFileSync } from "node:child_process"
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { dirname, isAbsolute, join, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import tailwindcss from "@tailwindcss/vite"
import { build, type InlineConfig } from "vite"

export const ROOT: string = resolve(dirname(fileURLToPath(import.meta.url)), "../..")

/**
 * The folder with the public root files (README, LICENSE, NOTICE): `public/` in the source
 * repository, the root in the public one.
 */
export const publicRootOf = (root: string): string =>
  existsSync(join(root, "public/LICENSE")) ? join(root, "public") : root

/** The published packages, in dependency order. */
export const KIT_PACKAGES = [
  "protocol",
  "schemas",
  "renderer",
  "catalog",
  "react",
  "agent",
] as const
export type KitPackage = (typeof KIT_PACKAGES)[number]

/** Source modules that never ship: tests, test helpers, conformance runners, internal components. */
const EXCLUDED: readonly RegExp[] = [
  /\.test\.tsx?$/,
  /\.d\.ts$/,
  /(^|\/)testing\//,
  /(^|\/)conformance\//,
  /(^|\/)test-support\.tsx?$/,
  /(^|\/)flexSuite\.tsx$/,
  /(^|\/)components\/_/,
  /(^|\/)testAgent\.ts$/,
  /(^|\/)testContext\.ts$/,
  /^standalone\.ts$/,
]

/** Whether a module path relative to `src` ships. */
export function isShipped(path: string): boolean {
  return /\.tsx?$/.test(path) && !EXCLUDED.some((pattern) => pattern.test(path))
}

const walk = (dir: string): string[] =>
  (readdirSync(dir, { recursive: true }) as string[]).map((file) => file.split("\\").join("/"))

/** Entry map `{module path without extension: absolute file}` of a package. */
export function entriesOf(srcDir: string): Record<string, string> {
  const entries: Record<string, string> = {}
  for (const file of walk(srcDir).filter(isShipped).sort()) {
    entries[file.replace(/\.tsx?$/, "")] = join(srcDir, file)
  }
  return entries
}

/** Bare specifiers stay external; relative, absolute and virtual ids are bundled. */
export const isExternal = (id: string): boolean =>
  !id.startsWith(".") && !isAbsolute(id) && !id.startsWith("\0")

/** "use client" directives of dependencies are irrelevant for a client bundle. */
const quietDirectives = (
  level: string,
  log: { code?: string },
  handler: (level: never, log: never) => void
): void => {
  if (log.code !== "MODULE_LEVEL_DIRECTIVE") handler(level as never, log as never)
}

const NODE_ENV = { "process.env.NODE_ENV": JSON.stringify("production") }

function moduleConfig(pkgDir: string): InlineConfig {
  const srcDir = join(pkgDir, "src")
  return {
    configFile: false,
    root: pkgDir,
    logLevel: "warn",
    build: {
      outDir: "dist/js",
      emptyOutDir: true,
      minify: false,
      sourcemap: true,
      target: "es2022",
      lib: { entry: entriesOf(srcDir), formats: ["es"] },
      rolldownOptions: {
        external: isExternal,
        onLog: quietDirectives,
        output: {
          preserveModules: true,
          preserveModulesRoot: srcDir,
          entryFileNames: "[name].js",
        },
      },
    },
  }
}

/** Rewrites `./x.ts` and `./x.tsx` specifiers in the declarations to `./x.js`. */
export function rewriteDeclaration(source: string): string {
  return source.replace(
    /((?:from|import)\s*\(?\s*["'])(\.{1,2}\/[^"']+?)\.tsx?(["'])/g,
    (_match, head: string, path: string, tail: string) => `${head}${path}.js${tail}`
  )
}

function rewriteDeclarations(typesDir: string): void {
  for (const file of walk(typesDir).filter((name) => name.endsWith(".d.ts"))) {
    const path = join(typesDir, file)
    const source = readFileSync(path, "utf8")
    const next = rewriteDeclaration(source)
    if (next !== source) writeFileSync(path, next)
  }
}

function copyExamples(pkgDir: string): void {
  const components = join(pkgDir, "src/components")
  for (const name of readdirSync(components)) {
    const examples = join(components, name, "examples")
    if (name.startsWith("_") || !existsSync(examples)) continue
    cpSync(examples, join(pkgDir, "dist/js/components", name, "examples"), { recursive: true })
  }
}

function copyStylesheets(pkgDir: string): void {
  rmSync(join(pkgDir, "dist/css"), { recursive: true, force: true })
  cpSync(join(pkgDir, "src/styles"), join(pkgDir, "dist/css/styles"), {
    recursive: true,
    filter: (path) => !path.endsWith("biome.json"),
  })
}

/** Builds the precompiled stylesheet of `@tswebui/react` into `outFile`. */
export async function buildStyles(pkgDir: string, outFile: string): Promise<void> {
  const work = mkdtempSync(join(tmpdir(), "kit-styles-"))
  try {
    // A temporary JS entry importing the CSS entry; the JS output is dropped.
    const entry = join(work, "entry.js")
    writeFileSync(entry, `import ${JSON.stringify(join(pkgDir, "src/styles.css"))}\n`)
    await build({
      configFile: false,
      root: pkgDir,
      logLevel: "warn",
      plugins: [tailwindcss()],
      build: {
        outDir: join(work, "out"),
        emptyOutDir: true,
        lib: { entry, formats: ["es"], fileName: "styles", cssFileName: "styles" },
      },
    })
    cpSync(join(work, "out/styles.css"), outFile)
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

async function buildReactExtras(pkgDir: string): Promise<void> {
  await buildStyles(pkgDir, join(pkgDir, "dist/styles.css"))
  // The custom element with React bundled in.
  await build({
    configFile: false,
    root: pkgDir,
    logLevel: "warn",
    define: NODE_ENV,
    build: {
      rolldownOptions: { onLog: quietDirectives },
      outDir: "dist/element",
      emptyOutDir: true,
      target: "es2022",
      sourcemap: true,
      lib: {
        entry: join(pkgDir, "src/standalone.ts"),
        formats: ["es"],
        fileName: () => "tswebui-app.js",
      },
    },
  })
}

export async function buildKit(packages: readonly KitPackage[] = KIT_PACKAGES): Promise<void> {
  execFileSync("tsc", ["-b"], { cwd: ROOT, stdio: "inherit" })
  for (const name of packages) {
    const pkgDir = join(ROOT, "packages", name)
    console.log(`kit: building ${relative(ROOT, pkgDir)}`)
    await build(moduleConfig(pkgDir))
    rewriteDeclarations(join(pkgDir, "dist/types"))
    if (name === "schemas") copyExamples(pkgDir)
    if (name === "catalog") copyStylesheets(pkgDir)
    if (name === "react") await buildReactExtras(pkgDir)
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await buildKit()
}
