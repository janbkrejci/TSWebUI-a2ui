import { TSWEBUI_CATALOG_ID } from "@tswebui/protocol/constants"
import { checkMessageIntegrity } from "@tswebui/protocol/integrity"
import { a2uiSchemas } from "@tswebui/protocol/schemas"
import { describe, expect, it } from "vitest"
import { discoverSchemas } from "../discover"
import { loadExamples } from "./examples"
import { createCatalogValidator } from "./validator"

// Every production example is A2UI 1.0 only (V3): each message carries "1.0", the batch passes
// the 1.0 catalog and the 1.0 integrity rules. `src/catalog.test.ts` renders every example.

const components = discoverSchemas()
const validator = createCatalogValidator(components)
const examples = loadExamples(components)

const BASIC_NAMES = Object.keys(
  (a2uiSchemas.basicCatalog as unknown as { components: Record<string, unknown> }).components
)

const keyOf = (example: { component: string; name: string }): string =>
  `${example.component}/${example.name}`

const catalogIdOf = (messages: readonly unknown[]): string => {
  for (const message of messages) {
    const create = (message as { createSurface?: { catalogId?: unknown } }).createSurface
    if (typeof create?.catalogId === "string") return create.catalogId
  }
  return TSWEBUI_CATALOG_ID
}

describe("component examples in 1.0", () => {
  it("covers every production example", () => {
    expect(examples.length).toBeGreaterThan(0)
  })

  for (const example of examples) {
    it(`${keyOf(example)} is 1.0 and valid`, () => {
      const { messages } = example
      for (const message of messages) {
        expect((message as { version?: unknown }).version).toBe("1.0")
        expect(checkMessageIntegrity(message)).toEqual([])
      }
      const catalogId = catalogIdOf(messages)
      expect(validator.validateServerBatch(messages, catalogId)).toEqual({ valid: true })
      messages.forEach((message, i) => {
        expect(
          validator.validateServerMessageByComponent(message, catalogId),
          `message ${i}`
        ).toEqual({ valid: true })
      })
    })
  }

  it.each(BASIC_NAMES)("%s has a minimal and a full example", (name) => {
    const keys = new Set(examples.map(keyOf))
    expect(keys.has(`${name}/minimal`), name).toBe(true)
    expect(keys.has(`${name}/full`), name).toBe(true)
  })
})
