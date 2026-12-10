/**
 * The READMEs of the public repository (PD8): every published package has one with the same
 * sections, and its TypeScript examples compile against the packages.
 */
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { KIT_PACKAGES, type KitPackage, publicRootOf, ROOT } from "./build.ts"

const SECTIONS = ["## Install", "## Example", "## Main exports", "## Documentation", "## License"]

const read = (path: string): string => readFileSync(join(ROOT, path), "utf8")

/** The ` ```ts ` and ` ```tsx ` blocks of a Markdown text. */
export function codeBlocks(markdown: string): { lang: "ts" | "tsx"; code: string }[] {
  return [...markdown.matchAll(/^```(tsx?)\n([\s\S]*?)^```$/gm)].map((match) => ({
    lang: match[1] as "ts" | "tsx",
    code: match[2] ?? "",
  }))
}

/** The kit packages a package's tsconfig references, transitively. */
function referencesOf(name: KitPackage, seen = new Set<KitPackage>()): Set<KitPackage> {
  const config = JSON.parse(read(`packages/${name}/tsconfig.json`)) as {
    references?: { path: string }[]
  }
  for (const { path } of config.references ?? []) {
    const ref = path.replace("../", "") as KitPackage
    if (!seen.has(ref)) {
      seen.add(ref)
      referencesOf(ref, seen)
    }
  }
  return seen
}

/**
 * Writes the examples of a package's README as a TypeScript project inside the package (so the
 * package's own name and its dependencies resolve as an app's would) and builds it with `tsc -b`
 * against the referenced package projects, exactly as `pnpm typecheck` checks the packages.
 */
function typecheckExamples(name: KitPackage): void {
  const dir = join(ROOT, "packages", name, ".readme-examples")
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir)
  try {
    codeBlocks(read(`packages/${name}/README.md`)).forEach(({ lang, code }, index) => {
      // `export {}` makes every block a module of its own.
      writeFileSync(join(dir, `example-${index}.${lang}`), `${code}\nexport {}\n`)
    })
    // An app has a bundler's CSS types (Vite's `vite/client`) and the DOM or Node globals.
    writeFileSync(join(dir, "app.d.ts"), 'declare module "*.css"\n')
    const references = ["..", ...[...referencesOf(name)].map((ref) => `../../${ref}`)]
    const config = {
      extends: "../tsconfig.json",
      compilerOptions: {
        rootDir: ".",
        outDir: "out",
        tsBuildInfoFile: "out/tsconfig.tsbuildinfo",
        lib: ["ES2022", "DOM", "DOM.Iterable"],
      },
      include: ["*.ts", "*.tsx"],
      references: references.map((path) => ({ path })),
    }
    writeFileSync(join(dir, "tsconfig.json"), JSON.stringify(config, null, 2))
    try {
      execFileSync(join(ROOT, "node_modules/.bin/tsc"), ["-b", dir], {
        cwd: ROOT,
        encoding: "utf8",
        stdio: "pipe",
      })
    } catch (error) {
      const { stdout, stderr } = error as { stdout?: string; stderr?: string }
      throw new Error(`the README examples of ${name} do not compile:\n${stdout}${stderr}`)
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

describe("package READMEs", () => {
  it.each(KIT_PACKAGES)("%s has the public sections and an example", (name) => {
    const readme = read(`packages/${name}/README.md`)
    expect(readme.startsWith(`# @tswebui/${name}\n`)).toBe(true)
    for (const section of SECTIONS) expect(readme, section).toContain(`\n${section}\n`)
    expect(readme).toContain(`npm install @tswebui/${name}`)
    expect(codeBlocks(readme).length).toBeGreaterThan(0)
    expect(readme, "relative links break on npmjs.com").not.toMatch(/\]\((?!https:\/\/)/)
  })

  it.each(KIT_PACKAGES)("%s has examples that compile", { timeout: 180_000 }, (name) => {
    typecheckExamples(name)
  })

  it("finds the code blocks of a README", () => {
    const blocks = codeBlocks("a\n```ts\nconst a = 1\n```\n```sh\nnpm i\n```\n```tsx\n<A />\n```\n")
    expect(blocks).toEqual([
      { lang: "ts", code: "const a = 1\n" },
      { lang: "tsx", code: "<A />\n" },
    ])
  })
})

describe("public README", () => {
  const readme = readFileSync(join(publicRootOf(ROOT), "README.md"), "utf8")

  it("draws the architecture and names every package and both templates", () => {
    expect(readme).toContain("```mermaid\n")
    for (const name of KIT_PACKAGES) expect(readme, name).toContain(`@tswebui/${name}`)
    expect(readme).toContain("templates/client-only")
    expect(readme).toContain("templates/client-server")
    expect(codeBlocks(readme)).toEqual([])
  })

  it("has a guide index next to it", () => {
    expect(existsSync(join(ROOT, "tswebui-docs/README.md"))).toBe(true)
  })
})
