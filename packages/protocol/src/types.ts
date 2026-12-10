import { type CAPABILITIES_KEY, PROTOCOL_VERSION, type ProtocolVersion } from "./constants"

// Shapes follow the vendored official schemas in schemas/a2ui/v1_0/json/ (VD1, VD4).

/** A JSON primitive. */
export type JsonPrimitive = string | number | boolean | null

/** Any JSON value. */
export type JsonValue = JsonPrimitive | JsonValue[] | JsonObject

/** A JSON object. */
export type JsonObject = { [key: string]: JsonValue }

// ---------------------------------------------------------------------------
// common_types.json
// ---------------------------------------------------------------------------

/** `common_types.json#/$defs/ComponentId` */
export type ComponentId = string

/** `common_types.json#/$defs/CallId` */
export type CallId = string

/** `common_types.json#/$defs/DataBinding` (`additionalProperties: false`). */
export type DataBinding = { "@path": string }

/**
 * `common_types.json#/$defs/FunctionCall` (FunctionCommon plus the catalog function). The shape of `args` is defined per function by the catalog.
 */
export type FunctionCall = {
  "@call": string
  args?: { [name: string]: DynamicValue | JsonValue }
  catalogId?: string
}

/** `catalog_definition.json#/$defs/FunctionDefinition/properties/returnType` */
export type FunctionReturnType =
  | "string"
  | "number"
  | "boolean"
  | "array"
  | "object"
  | "any"
  | "validationResult"
  | "void"

/**
 * Client-store state a function reads besides its arguments (re-evaluate when it changes);
 * `agent` stands for the answers of agent functions.
 */
export type FunctionDependency = "locale" | "theme" | "time" | "timeZone" | "agent"

/** `allowedCallers` of a catalog function (`catalog_definition.json`). */
export type AllowedCallers = "rendererOnly" | "agentOnly" | "rendererOrAgent"

/** The name of the system function `common_types.json#/$defs/IndexSystemFunction`. */
export const INDEX_FUNCTION = "@index"

/** `common_types.json#/$defs/IndexSystemFunction`: the 0-based index inside a template. */
export type IndexCall = { "@call": typeof INDEX_FUNCTION; args?: { offset?: DynamicNumber } }

/**
 * `common_types.json#/$defs/DynamicValue`: a literal (including a plain object without single-`@`
 * keys), a data binding or a function call. `null` is not a dynamic value.
 */
export type DynamicValue =
  | string
  | number
  | boolean
  | JsonValue[]
  | JsonObject
  | DataBinding
  | FunctionCall

/** `common_types.json#/$defs/DynamicString` */
export type DynamicString = string | DataBinding | FunctionCall

/** `common_types.json#/$defs/DynamicNumber` */
export type DynamicNumber = number | DataBinding | FunctionCall

/** `common_types.json#/$defs/DynamicBoolean` (a ValidationResult is coerced to its `valid`). */
export type DynamicBoolean = boolean | DataBinding | FunctionCall

/** `common_types.json#/$defs/DynamicStringList` */
export type DynamicStringList = string[] | DataBinding | FunctionCall

/** Template form of `common_types.json#/$defs/ChildList`: `path` stays unprefixed in 1.0. */
export type ChildTemplate = { componentId: ComponentId; path: string }

/** `common_types.json#/$defs/ChildList`: static ids or a template over a data list. */
export type ChildList = ComponentId[] | ChildTemplate

/** `common_types.json#/$defs/AccessibilityAttributes` */
export type AccessibilityAttributes = {
  label?: DynamicString
  description?: DynamicString
  /** WAI-ARIA `aria-live`; default `"off"`. */
  live?: "off" | "polite" | "assertive"
  hidden?: DynamicBoolean
}

/** `common_types.json#/$defs/Extensions`: keys are UAX #31 identifiers, `a2ui_` is reserved. */
export type Extensions = { [key: string]: JsonValue }

/** The `@metadata` of a component and the `metadata` of a surface or action. */
export type Metadata = { extensions?: Extensions }

/** `common_types.json#/$defs/CheckRule` (`message` is optional in 1.0). */
export type CheckRule = { condition: DataBinding | FunctionCall; message?: string }

/** `catalog_definition.json#/$defs/ValidationResult`: what a check condition may return. */
export type CheckValidationResult = {
  valid: boolean
  code?: string
  message?: string
  /** Default `"error"`. */
  severity?: "error" | "warning" | "info"
}

/** Component-root keys with a single `@` that 1.0 allows (`ComponentCommon`, `Checkable`). */
export const COMPONENT_RESERVED_KEYS = [
  "@catalogId",
  "@accessibility",
  "@checks",
  "@metadata",
] as const

/** Keys with a single `@` that 1.0 allows inside values: DataBinding and FunctionCall. */
export const DIRECTIVE_KEYS = ["@path", "@call"] as const

/**
 * A component in `createSurface.components` or `updateComponents.components`
 * (`agent_to_renderer.json#/$defs/Component`: ComponentCommon plus the catalog component).
 * Other props are catalog-specific.
 */
