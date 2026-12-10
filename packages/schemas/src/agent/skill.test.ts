/// <reference types="node" />
/**
 * Checks the Agent Skill `skills/tswebui-a2ui/`: the SKILL.md frontmatter and size,
 * every `json a-2-ui` block in SKILL.md and references/components.md validates without errors,
 * every `json a-2-ui-wrong <CODE>` block reports <CODE>, and every relative link exists.
 */
import { existsSync, readFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { beforeAll, describe, expect, it } from "vitest"
import { discoverNode } from "../discover.node"
import {
  AGENT_FINDING_CODES,
  type AgentValidationContext,
  createAgentValidationContext,
  validateAgentMessages,
} from "./validateMessages"

const HERE = dirname(fileURLToPath(import.meta.url))
const SKILL_DIR = join(HERE, "..", "..", "..", "..", "skills", "tswebui-a2ui")
const SKILL_MD = join(SKILL_DIR, "SKILL.md")
const REFERENCE_MD = join(SKILL_DIR, "references", "components.md")

type Block = { readonly line: number; readonly json: string; readonly expected?: string }

const FENCE = /^```json a-2-ui(?:-wrong ([A-Z_]+))?\s*$/

/** The `json a-2-ui` and `json a-2-ui-wrong <CODE>` blocks of a markdown text. */
function extractBlocks(markdown: string): Block[] {
  const blocks: Block[] = []
  let open: { line: number; lines: string[]; expected?: string } | undefined
  markdown.split("\n").forEach((text, index) => {
    if (open !== undefined) {
      if (text.trim() === "```") {
        blocks.push({ line: open.line, json: open.lines.join("\n"), expected: open.expected })
        open = undefined
      } else {
        open.lines.push(text)
      }
      return
    }
    const fence = FENCE.exec(text)
    if (fence !== null) open = { line: index + 1, lines: [], expected: fence[1] }
  })
  if (open !== undefined) throw new Error(`Unclosed a-2-ui block at line ${open.line}`)
  return blocks
}

/** Frontmatter keys of a `---` delimited YAML block with single-line `key: value` entries. */
function frontmatter(markdown: string): Record<string, string> | undefined {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(markdown)
  if (match?.[1] === undefined) return undefined
  const entries = match[1].split("\n").map((line) => {
    const index = line.indexOf(":")
    return [line.slice(0, index).trim(), line.slice(index + 1).trim()] as const
  })
  return Object.fromEntries(entries)
}

let context: AgentValidationContext
let skill: string

beforeAll(async () => {
  context = createAgentValidationContext({ components: await discoverNode() })
  skill = readFileSync(SKILL_MD, "utf8")
})

const codesOf = (json: string) => validateAgentMessages(json, { context })

describe("SKILL.md", () => {
  it("has the frontmatter name and description and at most 500 lines", () => {
    const meta = frontmatter(skill)
    expect(meta?.name).toBe("tswebui-a2ui")
    expect(meta?.description?.length ?? 0).toBeGreaterThan(40)
    expect(meta?.description).toMatch(/Use it when/)
    expect(skill.split("\n").length).toBeLessThanOrEqual(500)
  })

  it("has valid a-2-ui examples without errors", () => {
    const blocks = extractBlocks(skill).filter((block) => block.expected === undefined)
    expect(blocks.length).toBeGreaterThanOrEqual(8)
    for (const block of blocks) {
      const errors = codesOf(block.json).filter((finding) => finding.severity === "error")
      expect(errors, `SKILL.md line ${block.line}`).toEqual([])
    }
  })

  it("has only warning-free right examples", () => {
    for (const block of extractBlocks(skill).filter((item) => item.expected === undefined)) {
      expect(codesOf(block.json), `SKILL.md line ${block.line}`).toEqual([])
    }
  })

  it("has wrong snippets that report their expected finding code", () => {
    const wrong = extractBlocks(skill).filter((block) => block.expected !== undefined)
    const expected = wrong.map((block) => block.expected)
    expect(expected).toEqual(
      expect.arrayContaining([
        AGENT_FINDING_CODES.COLLECTION_ACTION_LITERAL,
        AGENT_FINDING_CODES.OUTPUT_PROP_LITERAL,
        AGENT_FINDING_CODES.DATE_WITHOUT_OFFSET,
        AGENT_FINDING_CODES.MISSING_ROOT,
        AGENT_FINDING_CODES.MISSING_REQUIRED_PROP,
      ])
    )
    for (const block of wrong) {
      expect(Object.values(AGENT_FINDING_CODES)).toContain(block.expected)
      const codes = codesOf(block.json).map((finding) => finding.code)
      expect(codes, `SKILL.md line ${block.line}`).toContain(block.expected)
    }
  })

  it("links only to existing files", () => {
    const links = [...skill.matchAll(/\]\(([^)\s]+)\)/g)]
      .map((match) => match[1] ?? "")
      .filter((target) => !/^[a-z]+:/i.test(target) && !target.startsWith("#"))
    expect(links).toContain("references/components.md")
    for (const target of links) {
      const path = resolve(SKILL_DIR, target.split("#")[0] ?? "")
      expect(existsSync(path), target).toBe(true)
    }
  })
})

describe("references/components.md", () => {
  it("has one valid minimal example per component", () => {
    const blocks = extractBlocks(readFileSync(REFERENCE_MD, "utf8"))
    expect(blocks).toHaveLength(54)
    for (const block of blocks) {
      expect(block.expected).toBeUndefined()
      const errors = codesOf(block.json).filter((finding) => finding.severity === "error")
      expect(errors, `components.md line ${block.line}`).toEqual([])
    }
  })
})

describe("extractBlocks", () => {
  it("reads right and wrong blocks and rejects an unclosed one", () => {
    const text = "```json a-2-ui\n[1]\n```\n\n```json a-2-ui-wrong MISSING_ROOT\n[2]\n```\n"
    expect(extractBlocks(text)).toEqual([
      { line: 1, json: "[1]", expected: undefined },
      { line: 5, json: "[2]", expected: "MISSING_ROOT" },
    ])
    expect(() => extractBlocks("```json a-2-ui\n[")).toThrow(/Unclosed/)
  })
})
