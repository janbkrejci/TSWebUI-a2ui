/**
 * Providers of an A2UI app: the renderer config (components, binding map, catalog functions incl.
 * the client functions, theme/locale client state), the XHR upload service (the URL is a component
 * prop, D43) and the catalog overlay stack (`AppProviders`); the client, its connection, the
 * action dispatcher and the render-error reporting of one session (`SessionProviders`).
 */
import { OverlayProvider } from "@tswebui/catalog/runtime/overlayProvider"
import { createXhrUploadService, UploadServiceProvider } from "@tswebui/catalog/runtime/upload"
import type { OutgoingError } from "@tswebui/renderer/core/client"
import {
  A2UIClientProvider,
  RenderErrorProvider,
  type RendererConfig,
  RendererProvider,
  type WidgetActionsConfig,
  WidgetActionsProvider,
} from "@tswebui/renderer/react"
import { type ReactNode, useMemo } from "react"
import { renderErrorLabel } from "./renderErrorLabel"
import { createAppRendererConfig } from "./rendererConfig"
import type { AppSession } from "./session"

export interface AppProvidersProps {
  /** Renderer config; default `createAppRendererConfig()`. */
  readonly config?: RendererConfig
  readonly children?: ReactNode
}

export function AppProviders({ config, children }: AppProvidersProps): ReactNode {
  const rendererConfig = useMemo(() => config ?? createAppRendererConfig(), [config])
  const upload = useMemo(() => createXhrUploadService(), [])
  return (
    <RendererProvider config={rendererConfig}>
      <UploadServiceProvider service={upload}>
        <OverlayProvider>{children}</OverlayProvider>
      </UploadServiceProvider>
    </RendererProvider>
  )
}

export interface SessionProvidersProps {
  readonly session: AppSession
  readonly children?: ReactNode
}

/** The client, its connection, the action dispatcher and the render-error reporting. */
export function SessionProviders({ session, children }: SessionProvidersProps): ReactNode {
  const { client, transport } = session
  const actions = useMemo<WidgetActionsConfig>(
    () => ({ dispatcher: client, agentCalls: client.agentCalls }),
    [client]
  )
  const report = useMemo(
    () =>
      (message: OutgoingError): void => {
        client.reportError(message)
      },
    [client]
  )
  return (
    <A2UIClientProvider client={client} session={transport}>
      <WidgetActionsProvider config={actions}>
        <RenderErrorProvider report={report} label={renderErrorLabel}>
          {children}
        </RenderErrorProvider>
      </WidgetActionsProvider>
    </A2UIClientProvider>
  )
}
