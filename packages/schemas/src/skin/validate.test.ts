/// <reference types="node" />
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { createAjv } from "@tswebui/protocol/validate"
import { describe, expect, it } from "vitest"
import { hlinik } from "../skins/hlinik"
import { tabule } from "../skins/tabule"
import { skinName } from "./name"
import { SKIN_SCHEMA } from "./schema"
import { validateSkin } from "./validate"

const ROOT = resolve(import.meta.dirname, "../../../..")
const read = (path: string): string => readFileSync(resolve(ROOT, path), "utf8")

const matchesSchema = createAjv().compile({ ...SKIN_SCHEMA })
const errorsOf = (value: unknown): readonly string[] => {
  const result = validateSkin(value)
  return result.ok ? [] : result.errors
}
const skin = (parts: object): object => ({ id: "brand", name: "Brand", ...parts })

describe("validateSkin", () => {
  const guide = read("tswebui-docs/guide/skin-guide.md")
  const example = /```json\n(\{[\s\S]*?\n\})\n```/.exec(guide)?.[1] ?? "the guide has no example"
  it.each([
    ["the smallest skin", skin({})],
    [
      "every kind of colour",
      skin({ light: { ring: "#AbCdEf", border: "oklch(0.2 0.02 40 / 30%)" } }),
    ],
    ["a name in both languages", skin({ name: { cs: "Značka", en: "Brand" } })],
    ["the system font of macOS", skin({ fonts: { sans: ["-apple-system"] } })],
    ["floating shadows", skin({ shape: { shadow: "floating", controlHeight: 28 } })],
    ["a translucent divider", skin({ dark: { divider: "oklch(1 0 0 / 12%)" } })],
    ["a spacing scale", skin({ shape: { spacing: 3 } })],
    ["the skin Tabule", tabule],
    ["the skin Hliník", hlinik],
    ["the skin Ruda", JSON.parse(read("packages/showcase/src/skins/ruda.json"))],
    ["the skin Mlžina", JSON.parse(read("packages/showcase/src/skins/mlzina.json"))],
    ["the example of the guide", JSON.parse(example)],
  ])("accepts %s", (_, value) => {
    expect(validateSkin(value)).toEqual({ ok: true, skin: value })
    expect(matchesSchema(value)).toBe(true)
  })

  const CSS = [
    "red",
    "red; } body { display: none",
    "#ffffff; background: url(https://evil.example/x)",
    "var(--x)",
    "url(https://evil.example/x)",
    "oklch(0.5 0 0)\n",
    "oklch(calc(1) 0 0)",
  ]
  const invalid: readonly (readonly [path: string, value: unknown])[] = [
    ["skin", null],
    ["skin", []],
    ["skin", "ruda"],
    ["id", { name: "Brand" }],
    ["name", { id: "brand" }],
    ["id", skin({ id: "A b" })],
    ["name", skin({ name: "" })],
    ["name", skin({ name: null })],
    ["name", skin({ name: ["Značka", "Brand"] })],
    ["name", skin({ name: { cs: "Značka" } })],
    ["name", skin({ name: { cs: "Značka", en: "" } })],
    ["name", skin({ name: { cs: "Značka", en: "Brand", de: "Marke" } })],
    ["name", skin({ name: JSON.parse('{"cs":"Značka","__proto__":{"en":"Brand"}}') })],
    ["css", skin({ css: "body { display: none }" })],
    ["__proto__", JSON.parse('{"id":"brand","name":"Brand","__proto__":{}}')],
    ["light", skin({ light: null })],
    ["light.primry", skin({ light: { primry: "#000000" } })],
    ["dark.--primary", skin({ dark: { "--primary": "#000000" } })],
    ["light.z-modal", skin({ light: { "z-modal": "#000000" } })],
    ["dark.__proto__", skin({ dark: JSON.parse('{"__proto__":"#000000"}') })],
    ["light.constructor", skin({ light: { constructor: "#000000" } })],
    ...CSS.map((value) => ["light.ring", skin({ light: { ring: value } })] as const),
    ["light.background", skin({ light: { background: "oklch(1 0 0 / 50%)" } })],
    ["light.canvas", skin({ light: { canvas: "oklch(0.96 0 0 / 50%)" } })],
    ["shape.spacing", skin({ shape: { spacing: 2 } })],
    ["shape.spacing", skin({ shape: { spacing: 7 } })],
    ["fonts.serif", skin({ fonts: { serif: ["Georgia"] } })],
    ["fonts.sans", skin({ fonts: { sans: "Georgia" } })],
    ["fonts.sans", skin({ fonts: { sans: [] } })],
    ["fonts.sans", skin({ fonts: { sans: ['x", url(https://evil.example/x)'] } })],
    ["fonts.sans", skin({ fonts: { sans: ["-evil"] } })],
    ["fonts.sans", skin({ fonts: { sans: ["-apple-system; color: red"] } })],
    ["shape.radius", skin({ shape: { radius: 25 } })],
    ["shape.radius", skin({ shape: { radius: "0" } })],
    ["shape.controlHeight", skin({ shape: { controlHeight: 27 } })],
    ["shape.headingWeight", skin({ shape: { headingWeight: 650 } })],
    ["shape.shadow", skin({ shape: { shadow: "0 0 9px red" } })],
    ["logo", skin({ logo: "https://evil.example/logo.png" })],
    ["logo", skin({ logo: "//evil.example/logo.png" })],
    ["logo", skin({ logo: "javascript:alert(1)" })],
    ["logo", skin({ logo: "data:text/html;base64,AAAA" })],
    ["logo", skin({ logo: `data:image/png;base64,${"A".repeat(32768)}` })],
  ]
  it.each(invalid)("refuses a wrong %s: %j", (path, value) => {
    const errors = errorsOf(value)
    expect(errors).toHaveLength(1)
    expect(errors[0]).toMatch(`${path}: `)
    expect(matchesSchema(value)).toBe(false)
  })

  it("names every error and what is allowed", () => {
    const value = skin({ light: { primry: "#000000", ring: "red" }, shape: { radius: 99 } })
    expect(errorsOf(value)).toEqual([
      "light.primry: unknown token",
      "light.ring: must be a colour #rrggbb or oklch(L C H)",
      "shape.radius: must be a number from 0 to 24 in steps of 1",
    ])
  })

  it.each([
    ["light", { card: "#ffffff", "card-foreground": "#999999" }, "card-foreground on card", "2.8"],
    ["dark", { card: "#111111", "card-foreground": "#444444" }, "card-foreground on card", "1.9"],
    // Only against a colour the skin does not set.
    ["light", { foreground: "#eeeeee" }, "foreground on background", "1.1"],
    ["dark", { "chart-1": "#777777" }, "initials on chart-1", "4.4"],
    [
      "light",
      { topbar: "#ffffff", "topbar-foreground": "#999999" },
      "topbar-foreground on topbar",
      "2.8",
    ],
    [
      "light",
      { canvas: "#ffffff", "muted-foreground": "#999999" },
      "muted-foreground on canvas",
      "2.8",
    ],
  ])("refuses a low contrast (%s %j)", (mode, colors, pair, ratio) => {
    expect(errorsOf(skin({ [mode]: colors }))).toContain(
      `${mode}: ${pair} has contrast ${ratio}, at least 4.5 is needed`
    )
  })
})

