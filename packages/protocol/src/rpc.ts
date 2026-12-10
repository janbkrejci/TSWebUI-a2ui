/**
 * Function RPC shared by both ends of the conversation (VD7): the calls that wait for an answer,
 * the message builders and the agent's side of `callAgentFunction`. The renderer, the agent kit
 * and the in-process transport use it. No DOM, React or Node.
 */
import type {
  A2UIAgent,
  AgentContext,
  AgentFunctionCall,
  CallRendererOptions,
  MaybePromise,
} from "./agent"
import { PROTOCOL_VERSION, TSWEBUI_CATALOG_ID } from "./constants"
import { ERROR_CODES } from "./errors"
import type {
  AgentFunctionResponseMessage,
  CallAgentFunctionMessage,
  CallAgentFunctionPayload,
  CallId,
  CallRendererFunctionMessage,
  CallRendererFunctionPayload,
  FunctionResponse,
  JsonObject,
  JsonValue,
  RendererFunctionResponseMessage,
  RendererToAgentMessage,
} from "./types"

/** How long a call waits for its answer unless it says otherwise. */
export const DEFAULT_CALL_TIMEOUT_MS = 30_000

/** Codes of calls that end without an answer from the other side (never sent on the wire). */
export const RPC_ERROR_CODES = {
  /** No answer arrived in time. */
  TIMEOUT: "TIMEOUT",
  /** A call with this `functionCallId` is already waiting. */
  DUPLICATE: "DUPLICATE",
  /** The surface or the session of the call is gone. */
  CANCELLED: "CANCELLED",
  /** The call was made after the session ended. */
  DISPOSED: "DISPOSED",
  /** There is nothing to send the call with. */
  NO_LISTENER: "NO_LISTENER",
} as const

/** A failed call: a code of `RPC_ERROR_CODES` or the code of the answer's `error`. */
export class RpcError extends Error {
  override readonly name = "RpcError"
  readonly code: string
  readonly functionCallId: CallId | undefined

  constructor(code: string, message: string, functionCallId?: CallId) {
    super(message)
    this.code = code
    this.functionCallId = functionCallId
  }
}

/** A call to open. */
export interface PendingCallInit {
  readonly functionCallId: CallId
  /** The surface the call belongs to, for `cancel`. */
  readonly surfaceId?: string
  /** Default `DEFAULT_CALL_TIMEOUT_MS`; `Infinity` waits without a limit. */
  readonly timeoutMs?: number
}

interface PendingCall {
  readonly surfaceId: string | undefined
  readonly resolve: (value: JsonValue) => void
  readonly reject: (error: RpcError) => void
  readonly timer: ReturnType<typeof setTimeout> | undefined
}

/** The longest delay a timer takes. */
const MAX_TIMER_MS = 2 ** 31 - 1

/** Calls waiting for their answer, correlated by `functionCallId`. */
export class PendingCalls {
  readonly #calls = new Map<CallId, PendingCall>()
  #disposed = false

  /** Number of calls waiting for an answer. */
  get size(): number {
    return this.#calls.size
  }

