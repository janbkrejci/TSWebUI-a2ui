/**
 * Demo server sessions (architecture §3.10): each session wraps a `WireSession` (`wire.ts`: the
 * seq-numbered bounded replay buffer, the `Last-Event-ID` replay and one live SSE sink) with
 * outgoing validation, the scenario context with session-scoped timers, and the pure request
 * body validators of the session endpoints. The store drops a session that has had no attached
 * stream and no running POST for longer than the idle TTL (§3.10 point 10).
 */
import type { AgentMessage, CallRendererOptions } from "@tswebui/protocol/agent"
import {
  answerAgentFunction,
  RendererCalls,
  RPC_ERROR_CODES,
  RpcError,
} from "@tswebui/protocol/rpc"
import { a2uiSchemas } from "@tswebui/protocol/schemas"
import type {
  JsonObject,
  JsonValue,
  RendererCapabilities,
  RendererDataModel,
  RendererToAgentMessage,
} from "@tswebui/protocol/types"
import { type A2uiValidator, createAjv } from "@tswebui/protocol/validate"
import type { Batch, Language, Scenario, ScenarioContext, TimerId } from "./types"
import {
  isOutgoingValidationEnabled,
  type SurfaceComponents,
  trackSurfaceComponents,
  validateOutgoing,
} from "./validateOutgoing"
import { type WireAttachment, WireSession, type WireSink } from "./wire"

export { MAX_BUFFERED_BATCHES, MAX_BUFFERED_BYTES } from "./wire"
/** Mirrors `CAPABILITIES_METADATA_KEY` of the renderer transport (the server must not import it). */
export const METADATA_CAPABILITIES_KEY = "a2uiRendererCapabilities"
export const METADATA_DATA_MODEL_KEY = "a2uiRendererDataModel"

/** Idle TTL of a session without a stream and without a POST (architecture §3.10 point 10). */
export const DEFAULT_SESSION_TTL_MS = 300_000
/** Upper bound of the sweep interval. */
export const MAX_SWEEP_INTERVAL_MS = 30_000
/** Time source in ms (injectable for tests). */
export type Clock = () => number

const systemClock: Clock = () => Date.now()

type ValidateFunction = ReturnType<ReturnType<typeof createAjv>["compile"]>

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/** cs | en from an Accept-Language header by q-value; anything else falls back to cs (D10). */
export function languageFromAcceptLanguage(header: string | null | undefined): Language {
  if (!header) return "cs"
  const entries = header
    .split(",")
    .map((part, index) => {
      const [tag = "", ...params] = part.trim().split(";")
      let q = 1
      for (const param of params) {
        const [key, value] = param.trim().split("=")
        if (key?.trim().toLowerCase() === "q" && value !== undefined) {
          const parsed = Number(value.trim())
          q = Number.isFinite(parsed) ? parsed : 0
        }
      }
      return { primary: tag.trim().split("-")[0]?.toLowerCase() ?? "", q, index }
    })
    .filter((entry) => entry.q > 0)
    .sort((a, b) => b.q - a.q || a.index - b.index)
  for (const entry of entries) {
    if (entry.primary === "cs" || entry.primary === "en") return entry.primary
  }
  return "cs"
}

/** Receiver of one session's pushes: the live SSE stream. */
export type StreamSink = WireSink<Batch>

export type Attachment = WireAttachment

export type SessionOptions = {
  readonly id: string
  readonly scenario: Scenario
  /** Client path from the session creation; default `ROOT_PATH`. */
  readonly path?: string
  readonly capabilities: RendererCapabilities | undefined
  readonly locale: Language
  readonly validator: A2uiValidator
  /** Time source of the idle clock; default `Date.now`. */
  readonly now?: Clock
}

