/**
 * The writable WidgetApi (architecture.md §3.3, §3.6, §3.7; catalog.md X5, X6, C2, RF2, RF3, R13).
 *
 * `write` performs a local two-way write to the resolved absolute path of a bound prop (a literal
 * prop is never written), `dispatch` builds an action in the node scope or the item scope and
 * hands event messages to the `ActionDispatcher` from `WidgetActionsProvider` (the `A2UIClient`
 * fits it), and `validation` exposes the messages of the checks engine reactively.
 */
import { type BindingMap, pathsOfKind } from "@tswebui/protocol/bindingMap"
import { createGenericErrorMessage } from "@tswebui/protocol/errors"
import type {
  Action,
  CheckRule,
  ComponentDef,
  ComponentId,
  FunctionDependency,
  JsonValue,
  RendererErrorMessage,
} from "@tswebui/protocol/types"
import { isDataBinding } from "@tswebui/protocol/types"
import {
  createContext,
  createElement,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react"
import {
  type ActionContext,
  type ActionOutcome,
  executeAction,
  executeActionAsync,
  type LocalActionLogEntry,
  needsAgent,
  type OutgoingAction,
} from "../core/actions"
import type { AgentCalls } from "../core/agentCalls"
import { type CheckFailure, evaluateChecks } from "../core/checks"
import type { AgentCallState, AgentRouter } from "../core/functions/agentRouter"
import type { FunctionScope } from "../core/functions/registry"
import {
  collectDependencies,
  type ResolveContext,
  readData,
  resolveDataPath,
  resolveDynamic,
} from "../core/resolve"
import type { Surface } from "../core/surface"
import { rawValuesAt, useClientDeps, useDataSnapshot, useRendererConfig, useSurface } from "./hooks"
import type { DispatchOptions, WidgetApi, WidgetValidation } from "./types"

/** Sends event actions; `A2UIClient` satisfies it structurally. */
export interface ActionDispatcher {
  /** Queues the message; settles after the reply has been applied, never rejects. */
  dispatch(message: OutgoingAction, options?: { readonly coalesceKey?: string }): Promise<void>
  /** Receives the log entries of local functionCall actions. */
  logLocal?(entry: LocalActionLogEntry): void
  /** Sends the error of an action that was refused (`INVALID_ACTION`). */
  reportError?(message: RendererErrorMessage): void
}

/** Services the WidgetApi uses for actions and dev diagnostics. */
export interface WidgetActionsConfig {
  /** Absent: event actions are not sent (dev warning) and the promise resolves. */
  readonly dispatcher?: ActionDispatcher
  /** Runs the functions the renderer does not have on the agent; absent: they are unknown. */
  readonly agentCalls?: AgentCalls
  /** Clock for the action `timestamp`; default `() => new Date()`. */
  readonly now?: () => Date
  /** Dev-mode warnings (R13, missing dispatcher, failed write); default true. */
  readonly dev?: boolean
  /** Warning sink; default `console.warn`. */
  readonly warn?: (message: string) => void
}

const DEFAULT_ACTIONS: WidgetActionsConfig = Object.freeze({})

/** Action services of every node below it; the default has no dispatcher. */
export const WidgetActionsContext = createContext<WidgetActionsConfig>(DEFAULT_ACTIONS)

/** Provides the action dispatcher (usually the `A2UIClient`) to every node below it. */
export function WidgetActionsProvider(props: {
  config: WidgetActionsConfig
  children?: ReactNode
}): ReactNode {
  return createElement(WidgetActionsContext.Provider, { value: props.config }, props.children)
}

export function useWidgetActions(): WidgetActionsConfig {
  return useContext(WidgetActionsContext)
}

function devWarn(actions: WidgetActionsConfig, message: string): void {
  if (actions.dev === false) return
  const warn = actions.warn ?? ((text: string) => console.warn(text))
  warn(message)
}

/**
 * Absolute data path of `prop` when it is exactly one DataBinding; `undefined` for a literal, a
 * FunctionCall or a missing prop. `prop` may be a dot path (`query.page`).
 */
export function boundPathOf(def: ComponentDef, prop: string, scope: string): string | undefined {
  const values = rawValuesAt(def, prop)
  if (values.length !== 1) return undefined
  const value = values[0]
  return isDataBinding(value) ? resolveDataPath(value["@path"], scope) : undefined
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

// A rule may omit `message` (the ValidationResult's message applies); `evaluateChecks` reads a
// missing message as "".
const isCheckRule = (value: unknown): value is CheckRule =>
  isPlainObject(value) &&
  Object.hasOwn(value, "condition") &&
  (value.message === undefined || typeof value.message === "string")

/** Well-formed check rules at the `checks` paths of the binding map; `[]` for other components. */
export function checkRulesOf(def: ComponentDef, map: BindingMap): CheckRule[] {
  const rules: CheckRule[] = []
  for (const path of pathsOfKind(map, def.component, "checks")) {
    for (const value of rawValuesAt(def, path)) {
      for (const item of Array.isArray(value) ? value : [value]) {
        if (isCheckRule(item)) rules.push(item)
      }
    }
  }
  return rules
}

/** Data paths and client dependencies of every rule condition, deduplicated, first-seen order. */
export function checkDependencies(
  rules: readonly CheckRule[],
  scope: string,
  functions: FunctionScope
): { readonly paths: readonly string[]; readonly deps: readonly FunctionDependency[] } {
  const paths = new Set<string>()
  const deps = new Set<FunctionDependency>()
  for (const rule of rules) {
    const found = collectDependencies(rule.condition, scope, functions)
    for (const path of found.paths) paths.add(path)
    for (const dep of found.deps) deps.add(dep)
  }
  return { paths: [...paths], deps: [...deps] }
}

const NO_RULES: readonly CheckRule[] = Object.freeze([])

const NO_RESULTS: readonly CheckFailure[] = Object.freeze([])

/** How long the data of a check must be still before the agent is asked about it. */
export const CHECK_DEBOUNCE_MS = 300

const PENDING: AgentCallState = { status: "pending" }

/**
 * The context the checks of one node call the agent in. The first evaluation asks at once. After a
 * change of `data` the calls wait until it has been still for `CHECK_DEBOUNCE_MS`, then ask anew: an
 * answer from before the change may be out of date. Without `active` it is `ctx` itself.
 */
function useCheckContext(
  ctx: ResolveContext,
  data: readonly (JsonValue | undefined)[],
  active: boolean
): ResolveContext {
  const [settled, setSettled] = useState<{ readonly data: typeof data; readonly since?: number }>({
    data,
  })
  const agent = active ? ctx.agent : undefined
  const still = settled.data === data
  useEffect(() => {
    if (agent === undefined || still) return
    const timer = setTimeout(() => setSettled({ data, since: agent.mark() }), CHECK_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [agent, still, data])
  const { since } = settled
  return useMemo(() => {
    if (agent === undefined || (still && since === undefined)) return ctx
    const checked: AgentRouter = {
      read: (surface, call) =>
        still && since !== undefined ? agent.read(surface, call, { since }) : PENDING,
      mark: () => agent.mark(),
      call: (surface, call, options) => agent.call(surface, call, options),
      reportFailure: (surface, error) => agent.reportFailure(surface, error),
      isLive: (surface) => agent.isLive(surface),
    }
    return { ...ctx, agent: checked }
  }, [agent, ctx, since, still])
}

/**
 * Validation of one node from its `checks` rules; re-evaluates when a condition's data or client
 * dependency changes, the local rules at once and the agent's after a pause (`useCheckContext`).
 * `visible` is true once `touch()` has been called and a check fails
 * (Form-aware display arrives with the Form registry). Call it unconditionally (hook rules).
 */
export function useNodeValidation(
  def: ComponentDef | undefined,
  bindingMap: BindingMap,
  scope: string,
  ctx: ResolveContext
): WidgetValidation {
  const { clientState } = useRendererConfig()
  const { agentCalls } = useWidgetActions()
  const surface = useSurface()
  const rules = useMemo(
    () => (def === undefined ? NO_RULES : checkRulesOf(def, bindingMap)),
    [def, bindingMap]
  )
  const deps = useMemo(() => checkDependencies(rules, scope, ctx), [rules, scope, ctx])
  const data = useDataSnapshot(surface, deps.paths)
  useClientDeps(clientState, deps.deps, agentCalls)
  const checkCtx = useCheckContext(ctx, data, deps.deps.includes("agent"))
  const [touched, setTouched] = useState(false)
  const touch = useCallback(() => setTouched(true), [])

  const results = rules.length === 0 ? NO_RESULTS : evaluateChecks(rules, scope, checkCtx).results
  // The results as one JSON key, so the object keeps its identity while they are unchanged.
  const key = results.length === 0 ? "" : JSON.stringify(results)
  return useMemo<WidgetValidation>(() => {
    const all: readonly CheckFailure[] = key === "" ? NO_RESULTS : JSON.parse(key)
    const errors = all.filter((r) => r.severity === "error").map((r) => r.message ?? "")
    return {
      errors,
      results: all,
      valid: errors.length === 0,
      visible: touched && errors.length > 0,
      touch,
    }
  }, [key, touched, touch])
}

/** Inputs of {@link createWidgetApi}. */
export interface WidgetApiInput {
  readonly surface: Surface
  readonly componentId: ComponentId
  /** '' at top level or the absolute item path of a template item. */
  readonly scope: string
  readonly def: ComponentDef | undefined
  readonly ctx: ResolveContext
  readonly actions: WidgetActionsConfig
  readonly validation: WidgetValidation
  readonly renderChild: WidgetApi["renderChild"]
  readonly renderChildren: WidgetApi["renderChildren"]
}

function readLenient(surface: Surface, path: string): JsonValue | undefined {
  try {
    return readData(surface, path)
  } catch {
    return undefined
  }
}

const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

function actionName(action: Action): string {
  const event = (action as { event?: { name?: unknown } }).event
  return typeof event?.name === "string" ? ` "${event.name}"` : ""
}

/** Builds the WidgetApi of one node. */
export function createWidgetApi(input: WidgetApiInput): WidgetApi {
  const { surface, componentId, scope, def, ctx, actions, validation } = input

  // Only bindings and checks are subscribed to the agent's answers.
  const localCtx: ResolveContext = { ...ctx, localOnly: true }

  const send = (outcome: ActionOutcome, opts: DispatchOptions): Promise<void> => {
    if (outcome.kind !== "event") return Promise.resolve()
    const dispatcher = actions.dispatcher
    if (dispatcher === undefined) {
      devWarn(
        actions,
        `[a2ui] #${componentId} action "${outcome.message.action.name}" not sent: no action dispatcher`
      )
      return Promise.resolve()
    }
    return dispatcher.dispatch(
      outcome.message,
      opts.coalesceKey === undefined ? {} : { coalesceKey: opts.coalesceKey }
    )
  }

  const dispatch = (action: Action | undefined, opts: DispatchOptions = {}): Promise<void> => {
    if (action === undefined) return Promise.resolve()
    try {
      if (opts.scope !== undefined) {
        const itemPath = resolveDataPath(opts.scope, scope)
        if (readLenient(surface, itemPath) === undefined) {
          devWarn(
            actions,
            `[a2ui] #${componentId} dispatched action${actionName(action)} with item scope "${opts.scope}": item actions need a bound collection (R13); the context resolves to empty values`
          )
        }
      }
      const actionCtx: ActionContext = {
        ...ctx,
        ...(actions.now === undefined ? {} : { now: actions.now }),
        log: (entry) => actions.dispatcher?.logLocal?.(entry),
        reportActionError: (error) =>
          actions.dispatcher?.reportError?.(
            createGenericErrorMessage(error.code, surface.id, error.message)
          ),
      }
      const source = { surface, sourceComponentId: componentId, scope }
      const options = {
        ...(opts.scope === undefined ? {} : { scope: opts.scope }),
        ...(opts.context === undefined ? {} : { extraContext: opts.context }),
        ...(opts.metadata === undefined ? {} : { metadata: opts.metadata }),
      }
      const sent = needsAgent(action, actionCtx)
        ? executeActionAsync(action, source, options, actionCtx).then((outcome) =>
            send(outcome, opts)
          )
        : send(executeAction(action, source, options, actionCtx), opts)
      return sent.catch((error: unknown) => {
        devWarn(actions, `[a2ui] #${componentId} dispatch failed: ${errorText(error)}`)
      })
    } catch (error) {
      devWarn(actions, `[a2ui] #${componentId} dispatch failed: ${errorText(error)}`)
      return Promise.resolve()
    }
  }

  return {
    surfaceId: surface.id,
    componentId,
    scope,
    isBound: (prop) => def !== undefined && boundPathOf(def, prop, scope) !== undefined,
    write: (prop, value) => {
      const path = def === undefined ? undefined : boundPathOf(def, prop, scope)
      if (path === undefined) return
      try {
        if (value === undefined) surface.data.delete(path)
        else surface.data.set(path, value)
      } catch (error) {
        devWarn(
          actions,
          `[a2ui] write to #${componentId}.${prop} at "${path}" failed: ${errorText(error)}`
        )
      }
    },
    dispatch,
    validation,
    renderChild: input.renderChild,
    renderChildren: input.renderChildren,
    resolve: <T>(value: unknown, at: string = scope) => resolveDynamic(value, at, localCtx) as T,
    data: (path: string): JsonValue | undefined => {
      try {
        return readData(surface, resolveDataPath(path, scope))
      } catch {
        return undefined
      }
    },
  }
}
