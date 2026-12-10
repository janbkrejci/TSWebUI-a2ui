/**
 * What function evaluation needs to call functions on the agent (protocol §"callAgentFunction").
 * `AgentCalls` (`../agentCalls.ts`) implements it on a session. Types only.
 */
import type { CallId, FunctionCall, JsonValue } from "@tswebui/protocol/types"
import type { Surface } from "../surface"

/** The answer to an agent function in a binding or a check. */
export type AgentCallState =
  | { readonly status: "pending" }
  | { readonly status: "value"; readonly value: JsonValue }
  | { readonly status: "failed"; readonly message: string }

/** Options of one call. */
export interface AgentCallOptions {
  /** Default `DEFAULT_CALL_TIMEOUT_MS`. */
  readonly timeoutMs?: number
  /** Default: a new unique id. */
  readonly functionCallId?: CallId
}

/** Options of one `read`. */
export interface AgentReadOptions {
  /** A `mark()`: an answer asked for before it is not used, the call is sent again. */
  readonly since?: number
}

export interface AgentRouter {
  /** Reactive: identical calls on a surface share one request and its answer. */
  read(surface: Surface, call: FunctionCall, options?: AgentReadOptions): AgentCallState
  /** The present moment, for `AgentReadOptions.since`. */
  mark(): number
  /** Imperative: every call is a new request; rejects with an `RpcError`. */
  call(surface: Surface, call: FunctionCall, options?: AgentCallOptions): Promise<JsonValue>
  /** Reports a failed call of a binding, check or action to the agent; a cancelled one is not. */
  reportFailure(surface: Surface, error: unknown): void
  /** False once the surface was deleted. */
  isLive(surface: Surface): boolean
}
