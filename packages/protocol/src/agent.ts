/**
 * The agent contract (decisions.md D39 layers L2/L3): what a connection needs from an A2UI agent,
 * wherever it runs. The HTTP server drives it per session over SSE + POST; `inProcessConnection`
 * drives it in the page. Pure types: no DOM, no React, no Node.
 */
import type {
  ActionPayload,
  AgentToRendererMessage,
  JsonObject,
  JsonValue,
  RendererCapabilities,
  RendererDataModel,
  RendererError,
} from "./types"

/** A message an agent sends. */
export type AgentMessage = AgentToRendererMessage

export type MaybePromise<T> = T | Promise<T>

/** Opaque timer id handed out by the context. */
export type TimerId = number

/** A function call the renderer sent to the agent (`callAgentFunction`), its arguments resolved. */
export interface AgentFunctionCall {
  readonly name: string
  readonly args: JsonObject
  readonly catalogId?: string
  readonly surfaceId: string
}

/** Options of `AgentContext.callRenderer`. */
export interface CallRendererOptions {
  /** The catalog of the function; default: the TSWebUI catalog. */
  readonly catalogId?: string
  /** The surface whose data model bindings in the arguments read; default: an empty model. */
  readonly surfaceId?: string
  /** Default `DEFAULT_CALL_TIMEOUT_MS` (`rpc.ts`). */
  readonly timeoutMs?: number
}

/** What the agent sees of one session. */
export interface AgentContext {
  readonly sessionId: string
  /** Client path below the client's `base`, sent at session creation (D43); "/" when none. */
  readonly path: string
  /** The client's locale (a BCP 47 tag or a language code) at the time of the call (D28). */
  readonly locale: string
  /** Capabilities from the session creation (D27). */
  readonly capabilities: RendererCapabilities | undefined
  /** Latest `a2uiRendererDataModel` metadata of a client message, else undefined. */
  readonly dataModel: RendererDataModel | undefined
  /** Unsolicited push to the client. */
  push(messages: readonly AgentMessage[]): void
  /**
   * Runs a catalog function in the renderer and resolves to its value (`null` of a void function).
   * Rejects with an `RpcError`: the renderer's refusal, a timeout or the end of the session.
   */
  callRenderer(name: string, args?: JsonObject, options?: CallRendererOptions): Promise<JsonValue>
  /** Like `setTimeout`, but cleared when the session closes. */
  setTimeout(fn: () => void, ms: number): TimerId
  /** Like `setInterval`, but cleared when the session closes. */
  setInterval(fn: () => void, ms: number): TimerId
  clearTimer(id: TimerId): void
  /** Aborted when the session closes; every timer is cleared at the same moment. */
  readonly signal: AbortSignal
}

/** An A2UI agent: the first batch of a session, then one reply per client message. */
export interface A2UIAgent<Context extends AgentContext = AgentContext> {
  start(ctx: Context): MaybePromise<readonly AgentMessage[]>
  /** One client action; the result is the reply batch. */
  onAction(action: ActionPayload, ctx: Context): MaybePromise<readonly AgentMessage[]>
  /** A client-reported error; the result (if any) is the reply batch. */
  onError?(error: RendererError, ctx: Context): MaybePromise<readonly AgentMessage[] | undefined>
  /**
   * A function the renderer calls on the agent; the result is the answer. `agentFunctions`
   * (`rpc.ts`) builds it from a registry. Without it every call is `UNKNOWN_FUNCTION`.
   */
  onFunction?(call: AgentFunctionCall, ctx: Context): MaybePromise<JsonValue | undefined>
}
