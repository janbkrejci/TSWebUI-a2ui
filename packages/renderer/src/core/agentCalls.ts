/**
 * The functions the renderer calls on the agent (protocol §"callAgentFunction", architecture.md
 * §3.5): one request per call, its answer found by `functionCallId`, a timeout, and cancellation
 * when the surface goes away.
 *
 * `call` is the imperative form (actions, catalog functions). `read` serves bindings and checks
 * while they render: identical calls on a surface share one request, whose answer stays cached
 * for the life of the surface unless the reader asks for a newer one (`since`), and subscribers are
 * told when an answer arrives. DOM-free and React-free.
 */
import {
  createFunctionCallErrorMessage,
  createGenericErrorMessage,
  ERROR_CODES,
} from "@tswebui/protocol/errors"
import {
  callAgentFunctionMessage,
  createCallIds,
  PendingCalls,
  RPC_ERROR_CODES,
  RpcError,
} from "@tswebui/protocol/rpc"
import type {
  CallAgentFunctionMessage,
  FunctionCall,
  FunctionResponse,
  JsonValue,
  RendererErrorMessage,
} from "@tswebui/protocol/types"
import type {
  AgentCallOptions,
  AgentCallState,
  AgentReadOptions,
  AgentRouter,
} from "./functions/agentRouter"
import type { Surface } from "./surface"

export interface AgentCallsOptions {
  /** Sends the call; without it every call fails with `NO_LISTENER`. */
  readonly send?: (message: CallAgentFunctionMessage) => void
  /** Sends the report of a failed call. */
  readonly reportError?: (message: RendererErrorMessage) => void
  /** The live surface of an id. */
  readonly surface: (id: string) => Surface | undefined
  /** Clock of the answer cache; default `Date.now`. */
  readonly now?: () => number
}

/** Above this many cached answers of a surface the ones idle for `CACHE_IDLE_MS` are dropped. */
export const CACHE_SIZE = 500
/** An answer read in this time is in use: dropping it would only send its call again. */
export const CACHE_IDLE_MS = 60_000

interface CacheEntry {
  /** The number of the request, in the order they were asked for. */
  readonly request: number
  state: AgentCallState
  readAt: number
}

const PENDING: AgentCallState = { status: "pending" }

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

/** JSON with sorted keys; a number JSON cannot hold keeps its name. */
function keyOf(value: unknown): string {
  if (typeof value === "number") return String(value)
  if (Array.isArray(value)) return `[${value.map(keyOf).join(",")}]`
  if (typeof value !== "object" || value === null) return JSON.stringify(value) ?? "null"
  const entries = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1))
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${keyOf(item)}`).join(",")}}`
}

const hasNonFinite = (value: unknown): boolean =>
  typeof value === "number"
    ? !Number.isFinite(value)
    : typeof value === "object" && value !== null && Object.values(value).some(hasNonFinite)

/** True for calls nobody answered in time: the function neither succeeded nor failed. */
const isUnanswered = (error: unknown): boolean =>
  error instanceof RpcError && error.code === RPC_ERROR_CODES.TIMEOUT

/** True for calls that ended because their surface or session did. */
const isCancelled = (error: unknown): boolean =>
  error instanceof RpcError &&
  (error.code === RPC_ERROR_CODES.CANCELLED || error.code === RPC_ERROR_CODES.DISPOSED)

/** The agent functions of one client. */
export class AgentCalls implements AgentRouter {
  readonly #options: AgentCallsOptions
  readonly #now: () => number
  readonly #pending = new PendingCalls()
  readonly #nextId = createCallIds()
  readonly #answers = new WeakMap<Surface, Map<string, CacheEntry>>()
  readonly #listeners = new Set<() => void>()
  #version = 0
  #requests = 0

  constructor(options: AgentCallsOptions) {
    this.#options = options
    this.#now = options.now ?? Date.now
  }

  /** Number of calls waiting for an answer. */
  get pendingCount(): number {
    return this.#pending.size
  }

