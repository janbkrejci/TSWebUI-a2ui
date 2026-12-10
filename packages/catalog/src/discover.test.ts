/// <reference types="node" />
import { existsSync, readdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { discoverSchemas } from "@tswebui/schemas/discover"
import { describe, expect, it } from "vitest"
import { discoverComponents } from "./discover"

const COMPONENTS_DIR = join(dirname(fileURLToPath(import.meta.url)), "components")
const all = { includeInternal: true }

describe("component discovery", () => {
  it("has a component for every schema of the schemas package and the other way round", () => {
    const folders = readdirSync(COMPONENTS_DIR).filter((name) =>
      existsSync(join(COMPONENTS_DIR, name, "index.ts"))
    )
    const schemas = discoverSchemas(all).map(({ name }) => name)
    expect(schemas).toContain("_Probe")
    expect(folders.sort()).toEqual(schemas)
    expect(discoverComponents(all).map(({ name }) => name)).toEqual(schemas)
  })

  it("has an implementation for every component", () => {
    for (const { name, impl } of discoverComponents(all)) {
      expect(typeof impl, name).toBe("function")
    }
  })

  it("leaves out internal components in production", () => {
    expect(discoverComponents().map(({ name }) => name)).not.toContain("_Probe")
  })
})
