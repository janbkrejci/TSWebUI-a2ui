/**
 * Renderer config of the client app (composition root, architecture.md §2.2): the discovered
 * production components, their binding map, the catalog function registry (basic + client
 * functions), the live theme/locale client state and the `openUrl` opener (a new window).
 */
import { catalogBindingMap } from "@tswebui/catalog/bindingMap"
import { discoverComponents } from "@tswebui/catalog/discover"
import { createCatalogClientState } from "@tswebui/catalog/functions/clientState"
import { createCatalogFunctionRegistry } from "@tswebui/catalog/functions/impl"
import { getLocale } from "@tswebui/catalog/runtime/locale"
import type { BindingMap } from "@tswebui/protocol/bindingMap"
import {
  BASIC_CATALOG_ID,
  BASIC_COMPONENT_NAMES,
  TSWEBUI_CATALOG_ID,
} from "@tswebui/protocol/constants"
import { createBasicFunctionRegistry } from "@tswebui/renderer/core/functions/basic/index"
import { openInNewWindow } from "@tswebui/renderer/core/functions/basic/openUrl"
import type { RendererCatalog, RendererFunctions } from "@tswebui/renderer/core/rendererCalls"
import {
  type CatalogImplementation,
  createRegistry,
  type Registry,
  type RendererConfig,
} from "@tswebui/renderer/react"

export interface AppRendererConfigOptions {
  /** Components to render; default: the discovered production components. */
  readonly registry?: Registry
  /** Binding map; default: the committed map of the production components. */
  readonly bindingMap?: BindingMap
}

/**
 * The app's renderer config; functions and client state are always the catalog ones. The components
 * of the basic catalog are drawn by the TSWebUI ones of the same name, which are their superset (D9).
 */
export function createAppRendererConfig(options: AppRendererConfigOptions = {}): RendererConfig {
  const own: CatalogImplementation = {
    registry: options.registry ?? createRegistry(discoverComponents()),
    bindingMap: options.bindingMap ?? catalogBindingMap,
    functions: createCatalogFunctionRegistry(),
  }
  const basic: CatalogImplementation = {
    registry: createRegistry(BASIC_COMPONENT_NAMES.flatMap((name) => own.registry.get(name) ?? [])),
    bindingMap: own.bindingMap,
    functions: createBasicFunctionRegistry(),
  }
  const catalogs = new Map([
    [TSWEBUI_CATALOG_ID, own],
    [BASIC_CATALOG_ID, basic],
  ])
  return {
    ...own,
    catalog: (id) => catalogs.get(id),
    clientState: createCatalogClientState(),
    openUrl: openInNewWindow,
  }
}

/** The functions the agent may call: those of `config` in the TSWebUI catalog, and the basic ones. */
export function rendererFunctions(config: RendererConfig): RendererFunctions {
  const basic = config.catalog?.(BASIC_CATALOG_ID)?.functions ?? createBasicFunctionRegistry()
  const catalogs = new Map<string, RendererCatalog>([
    [BASIC_CATALOG_ID, { registry: basic }],
    [TSWEBUI_CATALOG_ID, { registry: config.functions }],
  ])
  return {
    catalog: (id) => catalogs.get(id),
    getLocale: () => config.clientState?.getLocale() ?? getLocale(),
    ...(config.openUrl === undefined ? {} : { openUrl: config.openUrl }),
  }
}
