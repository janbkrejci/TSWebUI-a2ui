/**
 * Conformance adapter for the official `dispatch_action` action (`actions.yaml`,
 * architecture.md §10.3) over `core/actions.ts`.
 * Skips come only from `conformance/skip/dispatch_action.json`.
 */
import { type ConformanceCase, casesFor } from "@tswebui/protocol/conformance/load"
import { formatReport, runCase, runConformance } from "@tswebui/protocol/conformance/run"
import { BASIC_CATALOG_ID } from "@tswebui/protocol/constants"
import type { JsonObject, JsonValue, Metadata } from "@tswebui/protocol/types"
import { createValidator } from "@tswebui/protocol/validate"
import { describe, expect, it } from "vitest"
import { type ActionContext, type ActionOutcome, executeAction } from "../../src/core/actions"
import { normalizeValue } from "../../src/core/dialect"
import { BASIC_FUNCTIONS } from "../../src/core/functions/basic/index"
import { type A2uiFunction, FunctionRegistry } from "../../src/core/functions/registry"
import { Surface } from "../../src/core/surface"
import { toWire } from "./notation"

const INPUT_KEYS: readonly string[] = [
  "protocolVersion",
  "surfaceId",
  "sourceComponentId",
  "userActivation",
  "actionPayload",
  "dataModel",
  "scope",
  "metadata",
  "expectDataModel",
]
const LITERAL_KEYS_CASE = "actions.yaml#test_action_event_context_literal_keys_path_and_call"

const validator = createValidator()

/** `expectDispatched: null` next to `expectError` says nothing more: a refused action sends nothing. */
const cases: readonly ConformanceCase[] = casesFor("dispatch_action").map((testCase) => {
  const { expectDispatched, ...expected } = testCase.expected
  return expectDispatched === null && expected.expectError !== undefined
    ? { ...testCase, expected }
    : testCase
})

const findCase = (id: string): ConformanceCase => {
  const found = cases.find((c) => c.id === id)
  if (found === undefined) throw new Error(`case ${id} missing`)
  return found
}

/** The local function the suite's data mutation case calls. */
const incrementCounter: A2uiFunction = {
  name: "incrementCounter",
  returnType: "void",
  execute(args, ctx) {
    const path = String(args.path)
    ctx.surface.data.set(path, Number(ctx.surface.data.get(path)) + Number(args.step))
    return undefined
  },
}

const isObject = (value: unknown): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/** The payload in the 1.0 notation; context keys of an unversioned event are translated one by one. */
function payloadOf(testCase: ConformanceCase): unknown {
  const payload = testCase.input.actionPayload
  if (testCase.input.protocolVersion !== undefined || !isObject(payload)) return payload
  const event = payload.event
  if (!isObject(event) || !isObject(event.context)) return payload
  const context = Object.fromEntries(
    Object.entries(event.context).map(([key, value]) => [key, toWire(value)])
  )
  return { event: { ...event, context } }
}

function dispatch(testCase: ConformanceCase): ActionOutcome {
  for (const key of Object.keys(testCase.input)) {
    if (!INPUT_KEYS.includes(key)) throw new Error(`unsupported input key '${key}'`)
  }
  const { dataModel, scope, surfaceId, sourceComponentId, metadata } = testCase.input
  const surface = new Surface({
    id: String(surfaceId ?? "conformance"),
    catalogId: BASIC_CATALOG_ID,
  })
  surface.data.set("/", (dataModel ?? {}) as JsonValue)
  const errors: Error[] = []
  const ctx: ActionContext = {
    registry: new FunctionRegistry([...BASIC_FUNCTIONS, incrementCounter]),
    locale: "en-GB",
    surface,
    baseUrl: "https://conformance.invalid/",
    openUrl: () => {},
    reportError: (error) => {
      errors.push(error)
    },
    reportResolveError: (error) => {
      errors.push(error)
    },
    reportActionError: (error) => {
      errors.push(error)
    },
  }
  const { userActivation } = testCase.input
  const outcome = executeAction(
    // The store normalizes an action when it receives the component.
    normalizeValue(payloadOf(testCase)),
    {
      surface,
      sourceComponentId: String(sourceComponentId ?? "conformance-source"),
      scope: "/",
    },
    {
      ...(typeof scope === "string" ? { scope } : {}),
      ...(isObject(metadata) ? { metadata: metadata as Metadata } : {}),
    },
    typeof userActivation === "boolean" ? { ...ctx, userActivation } : ctx
  )
  const [first] = errors
  if (first !== undefined) throw first
  const { expectDataModel } = testCase.input
  if (expectDataModel !== undefined) expect(surface.data.get("/")).toEqual(expectDataModel)
  return outcome
}

const adapter = (testCase: ConformanceCase): JsonValue => {
  const outcome = dispatch(testCase)
  if (outcome.kind === "ignored") throw new Error(outcome.reason)
  if (outcome.kind === "local") return null
  const result = validator.validateClientMessage(outcome.message)
  if (!result.valid) throw new Error(result.message)
  const action: JsonObject = { ...outcome.message.action } as JsonObject
  const { expectDispatched } = testCase.expected
  if (!isObject(expectDispatched)) return action
  // Only the listed keys; an expected null stands for an absent key.
  return Object.fromEntries(
    Object.keys(expectDispatched).map((key) => [
      key,
      key === "timestampIso8601"
        ? new Date(String(action.timestamp)).toISOString() === action.timestamp
        : (action[key] ?? null),
    ])
  )
}

describe("conformance dispatch_action", () => {
  for (const testCase of cases) {
    it.skipIf(testCase.skipReason !== null)(testCase.id, async () => {
      const result = await runCase(testCase, adapter)
      expect(result.status, result.status === "failed" ? result.failure.message : "").toBe("passed")
    })
  }

  it("passes the whole action", async () => {
    const report = await runConformance("dispatch_action", adapter, { cases })
    console.info(formatReport(report))
    expect(report.failures).toEqual([])
    expect(report.total).toBe(18)
    expect(report.passed).toBe(16)
    expect(report.skipped.length).toBe(2)
  })

  it("keeps literal path/call context keys literal", async () => {
    expect((await runCase(findCase(LITERAL_KEYS_CASE), adapter)).status).toBe("passed")
  })

  it("ignores the name shorthand (D1)", () => {
    const shorthand = findCase("actions.yaml#test_action_direct_name_shorthand")
    expect(dispatch(shorthand).kind).toBe("ignored")
  })

  it("fails a broken case", async () => {
    const base = findCase("actions.yaml#test_action_event_basic")
    const wrong = await runCase(
      { ...base, expected: { expectDispatched: { name: "other" } } },
      adapter
    )
    expect(wrong.status).toBe("failed")
    const unknownKey = await runCase({ ...base, input: { ...base.input, extra: 1 } }, adapter)
    expect(unknownKey.status).toBe("failed")
  })
})
