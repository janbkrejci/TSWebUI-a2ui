/**
 * Catalog function registry and evaluator (architecture.md §1.9, §3.5).
 *
 * `evaluateFunctionCall` resolves the arguments of a `FunctionCall` recursively (literal,
 * DataBinding against the scope, nested FunctionCall, arrays element-wise) and runs the
 * registered function. Failures become a `FunctionError` (code FUNCTION_ERROR); an unknown
 * function is reported once per registry. A function runs only for its `allowedCallers`, and with
 * `requiresUserActivation` only inside a user's action; both are checked before its arguments are
 * resolved. With an `agent` in the context a function the registry does not have is an agent
 * function (protocol §"callAgentFunction"): the call is sent to the agent and its value arrives
 * later. DOM-free and React-free.
 */
import { isSystemCall } from "@tswebui/protocol/catalogs"
import { ERROR_CODES } from "@tswebui/protocol/errors"
import { resolvePath } from "@tswebui/protocol/pointer"
import {
  type AllowedCallers,
  type FunctionCall,
  type FunctionDependency,
  type FunctionReturnType,
  INDEX_FUNCTION,
  isDataBinding,
  isFunctionCall,
  type JsonValue,
} from "@tswebui/protocol/types"
import { isLiteralWrapper, toBoolean, unwrapLiterals } from "../dialect"
import type { Surface } from "../surface"
import type { AgentCallOptions, AgentRouter } from "./agentRouter"

/** Resolved (or, for lazy args, raw) arguments of one call; a missing binding gives undefined. */
export type FunctionArgs = Readonly<Record<string, JsonValue | undefined>>

/** Where a call finds its function: its `catalogId` decides, else the surface's catalog. */
export interface FunctionScope {
  /**
   * The functions of the surface's catalog; undefined when the surface has none. Inside a template,
   * the functions of the catalog the template function belongs to.
   */
  readonly registry: FunctionRegistry | undefined
  /** The functions of a catalog by id. Absent: every catalog has the functions of `registry`. */
  readonly catalogs?: (catalogId: string) => FunctionRegistry | undefined
}

/** What every evaluation receives (architecture.md §3.5 ctx, plus injected services). */
export interface FunctionContext extends FunctionScope {
  readonly locale: string
  readonly surface: Surface
  /** Absolute scope pointer for relative DataBinding paths ("/" at the root, "/users/0" in a template). */
  readonly scope: string
  /** Opens an already vetted http(s) URL; the React layer injects `openInNewWindow`. */
  readonly openUrl?: (url: string) => void
  /** Base for relative URLs in openUrl; default `location.href` when a `location` exists. */
  readonly baseUrl?: string
  /** Receives FUNCTION_ERROR reports; without it errors are swallowed (value undefined). */
  readonly reportError?: (error: FunctionError) => void
  /** Who started the evaluation: the UI (default) or the agent (`callRendererFunction`). */
  readonly caller?: "renderer" | "agent"
  /** True while a user's action runs; default false. */
  readonly userActivation?: boolean
  /** Calls functions on the agent. */
  readonly agent?: AgentRouter
  /** A function the registry does not have is unknown, even with an `agent`. */
  readonly localOnly?: boolean
  /** Told about an agent function without a value (waiting or failed); it is not an error report. */
  readonly onAgentCall?: (error: AgentCallError) => void
}

/** Context passed to `execute`: the evaluation context plus a resolver for lazy arguments. */
export interface ExecuteContext extends FunctionContext {
  /** Resolves one raw dynamic value (literal / DataBinding / FunctionCall / array) in this scope. Throws FunctionError. */
  resolve(value: JsonValue | undefined): JsonValue | undefined
  /**
   * Calls a function on the agent for this surface; resolves to its value, rejects with an
   * `RpcError`. Absent without a connection.
   */
  callAgent?(call: FunctionCall, options?: AgentCallOptions): Promise<JsonValue>
}

