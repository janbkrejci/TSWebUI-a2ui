/**
 * Pure helpers of the generic component suite (`catalog.test.ts`, architecture.md §4.5).
 */
import type { ComponentExample } from "@tswebui/schemas/build/exampleSet"

/** Examples every component folder must have (P6). */
export const REQUIRED_EXAMPLES = ["minimal", "full"] as const

export type MissingExamples = {
  readonly component: string
  readonly missing: readonly string[]
}

/** Required example names missing per component, e.g. `[{component: "X", missing: ["full"]}]`. */
export function missingExamples(
  componentNames: readonly string[],
  examples: readonly Pick<ComponentExample, "component" | "name">[]
): MissingExamples[] {
  const result: MissingExamples[] = []
  for (const component of componentNames) {
    const present = new Set(examples.filter((e) => e.component === component).map((e) => e.name))
    const missing = REQUIRED_EXAMPLES.filter((name) => !present.has(name))
    if (missing.length > 0) result.push({ component, missing })
  }
  return result
}
