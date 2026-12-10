/// <reference types="node" />
/**
 * Component examples for Node (the server under `tsx`): reads `components/<Name>/examples/*.json`
 * with `fs`. Must not import `examples.ts` or `discover.ts` (`import.meta.glob` is Vite-only).
 */
import { readdir, readFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import type { DiscoveredSchema } from "../schema/discovery"
import { CatalogBuildError } from "./errors"
import { type ComponentExample, collectExamples, type ExampleEntry } from "./exampleSet"

const COMPONENTS_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "components")

const isMissing = (error: unknown): boolean =>
  typeof error === "object" && error !== null && (error as { code?: unknown }).code === "ENOENT"

async function entriesOf(component: string): Promise<ExampleEntry[]> {
  const dir = join(COMPONENTS_DIR, component, "examples")
  let files: string[]
  try {
    files = await readdir(dir)
  } catch (error) {
    if (isMissing(error)) return []
    throw error
  }
  const jsonFiles = files.filter((file) => file.endsWith(".json"))
  return Promise.all(
    jsonFiles.map(async (file) => {
      const text = await readFile(join(dir, file), "utf8")
      let messages: unknown
      try {
        messages = JSON.parse(text)
      } catch (cause) {
        throw new CatalogBuildError(`components/${component}/examples/${file} is not valid JSON`, {
          cause,
        })
      }
      return { component, name: file.slice(0, -".json".length), messages }
    })
  )
}

/** Examples of the given components, read from disk. */
export async function loadExamplesNode(
  components: readonly DiscoveredSchema[]
): Promise<ComponentExample[]> {
  const lists = await Promise.all(components.map(({ name }) => entriesOf(name)))
  return collectExamples(lists.flat(), components)
}
