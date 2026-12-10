/**
 * Runs the functions the agent calls in the renderer (`callRendererFunction`, protocol
 * §"callRendererFunction", architecture.md §3.5).
 *
 * The call runs only when its function and every call nested in its arguments may be called by the
 * agent; that is checked before anything runs. It reads the data model of `surfaceId`, or an empty
 * one without it. DOM-free and React-free.
 */
import { PROTOCOL_VERSION } from "@tswebui/protocol/constants"
import {
  createClientErrorMessage,
  createFunctionCallErrorMessage,
  ERROR_CODES,
} from "@tswebui/protocol/errors"
import { MAX_NESTING_DEPTH } from "@tswebui/protocol/integrity"
import { type CallOutcome, rendererFunctionResponseMessage } from "@tswebui/protocol/rpc"
import {
  type FunctionCall,
  INDEX_FUNCTION,
  isFunctionCall,
  type RendererErrorMessage,
  type RendererFunctionResponseMessage,
} from "@tswebui/protocol/types"
import { isLiteralWrapper, normalizeValue } from "./dialect"
import type { AgentRouter } from "./functions/agentRouter"
import {
  type FunctionContext,
  FunctionError,
  type FunctionRegistry,
  invokeFunctionCall,
  refusalOf,
  registryOf,
} from "./functions/registry"
import { Surface } from "./surface"

/** The functions of one catalog. */
export interface RendererCatalog {
  readonly registry: FunctionRegistry
  /** The protocol version the catalog is written for; default the current one. */
  readonly protocolVersion?: string
}

/** What the agent may call in this renderer. */
export interface RendererFunctions {
  catalog(catalogId: string): RendererCatalog | undefined
  /** BCP 47 locale passed to the functions. */
  getLocale(): string
  readonly openUrl?: (url: string) => void
  readonly baseUrl?: string
  /** True while a user's action is in progress; default: never. */
  userActivation?(): boolean
}

/** What a call needs besides the functions. */
export interface RendererCallContext {
  readonly functions: RendererFunctions | undefined
  readonly surface: (id: string) => Surface | undefined
  readonly agent?: AgentRouter
}

const isRecord = (value: unknown): value is { readonly [key: string]: unknown } =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const invalidCall = (functionName: string, message: string): FunctionError =>
  new FunctionError({ functionName, message, invalidCall: true })

/** What is malformed about the payload of a call, or undefined. */
function malformed(payload: { readonly [key: string]: unknown }): string | undefined {
  const { surfaceId, callFunction } = payload
  if (surfaceId !== undefined && typeof surfaceId !== "string") return "surfaceId must be a string"
  if (!isRecord(callFunction)) return "callFunction must be an object"
  if (typeof callFunction["@call"] !== "string") return "callFunction.@call must be a string"
  if (typeof callFunction.catalogId !== "string") return "callFunction.catalogId must be a string"
  if (callFunction.args !== undefined && !isRecord(callFunction.args)) {
    return "callFunction.args must be an object"
  }
  return isFunctionCall(callFunction) ? undefined : "callFunction has an unknown property"
}

/** Throws when a call in `value` may not run; nothing is evaluated. */
function assertAllowed(value: unknown, ctx: FunctionContext, depth: number): void {
  if (typeof value !== "object" || value === null || isLiteralWrapper(value)) return
  if (depth > MAX_NESTING_DEPTH) {
    throw new FunctionError({
      functionName: "callRendererFunction",
      message: `Arguments are nested more than ${MAX_NESTING_DEPTH} levels deep`,
    })
  }
  if (isFunctionCall(value)) {
    const name = value["@call"]
    if (name !== INDEX_FUNCTION) {
      const fn = registryOf(value, ctx)?.get(name)
      if (fn === undefined) throw invalidCall(name, `Function not found: ${name}`)
      const refusal = refusalOf(fn, value, ctx)
      if (refusal !== undefined) throw refusal
    }
    assertAllowed(value.args, ctx, depth + 1)
    return
  }
  for (const item of Object.values(value)) assertAllowed(item, ctx, depth + 1)
}

function run(
  call: FunctionCall & { readonly catalogId: string },
  surfaceId: string | undefined,
  { functions, surface: surfaceOf, agent }: RendererCallContext
): CallOutcome {
  const { "@call": name, catalogId } = call
  const surface =
    surfaceId === undefined ? new Surface({ id: "", catalogId }) : surfaceOf(surfaceId)
  if (surface === undefined) throw invalidCall(name, `Surface not found: ${surfaceId}`)
  const catalog = functions?.catalog(catalogId)
  if (functions === undefined || catalog === undefined) {
    throw invalidCall(name, `Catalog not found: ${catalogId}`)
  }
  const version = catalog.protocolVersion ?? PROTOCOL_VERSION
  if (version !== PROTOCOL_VERSION) {
    throw invalidCall(
      name,
      `Protocol version '${version}' of catalog '${catalogId}' does not match message protocol version '${PROTOCOL_VERSION}'`
    )
  }
  const { openUrl, baseUrl } = functions
  const ctx: FunctionContext = {
    // A nested call that names no catalog runs in the surface's.
    registry: functions.catalog(surface.catalogId)?.registry,
    catalogs: (id) => functions.catalog(id)?.registry,
    locale: functions.getLocale(),
    surface,
    scope: "/",
    caller: "agent",
    userActivation: functions.userActivation?.() ?? false,
    localOnly: true,
    ...(openUrl === undefined ? {} : { openUrl }),
    ...(baseUrl === undefined ? {} : { baseUrl }),
    ...(agent === undefined ? {} : { agent }),
  }
  const internal = normalizeValue(call) as FunctionCall
  assertAllowed(internal, ctx, 0)
  return { value: invokeFunctionCall(internal, ctx) }
}

/**
 * Runs the payload of a `callRendererFunction` and returns its answer: always a
 * `rendererFunctionResponse`, except for a malformed payload, which is an `error`.
 */
export function answerRendererFunction(
  payload: unknown,
  ctx: RendererCallContext
): RendererFunctionResponseMessage | RendererErrorMessage {
  const functionCallId = isRecord(payload) ? payload.functionCallId : undefined
  if (!isRecord(payload) || typeof functionCallId !== "string") {
    return createClientErrorMessage({
      code: ERROR_CODES.INVALID_MESSAGE,
      surfaceId: "",
      message: "callRendererFunction.functionCallId must be a string",
    })
  }
  const problem = malformed(payload)
  if (problem !== undefined) {
    return createFunctionCallErrorMessage(
      ERROR_CODES.INVALID_FUNCTION_CALL,
      functionCallId,
      problem
    )
  }
  let outcome: CallOutcome
  try {
    outcome = run(
      // `malformed` has checked the shape.
      payload.callFunction as FunctionCall & { catalogId: string },
      payload.surfaceId as string | undefined,
      ctx
    )
  } catch (error) {
    const invalid = error instanceof FunctionError && error.invalidCall
    outcome = {
      error: {
        code: invalid ? ERROR_CODES.INVALID_FUNCTION_CALL : ERROR_CODES.EXECUTION_ERROR,
        message: error instanceof Error ? error.message : String(error),
      },
    }
  }
  return rendererFunctionResponseMessage(functionCallId, outcome)
}
