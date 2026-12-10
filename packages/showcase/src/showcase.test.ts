/// <reference types="node" />
import { resolve } from "node:path"
import { testContext } from "@tswebui/agent/blueprints/testContext"
import type { Language } from "@tswebui/agent/types"
import { validateOutgoing } from "@tswebui/agent/validateOutgoing"
import { LANGUAGES } from "@tswebui/catalog/runtime/locale"
import type { ComponentDef } from "@tswebui/protocol/types"
import { createCatalogValidator } from "@tswebui/schemas/build/validator"
import { listComponentFolders } from "@tswebui/schemas/discover.node"
import { ICON_NAMES } from "@tswebui/schemas/schema/common"
import { afterEach, describe, expect, it, vi } from "vitest"
import { agent } from "./agent"
import { schemas } from "./config"
import { ruianAnswer } from "./exampleServices"
import { showcasePages } from "./pages"

const COMPONENTS_DIR = resolve(import.meta.dirname, "../../schemas/src/components")
const publicFolders = (await listComponentFolders(COMPONENTS_DIR))
  .filter((name) => !name.startsWith("_"))
  .sort()
const validator = createCatalogValidator(schemas)

describe("showcase pages", () => {
  it("has a page for every public component folder and none for an internal one", () => {
    const [overview, ...pages] = showcasePages()
    expect(overview?.path).toBe("/")
    expect(publicFolders).toContain("Button")
    expect(pages.map((page) => page.id)).toEqual(publicFolders)
    expect(pages.map((page) => page.path)).toEqual(publicFolders.map((name) => `/${name}`))
  })

  it.each(LANGUAGES)(
    "every page is valid and shows both examples and the props (%s)",
    async (lang) => {
      for (const name of publicFolders) {
        const batch = await agent.start(testContext(lang, `/${name}`))
        validateOutgoing(batch, validator, { force: true })
        const [message] = batch
        if (message === undefined || !("createSurface" in message)) throw new Error("no surface")
        const { components = [], dataModel } = message.createSurface
        expect(dataModel).toMatchObject({ nav: { active: name } })

        const of = (type: string): ComponentDef[] =>
          components.filter((def) => def.component === type)
        const live = of("ShowcaseExample").map((def) => [def.name, def.example])
        expect(live.slice(0, 2), name).toEqual([
          [name, "minimal"],
          [name, "full"],
        ])
        const texts = of("Markdown").map((def) => String(def.content))
        expect(texts.filter((text) => text.startsWith("```json\n"))).toHaveLength(live.length)
        const props = texts.at(-1) ?? ""
        expect(props, name).toContain(lang === "cs" ? "| Vlastnost | Typ |" : "| Prop | Type |")
      }
    }
  )
})

it("the Icon page has a button with a tooltip for every icon", async () => {
  const [message] = await agent.start(testContext("en", "/Icon"))
  if (message === undefined || !("createSurface" in message)) throw new Error("no surface")
  const buttons = (message.createSurface.components ?? []).filter(
    (def) => def.component === "Button"
  )
  expect(buttons.map((def) => def.tooltip)).toEqual([...ICON_NAMES])
})

describe("example services", () => {
  const answer = (path: string): unknown => ruianAnswer(new URL(path, "http://showcase.test"))
  const found = (query: string): string[] =>
    (
      answer(`/api/ruian/suggest?q=${encodeURIComponent(query)}`) as { items: { text: string }[] }
    ).items.map(({ text }) => text)

  it("filters the sample addresses by every word, without case and diacritics", () => {
    expect(found("Dlouha")).toEqual(["Dlouhá 12, Staré Město, 11000 Praha"])
    expect(found("na PETŘINÁCH 276")).toEqual(["Na Petřinách 276/10, Veleslavín, 16200 Praha 6"])
    expect(found("Praha")).toHaveLength(2)
    expect(found("Dlouhá Brno")).toEqual([])
  })

  it("answers the RÚIAN proxy paths only", () => {
    expect(answer("/base/api/ruian/address/22282475")).toMatchObject({
      kod: 22282475,
      line1: "Na Petřinách 276/10",
      obec: "Praha",
      psc: "16200",
    })
    expect(answer("/api/uploads")).toBeUndefined()
  })
})

describe("the notice about sample addresses", () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  async function alerts(lang: Language, name: string): Promise<string[]> {
    const batch = await agent.start(testContext(lang, `/${name}`))
    validateOutgoing(batch, validator, { force: true })
    const [message] = batch
    if (message === undefined || !("createSurface" in message)) throw new Error("no surface")
    return (message.createSurface.components ?? [])
      .filter((def) => def.component === "Alert")
      .map((def) => String(def.text))
  }

  it.each([
    ["cs", "ukázkových adresách"],
    ["en", "sample addresses"],
  ] as const)(
    "is on the AddressAutocomplete page of the static build only (%s)",
    async (lang, text) => {
      expect(await alerts(lang, "AddressAutocomplete")).toEqual([])
      vi.stubEnv("PROD", true)
      expect(await alerts(lang, "AddressAutocomplete")).toEqual([expect.stringContaining(text)])
      expect(await alerts(lang, "Button")).toEqual([])
    }
  )
})
