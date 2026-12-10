import { describe, expect, it } from "vitest"
import {
  type CatalogScope,
  callsIn,
  catalogOfCall,
  catalogOfComponent,
  catalogProblem,
  checkCatalogVersions,
} from "./catalogs"
import { BASIC_COMPONENT_NAMES } from "./constants"
import { a2uiSchemas } from "./schemas"

const scope = (catalogId: string): CatalogScope => ({
  surfaceId: "s",
  catalogId,
  has: (id) => ["a", "b"].includes(id),
})

describe("catalog resolution", () => {
  it("takes the named catalog, else the surface's", () => {
    expect(catalogOfComponent({ component: "X" }, scope("a"))).toEqual({ catalogId: "a" })
    expect(catalogOfComponent({ component: "X", "@catalogId": "b" }, scope("a"))).toEqual({
      catalogId: "b",
    })
    expect(catalogOfCall({ "@call": "f" }, scope("a"))).toEqual({ catalogId: "a" })
    expect(catalogOfCall({ "@call": "f", catalogId: "b" }, scope(""))).toEqual({ catalogId: "b" })
  })

  it("finds calls in lists, objects, actions and arguments, but not in metadata", () => {
    const f = { "@call": "f" }
    const component = {
      "@metadata": { extensions: { x: f } },
      items: [{ deep: f }],
      action: { functionCall: { "@call": "g", args: { v: f } } },
    }
    expect([...callsIn(component)].map(({ path }) => path.join("/"))).toEqual([
      "items/0/deep",
      "action/functionCall",
      "action/functionCall/args/v",
    ])
  })

  it("leaves system functions without a catalog, but not the calls in their arguments", () => {
    const row = (offset: unknown) => ({
      id: "r",
      component: "X",
      "@catalogId": "a",
      text: { "@call": "@index", args: { offset } },
    })
    expect(catalogProblem([row(1)], scope(""))).toBeUndefined()
    expect(catalogProblem([row({ "@call": "f" })], scope(""))).toMatchObject({
      path: "/0/text/args/offset",
      message: expect.stringContaining("has no default catalogId"),
    })
  })

  it("refuses a catalog of another protocol version", () => {
    expect(() => checkCatalogVersions([{ catalogId: "a" }])).not.toThrow()
    expect(() => checkCatalogVersions([{ catalogId: "a", protocolVersion: "v0.9" }])).toThrow(
      "Protocol version mismatch"
    )
  })
})

it("BASIC_COMPONENT_NAMES are the components of the basic catalog", () => {
  const components = a2uiSchemas.basicCatalog.components as object
  expect([...BASIC_COMPONENT_NAMES].sort()).toEqual(Object.keys(components).sort())
})
