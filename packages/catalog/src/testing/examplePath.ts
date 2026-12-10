/// <reference types="node" />
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const COMPONENTS_DIR = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../schemas/src/components"
)

/** The file of a component's example (P6); the examples lie beside the schemas. Test-only. */
export const examplePath = (component: string, name: string): string =>
  join(COMPONENTS_DIR, component, "examples", `${name}.json`)