/** One catalog function (architecture.md §3.5). */
export interface A2uiFunction {
  readonly name: string
  readonly returnType: FunctionReturnType
  readonly deps?: readonly FunctionDependency[]
  /** Argument names passed raw (unresolved) so the function can resolve them lazily (and/or short-circuit). */
  readonly lazyArgs?: readonly string[]
  /**
   * `DynamicBoolean` arguments: their resolved value is coerced by the DynamicBoolean rules (a
   * ValidationResult to its `valid`, protocol §"DynamicBoolean and CheckRule Coercion" rule 1 and
   * 3) before the function runs.
   */
  readonly booleanArgs?: readonly string[]
  /** Who may call it; default `rendererOnly`. */
  readonly allowedCallers?: AllowedCallers
  /** Runs only inside a user's action, never in a binding or a check. */
  readonly requiresUserActivation?: boolean
  /** The declared argument names; an agent's call with another one is refused. */
  readonly argNames?: readonly string[]
  /** Returns the result; `undefined` for void functions. Throws FunctionError (any other throw is wrapped). */
  execute(args: FunctionArgs, ctx: ExecuteContext): JsonValue | undefined
}

/** Constructor input of `FunctionError`. */
export interface FunctionErrorInit {
  readonly functionName: string
  readonly message: string
  readonly unknownFunction?: boolean
  readonly invalidCall?: boolean
  readonly cause?: unknown
}

/** A failed or unknown function call (code FUNCTION_ERROR, conformance category ExpressionError). */
export class FunctionError extends Error {
  override readonly name: string = "FunctionError"
  readonly category: "ExpressionError" | "CatalogError" = "ExpressionError"
  readonly code: typeof ERROR_CODES.FUNCTION_ERROR | typeof ERROR_CODES.CATALOG_NOT_FOUND =
    ERROR_CODES.FUNCTION_ERROR
  readonly functionName: string
  readonly unknownFunction: boolean
  /** The call itself is not allowed: caller, user activation or arguments. */
  readonly invalidCall: boolean

  constructor(init: FunctionErrorInit) {
    super(init.message, init.cause === undefined ? undefined : { cause: init.cause })
    this.functionName = init.functionName
    this.unknownFunction = init.unknownFunction ?? false
    this.invalidCall = init.invalidCall ?? false
  }
}

/** A call without a catalog, or with one the renderer does not have. */
export class FunctionCatalogError extends FunctionError {
  override readonly name = "FunctionCatalogError"
  override readonly category = "CatalogError"
  override readonly code = ERROR_CODES.CATALOG_NOT_FOUND

  constructor(functionName: string, message: string) {
    super({ functionName, message, invalidCall: true })
  }
}

/** An agent function without a value: its answer is on the way (`pending`) or it failed. */
export class AgentCallError extends FunctionError {
  override readonly name = "AgentCallError"
  readonly pending: boolean

  constructor(functionName: string, failure?: string) {
    super({ functionName, message: failure ?? `${functionName}: waiting for the agent` })
    this.pending = failure === undefined
  }
}

/** Named catalog functions plus the set of unknown names already reported. */
export class FunctionRegistry {
  readonly #functions = new Map<string, A2uiFunction>()
  readonly #reportedUnknown = new Set<string>()

  constructor(functions: Iterable<A2uiFunction> = []) {
    for (const fn of functions) this.register(fn)
  }

