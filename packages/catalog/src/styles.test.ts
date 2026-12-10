/// <reference types="node" />
import { readFileSync } from "node:fs"
import { access, readFile } from "node:fs/promises"
import { dirname, isAbsolute, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { composite, contrast, oklch, parseColor } from "@tswebui/schemas/skin/color"
import { CONTRAST_PAIRS, MIN_CONTRAST, pairContrast } from "@tswebui/schemas/skin/contrast"
import { COLOR_TOKENS, DEFAULT_COLORS } from "@tswebui/schemas/skin/tokens"
import { SKIN_VARIABLES } from "@tswebui/schemas/skin/variables"
import { compile } from "tailwindcss"
import { describe, expect, it } from "vitest"
import { cn } from "./lib/cn"

const STYLES_DIR = join(dirname(fileURLToPath(import.meta.url)), "styles")
const tokensCss = readFileSync(join(STYLES_DIR, "tokens.css"), "utf8")
const globalsCss = readFileSync(join(STYLES_DIR, "globals.css"), "utf8")

const stripComments = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, "")

/** Collects `--name: value;` declarations from the first block opened by `selector {`. */
function blockVars(css: string, selector: string): Map<string, string> {
  const clean = stripComments(css)
  const start = clean.indexOf(`${selector} {`)
  if (start < 0) throw new Error(`block ${selector} not found`)
  const open = clean.indexOf("{", start)
  const close = clean.indexOf("}", open)
  const body = clean.slice(open + 1, close)
  const vars = new Map<string, string>()
  for (const m of body.matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)) {
    vars.set(m[1] as string, (m[2] as string).trim())
  }
  return vars
}

const light = blockVars(tokensCss, ":root")
const dark = blockVars(tokensCss, ".dark")
const theme = blockVars(globalsCss, "@theme inline")

describe("tokens.css", () => {
  it.each(COLOR_TOKENS)("--%s is defined in :root and .dark", (name) => {
    expect(light.has(name)).toBe(true)
    expect(dark.has(name)).toBe(true)
  })

  it("has the colours a skin starts from (DEFAULT_COLORS), and no other", () => {
    expect(Object.fromEntries(dark)).toEqual(DEFAULT_COLORS.dark)
    const colors = [...light].filter(([name]) => dark.has(name))
    expect(Object.fromEntries(colors)).toEqual(DEFAULT_COLORS.light)
  })

  it("has every other variable a skin sets in :root", () => {
    const names = [...light.keys()].filter((name) => !name.startsWith("z-"))
    expect([...SKIN_VARIABLES].sort()).toEqual(names.map((name) => `--${name}`).sort())
  })

  it("defines --radius in :root", () => {
    expect(light.get("radius")).toBe("0.625rem")
  })

  it("defines one spacing scale, --spacing, in :root (DD2)", () => {
    expect(light.get("spacing")).toBe("0.25rem")
  })

  it.each(["light", "dark"] as const)(
    "sets the work surface apart from the canvas (%s, DD1)",
    (mode) => {
      const { canvas, surface } = DEFAULT_COLORS[mode]
      expect(canvas).not.toBe(surface)
      expect(
        Math.abs(parseColor(canvas).lightness - parseColor(surface).lightness)
      ).toBeGreaterThanOrEqual(0.02)
    }
  )

  it.each([
    "canvas",
    "canvas-foreground",
    "surface",
    "surface-foreground",
    "topbar",
    "topbar-foreground",
    "divider",
  ])("maps --%s to a Tailwind colour", (name) => {
    expect(theme.get(`color-${name}`)).toBe(`var(--${name})`)
  })

  it("orders z-index layers window < modal < popover < toast", () => {
    const z = ["window", "modal", "popover", "toast"].map((n) => Number(light.get(`z-${n}`)))
    for (const v of z) expect(Number.isFinite(v)).toBe(true)
    for (let i = 1; i < z.length; i++) expect(z[i]).toBeGreaterThan(z[i - 1] as number)
  })
})

describe("globals.css", () => {
  it.each(COLOR_TOKENS)("@theme inline maps --color-%s", (name) => {
    expect(theme.get(`color-${name}`)).toBe(`var(--${name})`)
  })

  it("uses self-hosted Geist fonts", () => {
    expect(light.get("font-sans")).toMatch(/^"Geist Variable"/)
    expect(light.get("font-mono")).toMatch(/^"Geist Mono Variable"/)
  })

  it.each([
    "font-sans",
    "font-mono",
    "font-weight-heading",
    "font-weight-label",
    "shadow-xs",
    "shadow-sm",
    "shadow-md",
    "shadow-lg",
  ])("@theme inline reads --%s at runtime", (name) => {
    expect(light.has(name)).toBe(true)
    expect(theme.get(name)).toBe(`var(--${name})`)
  })

  it("derives the control sizes from --control-height", () => {
    const sizes = [...theme].filter(([name]) => name.startsWith("spacing-control"))
    expect(sizes).toHaveLength(5)
    for (const [name, value] of sizes) expect(value, name).toContain("var(--control-height)")
  })

  it.each([
    '@import "tailwindcss";',
    '@import "tw-animate-css";',
    '@import "@fontsource-variable/geist";',
    '@import "@fontsource-variable/geist-mono";',
    '@import "./tokens.css";',
    '@plugin "@tailwindcss/typography";',
    "@custom-variant dark (&:is(.dark *));",
  ])("contains %s", (directive) => {
    expect(globalsCss).toContain(directive)
  })
})

