/**
 * Conformance adapter for the official `handle_rpc` action (`rpc_functions.yaml`, VD7): every case
 * runs through a real `A2UIClient` on an in-memory session.
 *
 * A case may carry both `expect` and `expectError`, so the adapter collects everything that
 * happened and `check` compares it; texts of errors compare as substrings.
 */
import { type ConformanceCase, casesFor } from "@tswebui/protocol/conformance/load"
import {
  formatReport,
  formatValue,
  jsonEqual,
  runCase,
  runConformance,
} from "@tswebui/protocol/conformance/run"
import type {
  AgentFunctionResponseMessage,
  FunctionCall,
  JsonObject,
  JsonValue,
} from "@tswebui/protocol/types"
import { type AllowedCallers } from "@tswebui/protocol/types"
import { createAjv } from "@tswebui/protocol/validate"
import { describe, expect, it } from "vitest"
import { type ActionContext, executeActionAsync, needsAgent } from "../../src/core/actions"
import { AgentCalls } from "../../src/core/agentCalls"
import { evaluateChecks, type Rule } from "../../src/core/checks"
import { A2UIClient, type OutgoingMessage } from "../../src/core/client"
import { normalizeValue } from "../../src/core/dialect"
import { renderTemplate } from "../../src/core/functions/basic/formatString"
import {
  type A2uiFunction,
  FunctionError,
  FunctionRegistry,
} from "../../src/core/functions/registry"
import { resolveDynamic } from "../../src/core/resolve"
import type { Surface } from "../../src/core/surface"
import { LocalSession } from "../../src/core/transport/local"

const INPUT_KEYS: readonly string[] = [
  "message",
  "functionMetadata",
  "userActivationPresent",
  "surfaceId",
  "dataModel",
  "catalogId",
  "catalogVersion",
  "outboundCall",
  "secondOutboundCall",
  "outboundListener",
  "inboundResponse",
  "lateInboundResponse",
  "afterCall",
  "uiBindingScenario",
  "uiActionFallbackScenario",
]

/** The catalogs the suite's renderer holds. */
const CATALOG_IDS = ["basic", "media_catalog", "system_catalog", "helper_catalog", "store_catalog"]

type Obj = { readonly [key: string]: unknown }

const isObject = (value: unknown): value is Obj =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const objectOf = (value: unknown): Obj => (isObject(value) ? value : {})

/** What the suite's functions do; a function that must be refused has no body. */
const BODIES: Readonly<Record<string, A2uiFunction["execute"]>> = {
  playMedia: () => ({ playing: true, timestamp: 0 }),
  openExternalUrl: () => ({ opened: true }),
  failingFunction: () => {
    throw new Error("An error occurred during function execution.")
  },
  syncState: () => undefined,
  echoArgs: (args) =>
    Object.fromEntries(Object.entries(args).map(([name, value]) => [name, value ?? null])),
  renderTemplate: (args, ctx) => renderTemplate(String(args.value), "renderTemplate", ctx),
  tagValue: (args) => `tagged:${String(args.value)}`,
  agentSecret: () => "AGENT_OK",
}

function fixtureFunction(name: string, metadata: Obj): A2uiFunction {
  const { allowedCallers, requiresUserActivation, parameters } = metadata
  return {
    name,
    returnType: "any",
    allowedCallers: allowedCallers as AllowedCallers,
    requiresUserActivation: requiresUserActivation === true,
    execute(args, ctx) {
      if (isObject(parameters) && !createAjv().validate(parameters, args)) {
        const message = `Invalid arguments of ${name}`
        throw new FunctionError({ functionName: name, message, invalidCall: true })
      }
      const body = BODIES[name]
      if (body === undefined) throw new Error(`${name} must not run`)
      return body(args, ctx)
    },
  }
}

/** Ends the microtasks and timers of 0 ms. */
const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

