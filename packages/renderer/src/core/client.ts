/**
 * A2UIClient: the client half of the A2UI conversation loop (architecture.md §3.1, §3.2, §3.9;
 * ported from the Omnibus `A2UIClient`).
 *
 *   server  --(createSurface / updateComponents / updateDataModel / deleteSurface)-->  client
 *   client  --(action {name, context} / error {code, surfaceId, ...})-------------->  server
 *   server  --(callRendererFunction / agentFunctionResponse)----------------------->  client
 *   client  --(callAgentFunction / rendererFunctionResponse)----------------------->  server
 *
 * Every incoming message is validated on its own against the official schema and the catalog of
 * its surface by the injected protocol validator before `SurfaceStore.apply`, its components also
 * against the catalog's composition constraints (`allowedParents`, `allowedChildren`). A message that fails
 * is not applied; the client sends `VALIDATION_FAILED {surfaceId, path, message}` (`UNALLOWED_PARENT`
 * or `UNALLOWED_CHILD` for a constraint) or a generic error code instead, and the rest of the batch still applies. Identical errors are sent at most
 * once per `errorDedupMs` (5 s). All traffic goes to the `TrafficLog` for the inspector.
 *
 * Actions go through a serial queue (`SerialQueue`): one action in flight per session, replies
 * applied in order, and a queued action is replaced by a newer one with the same `coalesceKey`.
 * Function calls (VD7) go past the queue and the pending counter, so the agent may call the
 * renderer while it handles an action: `callRendererFunction` runs in its place in the batch and is
 * always answered, `callAgentFunction` sends a call whose answer comes in any later batch.
 * A pending counter (init, errors and queued or in-flight actions) drives progress indicators.
 * While any surface has `sendDataModel: true`, every client message carries the
 * `a2uiRendererDataModel` metadata of those surfaces, taken at transmission time (§1.4).
 * DOM-free and React-free.
 */
import { checkCatalogVersions } from "@tswebui/protocol/catalogs"
import type { CompositionIssue } from "@tswebui/protocol/composition"
import { CAPABILITIES_KEY, PROTOCOL_VERSION } from "@tswebui/protocol/constants"
import {
  type A2uiErrorCode,
  createFunctionCallErrorMessage,
  createGenericErrorMessage,
  createValidationFailedMessage,
  ERROR_CODES,
} from "@tswebui/protocol/errors"
import { RPC_ERROR_CODES, RpcError } from "@tswebui/protocol/rpc"
import type {
  CallAgentFunctionMessage,
  FunctionCall,
  FunctionResponse,
  JsonObject,
  JsonValue,
  RendererCapabilities,
  RendererDataModel,
  RendererErrorMessage,
  RendererFunctionResponseMessage,
} from "@tswebui/protocol/types"
import type { A2uiValidator } from "@tswebui/protocol/validate"
import { unsupportedVersion } from "@tswebui/protocol/version"
import type { LocalActionLogEntry, OutgoingAction } from "./actions"
import { AgentCalls } from "./agentCalls"
import type { AgentCallOptions } from "./functions/agentRouter"
import { type LogEntry, type LogInput, TrafficLog } from "./log"
import { SerialQueue } from "./queue"
import { answerRendererFunction, type RendererFunctions } from "./rendererCalls"
import {
  type ApplyResult,
  RPC_MESSAGE_KINDS,
  SURFACE_MESSAGE_KINDS,
  SurfaceStore,
  SurfaceStoreError,
} from "./surfaceStore"

/** Batches of server messages: one batch, a promised batch or a stream of batches. */
export type ServerMessageBatches =
  | readonly unknown[]
  | Promise<readonly unknown[]>
  | AsyncIterable<readonly unknown[]>

export type { OutgoingAction } from "./actions"

/** An outgoing error. */
export type OutgoingError = RendererErrorMessage

/** Any message the client sends. */
export type OutgoingMessage =
  | OutgoingAction
  | OutgoingError
  | CallAgentFunctionMessage
  | RendererFunctionResponseMessage