export class Session {
  readonly id: string
  readonly scenario: Scenario
  readonly path: string
  readonly capabilities: RendererCapabilities | undefined
  locale: Language
  dataModel: RendererDataModel | undefined
  readonly context: ScenarioContext
  readonly #wire = new WireSession<Batch>()
  readonly #surfaceCatalogs = new Map<string, string>()
  /** The components sent, for the validation of later batches; empty in production. */
  readonly #surfaceComponents: SurfaceComponents = new Map()
  readonly #abort = new AbortController()
  readonly #timers = new Map<TimerId, ReturnType<typeof setTimeout>>()
  readonly #calls = new RendererCalls((message) => this.push([message]))
  #nextTimer = 1
  #closed = false
  readonly #validator: A2uiValidator
  readonly #now: Clock
  #lastActivity: number
  #pending = 0

  constructor(options: SessionOptions) {
    this.#now = options.now ?? systemClock
    this.#lastActivity = this.#now()
    this.id = options.id
    this.scenario = options.scenario
    this.path = options.path ?? ROOT_PATH
    this.capabilities = options.capabilities
    this.locale = options.locale
    this.#validator = options.validator
    const session = this
    this.context = {
      sessionId: this.id,
      path: this.path,
      get locale() {
        return session.locale
      },
      get capabilities() {
        return session.capabilities
      },
      get dataModel() {
        return session.dataModel
      },
      push: (messages) => this.push(messages),
      callRenderer: (name, args, options) => this.callRenderer(name, args, options),
      setTimeout: (fn, ms) => this.#addTimer(fn, ms, false),
      setInterval: (fn, ms) => this.#addTimer(fn, ms, true),
      clearTimer: (id) => this.#clearTimer(id),
      signal: this.#abort.signal,
    }
  }

  /** Seq of the newest pushed batch (0 before the first push). */
  get seq(): number {
    return this.#wire.seq
  }

  /** Number of batches held for replay. */
  get bufferedCount(): number {
    return this.#wire.bufferedCount
  }

  get closed(): boolean {
    return this.#closed
  }

  /** Time of the last stream attach or detach, POST start or POST end. */
  get lastActivity(): number {
    return this.#lastActivity
  }

  /** True when no stream is attached and no POST is running: the idle clock runs. */
  get idle(): boolean {
    return !this.#wire.attached && this.#pending === 0
  }

