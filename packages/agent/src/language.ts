/**
 * `withLanguage` (D39 L3): runs a scenario as a plain `A2UIAgent`, for example in the page through
 * `inProcessConnection`. The context's locale (a BCP 47 tag or an Accept-Language value) becomes
 * the scenario's cs | en language, read on every access like the HTTP sessions do.
 */
import type { A2UIAgent, AgentContext } from "@tswebui/protocol/agent"
import { languageFromAcceptLanguage } from "./session"
import type { Language, Scenario, ScenarioContext } from "./types"

/** The scenario context over `context`, with `locale` mapped to cs | en. */
export function scenarioContext(context: AgentContext): ScenarioContext {
  return new Proxy(context, {
    get(target, key) {
      if (key === "locale") return languageFromAcceptLanguage(target.locale) satisfies Language
      return Reflect.get(target, key)
    },
  }) as ScenarioContext
}

/** `scenario` as an agent that accepts any locale string. */
export function withLanguage(scenario: Scenario): A2UIAgent {
  return {
    ...(scenario.onFunction === undefined
      ? {}
      : { onFunction: (call, context) => scenario.onFunction?.(call, scenarioContext(context)) }),
    start: (context) => scenario.start(scenarioContext(context)),
    onAction: (action, context) => scenario.onAction(action, scenarioContext(context)),
    onError: (error, context) => scenario.onError?.(error, scenarioContext(context)),
  }
}