/** A short text about an outgoing message for logs and failure reports. */
export function describeOutgoing(message: OutgoingMessage): string {
  if ("action" in message) return `action ${message.action.name}`
  if ("error" in message) return `error ${message.error.code}`
  if ("callAgentFunction" in message) {
    return `callAgentFunction ${message.callAgentFunction.callFunction["@call"]}`
  }
  return `rendererFunctionResponse ${message.rendererFunctionResponse.functionCallId}`
}

/** Metadata key of the client data model (architecture §1.4). */
export const DATA_MODEL_METADATA_KEY = "a2uiRendererDataModel" as const

/** Transport metadata that travels next to a client message (architecture §1.4, §3.10.6). */
export interface ClientMessageMetadata {
  readonly [DATA_MODEL_METADATA_KEY]?: RendererDataModel
}

/** Options of `A2UIClient.dispatch`. */
export interface DispatchOptions {
  /** Replaces a queued, not yet sent action with the same key (Table query, Slider). */
  readonly coalesceKey?: string
}

/** Server side of the loop (implemented by the transports in later tasks). */
export interface SessionLike {
  /** The initial UI definition. */
  initial(): ServerMessageBatches
  /**
   * Sends one client-to-server message; resolves to the server's reply batches. `metadata` is
   * passed only when there is something to attach.
   */
  send(message: OutgoingMessage, metadata?: ClientMessageMetadata): ServerMessageBatches
  /** Optional server push: unsolicited batches, consumed after `init()` until `dispose()`. */
  stream?(): AsyncIterable<readonly unknown[]>
}

/** The part of the protocol validator the client needs (injected; tests can stub it). */
export type MessageValidator = Pick<A2uiValidator, "validateServerMessage"> &
  Partial<Pick<A2uiValidator, "checkComposition">>

/** A catalog the client supports: a `catalog_definition.json` document, or only its id. */
export interface ClientCatalog {
  readonly catalogId: string
  readonly [key: string]: unknown
}

export interface A2UIClientOptions {
  readonly session: SessionLike
  readonly validator: MessageValidator
  /** Drives the store's supported catalogIds and the capabilities. */
  readonly catalogs: readonly ClientCatalog[]
  /** The functions the agent may call; without it every call is refused. */
  readonly functions?: RendererFunctions
  /** Clock for error de-duplication and the log; default `Date.now`. */
  readonly now?: () => number
  /** De-duplication window for identical errors; default `ERROR_DEDUP_MS`. */
  readonly errorDedupMs?: number
}

export interface CapabilitiesOptions {
  /** Adds `inlineCatalogs`: the client catalogs as given. */
  readonly includeInlineCatalogs?: boolean
}

/** Identical errors are sent at most once in this window (architecture §3.2). */
export const ERROR_DEDUP_MS = 5000

type Listener = () => void
type Obj = { readonly [key: string]: unknown }

const isObject = (value: unknown): value is Obj =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const isJsonObject = (value: JsonValue | undefined): value is JsonObject => isObject(value)

async function* normalize(result: ServerMessageBatches): AsyncGenerator<readonly unknown[]> {
  if (Symbol.asyncIterator in Object(result)) {
    for await (const batch of result as AsyncIterable<readonly unknown[]>) yield batch
  } else {
    yield await (result as readonly unknown[] | Promise<readonly unknown[]>)
  }
}

/** Kind and surfaceId of a message, read leniently (it is not validated yet). */
function peek(message: unknown): { kind: string | undefined; surfaceId: string | undefined } {
  if (!isObject(message)) return { kind: undefined, surfaceId: undefined }
  const kinds = SURFACE_MESSAGE_KINDS.filter((kind) => Object.hasOwn(message, kind))
  const [kind] = kinds
  if (kind === undefined || kinds.length > 1) return { kind, surfaceId: undefined }
  const payload = message[kind]
  const surfaceId = isObject(payload) ? payload.surfaceId : undefined
  return { kind, surfaceId: typeof surfaceId === "string" ? surfaceId : undefined }
}

/** Client half of the A2UI loop: validates and applies server messages, sends client messages. */
export class A2UIClient {
  readonly store: SurfaceStore
  readonly log: TrafficLog
  /** The functions called on the agent. */
  readonly agentCalls: AgentCalls

