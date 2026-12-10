/** The GitHub Pages site: the catalog at its catalogId path, the guides as HTML, the index. */
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { ROOT } from "./build.ts"
import { buildSite, pageOf, siteLink, sitePaths } from "./site.ts"

const CATALOG = "packages/catalog/catalogs/tswebui/v1/catalog.json"
const BLOB = "https://github.com/janbkrejci/TSWebUI-a2ui/blob/main/"

describe("site paths", () => {
  it("splits a catalogId into the site base and the catalog path", () => {
    expect(
      sitePaths("https://janbkrejci.github.io/TSWebUI-a2ui/catalogs/tswebui/v1/catalog.json")
    ).toEqual({ base: "/TSWebUI-a2ui/", catalogPath: "catalogs/tswebui/v1/catalog.json" })
    expect(() => sitePaths("https://example.com/catalog.json")).toThrow("github.io")
  })

  it("maps guides to pages and other files to GitHub", () => {
    expect(pageOf("tswebui-docs/README.md")).toBe("docs/index.html")
    expect(pageOf("tswebui-docs/guide/agent-guide.md")).toBe("docs/guide/agent-guide.html")
    const doc = "tswebui-docs/guide/agent-guide.md"
    expect(siteLink(doc, "../plan/decisions.md#d5")).toBe("../plan/decisions.html#d5")
    expect(siteLink(doc, "../README.md")).toBe("../index.html")
    expect(siteLink(doc, "../../packages/CHANGELOG.md")).toBe(`${BLOB}packages/CHANGELOG.md`)
    expect(siteLink(doc, "https://a2ui.org/")).toBe("https://a2ui.org/")
    expect(siteLink(doc, "#checks")).toBe("#checks")
  })
})

describe("site build", () => {
  let out: string

  beforeAll(async () => {
    out = mkdtempSync(join(tmpdir(), "kit-site-"))
    vi.spyOn(console, "log").mockImplementation(() => {})
    await buildSite(out, { showcase: false })
    vi.restoreAllMocks()
  }, 60_000)

  afterAll(() => rmSync(out, { recursive: true, force: true }))

  it("serves the catalog byte for byte at the path of its catalogId", () => {
    const source = readFileSync(join(ROOT, CATALOG))
    const { catalogId } = JSON.parse(source.toString("utf8")) as { catalogId: string }
    const { catalogPath } = sitePaths(catalogId)
    expect(catalogPath).toBe("catalogs/tswebui/v1/catalog.json")
    expect(readFileSync(join(out, catalogPath)).equals(source)).toBe(true)
    for (const file of ["rules.txt", "llms.txt"]) {
      expect(existsSync(join(out, "catalogs/tswebui/v1", file)), file).toBe(true)
    }
  })

  it("renders the guides with their links rewritten", () => {
    expect(existsSync(join(out, "docs/index.html"))).toBe(true)
    const guide = readFileSync(join(out, "docs/guide/agent-guide.html"), "utf8")
    expect(guide).toContain('<meta charset="utf-8">')
    expect(guide).toMatch(/<title>[^<]+<\/title>/)
    expect(guide).toContain('href="../plan/decisions.html"')
    expect(guide).not.toMatch(/href="(?!https?:)[^"]*\.md[#"]/)
    const install = readFileSync(join(out, "docs/guide/install-guide.html"), "utf8")
    expect(install).toContain(`href="${BLOB}packages/CHANGELOG.md"`)
  })

  it("has an index of the showcase, the catalog and the guides", () => {
    const index = readFileSync(join(out, "index.html"), "utf8")
    for (const href of ["showcase/", "catalogs/tswebui/v1/catalog.json", "docs/"]) {
      expect(index, href).toContain(`href="${href}"`)
    }
    expect(existsSync(join(out, ".nojekyll"))).toBe(true)
  })
})
