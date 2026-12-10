/**
 * Checks the guides: every A2UI example in agent-guide.md is valid against the
 * committed TSWebUI catalog snapshot, and every file the docs link to exists.
 *
 * Server examples are fenced as `json a2ui` (a JSON array of server messages, one batch); client
 * examples as `json a2ui-client` (one client message). The label `a-2-ui` is accepted as well.
 * Protocol modules are imported by relative path because the repository root does not depend on
 * the workspace packages; the catalog is read as JSON so no catalog code enters this project.
 */
import { existsSync, readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { PROTOCOL_VERSION, TSWEBUI_CATALOG_ID } from "../../packages/protocol/src/constants"
import { checkMessageIntegrity } from "../../packages/protocol/src/integrity"
import {
  type CatalogJson,
  createValidator,
  type ValidationResult,
} from "../../packages/protocol/src/validate"

const REPO_ROOT = fileURLToPath(new URL("../../", import.meta.url))
const AGENT_GUIDE = "tswebui-docs/guide/agent-guide.md"
/**
 * The docs whose links are checked, those that exist here: in the source repository `README.md` is
 * the monorepo's and `public/README.md` the public one, in the public repository the root
 * `README.md` is the public one and there is no `public/`.
 */
const LINKED_DOCS = [
  AGENT_GUIDE,
  "tswebui-docs/guide/developer-guide.md",
  "tswebui-docs/guide/install-guide.md",
  "tswebui-docs/guide/release-guide.md",
  "tswebui-docs/guide/skin-guide.md",
  "tswebui-docs/README.md",
  "README.md",
  "public/README.md",
  "packages/protocol/README.md",
  "packages/schemas/README.md",
  "packages/renderer/README.md",
  "packages/catalog/README.md",
  "packages/react/README.md",
  "packages/agent/README.md",
].filter((doc) => existsSync(resolve(REPO_ROOT, doc)))

/** Whether this is the public repository: its root files are at the root, not in `public/`. */
const IS_PUBLIC_REPO = !existsSync(resolve(REPO_ROOT, "public/README.md"))

/** The public repository; its links name a path of the export. */
const PUBLIC_BLOB = /^https:\/\/github\.com\/janbkrejci\/TSWebUI-a2ui\/(?:blob|tree)\/main\/([^#?]*)/

/**
 * Whether a path of the public repository exists here. The export puts the files of `public/`
 * (README, LICENSE, NOTICE) at its root, next to `packages/` and `tswebui-docs/`.
 */
const inPublicRepo = (path: string): boolean =>
  existsSync(resolve(REPO_ROOT, path)) || existsSync(resolve(REPO_ROOT, "public", path))
const CATALOG_PATH = "packages/catalog/catalogs/tswebui/v1/catalog.json"

/** Chapters of agent-guide.md that must contain at least one server example. */
const REQUIRED_CHAPTERS = [
  "Overview and createSurface",
  "Binding outputs (C1)",
  "Item actions (C2)",
  "Checks",
  "Form dataPath and errors",
  "Table server mode (D5)",
  "Window modal instead of a Modal without a trigger (D23)",
  "Locale and localeChangeAction (D28)",
  "Dates with offset (D17)",
] as const

type BlockKind = "server" | "client"
type Block = { readonly kind: BlockKind; readonly chapter: string; readonly json: string }

const read = (relative: string): string => readFileSync(resolve(REPO_ROOT, relative), "utf8")

const FENCE_OPEN = /^```json a-?2-?ui(-client)?\s*$/
const HEADING = /^##\s+(?:\d+\.\s+)?(.+?)\s*$/

/** Extracts the fenced A2UI blocks of a markdown text with the `##` chapter they belong to. */
function extractBlocks(markdown: string): Block[] {
  const blocks: Block[] = []
  let chapter = ""
  let open: { kind: BlockKind; lines: string[] } | undefined
  for (const line of markdown.split("\n")) {
    if (open !== undefined) {
      if (line.trim() === "```") {
        blocks.push({ kind: open.kind, chapter, json: open.lines.join("\n") })
        open = undefined
      } else {
        open.lines.push(line)
      }
      continue
    }
    const heading = HEADING.exec(line)
    if (heading?.[1] !== undefined) chapter = heading[1].replaceAll("`", "")
    const fence = FENCE_OPEN.exec(line)
    if (fence !== null) open = { kind: fence[1] === undefined ? "server" : "client", lines: [] }
  }
  if (open !== undefined) throw new Error(`Unclosed a2ui block in chapter "${chapter}"`)
  return blocks
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const SERVER_KINDS = ["createSurface", "updateComponents", "updateDataModel", "deleteSurface"]

function surfaceIdOf(message: unknown): string | undefined {
  if (!isRecord(message)) return undefined
  for (const kind of SERVER_KINDS) {
    const payload = message[kind]
    if (isRecord(payload) && typeof payload.surfaceId === "string") return payload.surfaceId
  }
  return undefined
}

const describeFailure = (result: ValidationResult): string =>
  result.valid ? "" : `${result.code} ${"path" in result ? result.path : ""}: ${result.message}`

const catalog = JSON.parse(read(CATALOG_PATH)) as CatalogJson
const validator = createValidator({ catalogs: [catalog] })
const blocks = extractBlocks(read(AGENT_GUIDE))
const numbered = blocks.map((block, i) => ({
  ...block,
  name: `${block.kind} block in "${block.chapter}" #${i + 1}`,
}))

/** Surfaces created by earlier blocks: a reply block may update a surface created before it. */
const knownSurfaces = new Map<string, string>()

describe("docs", () => {
  describe("A2UI examples in agent-guide.md", () => {
    it("the validator rejects an invalid message (self-test)", () => {
      const invalid = {
        version: PROTOCOL_VERSION,
        updateComponents: { surfaceId: "s", components: [{ id: "root", component: "Text" }] },
      }
      expect(validator.validateServerMessage(invalid, TSWEBUI_CATALOG_ID).valid).toBe(false)
    })

    it("has enough examples and one per required chapter", () => {
      const server = blocks.filter((block) => block.kind === "server")
      expect(server.length).toBeGreaterThanOrEqual(9)
      for (const chapter of REQUIRED_CHAPTERS) {
        expect(
          server.some((block) => block.chapter === chapter),
          `chapter "${chapter}"`
        ).toBe(true)
      }
      expect(blocks.some((block) => block.kind === "client")).toBe(true)
    })

    // Sequential on purpose: knownSurfaces carries surfaces from earlier blocks to later ones.
    for (const block of numbered) {
      it(block.name, () => {
        const parsed: unknown = JSON.parse(block.json)
        if (block.kind === "client") {
          const result = validator.validateClientMessage(parsed)
          expect(result.valid, describeFailure(result)).toBe(true)
          return
        }
        expect(Array.isArray(parsed), "a server block is a JSON array of messages").toBe(true)
        const messages = parsed as unknown[]
        expect(messages.length).toBeGreaterThan(0)
        messages.forEach((message, i) => {
          expect(isRecord(message) && message.version, `/${i}/version`).toBe(PROTOCOL_VERSION)
          const surfaceId = surfaceIdOf(message)
          expect(surfaceId, `/${i} has a surfaceId`).toBeTypeOf("string")
          const create = isRecord(message) ? message.createSurface : undefined
          if (isRecord(create) && typeof create.catalogId === "string") {
            expect(create.catalogId, `/${i}/createSurface/catalogId`).toBe(TSWEBUI_CATALOG_ID)
            knownSurfaces.set(surfaceId as string, create.catalogId)
          }
          const catalogId = knownSurfaces.get(surfaceId as string)
          expect(catalogId, `/${i}: surface "${surfaceId}" was created first`).toBeDefined()
          const result = validator.validateServerMessage(message, catalogId ?? TSWEBUI_CATALOG_ID)
          expect(result.valid, `/${i} ${describeFailure(result)}`).toBe(true)
          expect(checkMessageIntegrity(message), `/${i} integrity`).toEqual([])
        })
      })
    }
  })

  describe("file references", () => {
    const MARKDOWN_LINK = /\[[^\]]*\]\(([^)\s]+)\)/g
    const CODE_SPAN = /`([^`\s]+)`/g
    const REPO_PREFIXES = ["packages/", "tswebui-docs/", ".github/"]

    for (const doc of LINKED_DOCS) {
      it(`every file referenced in ${doc} exists`, () => {
        const text = read(doc)
        // The root README of the public repository is written for the export's layout.
        const atPublicRoot = doc === "public/README.md" || (IS_PUBLIC_REPO && doc === "README.md")
        const base = dirname(resolve(REPO_ROOT, doc))
        const missing: string[] = []
        for (const match of text.matchAll(MARKDOWN_LINK)) {
          const target = match[1] ?? ""
          const blob = PUBLIC_BLOB.exec(target)
          if (blob !== null) {
            if (!inPublicRepo(decodeURI(blob[1] ?? ""))) missing.push(target)
            continue
          }
          if (/^(https?:|mailto:|#)/.test(target)) continue
          const file = decodeURI(target.replace(/[#?].*$/, ""))
          const found = atPublicRoot ? inPublicRepo(file) : existsSync(resolve(base, file))
          if (!found) missing.push(target)
        }
        for (const match of text.matchAll(CODE_SPAN)) {
          const path = match[1] ?? ""
          if (!REPO_PREFIXES.some((prefix) => path.startsWith(prefix))) continue
          if (/[<*{]/.test(path)) continue
          if (!existsSync(resolve(REPO_ROOT, path))) missing.push(path)
        }
        expect(missing).toEqual([])
      })
    }
  })
})
