/**
 * Vite/Vitest only; the server uses catalog.ts/rules.ts/bindingMap.ts with discoverNode().
 * Same builders with the discovered production components (`discover.ts`) as the default.
 */

import type { BindingMap } from "@tswebui/protocol/bindingMap"
import type { A2uiValidator } from "@tswebui/protocol/validate"
import { discoverSchemas } from "../discover"
import type { DiscoveredSchema } from "../schema/discovery"
import * as bindingMap from "./bindingMap"
import * as catalog from "./catalog"
import * as rules from "./rules"
import * as validator from "./validator"

export { loadExamples } from "./examples"

export const buildCatalog = (
  components: readonly DiscoveredSchema[] = discoverSchemas()
): catalog.TswebuiCatalog => catalog.buildCatalog(components)

export const buildRules = (components: readonly DiscoveredSchema[] = discoverSchemas()): string =>
  rules.buildRules(components)

export const buildBindingMap = (
  components: readonly DiscoveredSchema[] = discoverSchemas()
): BindingMap => bindingMap.buildBindingMap(components)

export const createCatalogValidator = (
  components: readonly DiscoveredSchema[] = discoverSchemas(),
  options: validator.CatalogValidatorOptions = {}
): A2uiValidator => validator.createCatalogValidator(components, options)