describe("token contrast", () => {
  const white = parseColor("#ffffff")
  const black = oklch(0, 0, 0)

  it("black on white is 21:1, in both notations", () => {
    expect(contrast(black.rgb, white.rgb)).toBeCloseTo(21, 0)
    expect(contrast(parseColor("#000000").rgb, parseColor("oklch(1 0 0)").rgb)).toBeCloseTo(21, 0)
  })

  it("reads the same colour from both notations", () => {
    // sRGB red, whose OKLCH values are well known.
    const hex = parseColor("#ff0000")
    const same = parseColor("oklch(0.627955 0.257683 29.2339)")
    expect(hex.lightness).toBeCloseTo(same.lightness, 3)
    for (const i of [0, 1, 2] as const) expect(hex.rgb[i]).toBeCloseTo(same.rgb[i], 2)
  })

  it("composites like a browser: 50% black over white is #808080-ish", () => {
    const [r] = composite(black.rgb, 0.5, white.rgb)
    expect(r).toBeCloseTo(parseColor("#808080").rgb[0], 2)
  })

  it("covers the surfaces, the tones as text and the Avatar initials", () => {
    // 17 surfaces and 8 muted texts; 5 tones on 6 surfaces and on 2 tints of 5; 6 chart colours.
    expect(CONTRAST_PAIRS).toHaveLength(17 + 8 + 5 * (6 + 5 * 2) + 6)
  })

  const cases = (["light", "dark"] as const).flatMap((mode) =>
    CONTRAST_PAIRS.map((pair) => ({ mode, pair, tint: pair.tint ?? "no", ...pair }))
  )
  it.each(cases)("$text on $surface ($mode, $tint tint) >= 4.5", ({ mode, pair }) => {
    expect(pairContrast(pair, DEFAULT_COLORS[mode])).toBeGreaterThanOrEqual(MIN_CONTRAST)
  })
})

// --- Tailwind compile smoke test ---

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v)

const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined)

async function findPackageDir(id: string, from: string): Promise<string> {
  let dir = from
  for (;;) {
    const candidate = join(dir, "node_modules", id)
    try {
      await access(join(candidate, "package.json"))
      return candidate
    } catch {
      const parent = dirname(dir)
      if (parent === dir) throw new Error(`package ${id} not found from ${from}`)
      dir = parent
    }
  }
}

async function resolveStylesheet(id: string, base: string): Promise<string> {
  if (id.startsWith(".") || isAbsolute(id)) return resolve(base, id)
  const pkgDir = await findPackageDir(id, base)
  const pkg: unknown = JSON.parse(await readFile(join(pkgDir, "package.json"), "utf8"))
  let entry: string | undefined
  if (isRecord(pkg)) {
    const exportsField = pkg.exports
    const dot = isRecord(exportsField) ? exportsField["."] : undefined
    if (isRecord(dot)) entry = str(dot.style) ?? str(dot.default)
    else entry = str(dot)
    entry ??= str(pkg.style)
  }
  return join(pkgDir, entry ?? "index.css")
}

type CompileOptions = NonNullable<Parameters<typeof compile>[1]>
type LoadedModule = Awaited<ReturnType<NonNullable<CompileOptions["loadModule"]>>>

describe("Tailwind compile", () => {
  it("builds utilities, fonts and dark variant from globals.css", async () => {
    const compiler = await compile(globalsCss, {
      base: STYLES_DIR,
      loadStylesheet: async (id, base) => {
        const path = await resolveStylesheet(id, base)
        return { path, base: dirname(path), content: await readFile(path, "utf8") }
      },
      loadModule: async (id, base) => {
        const mod = (await import(id)) as { default: LoadedModule["module"] }
        return { path: id, base, module: mod.default }
      },
    })
    const css = compiler.build([
      "bg-success",
      "text-success-foreground",
      "bg-warning",
      "bg-info",
      "bg-chart-6",
      "bg-sidebar",
      "bg-overlay/50",
      "dark:bg-success",
      "font-sans",
      "font-mono",
      "z-window",
      "z-modal",
      "z-popover",
      "z-toast",
      "prose",
      "animate-in",
      "rounded-lg",
    ])
    for (const selector of [
      ".bg-success",
      ".text-success-foreground",
      ".bg-warning",
      ".bg-info",
      ".bg-chart-6",
      ".bg-sidebar",
      ".bg-overlay\\/50",
      ".dark\\:bg-success",
      ".font-sans",
      ".font-mono",
      ".z-window",
      ".z-modal",
      ".z-popover",
      ".z-toast",
      ".prose",
      ".animate-in",
      ".rounded-lg",
    ]) {
      expect(css, selector).toContain(selector)
    }
    expect(css).toContain("@font-face")
    expect(css).toContain("Geist Variable")
    expect(css).toContain("Geist Mono Variable")
    expect(css).toContain(":is(.dark *)")
  }, 20_000)
})

describe("cn", () => {
  it("lets later conflicting utilities win", () => {
    expect(cn("px-2", "px-4")).toBe("px-4")
    expect(cn("bg-primary", "bg-success")).toBe("bg-success")
    expect(cn("font-label", "font-normal")).toBe("font-normal")
    expect(cn("font-mono font-label", "font-heading")).toBe("font-mono font-heading")
    expect(cn("h-control", "h-full")).toBe("h-full")
    expect(cn("h-9 size-control", "size-control-sm")).toBe("size-control-sm")
  })

  it("drops falsy values and flattens arrays", () => {
    const off = false as boolean
    expect(cn("a", off && "b", ["c"])).toBe("a c")
  })
})
