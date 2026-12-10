/** A2UI 1.0 server message builders (concept from the Omnibus server). */
import { BASIC_CATALOG_ID, PROTOCOL_VERSION, TSWEBUI_CATALOG_ID } from "@tswebui/protocol/constants"
import { agentFunctionResponseMessage, callRendererFunctionMessage } from "@tswebui/protocol/rpc"
import type {
  AgentFunctionResponseMessage,
  CallRendererFunctionMessage,
  ComponentDef,
  CreateSurfaceMessage,
  CreateSurfacePayload,
  DeleteSurfaceMessage,
  JsonObject,
  JsonValue,
  UpdateComponentsMessage,
  UpdateDataModelMessage,
  UpdateDataModelPayload,
} from "@tswebui/protocol/types"
import { NAVIGATE_POINTER } from "@tswebui/schemas/runtime/pointers"

/**
 * Options of `createSurface`; 1.0 has no `theme` (the theme is the client's, D7). With `components`
 * and `dataModel` the surface arrives whole in one message (VD8): the renderer applies the data
 * model before the components.
 */
export type SurfaceOptions = {
  readonly sendDataModel?: boolean
  readonly components?: readonly ComponentDef[]
  readonly dataModel?: JsonObject
}

function createSurfaceWith(
  catalogId: string,
  surfaceId: string,
  options: SurfaceOptions = {}
): CreateSurfaceMessage {
  const payload: CreateSurfacePayload = { surfaceId, catalogId }
  if (options.sendDataModel !== undefined) payload.sendDataModel = options.sendDataModel
  if (options.components !== undefined) payload.components = [...options.components]
  if (options.dataModel !== undefined) payload.dataModel = options.dataModel
  return { version: PROTOCOL_VERSION, createSurface: payload }
}

export const msg = {
  /** createSurface on the TSWebUI catalog (D22). */
  surface(surfaceId: string, options?: SurfaceOptions): CreateSurfaceMessage {
    return createSurfaceWith(TSWEBUI_CATALOG_ID, surfaceId, options)
  },
  /** createSurface on the official 1.0 basic catalog. */
  basicSurface(surfaceId: string, options?: SurfaceOptions): CreateSurfaceMessage {
    return createSurfaceWith(BASIC_CATALOG_ID, surfaceId, options)
  },
  components(surfaceId: string, components: ComponentDef[]): UpdateComponentsMessage {
    return { version: PROTOCOL_VERSION, updateComponents: { surfaceId, components } }
  },
  /**
   * updateDataModel. 1.0 always carries `value`; without one (`undefined`) it is `null`, which
   * removes the key at `path` (or clears the whole model without a path).
   */
  data(surfaceId: string, path?: string, value?: JsonValue): UpdateDataModelMessage {
    const payload: UpdateDataModelPayload = { surfaceId, value: value ?? null }
    if (path !== undefined) payload.path = path
    return { version: PROTOCOL_VERSION, updateDataModel: payload }
  },
  /**
   * Moves the client URL to `path` (below the app's base, starting with "/"): an updateDataModel
   * of `NAVIGATE_POINTER`. The frontend pushes `path` to history without echoing `navigate`.
   */
  navigateTo(surfaceId: string, path: string): UpdateDataModelMessage {
    return msg.data(surfaceId, NAVIGATE_POINTER, path)
  },
  /**
   * callRendererFunction on the TSWebUI catalog. `ctx.callRenderer` sends it and waits for the
   * answer; build it yourself only to correlate the answer yourself.
   */
  callRenderer(
    functionCallId: string,
    name: string,
    args: JsonObject = {},
    options: { readonly catalogId?: string; readonly surfaceId?: string } = {}
  ): CallRendererFunctionMessage {
    const { catalogId = TSWEBUI_CATALOG_ID, surfaceId } = options
    return callRendererFunctionMessage({
      functionCallId,
      ...(surfaceId === undefined ? {} : { surfaceId }),
      callFunction: { "@call": name, catalogId, args },
    })
  },
  /** agentFunctionResponse with a value (`undefined` becomes `null`). */
  functionResult(functionCallId: string, value?: JsonValue): AgentFunctionResponseMessage {
    return agentFunctionResponseMessage(functionCallId, { value })
  },
  /** agentFunctionResponse with an error. */
  functionError(
    functionCallId: string,
    code: string,
    message: string
  ): AgentFunctionResponseMessage {
    return agentFunctionResponseMessage(functionCallId, { error: { code, message } })
  },
  del(surfaceId: string): DeleteSurfaceMessage {
    return { version: PROTOCOL_VERSION, deleteSurface: { surfaceId } }
  },
} as const

export const createSurface = msg.surface
export const createBasicSurface = msg.basicSurface
export const updateComponents = msg.components
export const updateDataModel = msg.data
export const deleteSurface = msg.del
/** The frontend pushes `path` to history without echoing `navigate` (see `msg.navigateTo`). */
export const navigateTo = msg.navigateTo
