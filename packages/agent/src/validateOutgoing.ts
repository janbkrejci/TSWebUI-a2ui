/**
 * Dev/test guard: every outgoing server batch must be schema-valid and pass per-message integrity,
 * except messages a scenario marked with
 * `markUnvalidated` (deliberately invalid demo messages, e.g. the `errors` scenario). The marker is
 * tied to object identity, so a copy of a marked message (spread, `structuredClone`, JSON round
 * trip) is validated again.
 */
import { TSWEBUI_CATALOG_ID } from "@tswebui/protocol/constants"
import { checkMessageIntegrity, mergeComponents } from "@tswebui/protocol/integrity"
import {
  AGENT_TO_RENDERER_KINDS,
  type AgentToRendererMessage,
  type ComponentDef,
} from "@tswebui/protocol/types"
import type { A2uiValidator } from "@tswebui/protocol/validate"

export type OutgoingIssue = { readonly path: string; readonly message: string }

export class OutgoingValidationError extends Error {
  readonly issues: readonly OutgoingIssue[]
  constructor(issues: readonly OutgoingIssue[]) {
    super(
      `Invalid outgoing batch: ${issues.map((issue) => `${issue.path}: ${issue.message}`).join("; ")}`
    )
    this.name = "OutgoingValidationError"
    this.issues = issues
  }
}

/** The components of each surface as sent, for the composition check of later batches. */
export type SurfaceComponents = Map<string, ReadonlyMap<string, ComponentDef>>

export type ValidateOutgoingOptions = {
  /** catalogId per surface created in earlier batches. */
  readonly surfaceCatalogs?: ReadonlyMap<string, string>
  /** Components sent in earlier batches (`trackSurfaceComponents`). */
  readonly surfaceComponents?: ReadonlyMap<string, ReadonlyMap<string, ComponentDef>>
  /** Validate even when disabled by the environment. */
  readonly force?: boolean
  /** Environment to read NODE_ENV from (default `process.env` where it exists). */
  readonly env?: Env
}

/** Environment variables; `process.env` on Node, absent in the browser. */
export type Env = Readonly<Record<string, string | undefined>>

const defaultEnv = (): Env => globalThis.process?.env ?? {}

