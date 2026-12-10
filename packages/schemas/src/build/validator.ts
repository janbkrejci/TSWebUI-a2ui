/**
 * Validator entry point for the server and tests. The basic catalog is built into
 * `createValidator`, so only the TSWebUI catalog is passed.
 */
import { type A2uiValidator, createValidator } from "@tswebui/protocol/validate"
import type { DiscoveredSchema } from "../schema/discovery"
import { buildCatalog, withOpenFunctions } from "./catalog"

export interface CatalogValidatorOptions {
  /**
   * Accept calls of functions outside the catalog, which the renderer sends to the agent
   * (`withOpenFunctions`); default false.
   */
  readonly openFunctions?: boolean
}

/** A validator accepting the basic catalog and the TSWebUI catalog built from `components`. */
export function createCatalogValidator(
  components: readonly DiscoveredSchema[],
  options: CatalogValidatorOptions = {}
): A2uiValidator {
  const catalog = buildCatalog(components)
  return createValidator({
    catalogs: [options.openFunctions === true ? withOpenFunctions(catalog) : catalog],
  })
}
