/// <reference types="node" />
/**
 * The components take their look from the tokens of styles/tokens.css, so that a skin can change it
 * (KD2). This scans the component sources for colours, font weights and shadows that no token sets.
 */
import { readdirSync, readFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

const PACKAGES = resolve(dirname(fileURLToPath(import.meta.url)), "../..")
const SOURCES = ["catalog/src", "renderer/src", "react/src"] as const
/** Tests and the helpers only they use. */
const SKIPPED =
  /\.test\.tsx?$|\.d\.ts$|(^|\/)(testing|_Probe)\/|(test-support|flexSuite|testing)\.tsx?$/

/** What stays fixed on purpose. An entry that matches nothing any more fails the test. */
const EXCEPTIONS: ReadonlyArray<{
  readonly file: string
  readonly texts: readonly string[]
  readonly reason: string
}> = [
  {
    file: "catalog/src/components/Video/Video.tsx",
    texts: ["bg-black"],
    reason: "the bars around a picture of another aspect ratio are black in every player",
  },
  {
    file: "catalog/src/components/TopBar/flags.tsx",
    texts: ["#fff", "#d7141a", "#11457e", "#012169", "#C8102E"],
    reason: "the colours of national flags",
  },
  {
    file: "catalog/src/components/Markdown/CodeBlock.tsx",
    texts: [
      "react-syntax-highlighter/dist/esm/styles/prism",
      "react-syntax-highlighter/dist/esm/styles/prism/a11y-one-light",
    ],
    reason: "the palettes of syntax highlighting, chosen for their contrast as a whole",
  },
]

const HUES =
  "slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose"
const FIXED: readonly RegExp[] = [
  // Tailwind's own palette: bg-white, border-l-red-500.
  new RegExp(
    `(?<![\\w-])(?:bg|text|border|ring|fill|stroke|from|via|to|shadow|outline|divide|decoration|caret|accent|placeholder)(?:-(?:[trblxyse]|offset))?-(?:white|black|(?:${HUES})-\\d{2,3})\\b`,
    "g"
  ),
  /(?<!&)#(?:[\da-f]{8}|[\da-f]{6}|[\da-f]{3,4})\b(?!-)/gi,
  // A colour derived from a token is fine: oklch(from var(--chart-1) …).
  /\b(?:rgb|hsl|hwb|lab|lch|oklab|oklch|color)a?\((?!from var\()[^)]*\d[^)]*\)/g,
  /\b(?:fill|stroke|color|background|backgroundColor|borderColor)\s*[=:]\s*["'](?:white|black|red|green|blue|yellow|orange|purple|pink|gr[ae]y)["']/g,
  /react-syntax-highlighter\/[\w/-]*styles[\w/-]*/g,
  // font-heading and font-label, shadow-xs to shadow-lg read the tokens.
  /(?<![\w-])font-(?:thin|extralight|light|medium|semibold|bold|extrabold|black)\b/g,
  /(?<![\w-])shadow-(?:2xs|xl|2xl)\b/g,
]

/** Blanks the comments and keeps the lines; strings stay, also those with `//` or `/*` in them. */
function withoutComments(source: string): string {
  return source.replace(
    /("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\/\/.*|\/\*[\s\S]*?\*\//g,
    (match, text: string | undefined) => text ?? match.replace(/[^\n]/g, "")
  )
}

interface Finding {
  readonly line: number
  readonly text: string
}

function fixedLook(source: string): Finding[] {
  return withoutComments(source)
    .split("\n")
    .flatMap((code, index) =>
      FIXED.flatMap((pattern) =>
        [...code.matchAll(pattern)].map(([text]) => ({ line: index + 1, text }))
      )
    )
}

describe("the look of the components", () => {
  it("is found when it is fixed", () => {
    const planted = [
      'const a = "flex bg-green-600 hover:text-white border-l-red-500"',
      'const b = "font-semibold shadow-xl" // bg-red-500',
      'const c = { color: "#11aaFF", background: "rgb(1 2 3)" } /* #fff */',
      '<path fill="black" accept="image/*" stroke="oklch(0.5 0 0)" />',
      'import x from "react-syntax-highlighter/dist/esm/styles/prism"',
    ].join("\n")
    expect(fixedLook(planted).map(({ line, text }) => `${line} ${text}`)).toEqual([
      "1 bg-green-600",
      "1 text-white",
      "1 border-l-red-500",
      "2 font-semibold",
      "2 shadow-xl",
      "3 #11aaFF",
      "3 rgb(1 2 3)",
      "4 oklch(0.5 0 0)",
      '4 fill="black"',
      "5 react-syntax-highlighter/dist/esm/styles/prism",
    ])
  })

  it("is not found where a token sets it", () => {
    const source =
      '"bg-primary/90 font-heading font-mono shadow-lg text-chart-1 oklch(from var(--chart-1) l 0 0)"'
    expect(fixedLook(source)).toEqual([])
  })

  it("comes from the tokens only, but for the listed exceptions", () => {
    const unused = new Set(
      EXCEPTIONS.flatMap(({ file, texts }) => texts.map((t) => `${file} ${t}`))
    )
    const problems: string[] = []
    let scanned = 0
    for (const dir of SOURCES) {
      for (const name of readdirSync(join(PACKAGES, dir), { recursive: true }) as string[]) {
        const file = `${dir}/${name.split("\\").join("/")}`
        if (!/\.tsx?$/.test(file) || SKIPPED.test(file)) continue
        scanned += 1
        const allowed = EXCEPTIONS.find((exception) => exception.file === file)?.texts ?? []
        for (const { line, text } of fixedLook(readFileSync(join(PACKAGES, file), "utf8"))) {
          if (allowed.includes(text)) unused.delete(`${file} ${text}`)
          else problems.push(`${file}:${line} ${text}`)
        }
      }
    }
    expect(scanned).toBeGreaterThan(100)
    expect(problems).toEqual([])
    expect([...unused]).toEqual([])
  })
})