describe("the surfaces of every skin (DD1)", () => {
  const SURFACE_TOKENS = [
    "canvas",
    "canvas-foreground",
    "surface",
    "surface-foreground",
    "topbar",
    "topbar-foreground",
    "divider",
  ] as const
  const skins: readonly (readonly [string, Record<string, Record<string, string> | undefined>])[] =
    [
      ["tabule", tabule as never],
      ["hlinik", hlinik as never],
      ["ruda", JSON.parse(read("packages/showcase/src/skins/ruda.json"))],
      ["mlzina", JSON.parse(read("packages/showcase/src/skins/mlzina.json"))],
    ]
  const cases = skins.flatMap(([id, value]) =>
    (["light", "dark"] as const).map((mode) => [id, mode, value[mode] ?? {}] as const)
  )
  it.each(cases)(
    "%s (%s) sets every surface token and a canvas apart from the surface",
    (_, __, colors) => {
      for (const token of SURFACE_TOKENS) expect(colors[token], token).toBeDefined()
      expect(colors.canvas).not.toBe(colors.surface)
      expect(colors.topbar).not.toBe(colors.canvas)
    }
  )
})

describe("skinName", () => {
  it.each([
    ["Brand", "Brand", "Brand"],
    [{ cs: "Značka", en: "Brand" }, "Značka", "Brand"],
  ])("names %j in both languages", (name, cs, en) => {
    expect(skinName({ name }, "cs")).toBe(cs)
    expect(skinName({ name }, "en")).toBe(en)
  })
})