  readonly #session: SessionLike
  readonly #validator: MessageValidator
  readonly #catalogs: readonly ClientCatalog[]
  readonly #functions: RendererFunctions | undefined
  readonly #now: () => number
  readonly #dedupMs: number
  /** Error key → time it was last sent. */
  readonly #sentErrors = new Map<string, number>()
  readonly #pendingSubs = new Set<Listener>()
  readonly #actions: SerialQueue<OutgoingAction>
  /** Init and error sends in flight; actions are counted by the queue. */
  #pendingCount = 0
  #initialized = false
  #disposed = false

  constructor(options: A2UIClientOptions) {
    this.#session = options.session
    this.#validator = options.validator
    this.#catalogs = options.catalogs
    this.#functions = options.functions
    this.#now = options.now ?? Date.now
    this.#dedupMs = options.errorDedupMs ?? ERROR_DEDUP_MS
    checkCatalogVersions(options.catalogs)
    this.store = new SurfaceStore({
      supportedCatalogIds: options.catalogs.map((c) => c.catalogId),
    })
    this.log = new TrafficLog({ now: this.#now })
    this.agentCalls = new AgentCalls({
      send: (message) => this.#sendCall(message),
      reportError: (message) => {
        this.reportError(message)
      },
      surface: (id) => this.store.get(id),
      now: this.#now,
    })
    this.store.subscribe(() => this.agentCalls.cancelGone())
    this.#actions = new SerialQueue<OutgoingAction>({
      run: (message) => this.#transmitAction(message),
      onCoalesce: (replaced, replacement) =>
        this.log.push({
          dir: "local",
          label: `action ${replaced.action.name} coalesced`,
          payload: replaced,
          detail: `replaced by a newer ${replacement.action.name} (same coalesceKey)`,
        }),
    })
    this.#actions.subscribe(() => this.#notifyPending())
  }

  // -- observability ---------------------------------------------------------

  getLogs(): readonly LogEntry[] {
    return this.log.entries()
  }

  subscribeLogs(listener: Listener): () => void {
    return this.log.subscribe(listener)
  }

  /** Init and error sends in flight plus queued and in-flight actions. */
  getPendingCount(): number {
    return this.#pendingCount + this.#actions.size
  }

  isPending(): boolean {
    return this.getPendingCount() > 0
  }

  /**
   * Fires on every change of the pending count; read `getPendingCount()` for a counter or
   * `isPending()` for a boolean.
   */
  subscribePending(listener: Listener): () => void {
    const wrapper: Listener = () => listener()
    this.#pendingSubs.add(wrapper)
    return () => {
      this.#pendingSubs.delete(wrapper)
    }
  }