  call(surface: Surface, call: FunctionCall, options: AgentCallOptions = {}): Promise<JsonValue> {
    const { send } = this.#options
    const catalogId = call.catalogId ?? surface.catalogId
    if (hasNonFinite(call.args)) {
      const message = `Arguments of '${call["@call"]}' hold a number that is not finite`
      return Promise.reject(new RpcError(ERROR_CODES.INVALID_FUNCTION_CALL, message))
    }
    if (!this.isLive(surface)) {
      const message = `Surface '${surface.id}' does not exist`
      return Promise.reject(new RpcError(RPC_ERROR_CODES.CANCELLED, message))
    }
    const functionCallId = options.functionCallId ?? this.#nextId()
    const message = callAgentFunctionMessage({
      surfaceId: surface.id,
      functionCallId,
      callFunction: {
        "@call": call["@call"],
        ...(catalogId === "" ? {} : { catalogId }),
        args: call.args ?? {},
      },
    })
    const { timeoutMs } = options
    return this.#pending.open(
      { functionCallId, surfaceId: surface.id, ...(timeoutMs === undefined ? {} : { timeoutMs }) },
      send === undefined ? undefined : () => send(message)
    )
  }

  mark(): number {
    return this.#requests
  }

  read(surface: Surface, call: FunctionCall, options: AgentReadOptions = {}): AgentCallState {
    let answers = this.#answers.get(surface)
    if (answers === undefined) {
      answers = new Map()
      this.#answers.set(surface, answers)
    }
    const key = keyOf([call.catalogId ?? surface.catalogId, call["@call"], call.args ?? {}])
    const readAt = this.#now()
    const cached = answers.get(key)
    const known = cached !== undefined && cached.request > (options.since ?? 0) ? cached : undefined
    const entry = known ?? { request: ++this.#requests, state: PENDING, readAt }
    // Reinserting keeps the map in the order of the last read.
    answers.delete(key)
    answers.set(key, entry)
    entry.readAt = readAt
    if (known === undefined) {
      this.#trim(answers, readAt)
      // This runs while React renders, where nothing may be sent or logged.
      queueMicrotask(() => void this.#fetch(surface, call, answers, key, entry))
    }
    return entry.state
  }

  async #fetch(
    surface: Surface,
    call: FunctionCall,
    answers: Map<string, CacheEntry>,
    key: string,
    entry: CacheEntry
  ): Promise<void> {
    try {
      entry.state = { status: "value", value: await this.call(surface, call) }
    } catch (error) {
      if (isCancelled(error)) {
        // A newer request may have taken the key.
        if (answers.get(key) === entry) answers.delete(key)
        return
      }
      this.reportFailure(surface, error)
      // Without an answer there is no verdict either, so a check does not fail on it.
      if (isUnanswered(error)) return
      entry.state = { status: "failed", message: messageOf(error) }
    }
    this.#version += 1
    for (const listener of [...this.#listeners]) listener()
  }

  #trim(answers: Map<string, CacheEntry>, now: number): void {
    for (const [key, entry] of answers) {
      if (answers.size <= CACHE_SIZE || now - entry.readAt < CACHE_IDLE_MS) return
      answers.delete(key)
    }
  }

  reportFailure(surface: Surface, error: unknown): void {
    if (isCancelled(error) || !this.isLive(surface)) return
    const id = error instanceof RpcError ? error.functionCallId : undefined
    const text = messageOf(error)
    this.#options.reportError?.(
      id === undefined
        ? createGenericErrorMessage(ERROR_CODES.EXPRESSION_ERROR, surface.id, text)
        : createFunctionCallErrorMessage(ERROR_CODES.EXPRESSION_ERROR, id, text)
    )
  }

  isLive(surface: Surface): boolean {
    return this.#options.surface(surface.id) === surface
  }

  /** Observes the answers of `read`; returns an unsubscribe. */
  subscribe(listener: () => void): () => void {
    const wrapper = () => listener()
    this.#listeners.add(wrapper)
    return () => {
      this.#listeners.delete(wrapper)
    }
  }

  /** Changes with every answer to `read`. */
  getVersion(): number {
    return this.#version
  }

  /** Takes an answer; false when no call waits for it. */
  settle(response: FunctionResponse): boolean {
    return this.#pending.settle(response)
  }

  /** Cancels the calls of surfaces that no longer exist. */
  cancelGone(): void {
    this.#pending.cancel((id) => id !== undefined && this.#options.surface(id) === undefined)
  }

  /** Cancels every call and refuses new ones. */
  dispose(): void {
    this.#pending.dispose()
  }
}