/** A client whose catalogs hold `functions` (home catalog id → functions). */
function createClient(
  functions: ReadonlyMap<string, readonly A2uiFunction[]>,
  args: Obj
): { client: A2UIClient; sent: OutgoingMessage[] } {
  const sent: OutgoingMessage[] = []
  const ids = [...CATALOG_IDS, ...(typeof args.catalogId === "string" ? [args.catalogId] : [])]
  const registries = new Map(ids.map((id) => [id, new FunctionRegistry(functions.get(id))]))
  const client = new A2UIClient({
    session: new LocalSession({
      handler: (message) => {
        sent.push(message)
        return []
      },
    }),
    validator: { validateServerMessage: () => ({ valid: true }) },
    catalogs: ids.map((catalogId) => ({ catalogId })),
    functions: {
      catalog: (id) => {
        const registry = registries.get(id)
        if (registry === undefined) return undefined
        return id === args.catalogId && typeof args.catalogVersion === "string"
          ? { registry, protocolVersion: args.catalogVersion }
          : { registry }
      },
      getLocale: () => "en-GB",
      userActivation: () => args.userActivationPresent === true,
    },
  })
  return { client, sent }
}

const createSurface = (client: A2UIClient, surfaceId: unknown, rest: Obj = {}): Surface => {
  client.applyBatch([{ version: "1.0", createSurface: { surfaceId, ...rest } }])
  const surface = client.store.get(String(surfaceId))
  if (surface === undefined) throw new Error(`surface ${String(surfaceId)} was not created`)
  return surface
}

/** An agent message handled by the renderer. */
async function inbound(args: Obj): Promise<Obj> {
  const message = objectOf(args.message)
  const call = objectOf(objectOf(message.callRendererFunction).callFunction)
  const functions = new Map<string, A2uiFunction[]>()
  for (const [name, raw] of Object.entries(objectOf(args.functionMetadata))) {
    const home = String(objectOf(raw).catalogId ?? call.catalogId)
    functions.set(home, [...(functions.get(home) ?? []), fixtureFunction(name, objectOf(raw))])
  }
  const { client, sent } = createClient(functions, args)
  if (args.surfaceId !== undefined) {
    createSurface(client, args.surfaceId, { dataModel: args.dataModel })
  }
  client.applyBatch([message])
  await settled()
  expect(sent.length).toBeLessThanOrEqual(1)
  expect(client.agentCalls.pendingCount).toBe(0)
  const [answer] = sent
  if (answer !== undefined && "error" in answer) {
    const functionCallId = "functionCallId" in answer.error ? answer.error.functionCallId : null
    return { error: answer.error, failure: { functionCallId, rendererError: answer } }
  }
  return { response: answer ?? null }
}

type Settled = { readonly value: JsonValue } | { readonly failure: unknown }

const outcomeOf = (call: Promise<JsonValue>): Promise<Settled> =>
  call.then(
    (value) => ({ value }),
    (failure: unknown) => ({ failure })
  )

/** A function the renderer calls on the agent. */
async function outbound(args: Obj): Promise<Obj> {
  const { client, sent } = createClient(new Map(), args)
  const first = objectOf(args.outboundCall)
  const surface = createSurface(client, first.surfaceId)
  const calls =
    args.outboundListener === false
      ? new AgentCalls({ surface: (id) => client.store.get(id) })
      : client.agentCalls
  const start = (raw: Obj): Promise<Settled> =>
    outcomeOf(
      calls.call(surface, raw.callFunction as FunctionCall, {
        functionCallId: String(raw.functionCallId),
        ...(typeof raw.timeoutMs === "number" ? { timeoutMs: raw.timeoutMs } : {}),
      })
    )
  const inFlight = start(first)
  const actual: Record<string, unknown> = {}
  if (args.secondOutboundCall !== undefined) {
    Object.assign(actual, await start(objectOf(args.secondOutboundCall)))
    client.dispose()
    return actual
  }
  if (args.afterCall === "cancel") {
    client.applyBatch([{ version: "1.0", deleteSurface: { surfaceId: surface.id } }])
  }
  if (args.afterCall === "dispose") {
    client.dispose()
    actual.inFlightError = objectOf(await inFlight).failure
  }
  if (args.inboundResponse !== undefined) client.applyBatch([args.inboundResponse])
  const outcome = args.afterCall === "dispose" ? await start(first) : await inFlight
  const [message] = sent
  if (message !== undefined && "callAgentFunction" in message) {
    actual.correlatedCallId = message.callAgentFunction.functionCallId
  }
  if ("value" in outcome) actual.result = outcome.value
  else actual.failure = outcome.failure
  if (args.lateInboundResponse !== undefined) {
    const before = sent.length
    const late = objectOf(args.lateInboundResponse) as unknown as AgentFunctionResponseMessage
    client.applyBatch([late])
    await settled()
    actual.lateResponseIgnored =
      sent.length === before && !client.agentCalls.settle(late.agentFunctionResponse)
  }
  return actual
}