  #setPending(delta: number): void {
    this.#pendingCount += delta
    this.#notifyPending()
  }

  #notifyPending(): void {
    for (const listener of [...this.#pendingSubs]) listener()
  }

  // -- the loop --------------------------------------------------------------

  /** Pulls the initial UI from the server. Idempotent (React StrictMode runs effects twice). */
  async init(): Promise<void> {
    if (this.#initialized) return
    this.#initialized = true
    this.#setPending(1)
    try {
      for await (const batch of normalize(this.#session.initial())) this.applyBatch(batch)
    } catch (error) {
      this.#logFailure("initial", error)
    } finally {
      this.#setPending(-1)
    }
    if (this.#session.stream !== undefined) void this.#consumeStream()
  }

  /**
   * Stops consuming the server-push stream (scenario switch, unmount) and drops queued actions
   * (their promises resolve); the action in flight finishes normally. Calls waiting for the agent
   * fail with `CANCELLED`.
   */
  dispose(): void {
    this.#disposed = true
    this.agentCalls.dispose()
    this.#actions.clear()
  }

  async #consumeStream(): Promise<void> {
    const stream = this.#session.stream
    if (stream === undefined) return
    try {
      for await (const batch of stream.call(this.#session)) {
        if (this.#disposed) break
        this.applyBatch(batch)
      }
    } catch (error) {
      // The session dropped mid-stream.
      this.#logFailure("stream", error)
    }
  }

  /**
   * Validates and applies one batch message by message (§3.2). An invalid message is skipped and
   * reported; the rest of the batch still applies.
   */
  applyBatch(batch: readonly unknown[]): void {
    for (const message of batch) this.#applyMessage(message)
  }

  #applyMessage(message: unknown): void {
    const rpc = isObject(message)
      ? RPC_MESSAGE_KINDS.find((key) => Object.hasOwn(message, key))
      : undefined
    if (isObject(message) && rpc !== undefined) {
      this.#applyCall(message, rpc)
      return
    }
    const { kind, surfaceId } = peek(message)
    const catalogId = this.#targetCatalogId(message, surfaceId)

    if (catalogId !== undefined) {
      const result = this.#validator.validateServerMessage(message, catalogId)
      if (!result.valid) {
        this.#reject(message, kind, result.message)
        const path = "path" in result ? result.path : undefined
        this.reportError(toErrorMessage(result.code, surfaceId ?? "", path, result.message))
        return
      }
      const issue = this.#compositionIssue(message, surfaceId, catalogId)
      if (issue !== undefined) {
        this.#reject(message, kind, issue.message)
        this.reportError(toErrorMessage(issue.code, surfaceId ?? "", issue.path, issue.message))
        return
      }
    }

    let applied: ApplyResult
    try {
      applied = this.store.apply(message)
    } catch (error) {
      if (!(error instanceof SurfaceStoreError)) throw error
      this.#reject(message, kind, error.message)
      const target = error.surfaceId ?? surfaceId ?? ""
      this.reportError(toErrorMessage(error.code, target, error.path, error.message))
      return
    }
    this.log.push({
      dir: "server",
      label: describe(applied),
      payload: message,
      detail: detail(applied),
    })
  }

  /**
   * A function call or an answer. It is not validated with Ajv, so development and production
   * answer the same; the core checks what it reads.
   */
  #applyCall(message: Obj, kind: (typeof RPC_MESSAGE_KINDS)[number]): void {
    if (this.#disposed) return
    const payload = message[kind]
    const problem =
      message.version === undefined
        ? "Missing required version field"
        : (unsupportedVersion(message) ??
          (Object.keys(message).length > 2 ? "Message contains multiple payloads" : undefined))
    if (problem !== undefined) {
      this.#reject(message, kind, problem)
      const id = isObject(payload) ? payload.functionCallId : undefined
      this.reportError(
        kind === "callRendererFunction" && typeof id === "string"
          ? createFunctionCallErrorMessage(ERROR_CODES.INVALID_MESSAGE, id, problem)
          : createGenericErrorMessage(ERROR_CODES.INVALID_MESSAGE, "", problem)
      )
      return
    }
    if (kind === "agentFunctionResponse") {
      const settled = isFunctionResponse(payload) && this.agentCalls.settle(payload)
      this.log.push({
        dir: "server",
        label: kind,
        payload: message,
        ...(settled ? {} : { detail: "no call waits for this answer; ignored" }),
      })
      return
    }
    this.log.push({ dir: "server", label: kind, payload: message })
    const answer = answerRendererFunction(payload, {
      functions: this.#functions,
      surface: (id) => this.store.get(id),
      agent: this.agentCalls,
    })
    if ("error" in answer) this.reportError(answer)
    else this.#sendCall(answer)
  }

  /** Sends a call or an answer at once: not queued, not counted as pending. */
  #sendCall(message: CallAgentFunctionMessage | RendererFunctionResponseMessage): void {
    this.log.push({ dir: "client", label: describeOutgoing(message), payload: message })
    void this.#transmit(message)
  }

  /**
   * Calls a function on the agent for a surface; resolves to its value. Rejects with an `RpcError`:
   * the agent's error, `TIMEOUT`, or `CANCELLED` when the surface or the session ends.
   */
  callAgentFunction(
    surfaceId: string,
    call: FunctionCall,
    options?: AgentCallOptions
  ): Promise<JsonValue> {
    const surface = this.store.get(surfaceId)
    if (surface === undefined) {
      const message = `Surface '${surfaceId}' does not exist`
      return Promise.reject(new RpcError(RPC_ERROR_CODES.CANCELLED, message))
    }
    return this.agentCalls.call(surface, call, options)
  }

  /** The first composition constraint a valid message breaks; its path is from the message's root. */
  #compositionIssue(
    message: unknown,
    surfaceId: string | undefined,
    catalogId: string
  ): CompositionIssue | undefined {
    if (this.#validator.checkComposition === undefined || !isObject(message)) return undefined
    for (const kind of ["createSurface", "updateComponents"] as const) {
      const payload = message[kind]
      if (!isObject(payload) || !Array.isArray(payload.components)) continue
      const surface =
        kind === "createSurface" || surfaceId === undefined ? undefined : this.store.get(surfaceId)
      const components = (surface?.componentIds() ?? []).map((id) => {
        const entry = surface?.getEntry(id)
        return entry?.wire ?? entry?.def
      })
      const [issue] = this.#validator.checkComposition(payload.components, {
        catalogId,
        components,
      })
      if (issue !== undefined) return { ...issue, path: `/${kind}/components${issue.path}` }
    }
    return undefined
  }

  /** The catalog of the message's surface ("" for none); undefined for an unknown surface. */
  #targetCatalogId(message: unknown, surfaceId: string | undefined): string | undefined {
    if (isObject(message) && isObject(message.createSurface)) {
      const catalogId = message.createSurface.catalogId
      if (typeof catalogId === "string") return catalogId
      return catalogId === undefined ? "" : undefined
    }
    return surfaceId === undefined ? undefined : this.store.get(surfaceId)?.catalogId
  }

  #reject(message: unknown, kind: string | undefined, reason: string): void {
    this.log.push({
      dir: "server",
      label: `rejected ${kind ?? "message"}`,
      payload: message,
      detail: reason,
      error: true,
    })
  }

  /**
   * Sends a client error unless the same error was sent within the de-duplication window.
   * `session.send` runs synchronously inside this call. Returns false when suppressed.
   */
  reportError(message: OutgoingError): boolean {
    const now = this.#now()
    for (const [key, at] of this.#sentErrors) {
      if (now - at >= this.#dedupMs) this.#sentErrors.delete(key)
    }
    const key = JSON.stringify(message.error)
    const code = message.error.code
    const last = this.#sentErrors.get(key)
    if (last !== undefined && now - last < this.#dedupMs) {
      this.log.push({
        dir: "local",
        label: `error ${code} (duplicate suppressed)`,
        payload: message,
        detail: message.error.message,
      })
      return false
    }
    this.#sentErrors.set(key, now)
    this.log.push({
      dir: "client",
      label: `error ${code}`,
      payload: message,
      detail: message.error.message,
      error: true,
    })
    void this.#sendCounted(message)
    return true
  }

  /**
   * Sends one client message and applies the reply batches. Actions go through the serial
   * queue (see `dispatch`); the other messages are sent directly. Session failures are logged, never thrown.
   */
  send(message: OutgoingMessage): Promise<void> {
    if ("action" in message) return this.dispatch(message)
    if (!("error" in message)) return this.#transmit(message)
    return this.#sendCounted(message)
  }

  /**
   * Queues an action: one action is in flight at a time and replies are applied in order. A
   * queued, not yet sent action with the same `coalesceKey` is replaced. Resolves after the
   * server reply has been applied, or after a logged failure; never rejects.
   */
  dispatch(message: OutgoingAction, options: DispatchOptions = {}): Promise<void> {
    return this.#actions.enqueue(message, { coalesceKey: options.coalesceKey })
  }

  #transmitAction(message: OutgoingAction): Promise<void> {
    this.log.push({
      dir: "client",
      label: `action ${message.action.name}`,
      payload: message,
      detail: `from #${message.action.sourceComponentId}`,
    })
    return this.#transmit(message)
  }

  async #sendCounted(message: OutgoingMessage): Promise<void> {
    this.#setPending(1)
    try {
      await this.#transmit(message)
    } finally {
      this.#setPending(-1)
    }
  }

  /** Calls `session.send` synchronously (before the first await) and applies the replies. */
  async #transmit(message: OutgoingMessage): Promise<void> {
    try {
      const dataModel = this.getDataModelMetadata()
      const replies =
        dataModel === undefined
          ? this.#session.send(message)
          : this.#session.send(message, { [DATA_MODEL_METADATA_KEY]: dataModel })
      for await (const batch of normalize(replies)) this.applyBatch(batch)
    } catch (error) {
      this.#logFailure("send", error)
    }
  }

  #logFailure(what: string, error: unknown): void {
    this.log.push({
      dir: "local",
      label: `session ${what} failed`,
      payload: { message: error instanceof Error ? error.message : String(error) },
      detail: error instanceof Error ? error.message : String(error),
      error: true,
    })
  }

  /** Local two-way binding write (input widgets). Never leaves the client. */
  writeLocal(surfaceId: string, path: string, value: JsonValue): void {
    const surface = this.store.get(surfaceId)
    if (surface === undefined) return
    surface.data.set(path, value)
    this.log.push({
      dir: "local",
      label: `bind ${path}`,
      payload: { surfaceId, path, value },
      detail: "two-way binding (client only)",
    })
  }

  /** Pushes a local entry; the `log` callback of `ActionContext`. */
  logLocal(entry: LocalActionLogEntry | LogInput): void {
    this.log.push(entry)
  }

  // -- metadata --------------------------------------------------------------

  /** `renderer_data_model.json` of the surfaces with `sendDataModel: true`; undefined when none. */
  getDataModelMetadata(): RendererDataModel | undefined {
    const surfaces: RendererDataModel["surfaces"] = {}
    let any = false
    for (const surface of this.store.list()) {
      if (!surface.sendDataModel) continue
      const root = surface.data.get("/")
      surfaces[surface.id] = isJsonObject(root) ? root : {}
      any = true
    }
    return any ? { version: PROTOCOL_VERSION, surfaces } : undefined
  }

  /** `renderer_capabilities.json`; inline catalogs only on request. */
  getCapabilities(options: CapabilitiesOptions = {}): RendererCapabilities {
    const supportedCatalogIds = this.#catalogs.map((c) => c.catalogId)
    return {
      [CAPABILITIES_KEY]:
        options.includeInlineCatalogs === true
          ? {
              supportedCatalogIds,
              // Client catalogs are JSON documents.
              inlineCatalogs: this.#catalogs.map((c) => ({ ...c }) as JsonObject),
            }
          : { supportedCatalogIds },
    }
  }
}

