/** An agent with an empty UI, for tests of the HTTP routes that need no session content. */
import type { Scenario } from "../types"

export const NO_AGENT: Scenario = { name: "none", start: () => [], onAction: () => [] }
