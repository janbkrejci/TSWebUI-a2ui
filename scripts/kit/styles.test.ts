/**
 * Every design token works in the precompiled stylesheet `@tswebui/react/styles.css` (KD2): an
 * application without Tailwind changes the look of the components by setting the variables.
 */
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { beforeAll, describe, expect, it } from "vitest"
import { buildStyles, ROOT } from "./build.ts"

const CATALOG = join(ROOT, "packages/catalog/src")

/** Tokens that components read in inline styles, so no rule of the stylesheet names them. */
const INLINE = [
  { tokens: /^--chart-\d$/, source: "components/Chart/chartModel.ts", reads: "var(--chart-$" },
  { tokens: /^--z-\w+$/, source: "runtime/overlay.tsx", reads: "var(--z-$" },
] as const

interface Declaration {
  /** The preludes of the blocks around it, outermost first. */
  readonly path: readonly string[]
  readonly name: string
  readonly value: string
}

/** The declarations of a stylesheet. Comments and `url(…)` (the fonts) are dropped. */
function declarations(css: string): Declaration[] {
  const source = css
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/url\((?:"[^"]*"|'[^']*'|[^)]*)\)/g, "url()")
  const found: Declaration[] = []
  const path: string[] = []
  let text = ""
  let depth = 0
  let quote = ""
  const take = (): string => {
    const taken = text.trim()
    text = ""
    return taken
  }
  const declare = (): void => {
    const [, name, value] = /^([\w-]+)\s*:\s*([\s\S]*)$/.exec(take()) ?? []
    if (name !== undefined && value !== undefined) found.push({ path: [...path], name, value })
  }
  for (let i = 0; i < source.length; i++) {
    const char = source[i] as string
    if (char === "\\") {
      text += char + (source[++i] ?? "")
      continue
    }
    if (quote !== "") {
      if (char === quote) quote = ""
    } else if (char === '"' || char === "'") {
      quote = char
    } else if (char === "(") {
      depth += 1
    } else if (char === ")") {
      depth -= 1
    } else if (depth === 0 && char === "{") {
      path.push(take())
      continue
    } else if (depth === 0 && (char === ";" || char === "}")) {
      declare()
      if (char === "}") path.pop()
      continue
    }
    text += char
  }
  return found
}

type Variables = ReadonlyMap<string, string>

/** Puts the values of the variables in, also those the values themselves name. */
function resolveVars(value: string, variables: Variables, seen: readonly string[] = []): string {
  return value.replace(/var\((--[\w-]+)/g, (match, name: string) => {
    const next = variables.get(name)
    if (next === undefined || seen.includes(name)) return match
    return `${match}=${resolveVars(next, variables, [...seen, name])}`
  })
}

const isRoot = (selector: string | undefined): boolean =>
  selector !== undefined && /^(:root|:host|\.dark)(\s*,\s*(:root|:host|\.dark))*$/.test(selector)

const tokens = [
  ...new Set(
    declarations(readFileSync(join(CATALOG, "styles/tokens.css"), "utf8")).map(({ name }) => name)
  ),
]

describe("the precompiled stylesheet", () => {
  let css = ""
  let rules: Declaration[] = []
  const variables = new Map<string, string>()

  beforeAll(async () => {
    const dir = mkdtempSync(join(tmpdir(), "kit-styles-test-"))
    try {
      await buildStyles(join(ROOT, "packages/react"), join(dir, "styles.css"))
      css = readFileSync(join(dir, "styles.css"), "utf8")
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
    const all = declarations(css)
    rules = all.filter(({ path }) => !isRoot(path.at(-1)))
    // As in the cascade: a value outside the layers wins over one in a layer.
    const layered = ({ path }: Declaration): boolean => path.some((p) => p.startsWith("@layer"))
    const ofRoot = all.filter(({ path }) => isRoot(path.at(-1)))
    for (const d of ofRoot.filter(layered)) variables.set(d.name, d.value)
    for (const d of ofRoot.filter((d) => !layered(d))) variables.set(d.name, d.value)
  }, 60_000)

  it("holds no class that only a test names", () => {
    expect(css).toContain(".bg-primary")
    expect(css).not.toContain(".bg-chart-6")
  })

  it.each(tokens)("%s changes the look", (token) => {
    expect(variables.has(token), "defined").toBe(true)
    const inline = INLINE.find((entry) => entry.tokens.test(token))
    if (inline !== undefined) {
      expect(readFileSync(join(CATALOG, inline.source), "utf8")).toContain(inline.reads)
      return
    }
    const changed = new Map(variables).set(token, "changed")
    const affected = rules.filter(
      ({ value }) =>
        value.includes("var(") && resolveVars(value, variables) !== resolveVars(value, changed)
    )
    expect(affected).not.toEqual([])
  })
})
