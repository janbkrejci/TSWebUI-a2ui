/** Lazy, memoized in-memory catalog artifacts of the demo server (P2: built, not committed). */
import type { A2uiValidator } from "@tswebui/protocol/validate"
import { buildCatalog, type TswebuiCatalog } from "@tswebui/schemas/build/catalog"
import type { ComponentExample } from "@tswebui/schemas/build/exampleSet"
import { loadExamplesNode } from "@tswebui/schemas/build/examples.node"
import { buildRules } from "@tswebui/schemas/build/rules"
import { createCatalogValidator } from "@tswebui/schemas/build/validator"
import { discoverNode } from "@tswebui/schemas/discover.node"
import type { DiscoveredSchema } from "@tswebui/schemas/schema/discovery"

export type CatalogArtifacts = {
  readonly components: readonly DiscoveredSchema[]
  readonly catalog: TswebuiCatalog
  readonly rules: string
  readonly examples: readonly ComponentExample[]
  readonly validator: A2uiValidator
}

let cached: Promise<CatalogArtifacts> | undefined

async function build(): Promise<CatalogArtifacts> {
  // Node-safe modules only (the Vite variants use import.meta.glob); schemas load here, not at import.
  const components = await discoverNode()
  return {
    components,
    catalog: buildCatalog(components),
    rules: buildRules(components),
    examples: await loadExamplesNode(components),
    validator: createCatalogValidator(components),
  }
}

/** Catalog, rules, examples and validator of the production components; built once on first use. */
export function loadCatalogArtifacts(): Promise<CatalogArtifacts> {
  if (!cached) {
    const pending = build()
    cached = pending
    pending.catch(() => {
      if (cached === pending) cached = undefined
    })
  }
  return cached
}
