/** `@tswebui/react` (decisions.md D39 layers L1–L2, D43): the whole A2UI frontend as a component. */

export type { A2UIAgent, AgentContext } from "@tswebui/protocol/agent"
export type { Skin } from "@tswebui/schemas/skin/types"
export {
  A2UIApp,
  type A2UIAppProps,
  type A2UIAppSeams,
  isToastedNetworkError,
} from "./A2UIApp"
export {
  type A2UIConnection,
  type A2UITransport,
  type HttpConnectionOptions,
  httpConnection,
  type TransportHooks,
} from "./connection"
export { useInspectorHotkey } from "./devtools/hotkey"
export { InspectorPanel } from "./devtools/index"
export { type A2UIElement, DEFAULT_ELEMENT_NAME, defineA2UIElement } from "./element"
export { InProcessTransport, inProcessConnection } from "./inProcess"
export { NAVIGATE_ACTION, navigateMessage } from "./navigation"
export {
  AppProviders,
  type AppProvidersProps,
  SessionProviders,
  type SessionProvidersProps,
} from "./providers"
export { renderErrorLabel } from "./renderErrorLabel"
export {
  type AppRendererConfigOptions,
  createAppRendererConfig,
  rendererFunctions,
} from "./rendererConfig"
export { useServerNavigation, watchServerNavigation } from "./serverNavigation"
export { useServerSkin, watchServerSkin } from "./serverSkin"
export {
  type AppSession,
  CLIENT_CATALOGS,
  createAppSession,
  loadAppValidator,
  NO_VALIDATION,
  type SessionOptions,
  useAppSession,
} from "./session"
