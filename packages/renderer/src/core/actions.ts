/**
 * Action builder and local functionCall execution (architecture.md §3.7 points 1–3, catalog.md
 * X5, C2, D1).
 *
 * An `Action` prop is either an `event` (the context is resolved at interaction time in the node
 * scope, or in `opts.scope` for item actions, and becomes a `RendererActionMessage`) or a
 * `functionCall` (resolved in scope, run locally, logged as `local`, never sent). The Omnibus
 * `{name, context}` shorthand is not an Action (D1) and is ignored. Functions of an action run with
 * user activation. An event that cannot be sent (no name, a `userMessage` that is not a string, a bad
 * metadata key) is refused with an `ActionError` (`INVALID_ACTION`). An action that calls a function on the agent (`needsAgent`) goes through
 * `executeActionAsync`, which waits for the answers step by step. Queueing and sending are the
 * job of the client. DOM-free and React-free.
 */
import { PROTOCOL_VERSION } from "@tswebui/protocol/constants"
import { ERROR_CODES } from "@tswebui/protocol/errors"
import { isValidIdentifier } from "@tswebui/protocol/integrity"
import {
  type EventAction,
  type FunctionCall,
  type FunctionCallAction,
  isDataBinding,
  isFunctionCall,
  type JsonObject,
  type JsonValue,
  type Metadata,
  type RendererActionMessage,
} from "@tswebui/protocol/types"
import { isLiteralWrapper, LITERAL_KEY, unwrapLiterals } from "./dialect"
import type { AgentRouter } from "./functions/agentRouter"
import {
  type FunctionContext,
  FunctionError,
  invokeFunctionCall,
  isAgentCall,
  refusalOf,
  registryOf,
} from "./functions/registry"
import {
  collectDependencies,
  functionContext,
  type ResolveContext,
  resolveDynamic,
} from "./resolve"
import type { Surface } from "./surface"

/** Where an action comes from. */
export interface ActionSource {
  readonly surface: Surface
  /** Id of the component that triggered it; shared by every template instance (F8). */
  readonly sourceComponentId: string
  /** Absolute scope of the node ("/" at the root, "/users/0" in a template instance). */
  readonly scope: string
}

/** Per-interaction options. */
export interface ActionOptions {
  /** Item scope for collection actions (C2); overrides `source.scope`. */
  readonly scope?: string
  /** Component keys (X5/AD6, e.g. {value}, {rowKey, row}); they win over author keys. */
  readonly extraContext?: Readonly<Record<string, JsonValue | undefined>>
  /** Sent with an event as `action.metadata`; the keys of `extensions` are UAX #31 identifiers. */
  readonly metadata?: Metadata
}

/** An event action that cannot be sent. `category` is the one the conformance suite expects. */
export class ActionError extends Error {
  readonly code = ERROR_CODES.INVALID_ACTION
  readonly category = "ValidationError"

  constructor(message: string) {
    super(message)
    this.name = "ActionError"
  }
}

/** A local log entry, shaped like the Omnibus LogEntry without `seq`/`at` (added by core/log). */
export interface LocalActionLogEntry {
  readonly dir: "local"
  /** `function ${call}` */
  readonly label: string
  readonly payload: {
    readonly surfaceId: string
    readonly sourceComponentId: string
    readonly call: string
    /** `undefined` (a void function or a failure) becomes `null`. */
    readonly result: JsonValue | null
  }
  readonly detail: string
}

/** Resolution context plus the clock and the local log. */
export interface ActionContext extends ResolveContext {
  /** Clock for `timestamp`; default `() => new Date()`. */
  readonly now?: () => Date
  /** Receives one entry per local functionCall. */
  readonly log?: (entry: LocalActionLogEntry) => void
  /** Receives the reason an event action was refused. */
  readonly reportActionError?: (error: ActionError) => void
}

/** An outgoing action. */
export type OutgoingAction = RendererActionMessage

/** What `executeAction` did. */
export type ActionOutcome =
  | { readonly kind: "event"; readonly message: OutgoingAction }
  | { readonly kind: "local"; readonly call: string; readonly result: JsonValue | undefined }
  | { readonly kind: "ignored"; readonly reason: string }

const IGNORED_REASON = "not an A2UI Action (event or functionCall)"
const MALFORMED_EVENT = "the action's event needs a string name and an object context, if any"
const SURFACE_GONE = "the surface was deleted"
const LOCAL_DETAIL = "local functionCall (never sent)"

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const hasOnlyKey = (value: Record<string, unknown>, key: string): boolean => {
  const keys = Object.keys(value)
  return keys.length === 1 && keys[0] === key
}

const defaultNow = (): Date => new Date()

/** True for `{event: {name: string, context?: object}}` with no other top-level key. */
export function isEventAction(value: unknown): value is EventAction {
  if (!isPlainObject(value) || !hasOnlyKey(value, "event")) return false
  const event = value.event
  return (
    isPlainObject(event) &&
    typeof event.name === "string" &&
    (event.context === undefined || isPlainObject(event.context))
  )
}

