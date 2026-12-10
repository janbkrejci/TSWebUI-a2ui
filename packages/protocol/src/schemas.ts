// Official A2UI JSON Schemas, vendored verbatim under ../schemas/a2ui/v1_0 (see
// ../schemas/a2ui/SOURCE.md).

import basicCatalogJson from "../schemas/a2ui/v1_0/catalogs/basic/catalog.json" with {
  type: "json",
}
import agentCapabilitiesJson from "../schemas/a2ui/v1_0/json/agent_capabilities.json" with {
  type: "json",
}
import agentToRendererJson from "../schemas/a2ui/v1_0/json/agent_to_renderer.json" with {
  type: "json",
}
import agentToRendererListJson from "../schemas/a2ui/v1_0/json/agent_to_renderer_list.json" with {
  type: "json",
}
import agentToRendererListWrapperJson from "../schemas/a2ui/v1_0/json/agent_to_renderer_list_wrapper.json" with {
  type: "json",
}
import catalogDefinitionJson from "../schemas/a2ui/v1_0/json/catalog_definition.json" with {
  type: "json",
}
import commonTypesJson from "../schemas/a2ui/v1_0/json/common_types.json" with { type: "json" }
import rendererCapabilitiesJson from "../schemas/a2ui/v1_0/json/renderer_capabilities.json" with {
  type: "json",
}
import rendererDataModelJson from "../schemas/a2ui/v1_0/json/renderer_data_model.json" with {
  type: "json",
}
import rendererToAgentJson from "../schemas/a2ui/v1_0/json/renderer_to_agent.json" with {
  type: "json",
}
import rendererToAgentListJson from "../schemas/a2ui/v1_0/json/renderer_to_agent_list.json" with {
  type: "json",
}
import rendererToAgentListWrapperJson from "../schemas/a2ui/v1_0/json/renderer_to_agent_list_wrapper.json" with {
  type: "json",
}
import sampleJson from "../schemas/a2ui/v1_0/json/sample.json" with { type: "json" }
import { BASIC_CATALOG_ID } from "./constants"

export const A2UI_SPEC_SOURCE = {
  repository: "https://github.com/a2ui-project/a2ui",
  commit: "36725eee042da90c526f469f94246f96e16fdc35",
  directory: "specification/v1_0",
  basicCatalogDirectory: "catalogs/basic/v1",
} as const

// The `$id`s are kept exactly as upstream declares them: the list and list-wrapper schemas
// carry `/json/` in the path, the others do not.
export const AGENT_TO_RENDERER_SCHEMA_ID =
  "https://a2ui.org/specification/v1_0/agent_to_renderer.json"
export const AGENT_TO_RENDERER_LIST_SCHEMA_ID =
  "https://a2ui.org/specification/v1_0/json/agent_to_renderer_list.json"
export const AGENT_TO_RENDERER_LIST_WRAPPER_SCHEMA_ID =
  "https://a2ui.org/specification/v1_0/json/agent_to_renderer_list_wrapper.json"
export const RENDERER_TO_AGENT_SCHEMA_ID =
  "https://a2ui.org/specification/v1_0/renderer_to_agent.json"
export const RENDERER_TO_AGENT_LIST_SCHEMA_ID =
  "https://a2ui.org/specification/v1_0/json/renderer_to_agent_list.json"
export const RENDERER_TO_AGENT_LIST_WRAPPER_SCHEMA_ID =
  "https://a2ui.org/specification/v1_0/json/renderer_to_agent_list_wrapper.json"
export const COMMON_TYPES_SCHEMA_ID = "https://a2ui.org/specification/v1_0/common_types.json"
export const CATALOG_DEFINITION_SCHEMA_ID =
  "https://a2ui.org/specification/v1_0/catalog_definition.json"
export const AGENT_CAPABILITIES_SCHEMA_ID =
  "https://a2ui.org/specification/v1_0/agent_capabilities.json"
export const RENDERER_CAPABILITIES_SCHEMA_ID =
  "https://a2ui.org/specification/v1_0/renderer_capabilities.json"
export const RENDERER_DATA_MODEL_SCHEMA_ID =
  "https://a2ui.org/specification/v1_0/renderer_data_model.json"
export const SAMPLE_SCHEMA_ID = "https://a2ui.org/specification/v1_0/sample.json"

/** A parsed JSON Schema document. */
export type JsonSchemaDocument = { readonly $id?: string; readonly [key: string]: unknown }

const asSchema = (doc: JsonSchemaDocument): JsonSchemaDocument => doc

export type A2uiSchemaName =
  | "agentToRenderer"
  | "agentToRendererList"
  | "agentToRendererListWrapper"
  | "rendererToAgent"
  | "rendererToAgentList"
  | "rendererToAgentListWrapper"
  | "commonTypes"
  | "catalogDefinition"
  | "agentCapabilities"
  | "rendererCapabilities"
  | "rendererDataModel"
  | "sample"
  | "basicCatalog"

/** Every vendored schema document, keyed by name. */
export const a2uiSchemas: Readonly<Record<A2uiSchemaName, JsonSchemaDocument>> = {
  agentToRenderer: asSchema(agentToRendererJson),
  agentToRendererList: asSchema(agentToRendererListJson),
  agentToRendererListWrapper: asSchema(agentToRendererListWrapperJson),
  rendererToAgent: asSchema(rendererToAgentJson),
  rendererToAgentList: asSchema(rendererToAgentListJson),
  rendererToAgentListWrapper: asSchema(rendererToAgentListWrapperJson),
  commonTypes: asSchema(commonTypesJson),
  catalogDefinition: asSchema(catalogDefinitionJson),
  agentCapabilities: asSchema(agentCapabilitiesJson),
  rendererCapabilities: asSchema(rendererCapabilitiesJson),
  rendererDataModel: asSchema(rendererDataModelJson),
  sample: asSchema(sampleJson),
  basicCatalog: asSchema(basicCatalogJson),
}

/** The URI of each vendored schema document: its declared `$id`. */
export const a2uiSchemaIds: Readonly<Record<A2uiSchemaName, string>> = {
  agentToRenderer: AGENT_TO_RENDERER_SCHEMA_ID,
  agentToRendererList: AGENT_TO_RENDERER_LIST_SCHEMA_ID,
  agentToRendererListWrapper: AGENT_TO_RENDERER_LIST_WRAPPER_SCHEMA_ID,
  rendererToAgent: RENDERER_TO_AGENT_SCHEMA_ID,
  rendererToAgentList: RENDERER_TO_AGENT_LIST_SCHEMA_ID,
  rendererToAgentListWrapper: RENDERER_TO_AGENT_LIST_WRAPPER_SCHEMA_ID,
  commonTypes: COMMON_TYPES_SCHEMA_ID,
  catalogDefinition: CATALOG_DEFINITION_SCHEMA_ID,
  agentCapabilities: AGENT_CAPABILITIES_SCHEMA_ID,
  rendererCapabilities: RENDERER_CAPABILITIES_SCHEMA_ID,
  rendererDataModel: RENDERER_DATA_MODEL_SCHEMA_ID,
  sample: SAMPLE_SCHEMA_ID,
  basicCatalog: BASIC_CATALOG_ID,
}
