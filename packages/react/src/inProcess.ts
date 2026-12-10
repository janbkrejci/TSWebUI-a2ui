/**
 * `inProcessConnection` (decisions.md D39 layer L2, D42): the agent runs in the page, in the same
 * thread. The transport drives an `A2UIAgent` like the HTTP server does: `start` at session
 * creation, one reply per client message, pushes on the stream. Every message is copied with
 * `structuredClone`, so the agent and the client never share objects (as over the network). A
 * throwing agent is reported through `onError` and answers with an empty batch. A Web Worker
 * connection comes later (D42).
 */
import type { A2UIAgent, AgentContext, AgentMessage, TimerId } from "@tswebui/protocol/agent"
import { answerAgentFunction, RendererCalls } from "@tswebui/protocol/rpc"
import type { RendererDataModel } from "@tswebui/protocol/types"
import {
  type ClientMessageMetadata,
  DATA_MODEL_METADATA_KEY,
  type OutgoingMessage,
} from "@tswebui/renderer/core/client"
import { ConnectionStatus } from "@tswebui/renderer/core/connection"
import { LocalSession } from "@tswebui/renderer/core/transport/local"
import type { A2UIConnection, A2UITransport, TransportHooks } from "./connection"

const agentIds = new WeakMap<object, number>()
let nextAgentId = 1
let nextSessionId = 1

/** The same agent always gets the same key, so a connection created per render is stable. */
function agentKey(agent: object): string {
  let id = agentIds.get(agent)
  if (id === undefined) {
    id = nextAgentId++
    agentIds.set(agent, id)
  }
  return `in-process:${id}`
}

/** An agent running in the page. */
export function inProcessConnection(agent: A2UIAgent): A2UIConnection {
  return {
    key: agentKey(agent),
    agentBaseUrl: "",
    createTransport: (hooks) => new InProcessTransport(agent, hooks),
  }
}

const copy = (messages: readonly AgentMessage[]): AgentMessage[] => structuredClone([...messages])

/** One in-page session of an agent. */
export class InProcessTransport implements A2UITransport {
  readonly #status = new ConnectionStatus("connecting")
  readonly connection = this.#status
  readonly #agent: A2UIAgent
  readonly #hooks: TransportHooks
  readonly #channel = new LocalSession()
  readonly #abort = new AbortController()
  readonly #timers = new Map<TimerId, ReturnType<typeof setTimeout>>()
  readonly #calls: RendererCalls
  readonly #context: AgentContext
  #nextTimer = 1
  #path = "/"
  #dataModel: RendererDataModel | undefined

  constructor(agent: A2UIAgent, hooks: TransportHooks) {
    this.#agent = agent
    this.#hooks = hooks
    const transport = this
    this.#calls = new RendererCalls((message) => this.#context.push([message]))
    this.#context = {
      sessionId: `in-process-${nextSessionId++}`,
      get path() {
        return transport.#path
      },
      get locale() {
        return hooks.getLocale() ?? ""
      },
      get capabilities() {
        return hooks.getCapabilities()
      },
      get dataModel() {
        return transport.#dataModel
      },
      push: (messages) => {
        if (!this.#abort.signal.aborted) this.#channel.push(copy(messages))
      },
      callRenderer: (name, args, options) => this.#calls.call(name, args, options),
      setTimeout: (fn, ms) => this.#addTimer(fn, ms, false),
      setInterval: (fn, ms) => this.#addTimer(fn, ms, true),
      clearTimer: (id) => this.#clearTimer(id),
      signal: this.#abort.signal,
    }
  }

  /** The agent's context of this session (for tests and devtools). */
  get context(): AgentContext {
    return this.#context
  }

  async initial(): Promise<readonly unknown[]> {
    this.#path = this.#hooks.getPath()
    try {
      const batch = copy(await this.#agent.start(this.#context))
      this.#status.set("online")
      return batch
    } catch (error) {
      console.error("[a2ui] in-process agent failed to start:", error)
      this.#hooks.onError({ kind: "handshake", error })
      this.#status.set("offline")
      return []
    }
  }

  async send(
    message: OutgoingMessage,
    metadata?: ClientMessageMetadata
  ): Promise<readonly unknown[]> {
    const dataModel = metadata?.[DATA_MODEL_METADATA_KEY]
    // A copy, as over the network.
    if (dataModel !== undefined) {
      this.#dataModel = structuredClone(dataModel) as RendererDataModel
    }
    try {
      return copy(await this.#answer(structuredClone(message)))
    } catch (error) {
      console.error("[a2ui] in-process agent failed:", error)
      this.#hooks.onError({ kind: "send", error })
      return []
    }
  }

  async #answer(message: OutgoingMessage): Promise<readonly AgentMessage[]> {
    if ("action" in message) return this.#agent.onAction(message.action, this.#context)
    if ("callAgentFunction" in message) {
      return [await answerAgentFunction(this.#agent, message.callAgentFunction, this.#context)]
    }
    if (this.#calls.settle(message) || !("error" in message)) return []
    return (await this.#agent.onError?.(message.error, this.#context)) ?? []
  }

  stream(): AsyncIterable<readonly unknown[]> {
    return this.#channel.stream()
  }

  /** Ends the session: aborts the signal, clears the timers and ends the stream. */
  close(): void {
    if (this.#abort.signal.aborted) return
    this.#abort.abort()
    for (const timer of this.#timers.values()) clearTimeout(timer)
    this.#timers.clear()
    this.#calls.dispose()
    this.#channel.close()
    this.#status.set("offline")
  }

  #addTimer(fn: () => void, ms: number, repeat: boolean): TimerId {
    if (this.#abort.signal.aborted) return 0
    const id = this.#nextTimer++
    const run = (): void => {
      if (!repeat) this.#timers.delete(id)
      try {
        fn()
      } catch (error) {
        console.error("[a2ui] in-process agent timer failed:", error)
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
