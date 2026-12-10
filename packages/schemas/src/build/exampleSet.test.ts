import { TSWEBUI_CATALOG_ID } from "@tswebui/protocol/constants"
import { describe, expect, it } from "vitest"
import { CatalogBuildError } from "./errors"
import { collectExamples } from "./exampleSet"

const surface = (catalogId: string) => ({
  version: "1.0",
  createSurface: { surfaceId: "s", catalogId },
})
const ok = [surface(TSWEBUI_CATALOG_ID)]
const components = [
  { name: "A", schema: {} },
  { name: "B", schema: {} },
]

describe("collectExamples", () => {
  it("rejects invalid message lists", () => {
    const run = (messages: unknown) =>
      collectExamples([{ component: "A", name: "minimal", messages }], components)
    expect(() => run([])).toThrow(CatalogBuildError)
    expect(() => run({})).toThrow(CatalogBuildError)
    expect(() => run([{ version: "1.0", deleteSurface: { surfaceId: "s" } }])).toThrow(
      CatalogBuildError
    )
    expect(() => run([surface("https://example.invalid/catalog.json")])).toThrow(CatalogBuildError)
  })

  it("filters unknown components and sorts by component, then name", () => {
    const result = collectExamples(
      [
        { component: "B", name: "minimal", messages: ok },
        { component: "Z", name: "minimal", messages: [] },
        { component: "A", name: "minimal", messages: ok },
        { component: "A", name: "full", messages: ok },
      ],
      components
    )
    expect(result.map(({ component, name }) => `${component}/${name}`)).toEqual([
      "A/full",
      "A/minimal",
      "B/minimal",
    ])
    expect(result[0]?.messages).toEqual(ok)
    expect(result[0]?.messages).not.toBe(ok)
  })
})