/** True for `{functionCall: FunctionCall}` with no other top-level key. */
export function isFunctionCallAction(value: unknown): value is FunctionCallAction {
  return (
    isPlainObject(value) && hasOnlyKey(value, "functionCall") && isFunctionCall(value.functionCall)
  )
}

/**
 * Resolves an event context in `scope`. Only top-level DataBinding and FunctionCall values are
 * resolved; every other value (including arrays and plain objects) is copied
 * as a literal. Keys whose value resolves to `undefined` are omitted (no `undefined` on the wire).
 */
export function resolveActionContext(
  context: EventAction["event"]["context"],
  scope: string,
  ctx: ResolveContext
): JsonObject {
  const entries: [string, JsonValue][] = []
  for (const [key, value] of Object.entries(context ?? {})) {
    const resolved =
      isDataBinding(value) || isFunctionCall(value) || isLiteralWrapper(value)
        ? resolveDynamic(value, scope, ctx)
        : structuredClone(unwrapLiterals(value) as JsonValue)
    if (resolved !== undefined) entries.push([key, resolved])
  }
  return Object.fromEntries(entries)
}

/**
 * Builds the `action` message for an event; resolution happens now (interaction time). Throws an
 * `ActionError` when the `userMessage` or the metadata cannot be sent.
 */
export function buildActionMessage(
  event: EventAction["event"],
  source: ActionSource,
  opts: ActionOptions,
  ctx: ActionContext
): OutgoingAction {
  const scope = opts.scope ?? source.scope
  return actionMessage(
    event.name,
    source,
    opts,
    (ctx.now ?? defaultNow)(),
    resolveActionContext(event.context, scope, ctx),
    event.userMessage === undefined ? undefined : resolveDynamic(event.userMessage, scope, ctx)
  )
}

function actionMessage(
  name: string,
  source: ActionSource,
  opts: ActionOptions,
  at: Date,
  resolved: JsonObject,
  userMessage: JsonValue | undefined
): OutgoingAction {
  // A missing value resolves to null or undefined: there is no message.
  const text = userMessage ?? undefined
  if (text !== undefined && typeof text !== "string") {
    throw new ActionError(`The userMessage of action "${name}" is not a string`)
  }
  const { metadata } = opts
  const badKey = Object.keys(metadata?.extensions ?? {}).find((key) => !isValidIdentifier(key))
  if (badKey !== undefined) {
    throw new ActionError(
      `The metadata extension "${badKey}" of action "${name}" is not a valid identifier (UAX #31)`
    )
  }
  const extra = Object.entries(opts.extraContext ?? {}).filter(
    (entry): entry is [string, JsonValue] => entry[1] !== undefined
  )
  const context: JsonObject = Object.fromEntries([...Object.entries(resolved), ...extra])
  const action = {
    name,
    surfaceId: source.surface.id,
    sourceComponentId: source.sourceComponentId,
    timestamp: at.toISOString(),
    context,
  }
  return {
    version: PROTOCOL_VERSION,
    action: {
      ...action,
      ...(text === undefined ? {} : { userMessage: text }),
      ...(metadata === undefined ? {} : { metadata: structuredClone(metadata) }),
    },
  }
}

/** The context an action's functions run in: user activation, no reactive agent calls. */
const actionContext = (ctx: ActionContext): ActionContext => ({
  ...ctx,
  userActivation: ctx.userActivation ?? true,
  localOnly: true,
})

function localOutcome(
  call: string,
  result: JsonValue | undefined,
  source: ActionSource,
  ctx: ActionContext
): ActionOutcome {
  ctx.log?.({
    dir: "local",
    label: `function ${call}`,
    payload: {
      surfaceId: source.surface.id,
      sourceComponentId: source.sourceComponentId,
      call,
      result: result ?? null,
    },
    detail: LOCAL_DETAIL,
  })
  return { kind: "local", call, result }
}

function refuseAction(error: ActionError, ctx: ActionContext): ActionOutcome {
  ctx.reportActionError?.(error)
  return { kind: "ignored", reason: error.message }
}

/**
 * Executes an Action: an event becomes a message, a functionCall runs locally and is logged.
 * Anything else is ignored; an event that cannot be sent is also reported. Never throws for a
 * malformed action (X12).
 */
export function executeAction(
  action: unknown,
  source: ActionSource,
  opts: ActionOptions | undefined,
  context: ActionContext
): ActionOutcome {
  const options = opts ?? {}
  const ctx = actionContext(context)
  if (isEventAction(action)) {
    try {
      return { kind: "event", message: buildActionMessage(action.event, source, options, ctx) }
    } catch (error) {
      if (error instanceof ActionError) return refuseAction(error, ctx)
      throw error
    }
  }
  if (isFunctionCallAction(action)) {
    const call = action.functionCall["@call"]
    const result = resolveDynamic(action.functionCall, options.scope ?? source.scope, ctx)
    return localOutcome(call, result, source, ctx)
  }
  if (isPlainObject(action) && hasOnlyKey(action, "event")) {
    return refuseAction(new ActionError(MALFORMED_EVENT), ctx)
  }
  return { kind: "ignored", reason: IGNORED_REASON }
}

