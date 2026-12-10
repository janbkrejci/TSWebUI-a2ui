/**
 * Conformance adapters for the official `get_renderer_data_model` and `get_renderer_capabilities`
 * actions (`message_processor_v1_0.yaml`, architecture.md §10.3) over `core/client.ts`.
 *
 * Data-model cases run their messages through `A2UIClient.applyBatch` with the real protocol
 * validator; the suite's `test-catalog` is registered as a copy of the official basic catalog.
 */
import { type ConformanceCase, casesFor } from "@tswebui/protocol/conformance/load"
import { formatReport, runCase, runConformance } from "@tswebui/protocol/conformance/run"
import { BASIC_CATALOG_ID } from "@tswebui/protocol/constants"
import { a2uiSchemas } from "@tswebui/protocol/schemas"
import type { JsonValue } from "@tswebui/protocol/types"
import { type CatalogJson, createValidator } from "@tswebui/protocol/validate"
import { describe, expect, it } from "vitest"
import {
  A2UIClient,
  type ClientCatalog,
  type OutgoingMessage,
  type SessionLike,
} from "../../src/core/client"

type Obj = { readonly [key: string]: unknown }

const isObject = (value: unknown): value is Obj =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const TEST_CATALOG_ID = "test-catalog"

const validator = createValidator({
  catalogs: [
    {
      ...(a2uiSchemas.basicCatalog as CatalogJson),
      $id: TEST_CATALOG_ID,
      catalogId: TEST_CATALOG_ID,
    },
  ],
})

const recordingSession = (): SessionLike & { readonly sent: OutgoingMessage[] } => {
  const sent: OutgoingMessage[] = []
  return {
    sent,
    initial: () => [],
    send: (message) => {
      sent.push(message)
      return []
    },
  }
}

const argsOf = (testCase: ConformanceCase): Obj => {
  const args = testCase.input.args
  return isObject(args) ? args : {}
}

const dataModelAdapter = (testCase: ConformanceCase): JsonValue => {
  const { messages } = testCase.input
  if (!Array.isArray(messages)) throw new Error("messages must be an array")
  const session = recordingSession()
  const client = new A2UIClient({
    session,
    validator,
    catalogs: [{ catalogId: BASIC_CATALOG_ID }, { catalogId: TEST_CATALOG_ID }],
  })
  client.applyBatch(messages)
  if (session.sent.length > 0) {
    throw new Error(`unexpected client errors: ${JSON.stringify(session.sent)}`)
  }
  return client.getDataModelMetadata() ?? null
}

const capabilitiesAdapter = (testCase: ConformanceCase): unknown => {
  const { catalogs } = testCase.input
  if (!Array.isArray(catalogs) || !catalogs.every(isObject)) {
    throw new Error("catalogs must be an array of objects")
  }
  const client = new A2UIClient({
    session: recordingSession(),
    validator,
    catalogs: catalogs as unknown as ClientCatalog[],
  })
  return client.getCapabilities({
    includeInlineCatalogs: argsOf(testCase).includeInlineCatalogs === true,
  })
}

const ACTIONS = [
  { action: "get_renderer_data_model", adapter: dataModelAdapter, total: 1 },
  { action: "get_renderer_capabilities", adapter: capabilitiesAdapter, total: 2 },
] as const

for (const { action, adapter, total } of ACTIONS) {
  const cases = casesFor(action)

  describe(`conformance ${action}`, () => {
    for (const testCase of cases) {
      it.skipIf(testCase.skipReason !== null)(testCase.id, async () => {
        const result = await runCase(testCase, adapter)
        expect(result.status, result.status === "failed" ? result.failure.message : "").toBe(
          "passed"
        )
      })
    }

    it("passes the whole action", async () => {
      const report = await runConformance(action, adapter, { cases })
      console.info(formatReport(report))
      expect(report.failures).toEqual([])
      expect(report.skipped).toEqual([])
      expect(report.total).toBe(total)
      expect(report.passed).toBe(total)
    })

    it("fails a broken case", async () => {
      const [first] = cases
      if (first === undefined) throw new Error(`no ${action} case`)
      const wrong = await runCase({ ...first, expected: { expect: { wrong: true } } }, adapter)
      expect(wrong.status).toBe("failed")
    })
  })
}