  /**
   * Registers the call, sends it with `send` and resolves to the answer's value. Rejects with an
   * `RpcError`; a `send` that throws rejects the call and frees its id.
   */
  open(init: PendingCallInit, send: (() => void) | undefined): Promise<JsonValue> {
    const { functionCallId: id, surfaceId } = init
    const timeoutMs = init.timeoutMs ?? DEFAULT_CALL_TIMEOUT_MS
    const refuse = (code: string, message: string) =>
      Promise.reject(new RpcError(code, message, id))
    if (this.#disposed) return refuse(RPC_ERROR_CODES.DISPOSED, "The session has ended")
    if (send === undefined) {
      return refuse(RPC_ERROR_CODES.NO_LISTENER, "There is no connection to send the call with")
    }
    if (this.#calls.has(id)) {
      return refuse(RPC_ERROR_CODES.DUPLICATE, `Function call '${id}' is already waiting`)
    }
    return new Promise<JsonValue>((resolve, reject) => {
      const timer = Number.isFinite(timeoutMs)
        ? setTimeout(
            () => this.#fail(id, RPC_ERROR_CODES.TIMEOUT, `No answer within ${timeoutMs} ms`),
            Math.min(timeoutMs, MAX_TIMER_MS)
          )
        : undefined
      this.#calls.set(id, { surfaceId, resolve, reject, timer })
      try {
        send()
      } catch (error) {
        this.#take(id)
        reject(error)
      }
    })
  }

  /** Settles the call the answer belongs to; false for an unknown or late `functionCallId`. */
  settle(response: FunctionResponse): boolean {
    const call = this.#take(response.functionCallId)
    if (call === undefined) return false
    const { error } = response
    if (error === undefined) call.resolve(response.value ?? null)
    else call.reject(new RpcError(error.code, error.message, response.functionCallId))
    return true
  }

  /** Rejects with `CANCELLED` every waiting call whose surface `matches`. */
  cancel(matches: (surfaceId: string | undefined) => boolean): void {
    for (const [id, call] of [...this.#calls]) {
      if (matches(call.surfaceId)) {
        this.#fail(id, RPC_ERROR_CODES.CANCELLED, "The call was cancelled")
      }
    }
  }

  /** Cancels every waiting call and refuses new ones. Idempotent. */
  dispose(): void {
    this.#disposed = true
    this.cancel(() => true)
  }

  #fail(id: CallId, code: string, message: string): void {
    this.#take(id)?.reject(new RpcError(code, message, id))
  }

  #take(id: CallId): PendingCall | undefined {
    const call = this.#calls.get(id)
    if (call === undefined) return undefined
    this.#calls.delete(id)
    clearTimeout(call.timer)
    return call
  }
}

const idPrefix = (): string => Math.random().toString(36).slice(2, 10)

/** A generator of `functionCallId`s, unique across the sessions of one peer. */
export function createCallIds(): () => CallId {
  const prefix = idPrefix()
  let next = 1
  return () => `call-${prefix}-${next++}`
}

/** What a call returned: a value (`undefined` of a void function becomes `null`) or an error. */
export type CallOutcome =
  | { readonly value: JsonValue | undefined }
  | { readonly error: { readonly code: string; readonly message: string } }

const responseOf = (functionCallId: CallId, outcome: CallOutcome): FunctionResponse =>
  "error" in outcome
    ? { functionCallId, error: { code: outcome.error.code, message: outcome.error.message } }
    : { functionCallId, value: outcome.value ?? null }

/** Agent → renderer: run a catalog function in the renderer. */
export const callRendererFunctionMessage = (
  payload: CallRendererFunctionPayload
): CallRendererFunctionMessage => ({ version: PROTOCOL_VERSION, callRendererFunction: payload })

/** Renderer → agent: run a function on the agent. */
export const callAgentFunctionMessage = (
  payload: CallAgentFunctionPayload
): CallAgentFunctionMessage => ({ version: PROTOCOL_VERSION, callAgentFunction: payload })

/** Agent → renderer: the answer to `callAgentFunction`. */
export const agentFunctionResponseMessage = (
  functionCallId: CallId,
  outcome: CallOutcome
): AgentFunctionResponseMessage => ({
  version: PROTOCOL_VERSION,
  agentFunctionResponse: responseOf(functionCallId, outcome),
})

/** Renderer → agent: the answer to `callRendererFunction`. */
export const rendererFunctionResponseMessage = (
  functionCallId: CallId,
  outcome: CallOutcome
): RendererFunctionResponseMessage => ({
  version: PROTOCOL_VERSION,
  rendererFunctionResponse: responseOf(functionCallId, outcome),
})

/** The functions an agent calls in the renderer of one session. */
export class RendererCalls {
  readonly #send: (message: CallRendererFunctionMessage) => void
  readonly #pending = new PendingCalls()
  readonly #nextId = createCallIds()

