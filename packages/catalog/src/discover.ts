/// <reference types="vite/client" />
/**
 * Component discovery for Vite and Vitest (convention P1): every
 * `components/<Name>/index.ts` default-exports its `defineComponent` definition.
 * The server must use `discover.node.ts` instead (no `import.meta.glob`, no React).
 */
import type { AnyComponentDefinition } from "@tswebui/renderer/react"
import { type DiscoverOptions, selectComponents } from "@tswebui/schemas/schema/discovery"

const modules = import.meta.glob<{ default?: AnyComponentDefinition }>("./components/*/index.ts", {
  eager: true,
})

const KEY_PATTERN = /^\.\/components\/([^/]+)\/index\.ts$/

function allDefinitions(): AnyComponentDefinition[] {
  return Object.entries(modules).map(([key, module]) => {
    const folder = KEY_PATTERN.exec(key)?.[1]
    if (folder === undefined) throw new Error(`Unexpected component module path "${key}"`)
    const definition = module.default
    if (definition === undefined) {
      throw new Error(`components/${folder}/index.ts has no default export`)
    }
    if (definition.name !== folder) {
      throw new Error(
        `components/${folder}/index.ts defines "${definition.name}"; the name must equal the folder`
      )
    }
    return definition
  })
}

/** Component definitions sorted by name; internal (`_`) components only with `includeInternal`. */
export function discoverComponents(options?: DiscoverOptions): AnyComponentDefinition[] {
  return selectComponents(allDefinitions(), options)
}
