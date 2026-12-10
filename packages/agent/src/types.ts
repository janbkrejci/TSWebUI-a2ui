/** Agent types (D39 L3): a scenario is an `A2UIAgent` with a name and the cs/en language. */
import type { A2UIAgent, AgentContext, AgentMessage } from "@tswebui/protocol/agent"

export type { MaybePromise, TimerId } from "@tswebui/protocol/agent"
/** An event (`userMessage` included) and the action the agent gets for it (with `metadata`). */
export type { ActionPayload, EventAction, Metadata } from "@tswebui/protocol/types"

/** One server batch: the payload of one SSE `a2ui` event or one POST response. */
export type Batch = AgentMessage[]

/** Server-side language of a session (D10: default cs). */
export type Language = "cs" | "en"

/** The agent context (D39) with the server language: cs | en from the latest Accept-Language. */
export interface ScenarioContext extends AgentContext {
  readonly locale: Language
}

/** An agent with a name (the demo server: its folder name, P7). */
export interface Scenario extends A2UIAgent<ScenarioContext> {
  readonly name: string
}

export type ScenarioMap = ReadonlyMap<string, Scenario>