/** The `callAgentFunction` that was sent and an answer to it from the scenario. */
async function answerCall(client: A2UIClient, sent: OutgoingMessage[], scenario: Obj) {
  await settled()
  const call = sent.find((message) => "callAgentFunction" in message)
  if (call === undefined || !("callAgentFunction" in call)) throw new Error("no outbound call")
  const { functionCallId } = call.callAgentFunction
  const { inboundResponseError: error, inboundResponseValue: value } = scenario
  client.applyBatch([
    {
      version: "1.0",
      agentFunctionResponse: { functionCallId, ...(error === undefined ? { value } : { error }) },
    },
  ])
  await settled()
  expect(sent.filter((message) => "callAgentFunction" in message)).toHaveLength(1)
  const report = sent.find((message) => "error" in message)
  return {
    outboundCall: call,
    outboundCallId: functionCallId,
    ...(report !== undefined && "error" in report ? { surfaceError: report.error } : {}),
  }
}

const context = (client: A2UIClient, surface: Surface, registry: FunctionRegistry) =>
  ({ registry, surface, locale: "en-GB", agent: client.agentCalls }) satisfies ActionContext

/** A binding or a check that calls the agent. */
async function uiBinding(args: Obj): Promise<Obj> {
  const scenario = objectOf(args.uiBindingScenario)
  const { client, sent } = createClient(new Map(), args)
  const components = (
    Array.isArray(scenario.components) ? scenario.components : [scenario.component]
  ).map((component: unknown) => {
    // The suite writes the legacy key of `@checks`.
    const { checks, ...rest } = objectOf(component)
    return checks === undefined ? rest : { ...rest, "@checks": checks }
  })
  const { surfaceId, catalogId } = scenario
  const surface = createSurface(client, surfaceId, { catalogId, components })
  const ctx = context(client, surface, new FunctionRegistry())
  const observe = objectOf(scenario.observe)
  const observed = String(observe.componentId ?? "root")
  const read = (id: string, property: string): JsonValue =>
    resolveDynamic(surface.getComponent(id)?.[property], "/", ctx) ?? null
  const value = () => read(observed, String(observe.property ?? "text"))
  const rules = surface.getComponent("root")?.checks as readonly Rule[] | undefined
  const initialValue = value()
  expect(evaluateChecks(rules, "/", ctx).valid).toBe(true)
  const answered = await answerCall(client, sent, scenario)
  const siblings = Object.fromEntries(
    surface.componentIds().map((id) => [id, { text: read(id, "text") }])
  )
  return {
    ...answered,
    initialValue,
    resolvedValue: value(),
    siblings,
    validationResult: evaluateChecks(rules, "/", ctx).results[0],
  }
}

/** An action that calls the agent. */
async function uiAction(args: Obj): Promise<Obj> {
  const scenario = objectOf(args.uiActionFallbackScenario)
  const { client, sent } = createClient(new Map(), args)
  const { surfaceId, catalogId } = scenario
  const surface = createSurface(client, surfaceId, { catalogId })
  const local = Object.entries(objectOf(scenario.localFunctions)).map(
    ([name, raw]): A2uiFunction => ({
      name,
      returnType: "boolean",
      execute(_args, ctx) {
        const { path, value } = objectOf(objectOf(objectOf(raw).effect).setData)
        ctx.surface.data.set(String(path), value as JsonValue)
        return true
      },
    })
  )
  const ctx = context(client, surface, new FunctionRegistry(local))
  const payload = objectOf(scenario.actionPayload)
  const action = { functionCall: normalizeValue(payload.functionCall) }
  expect(needsAgent(action, ctx)).toBe(true)
  const source = { surface, sourceComponentId: "button", scope: "/" }
  const done = executeActionAsync(action, source, undefined, ctx)
  const answered = await answerCall(client, sent, scenario)
  const outcome = await done
  return {
    ...answered,
    ...(outcome.kind === "local" ? { result: outcome.result } : {}),
    dataModel: surface.data.get("/"),
  }
}