export type ComponentDef = {
  id: ComponentId
  component: string
  "@catalogId"?: string
  "@accessibility"?: AccessibilityAttributes
  "@checks"?: CheckRule[]
  "@metadata"?: Metadata
  [prop: string]: unknown
}

/** Event variant of `common_types.json#/$defs/Action`. */
export type EventAction = {
  event: {
    name: string
    userMessage?: DynamicString
    context?: { [key: string]: DynamicValue }
  }
}

/** Function call variant of `common_types.json#/$defs/Action`. */
export type FunctionCallAction = { functionCall: FunctionCall }

/** `common_types.json#/$defs/Action` */
export type Action = EventAction | FunctionCallAction

/** `common_types.json#/$defs/FunctionResponse`: exactly one of `value` and `error`. */
export type FunctionResponse = { functionCallId: CallId } & (
  | { value: JsonValue; error?: never }
  | { error: { code: string; message: string }; value?: never }
)

// ---------------------------------------------------------------------------
// agent_to_renderer.json
// ---------------------------------------------------------------------------

/** `agent_to_renderer.json#/$defs/CreateSurfaceMessage/properties/createSurface` (no `theme`). */
export type CreateSurfacePayload = {
  surfaceId: string
  catalogId?: string
  sendDataModel?: boolean
  components?: ComponentDef[]
  dataModel?: JsonObject
  metadata?: Metadata
}

/** `agent_to_renderer.json#/$defs/UpdateComponentsMessage/properties/updateComponents` */
export type UpdateComponentsPayload = { surfaceId: string; components: ComponentDef[] }

/**
 * `agent_to_renderer.json#/$defs/UpdateDataModelMessage/properties/updateDataModel`.
 * `value` is required; `null` deletes the key at `path`. `path` stays unprefixed.
 */
export type UpdateDataModelPayload = { surfaceId: string; path?: string; value: JsonValue }

/** `agent_to_renderer.json#/$defs/DeleteSurfaceMessage/properties/deleteSurface` */
export type DeleteSurfacePayload = { surfaceId: string }

/** `agent_to_renderer.json#/$defs/CallRendererFunctionMessage/properties/callRendererFunction` */
export type CallRendererFunctionPayload = {
  surfaceId?: string
  functionCallId: CallId
  callFunction: FunctionCall & { catalogId: string }
}

/** `agent_to_renderer.json#/$defs/CreateSurfaceMessage` */
export type CreateSurfaceMessage = {
  version: ProtocolVersion
  createSurface: CreateSurfacePayload
}

/** `agent_to_renderer.json#/$defs/UpdateComponentsMessage` */
export type UpdateComponentsMessage = {
  version: ProtocolVersion
  updateComponents: UpdateComponentsPayload
}

/** `agent_to_renderer.json#/$defs/UpdateDataModelMessage` */
export type UpdateDataModelMessage = {
  version: ProtocolVersion
  updateDataModel: UpdateDataModelPayload
}

/** `agent_to_renderer.json#/$defs/DeleteSurfaceMessage` */
export type DeleteSurfaceMessage = {
  version: ProtocolVersion
  deleteSurface: DeleteSurfacePayload
}

/** `agent_to_renderer.json#/$defs/CallRendererFunctionMessage` */
export type CallRendererFunctionMessage = {
  version: ProtocolVersion
  callRendererFunction: CallRendererFunctionPayload
}

/** `agent_to_renderer.json#/$defs/AgentFunctionResponseMessage` */
export type AgentFunctionResponseMessage = {
  version: ProtocolVersion
  agentFunctionResponse: FunctionResponse
}

/** `agent_to_renderer.json`: one of the six agent messages. */
export type AgentToRendererMessage =
  | CreateSurfaceMessage
  | UpdateComponentsMessage
  | UpdateDataModelMessage
  | DeleteSurfaceMessage
  | CallRendererFunctionMessage
  | AgentFunctionResponseMessage

/** Payload keys of the agent messages. */
export const AGENT_TO_RENDERER_KINDS = [
  "createSurface",
  "updateComponents",
  "updateDataModel",
  "deleteSurface",
  "callRendererFunction",
  "agentFunctionResponse",
] as const

/** An agent message payload key. */
export type AgentToRendererKind = (typeof AGENT_TO_RENDERER_KINDS)[number]

// ---------------------------------------------------------------------------
// renderer_to_agent.json
// ---------------------------------------------------------------------------

/** `renderer_to_agent.json#/properties/action` */
export type ActionPayload = {
  name: string
  surfaceId: string
  sourceComponentId: string
  timestamp: string
  context: JsonObject
  userMessage?: string
  metadata?: Metadata
}

/** `renderer_to_agent.json#/properties/callAgentFunction` */
export type CallAgentFunctionPayload = {
  surfaceId: string
  functionCallId: CallId
  callFunction: FunctionCall
}

