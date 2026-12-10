/**
 * Conformance adapter for the official `select_catalog` action (`multi_catalog.yaml`): every component
 * and the function call of a case resolve with the functions the validator and the store use; the
 * result is the last catalog. The case writes `@catalogId` and `@call` without the `@`.
 */
import {
  type CatalogResolution,
  type CatalogScope,
  catalogOfCall,
  catalogOfComponent,
  checkCatalogVersions,
} from "@tswebui/protocol/catalogs"
import { type ConformanceCase, casesFor } from "@tswebui/protocol/conformance/load"
import { runCase } from "@tswebui/protocol/conformance/run"
import { describe, expect, it } from "vitest"

type Obj = { readonly [key: string]: unknown }

const isObject = (value: unknown): value is Obj =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const objectOf = (value: unknown): Obj => (isObject(value) ? value : {})

const catalogError = (message: string): Error =>
  Object.assign(new Error(message), { category: "CatalogError" })

function adapter(testCase: ConformanceCase): string {
  const args = objectOf(testCase.input.args)
  const surface = objectOf(args.surface)
  const supported = surface.supportedCatalogIds
  if (!Array.isArray(supported)) throw new Error("'supportedCatalogIds' must be an array")
  const scope: CatalogScope = {
    surfaceId: String(surface.id),
    catalogId: String(surface.defaultCatalogId ?? ""),
    has: (id) => supported.includes(id),
  }
  try {
    checkCatalogVersions(
      Object.entries(objectOf(args.catalogs)).map(([catalogId, catalog]) => ({
        catalogId,
        protocolVersion: objectOf(catalog).protocolVersion,
      }))
    )
  } catch (error) {
    throw catalogError(error instanceof Error ? error.message : String(error))
  }
  const found: CatalogResolution[] = Object.values(objectOf(args.components)).map((component) => {
    const { catalogId, ...rest } = objectOf(component)
    return catalogOfComponent({ ...rest, "@catalogId": catalogId }, scope)
  })
  if (isObject(args.functionCall)) {
    const { call, catalogId } = args.functionCall
    found.push(
      catalogOfCall(
        {
          "@call": String(call),
          ...(typeof catalogId === "string" ? { catalogId } : {}),
        },
        scope
      )
    )
  }
  let selected = scope.catalogId
  for (const resolution of found) {
    if (resolution.problem !== undefined) throw catalogError(resolution.problem)
    selected = resolution.catalogId
  }
  return selected
}

const cases = casesFor("select_catalog")

describe("conformance select_catalog", () => {
  it.each(cases)("$id", async (testCase) => {
    const result = await runCase(testCase, adapter)
    expect(result.status === "failed" ? result.failure.message : result.status).toBe("passed")
  })

  it("selects the six cases of multi_catalog.yaml", () => {
    expect(cases).toHaveLength(6)
    expect(new Set(cases.map((c) => c.file))).toEqual(new Set(["multi_catalog.yaml"]))
  })
})