/** Keys whose values are data: compared exactly. */
const EXACT_KEYS: readonly string[] = ["value", "result", "args", "dataModel"]

/** The first difference; an expected object may leave keys out, an error text is a substring. */
function mismatch(expected: unknown, actual: unknown, path: string): string | null {
  const key = path.split(".").at(-1) ?? ""
  if (key === "message" && typeof expected === "string") {
    return String(actual).includes(expected) ? null : `${path}: ${formatValue(actual)}`
  }
  if (isObject(expected) && !EXACT_KEYS.includes(key)) {
    if (typeof actual !== "object" || actual === null) return `${path}: ${formatValue(actual)}`
    for (const [name, value] of Object.entries(expected)) {
      const found = mismatch(value, (actual as Obj)[name], `${path}.${name}`)
      if (found !== null) return found
    }
    return null
  }
  return jsonEqual(actual, expected)
    ? null
    : `${path}: expected ${formatValue(expected)}, got ${formatValue(actual)}`
}

const handle = (args: Obj): Promise<Obj> => {
  if (args.uiBindingScenario !== undefined) return uiBinding(args)
  if (args.uiActionFallbackScenario !== undefined) return uiAction(args)
  return args.outboundCall === undefined ? inbound(args) : outbound(args)
}

const adapter = async (testCase: ConformanceCase): Promise<void> => {
  const args = objectOf(testCase.input.args)
  for (const key of Object.keys(args)) {
    if (!INPUT_KEYS.includes(key)) throw new Error(`unsupported input key '${key}'`)
  }
  const actual = await handle(args)
  const { expect: values, expectError } = objectOf(testCase.input.expectations)
  const expected = JSON.parse(
    JSON.stringify(values ?? {}).replaceAll("$outboundCallId", String(actual.outboundCallId))
  ) as JsonObject
  const problem =
    mismatch(expected, actual, "expect") ??
    (expectError === undefined
      ? "failure" in actual && objectOf(values).error === undefined
        ? `unexpected failure ${String(actual.failure)}`
        : null
      : mismatch(withoutCategory(expectError), actual.failure, "expectError"))
  if (problem !== null) throw new Error(problem)
}

/** The category names an exception of the reference renderer; ours is the sent message. */
const withoutCategory = (expectError: unknown): Obj => {
  const { category: _category, ...rest } = objectOf(expectError)
  return rest
}

/** `runCase` refuses two expectations in one case, so they travel as input. */
const cases: readonly ConformanceCase[] = casesFor("handle_rpc").map((testCase) => ({
  ...testCase,
  input: { ...testCase.input, expectations: testCase.expected },
  expected: {},
}))

describe("conformance handle_rpc", () => {
  for (const testCase of cases) {
    it(testCase.id, async () => {
      const result = await runCase(testCase, adapter)
      expect(result.status, result.status === "failed" ? result.failure.message : "").toBe("passed")
    })
  }

  it("passes the whole suite without a skip", async () => {
    const report = await runConformance("handle_rpc", adapter, { cases })
    console.info(formatReport(report))
    expect(report.failures).toEqual([])
    expect(report.total).toBe(40)
    expect(report.passed).toBe(report.total)
  })

  it("fails a case with a wrong expectation", async () => {
    const [first] = cases
    if (first === undefined) throw new Error("no case")
    const expectations = { expect: { response: { rendererFunctionResponse: { value: "other" } } } }
    const wrong = { ...first, input: { ...first.input, expectations } }
    expect((await runCase(wrong, adapter)).status).toBe("failed")
  })
})