  /** Adds a function; throws Error on a duplicate name. */
  register(fn: A2uiFunction): void {
    if (this.#functions.has(fn.name)) throw new Error(`Function already registered: ${fn.name}`)
    this.#functions.set(fn.name, fn)
  }

  get(name: string): A2uiFunction | undefined {
    return this.#functions.get(name)
  }

  has(name: string): boolean {
    return this.#functions.has(name)
  }

  /** Registered names in registration order. */
  names(): readonly string[] {
    return [...this.#functions.keys()]
  }

  /** True the first time it is called for `name`; used to report an unknown function once per registry. */
  claimUnknownReport(name: string): boolean {
    if (this.#reportedUnknown.has(name)) return false
    this.#reportedUnknown.add(name)
    return true
  }
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

function toFunctionError(error: unknown, functionName: string): FunctionError {
  if (error instanceof FunctionError) return error
  return new FunctionError({
    functionName,
    message: `${functionName}: ${messageOf(error)}`,
    cause: error,
  })
}

function resolveValue(value: JsonValue | undefined, ctx: FunctionContext): JsonValue | undefined {
  if (isLiteralWrapper(value)) return unwrapLiterals(value) as JsonValue
  if (isFunctionCall(value)) return invokeFunctionCall(value, ctx)
  if (isDataBinding(value)) return ctx.surface.data.get(resolvePath(value["@path"], ctx.scope))
  if (Array.isArray(value)) return resolveAll(value, ctx).map((item) => item ?? null)
  // Plain objects are literal configuration (FunctionCall.args may hold them); not descended.
  return unwrapLiterals(value) as JsonValue | undefined
}

/**
 * Resolves every value. An agent function without an answer is thrown only after the last value,
 * so sibling calls are all sent at once; a failed one comes before a waiting one.
 */
function resolveAll(
  values: readonly (JsonValue | undefined)[],
  ctx: FunctionContext
): (JsonValue | undefined)[] {
  let missing: AgentCallError | undefined
  const resolved = values.map((value) => {
    try {
      return resolveValue(value, ctx)
    } catch (error) {
      if (!(error instanceof AgentCallError)) throw error
      if (missing === undefined || (missing.pending && !error.pending)) missing = error
      return undefined
    }
  })
  if (missing !== undefined) throw missing
  return resolved
}

/** The message of `@index` outside a template (`index_function.yaml`). */
export const INDEX_OUTSIDE_TEMPLATE =
  "@index function can only be evaluated inside a collection template iteration scope."

/** The template item index of a scope: its last segment when that is an array index. */
function templateIndexOf(scope: string): number | undefined {
  const last = scope.split("/").at(-1) ?? ""
  return /^(0|[1-9]\d*)$/.test(last) ? Number(last) : undefined
}

/**
 * `@index`: the index of the template item whose scope is `ctx.scope`, plus the DynamicNumber
 * `offset` (default 0). Outside a template it fails with a FunctionError.
 */
function evaluateIndex(call: FunctionCall, ctx: FunctionContext): number {
  const index = templateIndexOf(ctx.scope)
  if (index === undefined) {
    throw new FunctionError({ functionName: INDEX_FUNCTION, message: INDEX_OUTSIDE_TEMPLATE })
  }
  const offset = resolveValue(call.args?.offset as JsonValue | undefined, ctx) ?? 0
  if (typeof offset !== "number" || !Number.isFinite(offset)) {
    throw new FunctionError({
      functionName: INDEX_FUNCTION,
      message: `${INDEX_FUNCTION}: offset must be a finite number`,
    })
  }
  return index + offset
}

/** Who runs a function: the part of the context `refusalOf` reads. */
export type CallerContext = Pick<FunctionContext, "caller" | "userActivation">

/** Why the caller may not run `fn` with these arguments; undefined when it may. */
export function refusalOf(
  fn: A2uiFunction,
  call: FunctionCall,
  ctx: CallerContext
): FunctionError | undefined {
  const refuse = (message: string): FunctionError =>
    new FunctionError({ functionName: fn.name, message, invalidCall: true })
  const caller = ctx.caller ?? "renderer"
  const allowed = fn.allowedCallers ?? "rendererOnly"
  if (allowed === (caller === "agent" ? "rendererOnly" : "agentOnly")) {
    return refuse(
      `Function '${fn.name}' cannot be called by ${caller} (allowedCallers is ${allowed}).`
    )
  }
  if (fn.requiresUserActivation === true && ctx.userActivation !== true) {
    return refuse(`Function '${fn.name}' requires user activation context to execute.`)
  }
  const { argNames } = fn
  if (caller === "agent" && argNames !== undefined) {
    const unknown = Object.keys(call.args ?? {}).find((name) => !argNames.includes(name))
    if (unknown !== undefined) {
      return refuse(`Invalid arguments of function '${fn.name}': unknown argument '${unknown}'.`)
    }
  }
  return undefined
}

/**
 * The functions `call` runs in; undefined for a system function and for a call whose catalog cannot
 * be resolved.
 */
export function findRegistry(
  call: FunctionCall,
  scope: FunctionScope
): FunctionRegistry | undefined {
  if (isSystemCall(call)) return undefined
  return scope.catalogs === undefined || call.catalogId === undefined
    ? scope.registry
    : scope.catalogs(call.catalogId)
}

/** Like `findRegistry`, but throws FunctionCatalogError for an unresolvable catalog. */
export function registryOf(call: FunctionCall, scope: FunctionScope): FunctionRegistry | undefined {
  const registry = findRegistry(call, scope)
  if (registry !== undefined || isSystemCall(call)) return registry
  const { "@call": name, catalogId } = call
  throw new FunctionCatalogError(
    name,
    catalogId === undefined
      ? `Function '${name}' names no catalog and the surface has no default catalogId.`
      : `Catalog not found: ${catalogId}`
  )
}

/** True for a call that goes to the agent: its catalog (`registry`) does not have the function. */
export const isAgentCall = (call: FunctionCall, registry: FunctionRegistry | undefined): boolean =>
  registry !== undefined && !registry.has(call["@call"])

/** The value of an agent function in a binding or a check; throws AgentCallError without one. */
function readAgent(call: FunctionCall, agent: AgentRouter, ctx: FunctionContext) {
  const raw = (call.args ?? {}) as Readonly<Record<string, JsonValue>>
  const names = Object.keys(raw)
  const values = resolveAll(Object.values(raw), ctx)
  const args: [string, JsonValue][] = []
  names.forEach((name, i) => {
    const value = values[i]
    if (value !== undefined) args.push([name, value])
  })
  const state = agent.read(ctx.surface, { ...call, args: Object.fromEntries(args) })
  if (state.status === "value") return state.value
  throw new AgentCallError(call["@call"], state.status === "failed" ? state.message : undefined)
}

/** Evaluates a call; throws FunctionError (unknown function, bad args, failing function). */
export function invokeFunctionCall(
  call: FunctionCall,
  ctx: FunctionContext
): JsonValue | undefined {
  if (call["@call"] === INDEX_FUNCTION) {
    try {
      return evaluateIndex(call, ctx)
    } catch (error) {
      throw toFunctionError(error, call["@call"])
    }
  }
  const registry = registryOf(call, ctx)
  const fn = registry?.get(call["@call"])
  if (fn === undefined) {
    if (ctx.agent !== undefined && ctx.localOnly !== true && isAgentCall(call, registry)) {
      return readAgent(call, ctx.agent, ctx)
    }
    throw new FunctionError({
      functionName: call["@call"],
      message: `Unknown function: ${call["@call"]}`,
      unknownFunction: true,
    })
  }
  const refusal = refusalOf(fn, call, ctx)
  if (refusal !== undefined) throw refusal
  try {
    const raw = (call.args ?? {}) as Readonly<Record<string, JsonValue>>
    const eager = Object.keys(raw).filter((key) => !fn.lazyArgs?.includes(key))
    const resolved = resolveAll(
      eager.map((key) => raw[key]),
      ctx
    )
    const args: Record<string, JsonValue | undefined> = { ...raw }
    eager.forEach((key, i) => {
      const value = resolved[i]
      args[key] = value !== undefined && fn.booleanArgs?.includes(key) ? toBoolean(value) : value
    })
    const { agent, surface } = ctx
    const exec: ExecuteContext = {
      ...ctx,
      // Template parts of the function look their functions up in its own catalog.
      registry,
      resolve: (v) => resolveValue(v, ctx),
      ...(agent === undefined
        ? {}
        : { callAgent: (agentCall, options) => agent.call(surface, agentCall, options) }),
    }
    return fn.execute(args, exec)
  } catch (error) {
    throw toFunctionError(error, call["@call"])
  }
}

/**
 * Evaluates a call; never throws. On failure reports FUNCTION_ERROR (an unknown name only once
 * per registry) and returns undefined. An agent function without a value only tells `onAgentCall`.
 */
export function evaluateFunctionCall(
  call: FunctionCall,
  ctx: FunctionContext
): JsonValue | undefined {
  try {
    return invokeFunctionCall(call, ctx)
  } catch (caught) {
    const error = toFunctionError(caught, call["@call"])
    if (error instanceof AgentCallError) {
      ctx.onAgentCall?.(error)
      return undefined
    }
    const reported =
      error.unknownFunction && ctx.registry?.claimUnknownReport(error.functionName) === false
    if (!reported) {
      ctx.reportError?.(error)
    }
    return undefined
  }
}
