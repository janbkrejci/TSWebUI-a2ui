/** The server side of the kit installs no React and no styling. */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { entriesOf, ROOT } from "./build.ts"
import { kitClosure } from "./create.ts"
import type { SourceManifest } from "./pack.ts"

const packages = kitClosure(["@tswebui/agent"])
const dependenciesOf = (name: string): string[] => {
  const file = join(ROOT, "packages", name, "package.json")
  const manifest = JSON.parse(readFileSync(file, "utf8")) as SourceManifest
  return Object.keys(manifest.dependencies ?? {})
}
const SPECIFIER =
  /(?:^(?:import|export)\b[^"'`;]*?\bfrom\s*|^import\s*|\bimport\(\s*)["']([^"']+)["']/gm

describe("package boundaries", () => {
  it("agent needs protocol and schemas only", () => {
    expect([...packages].sort()).toEqual(["agent", "protocol", "schemas"])
  })

  it.each(packages)("%s depends on no React and no styling package", (name) => {
    const ui = dependenciesOf(name).filter((dep) =>
      /react|radix|tailwind|lucide|sonner|cmdk/.test(dep)
    )
    expect(ui).toEqual([])
  })

  it.each(packages)("%s imports only what its manifest declares", (name) => {
    const allowed = dependenciesOf(name)
    const foreign = Object.values(entriesOf(join(ROOT, "packages", name, "src"))).flatMap((file) =>
      [...readFileSync(file, "utf8").matchAll(SPECIFIER)]
        .map((match) => match[1] ?? "")
        .filter(
          (spec) =>
            !/^(\.|node:)/.test(spec) &&
            !allowed.some((dep) => spec === dep || spec.startsWith(`${dep}/`))
        )
        .map((spec) => `${file}: ${spec}`)
    )
    expect(foreign).toEqual([])
  })
})

/** A static import or re-export that stays at runtime: `import { type X }` does, `import type` does not. */
const RUNTIME_IMPORT = /^(?:import|export)\s+(?!type\b)(?:[^"'`;()]*?\bfrom\s*)?["']([^"']+)["']/gm
const SCHEMA_MODULE =
  /^typebox(\/|$)|^@tswebui\/schemas\/(components\/[^/]+\/schema|schema\/common|functions\/schemas|discover|build\/.+)$/

describe("client bundle", () => {
  it("recognizes the imports that load a schema", () => {
    const source = `import type { A } from "typebox"
import { type B } from "@tswebui/schemas/schema/common"
import {
  C,
} from "@tswebui/schemas/components/Text/schema"
import { D } from "@tswebui/schemas/components/Text/constants"
`
    const found = [...source.matchAll(RUNTIME_IMPORT)].map((match) => match[1] ?? "")
    expect(found.filter((spec) => SCHEMA_MODULE.test(spec))).toEqual([
      "@tswebui/schemas/schema/common",
      "@tswebui/schemas/components/Text/schema",
    ])
  })

  it.each(["renderer", "catalog", "react"])("%s loads no TypeBox and no schema", (name) => {
    const loaded = Object.values(entriesOf(join(ROOT, "packages", name, "src"))).flatMap((file) =>
      [...readFileSync(file, "utf8").matchAll(RUNTIME_IMPORT)]
        .map((match) => match[1] ?? "")
        .filter((spec) => SCHEMA_MODULE.test(spec))
        .map((spec) => `${file}: ${spec}`)
    )
    expect(loaded).toEqual([])
  })
})