/** Codes of the validation variant of `renderer_to_agent.json#/properties/error`. */
export type RendererValidationCode = "VALIDATION_FAILED" | "UNALLOWED_PARENT" | "UNALLOWED_CHILD"

/** Validation variant of `renderer_to_agent.json#/properties/error` (`additionalProperties: false`). */
export type ValidationError = {
  code: RendererValidationCode
  surfaceId: string
  path: string
  message: string
}

/**
 * Generic variant of `renderer_to_agent.json#/properties/error`: exactly one of `surfaceId` and
 * `functionCallId`. `code` must not be a validation code (TypeScript cannot express it).
 */
export type GenericError = {
  code: string
  message: string
  [key: string]: JsonValue | undefined
} & ({ surfaceId: string; functionCallId?: never } | { functionCallId: CallId; surfaceId?: never })

/** `renderer_to_agent.json#/properties/error` */
export type RendererError = ValidationError | GenericError

/** `renderer_to_agent.json` with `action`. */
export type RendererActionMessage = { version: ProtocolVersion; action: ActionPayload }

/** `renderer_to_agent.json` with `callAgentFunction`. */
export type CallAgentFunctionMessage = {
  version: ProtocolVersion
  callAgentFunction: CallAgentFunctionPayload
}

/** `renderer_to_agent.json` with `rendererFunctionResponse`. */
export type RendererFunctionResponseMessage = {
  version: ProtocolVersion
  rendererFunctionResponse: FunctionResponse
}

/** `renderer_to_agent.json` with `error`. */
export type RendererErrorMessage = { version: ProtocolVersion; error: RendererError }

/** `renderer_to_agent.json`: one of the four renderer messages. */
export type RendererToAgentMessage =
  | RendererActionMessage
  | CallAgentFunctionMessage
  | RendererFunctionResponseMessage
  | RendererErrorMessage

/** Payload keys of the renderer messages. */
export const RENDERER_TO_AGENT_KINDS = [
  "action",
  "callAgentFunction",
  "rendererFunctionResponse",
  "error",
] as const

/** A renderer message payload key. */
export type RendererToAgentKind = (typeof RENDERER_TO_AGENT_KINDS)[number]

// ---------------------------------------------------------------------------
// renderer_capabilities.json, agent_capabilities.json, renderer_data_model.json
// ---------------------------------------------------------------------------

/** `renderer_capabilities.json`; `inlineCatalogs` items follow `catalog_definition.json`. */
export type RendererCapabilities = {
  [K in typeof CAPABILITIES_KEY]: {
    supportedCatalogIds: string[]
    inlineCatalogs?: JsonObject[]
  }
}

/** `agent_capabilities.json` */
export type AgentCapabilities = {
  [K in typeof CAPABILITIES_KEY]: {
    supportedCatalogIds?: string[]
    acceptsInlineCatalogs?: boolean
  }
}

/** `renderer_data_model.json` */
export type RendererDataModel = {
  version: ProtocolVersion
  surfaces: { [surfaceId: string]: JsonObject }
}

// ---------------------------------------------------------------------------
// Type guards: shallow structural checks, not schema validation.
// ---------------------------------------------------------------------------

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/** True for `{ "@path": string }` with no other keys. */
export const isDataBinding = (value: unknown): value is DataBinding =>
  isPlainObject(value) && Object.keys(value).length === 1 && typeof value["@path"] === "string"

const FUNCTION_CALL_KEYS: readonly string[] = ["@call", "args", "catalogId"]

/** True for `{ "@call": string, args?: object, catalogId?: string }`. */
export const isFunctionCall = (value: unknown): value is FunctionCall =>
  isPlainObject(value) &&
  typeof value["@call"] === "string" &&
  (value.args === undefined || isPlainObject(value.args)) &&
  (value.catalogId === undefined || typeof value.catalogId === "string") &&
  Object.keys(value).every((key) => FUNCTION_CALL_KEYS.includes(key))

const AGENT_KINDS: readonly string[] = AGENT_TO_RENDERER_KINDS

/** True for a 1.0 `{ version: "1.0", <kind>: { ... } }` agent message. */
export const isAgentToRendererMessage = (value: unknown): value is AgentToRendererMessage => {
  if (!isPlainObject(value)) return false
  const keys = Object.keys(value)
  if (keys.length !== 2 || value.version !== PROTOCOL_VERSION) return false
  const kind = keys.find((key) => key !== "version")
  if (kind === undefined || !AGENT_KINDS.includes(kind)) return false
  const payload = value[kind]
  if (!isPlainObject(payload)) return false
  switch (kind) {
    case "agentFunctionResponse":
      return typeof payload.functionCallId === "string"
    case "callRendererFunction":
      return (
        typeof payload.functionCallId === "string" &&
        (payload.surfaceId === undefined || typeof payload.surfaceId === "string") &&
        isFunctionCall(payload.callFunction)
      )
    default:
      return typeof payload.surfaceId === "string"
  }
}