/** A `FunctionResponse` with an id and either a value or an error. */
function isFunctionResponse(value: unknown): value is FunctionResponse {
  if (!isObject(value) || typeof value.functionCallId !== "string") return false
  const { error } = value
  return (
    error === undefined ||
    (isObject(error) && typeof error.code === "string" && typeof error.message === "string")
  )
}

function describe(result: ApplyResult): string {
  if (result.kind === "updateDataModel") {
    const path =
      result.dataPath === undefined || result.dataPath === "/" ? "(root)" : result.dataPath
    return `updateDataModel ${path}`
  }
  return result.kind
}

function detail(result: ApplyResult): string | undefined {
  const ids = result.touchedComponents
  if (ids === undefined || ids.length === 0) return undefined
  const head = ids
    .slice(0, 4)
    .map((id) => `#${id}`)
    .join(" ")
  return ids.length > 4 ? `${head} +${ids.length - 4}` : head
}

/** The `error` message of a refused message; the validation codes carry a `path`. */
function toErrorMessage(
  code: A2uiErrorCode,
  surfaceId: string,
  path: string | undefined,
  message: string
): OutgoingError {
  switch (code) {
    case ERROR_CODES.VALIDATION_FAILED:
    case ERROR_CODES.UNALLOWED_CHILD:
    case ERROR_CODES.UNALLOWED_PARENT:
      return createValidationFailedMessage(surfaceId, { path: path ?? "/", message }, code)
    default:
      return createGenericErrorMessage(code, surfaceId, message)
  }
}
