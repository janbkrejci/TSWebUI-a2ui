import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

/** The agent core (everything outside `http/`) runs in Node and in the browser (D39 L3). */
const SRC = fileURLToPath(new URL(".", import.meta.url))
const FORBIDDEN =
  /from\s+"(node:[^"]+|react[^"]*|@tswebui\/(?:catalog|renderer|react)[^"]*|hono[^"]*|fast-xml-parser)"/g

const coreFiles = (readdirSync(SRC, { recursive: true }) as string[]).filter(
  (file) => file.endsWith(".ts") && !file.endsWith(".test.ts") && !file.startsWith("http")
)

describe("agent core purity", () => {
  it("has core modules", () => {
    expect(coreFiles).toContain("session.ts")
    expect(coreFiles).toContain("wire.ts")
    expect(coreFiles).toContain(join("blueprints", "crudResource.ts"))
  })

  it.each(coreFiles)("%s imports no Node, React or HTTP module", (file) => {
    const source = readFileSync(join(SRC, file), "utf8")
    expect([...source.matchAll(FORBIDDEN)].map((match) => match[1])).toEqual([])
  })

  it("wire.ts imports nothing (no Scenario, Hono or node:)", () => {
    const source = readFileSync(join(SRC, "wire.ts"), "utf8")
    expect(source.match(/^\s*import\s/m)).toBeNull()
    expect(source.match(/\bfrom\s+"/)).toBeNull()
  })
})