  /**
   * Validates, numbers and buffers a batch and sends it to the live stream. Empty batches are
   * dropped. Messages marked with `markUnvalidated` skip validation and keep their identity.
   */
  push(messages: readonly AgentMessage[]): void {
    if (this.#closed || messages.length === 0) return
    const batch = this.#checked(messages)
    this.#wire.push(batch)
  }

  /**
   * Runs a catalog function in this session's renderer; resolves to its value. Rejects with an
   * `RpcError`: the renderer's refusal, `TIMEOUT`, or `CANCELLED` and `DISPOSED` of a closed session.
   */
  callRenderer(name: string, args?: JsonObject, options?: CallRendererOptions): Promise<JsonValue> {
    return this.#calls.call(name, args, options)
  }

  /**
   * Validates a POST response batch; it takes no seq and no buffer slot. Messages marked with
   * `markUnvalidated` skip validation and keep their identity.
   */
  reply(messages: readonly AgentMessage[]): Batch {
    return this.#checked(messages)
  }

  /**
   * Attaches a stream sink after `Last-Event-ID` (null = 0) and replays the newer buffered
   * batches synchronously. Returns "reset" when the gap cannot be replayed.
   */
  attach(sink: StreamSink, lastEventId: string | null): Attachment | "reset" {
    if (this.#closed) return "reset"
    const inner = this.#wire.attach(sink, lastEventId)
    if (inner === "reset") return inner
    this.#touch()
    return {
      detach: () => {
        const done = inner.detach()
        this.#touch()
        return done
      },
    }
  }

  /** Hands the client messages to the scenario in order and returns the validated reply batch. */
  async handleMessages(
    messages: readonly RendererToAgentMessage[],
    dataModel?: RendererDataModel
  ): Promise<Batch> {
    this.#pending++
    this.#touch()
    try {
      if (dataModel !== undefined) this.dataModel = dataModel
      const reply: AgentMessage[] = []
      for (const message of messages) {
        if ("action" in message) {
          reply.push(...(await this.scenario.onAction(message.action, this.context)))
        } else if ("callAgentFunction" in message) {
          reply.push(
            await answerAgentFunction(this.scenario, message.callAgentFunction, this.context)
          )
        } else if (!this.#calls.settle(message) && "error" in message) {
          const result = await this.scenario.onError?.(message.error, this.context)
          if (result) reply.push(...result)
        }
      }
      return this.reply(reply)
    } finally {
      this.#pending--
      this.#touch()
    }
  }

  /** Idempotent: clears every timer, aborts the signal and closes the live stream. */
  close(): void {
    if (this.#closed) return
    this.#closed = true
    for (const timer of this.#timers.values()) clearTimeout(timer)
    this.#timers.clear()
    this.#calls.dispose()
    this.#abort.abort()
    this.#wire.close()
  }

  #touch(): void {
    this.#lastActivity = this.#now()
  }

  #checked(messages: readonly AgentMessage[]): Batch {
    const batch = [...messages]
    validateOutgoing(batch, this.#validator, {
      surfaceCatalogs: this.#surfaceCatalogs,
      surfaceComponents: this.#surfaceComponents,
    })
    if (isOutgoingValidationEnabled()) trackSurfaceComponents(this.#surfaceComponents, batch)
    // Marked (unvalidated) messages may be malformed, so the bookkeeping checks every shape.
    for (const message of batch) {
      const record: unknown = message
      if (!isRecord(record)) continue
      const create = record.createSurface
      const remove = record.deleteSurface
      if (isRecord(create) && typeof create.surfaceId === "string") {
        const { catalogId } = create
        this.#surfaceCatalogs.set(create.surfaceId, typeof catalogId === "string" ? catalogId : "")
      } else if (isRecord(remove) && typeof remove.surfaceId === "string") {
        this.#surfaceCatalogs.delete(remove.surfaceId)
      }
    }
    return batch
  }

  #addTimer(fn: () => void, ms: number, repeat: boolean): TimerId {
    if (this.#closed) return 0
    const id = this.#nextTimer++
    const run = () => {
      if (this.#closed) return
      if (!repeat) this.#timers.delete(id)
      try {
        fn()
      } catch (error) {
        console.error("[server] scenario timer failed", this.id, error)
      }
    }
    this.#timers.set(id, repeat ? setInterval(run, ms) : setTimeout(run, ms))
    return id
  }

  #clearTimer(id: TimerId): void {
    const timer = this.#timers.get(id)
    if (timer === undefined) return
    clearTimeout(timer)
    this.#timers.delete(id)
  }
}

export type CreateSessionOptions = {
  readonly scenario: Scenario
  readonly path?: string
  readonly capabilities: RendererCapabilities | undefined
  readonly locale: Language
  readonly validator: A2uiValidator
}

export type SessionStoreOptions = {
  /** Idle TTL in ms; default `DEFAULT_SESSION_TTL_MS`. `Number.POSITIVE_INFINITY` disables expiry. */
  readonly ttlMs?: number
  /** Sweep period in ms; default min(ttlMs, `MAX_SWEEP_INTERVAL_MS`). */
  readonly sweepIntervalMs?: number
  /** Time source; default `Date.now`. */
  readonly now?: Clock
}

export class SessionStore {
  readonly #sessions = new Map<string, Session>()
  readonly #ttlMs: number
  readonly #sweepIntervalMs: number
  readonly #now: Clock
  #sweep: ReturnType<typeof setInterval> | undefined

  constructor(options: SessionStoreOptions = {}) {
    const ttlMs = options.ttlMs ?? DEFAULT_SESSION_TTL_MS
    if (!(ttlMs > 0)) throw new RangeError(`session TTL must be positive, got ${ttlMs}`)
    this.#ttlMs = ttlMs
    this.#sweepIntervalMs = options.sweepIntervalMs ?? Math.min(ttlMs, MAX_SWEEP_INTERVAL_MS)
    this.#now = options.now ?? systemClock
  }

  /** Idle TTL in ms. */
  get ttlMs(): number {
    return this.#ttlMs
  }

  get size(): number {
    return this.#sessions.size
  }

  get(id: string): Session | undefined {
    return this.#sessions.get(id)
  }

  /** `Session.callRenderer` of a session by id; rejects with `DISPOSED` when there is none. */
  callRenderer(
    sessionId: string,
    name: string,
    args?: JsonObject,
    options?: CallRendererOptions
  ): Promise<JsonValue> {
    const session = this.#sessions.get(sessionId)
    return session === undefined
      ? Promise.reject(new RpcError(RPC_ERROR_CODES.DISPOSED, `No session '${sessionId}'`))
      : session.callRenderer(name, args, options)
  }

  /** Creates a session and pushes the scenario's start batch as seq 1. */
  async create(options: CreateSessionOptions): Promise<Session> {
    const session = new Session({ id: globalThis.crypto.randomUUID(), ...options, now: this.#now })
    this.#sessions.set(session.id, session)
    this.#ensureSweep()
    try {
      session.push(await options.scenario.start(session.context))
    } catch (error) {
      this.close(session.id)
      throw error
    }
    return session
  }

  /** Closes and removes a session; false when the id is unknown. */
  close(id: string): boolean {
    const session = this.#sessions.get(id)
    if (!session) return false
    this.#sessions.delete(id)
    session.close()
    if (this.#sessions.size === 0) this.#stopSweep()
    return true
  }

  closeAll(): void {
    for (const id of [...this.#sessions.keys()]) this.close(id)
    this.#stopSweep()
  }

  /** Closes every session idle for at least the TTL; returns how many it closed. */
  sweep(): number {
    const now = this.#now()
    let closed = 0
    for (const [id, session] of [...this.#sessions]) {
      if (session.idle && now - session.lastActivity >= this.#ttlMs && this.close(id)) closed++
    }
    return closed
  }

  #ensureSweep(): void {
    if (this.#sweep !== undefined || !Number.isFinite(this.#ttlMs)) return
    this.#sweep = setInterval(() => this.sweep(), this.#sweepIntervalMs)
    // The sweep must never keep a Node process alive.
    ;(this.#sweep as { unref?: () => void }).unref?.()
  }

  #stopSweep(): void {
    if (this.#sweep === undefined) return
    clearInterval(this.#sweep)
    this.#sweep = undefined
  }
}

// ---------------------------------------------------------------------------
// Request bodies
// ---------------------------------------------------------------------------

/** RFC 9457 problem details with the JSON Pointer of the offending value. */
export type Problem = {
  type: "about:blank"
  title: string
  status: number
  detail: string
  path: string
}

export function problem(status: number, title: string, detail: string, path: string): Problem {
  return { type: "about:blank", title, status, detail, path }
}

const badRequest = (detail: string, path: string): Problem =>
  problem(400, "Bad Request", detail, path)

type MetadataValidators = {
  readonly capabilities: ValidateFunction
  readonly dataModel: ValidateFunction
}

let metadataValidators: MetadataValidators | undefined
/** The metadata schemas of the spec (`renderer_capabilities.json`, `renderer_data_model.json`). */
function getMetadataValidators(): MetadataValidators {
  if (!metadataValidators) {
    const ajv = createAjv()
    ajv.addSchema({ ...a2uiSchemas.commonTypes })
    ajv.addSchema({ ...a2uiSchemas.catalogDefinition })
    metadataValidators = {
      capabilities: ajv.compile({ ...a2uiSchemas.rendererCapabilities }),
      dataModel: ajv.compile({ ...a2uiSchemas.rendererDataModel }),
    }
  }
  return metadataValidators
}

function ajvProblem(validate: ValidateFunction, base: string): Problem {
  const error = validate.errors?.[0]
  const path = `${base}${error?.instancePath ?? ""}`
  return badRequest(error?.message ?? "Invalid value", path)
}

export type CreateBodyResult =
  | { ok: true; path: string; capabilities: RendererCapabilities }
  | { ok: false; problem: Problem }

/** Path of a session created without `path`. */
export const ROOT_PATH = "/"
/** Longest accepted `path`. */
export const MAX_PATH_LENGTH = 2048

/**
 * Validates `{path?, metadata: {a2uiRendererCapabilities}}` of POST /a2ui/sessions. The
 * capabilities must hold the `"1.0"` key (`renderer_capabilities.json`).
 */
export function parseCreateBody(body: unknown): CreateBodyResult {
  if (!isRecord(body)) return { ok: false, problem: badRequest("Body must be an object", "") }
  let path = ROOT_PATH
  if (body.path !== undefined) {
    if (
      typeof body.path !== "string" ||
      !body.path.startsWith("/") ||
      body.path.length > MAX_PATH_LENGTH
    ) {
      return {
        ok: false,
        problem: badRequest(
          `path must be a string starting with "/", at most ${MAX_PATH_LENGTH} characters`,
          "/path"
        ),
      }
    }
    path = body.path
  }
  if (!isRecord(body.metadata)) {
    return { ok: false, problem: badRequest("metadata must be an object", "/metadata") }
  }
  const capabilities = body.metadata[METADATA_CAPABILITIES_KEY]
  const base = `/metadata/${METADATA_CAPABILITIES_KEY}`
  if (capabilities === undefined) {
    return { ok: false, problem: badRequest(`${METADATA_CAPABILITIES_KEY} is required`, base) }
  }
  const validate = getMetadataValidators().capabilities
  if (!validate(capabilities)) return { ok: false, problem: ajvProblem(validate, base) }
  return { ok: true, path, capabilities: capabilities as RendererCapabilities }
}

export type MessagesBodyResult =
  | { ok: true; messages: RendererToAgentMessage[]; dataModel?: RendererDataModel }
  | { ok: false; problem: Problem }

/**
 * Validates `{messages: [message], metadata?}` of POST /a2ui/sessions/:id/messages. A message of
 * another protocol version is refused with the path of its `version`.
 */
export function parseMessagesBody(body: unknown, validator: A2uiValidator): MessagesBodyResult {
  if (!isRecord(body)) return { ok: false, problem: badRequest("Body must be an object", "") }
  if (!Array.isArray(body.messages)) {
    return { ok: false, problem: badRequest("messages must be an array", "/messages") }
  }
  const messages: unknown[] = body.messages
  for (const [i, message] of messages.entries()) {
    const result = validator.validateClientMessage(message)
    if (!result.valid) {
      const path =
        result.code === "VALIDATION_FAILED" ? `/messages/${i}${result.path}` : `/messages/${i}`
      return { ok: false, problem: badRequest(result.message, path) }
    }
  }
  const parsed = messages as RendererToAgentMessage[]
  if (body.metadata === undefined) return { ok: true, messages: parsed }
  if (!isRecord(body.metadata)) {
    return { ok: false, problem: badRequest("metadata must be an object", "/metadata") }
  }
  const dataModel = body.metadata[METADATA_DATA_MODEL_KEY]
  if (dataModel === undefined) return { ok: true, messages: parsed }
  const validate = getMetadataValidators().dataModel
  if (!validate(dataModel)) {
    return { ok: false, problem: ajvProblem(validate, `/metadata/${METADATA_DATA_MODEL_KEY}`) }
  }
  return { ok: true, messages: parsed, dataModel: dataModel as RendererDataModel }
}
