/// <reference types="vite/client" />
/**
 * Component test harness (architecture.md §4.5, §10.2): `renderA2UI` with the discovered
 * registry (internal components included), `buildCatalog()`, the binding map, the catalog
 * functions, live locale and theme client state, `OverlayProvider` and the global styles.
 *
 * Test-only module: it imports vitest and Testing Library through the renderer harness and must
 * never be imported from production code.
 */
import "../styles/globals.css"
import type { BindingMap } from "@tswebui/protocol/bindingMap"
import type { A2uiValidator } from "@tswebui/protocol/validate"
import type { LocalHandler } from "@tswebui/renderer/core/transport/local"
import {
  type AnyComponentDefinition,
  createRegistry,
  type Registry,
  type RendererConfig,
  RendererProvider,
} from "@tswebui/renderer/react"
import { type RenderA2UIResult, renderA2UI } from "@tswebui/renderer/react/testing"
import {
  buildBindingMap,
  buildCatalog,
  createCatalogValidator,
  loadExamples,
} from "@tswebui/schemas/build/browser"
import type { TswebuiCatalog } from "@tswebui/schemas/build/catalog"
import type { ComponentExample } from "@tswebui/schemas/build/exampleSet"
import { discoverSchemas } from "@tswebui/schemas/discover"
import type { DiscoveredSchema } from "@tswebui/schemas/schema/discovery"
import type { ReactNode } from "react"
import { onTestFinished } from "vitest"
import { discoverComponents } from "../discover"
import { createCatalogClientState } from "../functions/clientState"
import { createCatalogFunctionRegistry } from "../functions/impl"
import {
  DEFAULT_LANGUAGE,
  getLanguage,
  type Language,
  LOCALE_STORAGE_KEY,
  setLocale,
  toLocaleTag,
} from "../runtime/locale"
import { OverlayProvider } from "../runtime/overlay"
import {
  type AppTheme,
  getThemePreference,
  setThemePreference,
  THEME_STORAGE_KEY,
} from "../runtime/theme"
import { assertLive } from "./testGuard"

export type ComponentHarness = {
  readonly components: readonly AnyComponentDefinition[]
  readonly schemas: readonly DiscoveredSchema[]
  readonly registry: Registry
  readonly catalog: TswebuiCatalog
  readonly bindingMap: BindingMap
  readonly validator: A2uiValidator
  readonly examples: readonly ComponentExample[]
}

let cached: ComponentHarness | undefined

/** Discovery-backed harness including internal components; built once (Ajv compile is costly). */
export function componentHarness(): ComponentHarness {
  if (cached !== undefined) return cached
  const schemas = discoverSchemas({ includeInternal: true })
  const components = discoverComponents({ includeInternal: true })
  cached = {
    components,
    schemas,
    registry: createRegistry(components),
    catalog: buildCatalog(schemas),
    bindingMap: buildBindingMap(schemas),
    validator: createCatalogValidator(schemas),
    examples: loadExamples(schemas),
  }
  return cached
}

export type RenderComponentOptions = {
  /** Default `DEFAULT_LANGUAGE` ("cs"). */
  readonly locale?: Language
  /** Default "light". */
  readonly theme?: AppTheme
  /** Server side of the session, forwarded to `renderA2UI`. */
  readonly handler?: LocalHandler
  /** Clock for action timestamps. */
  readonly now?: () => Date
  /** False renders a component outside its place (`allowedParents`). */
  readonly checkComposition?: boolean
}

/**
 * Renders `messages` with the component harness. Sets the locale and theme stores for the test
 * and restores them (and their localStorage keys) when the test finishes. Calls assertLive()
 * first, so the body of a timed-out test stops here instead of rendering a second tree.
 */
export async function renderComponent(
  messages: readonly unknown[],
  options: RenderComponentOptions = {}
): Promise<RenderA2UIResult> {
  assertLive()
  const { registry, catalog, bindingMap } = componentHarness()
  const locale = options.locale ?? DEFAULT_LANGUAGE
  const theme = options.theme ?? "light"

  const previousLanguage = getLanguage()
  const previousPreference = getThemePreference()
  setLocale(locale)
  setThemePreference(theme)
  onTestFinished(() => {
    setThemePreference(previousPreference)
    setLocale(previousLanguage)
    localStorage.removeItem(THEME_STORAGE_KEY)
    localStorage.removeItem(LOCALE_STORAGE_KEY)
  })

  const functions = createCatalogFunctionRegistry()
  const config: RendererConfig = {
    registry,
    bindingMap,
    functions,
    clientState: createCatalogClientState(),
  }
  // The renderA2UI client state is static; this provider makes theme and locale live.
  const wrapper = ({ children }: { children?: ReactNode }) => (
    <RendererProvider config={config}>
      <OverlayProvider>{children}</OverlayProvider>
    </RendererProvider>
  )

  return renderA2UI(messages, {
    registry,
    catalog,
    bindingMap,
    functions,
    locale: toLocaleTag(locale),
    theme,
    wrapper,
    ...(options.handler === undefined ? {} : { handler: options.handler }),
    ...(options.now === undefined ? {} : { now: options.now }),
    ...(options.checkComposition === undefined
      ? {}
      : { checkComposition: options.checkComposition }),
  })
}