/** Validation runs in dev and test, i.e. whenever NODE_ENV is not "production" (RD14). */
export function isOutgoingValidationEnabled(env: Env = defaultEnv()): boolean {
  return env.NODE_ENV !== "production"
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const unvalidated = new WeakSet<object>()

/**
 * Opts one message object out of the outgoing Ajv and integrity checks and returns the same
 * reference typed as `AgentToRendererMessage`. Only for scenarios that send deliberately invalid messages.
 * Throws `TypeError` for non-objects.
 */
export function markUnvalidated(message: unknown): AgentToRendererMessage {
  if (typeof message !== "object" || message === null) {
    throw new TypeError("markUnvalidated expects a message object")
  }
  unvalidated.add(message)
  return message as AgentToRendererMessage
}

/** True when `message` is an object marked by `markUnvalidated`. */
export function isUnvalidated(message: unknown): boolean {
  return typeof message === "object" && message !== null && unvalidated.has(message)
}

function surfaceIdOf(message: unknown): string | undefined {
  if (!isRecord(message)) return undefined
  for (const kind of AGENT_TO_RENDERER_KINDS) {
    const payload = message[kind]
    if (isRecord(payload) && typeof payload.surfaceId === "string") return payload.surfaceId
  }
  return undefined
}

/**
 * Applies a batch that passed `validateOutgoing` to the tracked components of its surfaces. Messages
 * marked with `markUnvalidated` are ignored.
 */
export function trackSurfaceComponents(
  surfaces: SurfaceComponents,
  batch: readonly unknown[]
): void {
  for (const message of batch) {
    const surfaceId = surfaceIdOf(message)
    if (!isRecord(message) || surfaceId === undefined || isUnvalidated(message)) continue
    if (isRecord(message.deleteSurface)) surfaces.delete(surfaceId)
    if (isRecord(message.createSurface)) surfaces.set(surfaceId, new Map())
    for (const [, components] of componentListsOf(message)) {
      const current = surfaces.get(surfaceId) ?? new Map<string, ComponentDef>()
      // The message is schema-valid, so every entry is a ComponentDef.
      surfaces.set(surfaceId, mergeComponents(current, components as ComponentDef[]))
    }
  }
}

/** The component lists of a message with their pointers. */
function componentListsOf(message: unknown): [string, readonly unknown[]][] {
  if (!isRecord(message)) return []
  return ["createSurface", "updateComponents"].flatMap((kind) => {
    const payload = message[kind]
    return isRecord(payload) && Array.isArray(payload.components)
      ? [[`/${kind}/components`, payload.components] as [string, readonly unknown[]]]
      : []
  })
}

/**
 * Validates one outgoing batch with Ajv (per message, against the catalog of its surface, each
 * component against the schema its `component` names), the catalog's composition constraints
 * (`allowedParents`, `allowedChildren`; on the surface's earlier components too, when
 * `surfaceComponents` has them) and `checkMessageIntegrity`; throws `OutgoingValidationError`
 * listing every issue.
 * Topology is not checked here because a batch may be an incremental update of a surface. Messages
 * marked with `markUnvalidated` skip every check (also with `force`), but a marked `createSurface`
 * still records its catalogId for the later messages of the batch.
 */
export function validateOutgoing(
  batch: readonly unknown[],
  validator: A2uiValidator,
  options: ValidateOutgoingOptions = {}
): void {
  if (!options.force && !isOutgoingValidationEnabled(options.env)) return
  if (!Array.isArray(batch)) {
    throw new OutgoingValidationError([{ path: "", message: "Batch must be an array" }])
  }
  const catalogs = new Map(options.surfaceCatalogs)
  const surfaces: SurfaceComponents = new Map(options.surfaceComponents)
  const issues: OutgoingIssue[] = []
  batch.forEach((message: unknown, i) => {
    const surfaceId = surfaceIdOf(message)
    const create = isRecord(message) ? message.createSurface : undefined
    let catalogId: string
    const call = isRecord(message) ? message.callRendererFunction : undefined
    if (
      isRecord(call) &&
      isRecord(call.callFunction) &&
      typeof call.callFunction.catalogId === "string"
    ) {
      // The function's own catalog, whatever the surface uses.
      catalogId = call.callFunction.catalogId
    } else if (isRecord(create)) {
      // "" is a surface without a catalog: every component and call names its own.
      catalogId = typeof create.catalogId === "string" ? create.catalogId : ""
      if (surfaceId !== undefined) catalogs.set(surfaceId, catalogId)
    } else {
      catalogId =
        (surfaceId !== undefined ? catalogs.get(surfaceId) : undefined) ?? TSWEBUI_CATALOG_ID
    }
    if (isUnvalidated(message)) return
    // Each component against the schema its `component` names, not a `oneOf` over the catalog.
    const result = validator.validateServerMessageByComponent(message, catalogId)
    if (!result.valid) {
      const path = "path" in result ? `/${i}${result.path}` : `/${i}/createSurface/catalogId`
      issues.push({ path, message: result.message })
    } else {
      const known = isRecord(create) ? undefined : surfaces.get(surfaceId ?? "")
      for (const [at, components] of componentListsOf(message)) {
        const surface = { catalogId, components: known?.values() ?? [] }
        for (const issue of validator.checkComposition(components, surface)) {
          issues.push({ path: `/${i}${at}${issue.path}`, message: issue.message })
        }
      }
      trackSurfaceComponents(surfaces, [message])
    }
    for (const issue of checkMessageIntegrity(message)) {
      issues.push({ path: `/${i}`, message: issue.message })
    }
  })
  if (issues.length > 0) throw new OutgoingValidationError(issues)
}
