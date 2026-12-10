/**
 * Test-only Ajv harness for single component schemas: registers the official
 * `common_types.json` and the basic catalog as the placeholder `catalog.json`, so that function calls
 * inside dynamic values resolve. Never import from production code.
 */
import { a2uiSchemas } from "@tswebui/protocol/schemas"
import { CATALOG_PLACEHOLDER_ID, createAjv } from "@tswebui/protocol/validate"
import { CatalogComponentCommon } from "./common"

export type ComponentValidate = ReturnType<ReturnType<typeof createAjv>["compile"]>

let counter = 0

/** Compiles one component (or prop) schema; `#/$defs/CatalogComponentCommon` resolves locally. */
export function compileComponentSchema(schema: object): ComponentValidate {
  const ajv = createAjv()
  ajv.addSchema({ ...a2uiSchemas.commonTypes })
  ajv.addSchema({ ...a2uiSchemas.basicCatalog, $id: CATALOG_PLACEHOLDER_ID })
  counter += 1
  return ajv.compile({
    $id: `https://test.invalid/component-${counter}.json`,
    $defs: { CatalogComponentCommon },
    ...schema,
  })
}
