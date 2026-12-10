/// <reference types="node" />
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { discoverSchemas } from "./discover"
import { discoverNode, listComponentFolders } from "./discover.node"
import { isInternalComponent, selectComponents } from "./schema/discovery"

const names = (items: readonly { name: string }[]) => items.map((item) => item.name)
const plain = (value: unknown): unknown => JSON.parse(JSON.stringify(value))
const COMPONENTS_DIR = join(dirname(fileURLToPath(import.meta.url)), "components")

async function hasFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile()
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") {
      return false
    }
    throw error
  }
}

async function foldersWithSchema(): Promise<string[]> {
  const dirs = (await readdir(COMPONENTS_DIR, { withFileTypes: true })).filter((e) =>
    e.isDirectory()
  )
  const keep = await Promise.all(
    dirs.map((d) => hasFile(join(COMPONENTS_DIR, d.name, "schema.ts")))
  )
  return dirs.filter((_, index) => keep[index]).map((d) => d.name)
}

describe("component discovery", () => {
  it("Vite and Node discovery return the same components, including _Probe", async () => {
    const vite = discoverSchemas({ includeInternal: true })
    const node = await discoverNode({ includeInternal: true })
    expect(names(vite)).toEqual(names(node))
    expect(names(vite)).toContain("_Probe")
    for (const [index, entry] of vite.entries()) {
      expect(plain(entry.schema)).toEqual(plain(node[index]?.schema))
    }
  })

  it("production discovery excludes _Probe on both paths", async () => {
    const vite = names(discoverSchemas())
    const node = names(await discoverNode())
    expect(vite).toEqual(node)
    expect(vite).not.toContain("_Probe")
    expect(vite.some(isInternalComponent)).toBe(false)
  })
})

describe("helper-only component folders", () => {
  it("Node discovery lists only folders that contain schema.ts", async () => {
    const dir = await mkdtemp(join(tmpdir(), "tswebui-discover-"))
    try {
      await mkdir(join(dir, "Real"))
      await writeFile(join(dir, "Real", "schema.ts"), "export const schema = {}\n")
      await mkdir(join(dir, "Helper"))
      await writeFile(join(dir, "Helper", "number-input.ts"), "export const x = 1\n")
      await mkdir(join(dir, "Empty"))
      await writeFile(join(dir, "README.md"), "not a folder\n")
      expect((await listComponentFolders(dir)).sort()).toEqual(["Real"])
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it("Vite and Node discovery find the folders with a schema.ts on disk", async () => {
    const all = { includeInternal: true }
    const onDisk = selectComponents(
      (await foldersWithSchema()).map((name) => ({ name })),
      all
    )
    expect(names(await discoverNode(all))).toEqual(names(onDisk))
    expect(names(discoverSchemas(all))).toEqual(names(onDisk))
  })
})

describe("selectComponents", () => {
  const items = [{ name: "b" }, { name: "_internal" }, { name: "B" }, { name: "a" }]

  it("sorts by code unit order and drops internal components", () => {
    expect(names(selectComponents(items))).toEqual(["B", "a", "b"])
    expect(names(selectComponents(items, { includeInternal: true }))).toEqual([
      "B",
      "_internal",
      "a",
      "b",
    ])
  })

  it("throws on duplicate names", () => {
    expect(() => selectComponents([{ name: "a" }, { name: "a" }])).toThrow(/Duplicate/)
    expect(() => selectComponents([{ name: "_a" }, { name: "_a" }])).toThrow(/Duplicate/)
  })
})

describe("schema.ts purity", () => {
  it("every component schema.ts imports only typebox, schema/common and its constants", async () => {
    const folders = await foldersWithSchema()
    expect(folders.length).toBeGreaterThan(0)
    for (const folder of folders) {
      const source = await readFile(join(COMPONENTS_DIR, folder, "schema.ts"), "utf8")
      const specifiers = [...source.matchAll(/(?:from|import)\s*["']([^"']+)["']/g)].map(
        (match) => match[1] ?? ""
      )
      const dynamic = [...source.matchAll(/import\s*\(/g)]
      expect(dynamic, `${folder}/schema.ts uses dynamic import`).toEqual([])
      for (const specifier of specifiers) {
        expect(
          specifier === "typebox" ||
            specifier === "./constants" ||
            /^(\.\.\/)+schema\/common$/.test(specifier),
          `${folder}/schema.ts imports "${specifier}"`
        ).toBe(true)
      }
    }
  })
})