  constructor(send: (message: CallRendererFunctionMessage) => void) {
    this.#send = send
  }

  /** `AgentContext.callRenderer`. */
  call(name: string, args: JsonObject = {}, options: CallRendererOptions = {}): Promise<JsonValue> {
    const { catalogId = TSWEBUI_CATALOG_ID, surfaceId, timeoutMs } = options
    const functionCallId = this.#nextId()
    const message = callRendererFunctionMessage({
      functionCallId,
      ...(surfaceId === undefined ? {} : { surfaceId }),
      callFunction: { "@call": name, catalogId, args },
    })
    return this.#pending.open(
      { functionCallId, ...(timeoutMs === undefined ? {} : { timeoutMs }) },
      () => this.#send(message)
    )
  }

  /**
   * Takes the renderer's answer: a `rendererFunctionResponse`, or the `error` of a call it could
   * not read. False when no call waits for it.
   */
  settle(message: RendererToAgentMessage): boolean {
    if ("rendererFunctionResponse" in message) {
      return this.#pending.settle(message.rendererFunctionResponse)
    }
    if (!("error" in message) || !("functionCallId" in message.error)) return false
    const { functionCallId, code, message: text } = message.error
    if (functionCallId === undefined) return false
    return this.#pending.settle({ functionCallId, error: { code, message: text } })
  }

  /** Ends the session: waiting calls fail with `CANCELLED`, new ones with `DISPOSED`. */
  dispose(): void {
    this.#pending.dispose()
  }
}

/** The refusal of a function the agent does not have. */
export const unknownFunction = (name: string): RpcError =>
  new RpcError(ERROR_CODES.UNKNOWN_FUNCTION, `Unknown function: ${name}`)

/**
 * Runs a `callAgentFunction` on `agent`; always resolves to its answer. An `RpcError` keeps its
 * code and message. The text of any other exception stays on the agent's side.
 */
export async function answerAgentFunction<Context extends AgentContext>(
  agent: Pick<A2UIAgent<Context>, "onFunction">,
  payload: CallAgentFunctionPayload,
  ctx: Context
): Promise<AgentFunctionResponseMessage> {
  const { functionCallId, surfaceId, callFunction } = payload
  const name = callFunction["@call"]
  const call: AgentFunctionCall = {
    name,
    // The renderer sends resolved values only.
    args: (callFunction.args ?? {}) as JsonObject,
    ...(callFunction.catalogId === undefined ? {} : { catalogId: callFunction.catalogId }),
    surfaceId,
  }
  try {
    if (agent.onFunction === undefined) throw unknownFunction(name)
    return agentFunctionResponseMessage(functionCallId, {
      value: await agent.onFunction(call, ctx),
    })
  } catch (error) {
    if (error instanceof RpcError) return agentFunctionResponseMessage(functionCallId, { error })
    console.error(`[a2ui] agent function ${name} failed:`, error)
    return agentFunctionResponseMessage(functionCallId, {
      error: {
        code: ERROR_CODES.EXECUTION_ERROR,
        message: "An error occurred during function execution.",
      },
    })
  }
}

/** One function of the agent; throw an `RpcError` to answer with a code and message of your own. */
export type AgentFunction<Context extends AgentContext = AgentContext> = (
  args: JsonObject,
  call: AgentFunctionCall,
  ctx: Context
) => MaybePromise<JsonValue | undefined>

/** The registry of agent functions as an `onFunction`; a name outside it is `UNKNOWN_FUNCTION`. */
export function agentFunctions<Context extends AgentContext = AgentContext>(
  functions: Readonly<Record<string, AgentFunction<Context>>>
): (call: AgentFunctionCall, ctx: Context) => Promise<JsonValue | undefined> {
  return async (call, ctx) => {
    const fn = Object.hasOwn(functions, call.name) ? functions[call.name] : undefined
    if (fn === undefined) throw unknownFunction(call.name)
    return fn(call.args, call, ctx)
  }
}
