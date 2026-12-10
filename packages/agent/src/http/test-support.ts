/**
 * Test support for the HTTP adapter: an app over a scenario map with an entry name (the shape of
 * the TSWebUI demo server the route tests were written against) and a default scenario.
 */

import type { Hono } from "hono"
import { msg } from "../msg"
import type { Language, Scenario, ScenarioMap } from "../types"
import { type AgentAppOptions, createAgentApp } from "./app"

const DEFAULT_TEXT: Readonly<Record<Language, string>> = {
  cs: "Testovací agent. Vyberte scénář.",
  en: "Test agent. Choose a scenario.",
}

export const defaultScenario: Scenario = {
  name: "default",
  start: (ctx) => [
    msg.surface("main"),
    msg.components("main", [{ id: "root", component: "Text", text: DEFAULT_TEXT[ctx.locale] }]),
  ],
  onAction: () => [],
}

export type TestAppOptions = Omit<AgentAppOptions, "agent"> & {
  readonly scenarios: () => Promise<ScenarioMap>
  readonly entry: string
}

/** An agent app whose sessions run the scenario `entry` of `scenarios`. */
export function createApp({ scenarios, entry, ...rest }: TestAppOptions): Hono {
  const agent = async (): Promise<Scenario> => {
    const scenario = (await scenarios()).get(entry)
    if (scenario === undefined) throw new Error(`Entry scenario "${entry}" does not exist`)
    return scenario
  }
  return createAgentApp({ ...rest, agent })
}