/** True when the action calls a function that only the agent has and there is an agent to call. */
export function needsAgent(action: unknown, ctx: ActionContext): boolean {
  if (ctx.agent === undefined) return false
  const calls: unknown[] = isEventAction(action)
    ? // Other context values are literals.
      [...Object.values(action.event.context ?? {}), action.event.userMessage].filter(
        isFunctionCall
      )
    : isFunctionCallAction(action)
      ? [action.functionCall]
      : []
  return calls.some((call) => collectDependencies(call, "/", ctx).deps.includes("agent"))
}

/** Marks objects of a resolved value as literals, so they are not read as bindings or calls. */
const asLiteral = (value: JsonValue): JsonValue =>
  Array.isArray(value)
    ? value.map(asLiteral)
    : isPlainObject(value)
      ? { [LITERAL_KEY]: value }
      : value

/**
 * The value of one step of an action: arguments in order, each after the previous one's answer.
 * Every argument is resolved, also those `and` and `or` could skip. Throws the first failure.
 */
async function resolveStep(
  value: JsonValue | undefined,
  ctx: FunctionContext,
  agent: AgentRouter
): Promise<JsonValue | undefined> {
  if (Array.isArray(value)) {
    const items: JsonValue[] = []
    for (const item of value) items.push((await resolveStep(item, ctx, agent)) ?? null)
    return items
  }
  if (!isFunctionCall(value)) return resolveDynamic(value, ctx.scope, ctx)
  // Local calls run as a whole: `and` and `or` keep their short circuit.
  if (!collectDependencies(value, ctx.scope, ctx).deps.includes("agent")) {
    return invokeFunctionCall(value, ctx)
  }
  const registry = registryOf(value, ctx)
  const remote = isAgentCall(value, registry)
  const fn = registry?.get(value["@call"])
  const refusal = fn === undefined ? undefined : refusalOf(fn, value, ctx)
  if (refusal !== undefined) throw refusal
  const args: [string, JsonValue][] = []
  for (const [name, arg] of Object.entries(value.args ?? {})) {
    const resolved = await resolveStep(arg as JsonValue, ctx, agent)
    if (resolved !== undefined) args.push([name, remote ? resolved : asLiteral(resolved)])
  }
  const call: FunctionCall = { ...value, args: Object.fromEntries(args) }
  return remote ? agent.call(ctx.surface, call) : invokeFunctionCall(call, ctx)
}

/**
 * `executeAction` for an action that calls the agent. The first failure stops it: what already ran
 * stays, no event is sent and the failure is reported. An action of a surface deleted meanwhile is
 * dropped silently. Never rejects.
 */
export async function executeActionAsync(
  action: unknown,
  source: ActionSource,
  opts: ActionOptions | undefined,
  context: ActionContext
): Promise<ActionOutcome> {
  const { agent } = context
  if (agent === undefined) return executeAction(action, source, opts, context)
  const options = opts ?? {}
  const ctx = actionContext(context)
  const at = (ctx.now ?? defaultNow)()
  const fnCtx = functionContext(ctx, options.scope ?? source.scope)
  const { surface } = source
  try {
    let outcome: ActionOutcome = { kind: "ignored", reason: IGNORED_REASON }
    if (isEventAction(action)) {
      const { name, context: raw, userMessage } = action.event
      const entries: [string, JsonValue][] = []
      for (const [key, value] of Object.entries(raw ?? {})) {
        const resolved = isFunctionCall(value)
          ? await resolveStep(value, fnCtx, agent)
          : resolveActionContext({ [key]: value }, fnCtx.scope, ctx)[key]
        if (resolved !== undefined) entries.push([key, resolved])
      }
      const text = await resolveStep(userMessage, fnCtx, agent)
      const message = actionMessage(name, source, options, at, Object.fromEntries(entries), text)
      outcome = { kind: "event", message }
    } else if (isFunctionCallAction(action)) {
      const result = await resolveStep(action.functionCall, fnCtx, agent)
      if (agent.isLive(surface)) {
        return localOutcome(action.functionCall["@call"], result, source, ctx)
      }
    }
    return agent.isLive(surface) ? outcome : { kind: "ignored", reason: SURFACE_GONE }
  } catch (error) {
    if (error instanceof ActionError) {
      return agent.isLive(surface)
        ? refuseAction(error, ctx)
        : { kind: "ignored", reason: SURFACE_GONE }
    }
    if (error instanceof FunctionError) ctx.reportError?.(error)
    else agent.reportFailure(surface, error)
    return { kind: "ignored", reason: error instanceof Error ? error.message : String(error) }
  }
}
