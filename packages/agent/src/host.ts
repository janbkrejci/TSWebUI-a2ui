/**
 * Hosting of other scenarios inside the shell. A hosted scenario gets its own context: its timers,
 * pushes and signal end when the shell leaves it, and the shell deletes every surface it created.
 * Its surfaces are content surfaces, so ShellHost renders them in the AppShell content region
 * below the shell's own `content` (architecture §3.8). Actions, errors and function calls of those
 * surfaces are routed to the hosted scenario.
 */
import type { AgentFunctionCall, AgentMessage } from "@tswebui/protocol/agent"
import { RPC_ERROR_CODES, RpcError, unknownFunction } from "@tswebui/protocol/rpc"
import type { ActionPayload, JsonValue, RendererError } from "@tswebui/protocol/types"
import { msg } from "./msg"
import type { Language, Scenario, ScenarioContext, TimerId } from "./types"

/** One running hosted scenario of a session. */
export interface HostedRun {
  readonly scenario: Scenario
  readonly ctx: ScenarioContext
  /** Surfaces the hosted scenario created and has not deleted. */
  readonly surfaces: ReadonlySet<string>
  /** Language the hosted scenario sees as `ctx.locale`. */
  lang: Language
  /** Records the surfaces created or deleted by `messages` and returns them unchanged. */
  track(messages: readonly AgentMessage[]): AgentMessage[]
  /** Ends the context and returns a `deleteSurface` for every live surface. */
  stop(): AgentMessage[]
}

const surfaceIdOf = (payload: JsonValue | undefined): string | undefined =>
  typeof payload === "object" && payload !== null && !Array.isArray(payload)
    ? typeof payload.surfaceId === "string"
      ? payload.surfaceId
      : undefined
    : undefined

/** Starts `scenario` in a context scoped to `parent`; returns the run and its start batch. */
export async function startHosted(
  scenario: Scenario,
  parent: ScenarioContext,
  lang: Language
): Promise<{ run: HostedRun; messages: AgentMessage[] }> {
  const abort = new AbortController()
  const timers = new Set<TimerId>()
  const surfaces = new Set<string>()
  const track = (messages: readonly AgentMessage[]): AgentMessage[] => {
    for (const message of messages) {
      const record = message as unknown as Record<string, JsonValue | undefined>
      const created = surfaceIdOf(record.createSurface)
      const deleted = surfaceIdOf(record.deleteSurface)
      if (created !== undefined) surfaces.add(created)
      if (deleted !== undefined) surfaces.delete(deleted)
    }
    return [...messages]
  }
  const addTimer = (fn: () => void, ms: number, repeat: boolean): TimerId => {
    if (abort.signal.aborted) return 0
    const id = repeat
      ? parent.setInterval(fn, ms)
      : parent.setTimeout(() => {
          timers.delete(id)
          fn()
        }, ms)
    timers.add(id)
    return id
  }
  const run: HostedRun = {
    scenario,
    surfaces,
    lang,
    track,
    ctx: {
      sessionId: parent.sessionId,
      path: parent.path,
      get locale() {
        return run.lang
      },
      get capabilities() {
        return parent.capabilities
      },
      get dataModel() {
        return parent.dataModel
      },
      push: (messages) => {
        if (!abort.signal.aborted) parent.push(track(messages))
      },
      callRenderer: (name, args, options) =>
        abort.signal.aborted
          ? Promise.reject(new RpcError(RPC_ERROR_CODES.DISPOSED, "The hosted scenario has ended"))
          : parent.callRenderer(name, args, options),
      setTimeout: (fn, ms) => addTimer(fn, ms, false),
      setInterval: (fn, ms) => addTimer(fn, ms, true),
      clearTimer: (id) => {
        timers.delete(id)
        parent.clearTimer(id)
      },
      signal: AbortSignal.any([parent.signal, abort.signal]),
    },
    stop: () => {
      abort.abort()
      for (const id of timers) parent.clearTimer(id)
      timers.clear()
      const deletes = [...surfaces].map((surfaceId) => msg.del(surfaceId))
      surfaces.clear()
      return deletes
    },
  }
  return { run, messages: track(await scenario.start(run.ctx)) }
}

/** The hosted run's reply to an action on one of its surfaces; undefined when not its surface. */
export async function hostedAction(
  run: HostedRun | undefined,
  action: ActionPayload
): Promise<AgentMessage[] | undefined> {
  if (run === undefined || !run.surfaces.has(action.surfaceId)) return undefined
  return run.track(await run.scenario.onAction(action, run.ctx))
}

/** The surface of a client error; a 1.0 generic error about a function call has none. */
export const errorSurfaceId = (error: RendererError): string | undefined =>
  "surfaceId" in error && typeof error.surfaceId === "string" ? error.surfaceId : undefined

/**
 * The hosted run's reply to a client error on one of its surfaces; undefined when not its surface
 * or when the error names no surface.
 */
export async function hostedError(
  run: HostedRun | undefined,
  error: RendererError
): Promise<AgentMessage[] | undefined> {
  const surfaceId = errorSurfaceId(error)
  if (run === undefined || surfaceId === undefined || !run.surfaces.has(surfaceId)) return undefined
  return run.track((await run.scenario.onError?.(error, run.ctx)) ?? [])
}

/** Runs a function the renderer calls for one of the hosted run's surfaces; else it is unknown. */
export async function hostedFunction(
  run: HostedRun | undefined,
  call: AgentFunctionCall
): Promise<JsonValue | undefined> {
  if (run?.scenario.onFunction === undefined || !run.surfaces.has(call.surfaceId)) {
    throw unknownFunction(call.name)
  }
  return run.scenario.onFunction(call, run.ctx)
}
