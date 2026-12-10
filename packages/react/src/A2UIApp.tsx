/**
 * The whole A2UI frontend as one component (decisions.md D39 layer L1, D43): it opens one session
 * through `connection` and renders the agent's surfaces through `ShellHost`, with the busy
 * overlay, the network-error toast and the plain-mode connection badge. The agent decides what to
 * show: the client sends its path below `base` and reports every path change (N1–N3); the agent
 * may move the URL by writing a path to `NAVIGATE_POINTER` (`serverNavigation.ts`). Theme and
 * locale stay on the client (D7). The skin comes from the agent (`serverSkin.ts`) or from the prop
 * `skin` (KD4). The page heading takes the TopBar title, else the document
 * title. `devtools` loads the protocol inspector (Ctrl, Shift, Ctrl, Shift).
 */
import { AgentUrlProvider } from "@tswebui/catalog/runtime/agentUrl"
import { appLocation, type LocationStore } from "@tswebui/catalog/runtime/location"
import { setSkin } from "@tswebui/catalog/runtime/skin"
import type { A2UIClient, MessageValidator } from "@tswebui/renderer/core/client"
import type { SseTransportError } from "@tswebui/renderer/core/transport/sse"
import {
  createPageTitleStore,
  PageTitleProvider,
  type RendererConfig,
  ShellHost,
  usePageTitle,
} from "@tswebui/renderer/react"
import type { Skin } from "@tswebui/schemas/skin/types"
import { type ReactNode, useCallback, useLayoutEffect, useMemo, useState } from "react"
import { type A2UIConnection, httpConnection } from "./connection"
import { Inspector } from "./devtools/index"
import { useNavigationActions } from "./navigation"
import { AppProviders, SessionProviders } from "./providers"
import { createAppRendererConfig, rendererFunctions } from "./rendererConfig"
import { useServerNavigation } from "./serverNavigation"
import { useServerSkin } from "./serverSkin"
import { useAppSession } from "./session"
import { BusyOverlay } from "./status/BusyOverlay"
import { ConnectionBadge } from "./status/ConnectionBadge"
import { NetworkToast } from "./status/NetworkToast"
import { createNetworkToastStore } from "./status/networkToasts"

export interface A2UIAppProps {
  /** How to reach the agent; default `httpConnection("/a2ui")`. */
  readonly connection?: A2UIConnection
  /** The app owns the paths below `base` (default "/"); the agent sees paths relative to it. */
  readonly base?: string
  /** Loads the protocol inspector, opened with Ctrl, Shift, Ctrl, Shift. Default false. */
  readonly devtools?: boolean
  /**
   * Validates every incoming message against the catalog (Ajv, loaded lazily). Default: on in a
   * development build (`import.meta.env.DEV`), off in production. A production build does not
   * carry the validator; inject `seams.validator` to validate there.
   */
  readonly validate?: boolean
  /**
   * The skin of an app whose agent sends none; `null` is the default look. Applied when it changes.
   * Without the prop the skin stays as the agent or the last visit set it.
   */
  readonly skin?: Skin | null
  /** Renderer config; default `createAppRendererConfig()` (the whole TSWebUI catalog). */
  readonly config?: RendererConfig
  /** Test seam: the message validator; wins over `validate`. */
  readonly seams?: A2UIAppSeams
}

export interface A2UIAppSeams {
  readonly validator?: MessageValidator
}

/** Failures that get a toast; stream drops show in the connection badge or the TopBar. */
export function isToastedNetworkError(error: SseTransportError): boolean {
  return error.kind === "send" || error.kind === "handshake"
}

const DEFAULT_CONNECTION = httpConnection()

export function A2UIApp(props: A2UIAppProps): ReactNode {
  const { seams, skin } = props
  useLayoutEffect(() => {
    if (skin !== undefined) setSkin(skin)
  }, [skin])
  const config = useMemo(() => props.config ?? createAppRendererConfig(), [props.config])
  const functions = useMemo(() => rendererFunctions(config), [config])
  const connection = props.connection ?? DEFAULT_CONNECTION
  // The client function `navigate` writes the page's store, so the app always reads that one.
  const location = appLocation
  location.setBase(props.base ?? "/")
  const [toasts] = useState(createNetworkToastStore)
  const [titles] = useState(createPageTitleStore)
  const onNetworkError = useCallback(
    (error: SseTransportError) => {
      if (isToastedNetworkError(error)) toasts.show()
    },
    [toasts]
  )
  const session = useAppSession({
    connection,
    getPath: location.getPath,
    functions,
    onNetworkError,
    ...(props.validate === undefined ? {} : { validate: props.validate }),
    ...(seams?.validator === undefined ? {} : { validator: seams.validator }),
  })
  // The page heading lives in the main landmark: ShellHost renders it (plain-mode `main` or the
  // AppShell `main`); before the session exists an empty `main` placeholder holds it.
  const heading = <PageHeading />
  return (
    <AppProviders config={config}>
      <AgentUrlProvider baseUrl={connection.agentBaseUrl}>
        <PageTitleProvider store={titles}>
          {session === null ? (
            <main data-app-placeholder="">{heading}</main>
          ) : (
            <SessionProviders session={session}>
              <ShellHost heading={heading} />
              <BusyOverlay />
              <ConnectionBadge store={session.client.store} />
              <AgentBindings client={session.client} location={location} />
              {props.devtools === true ? <Inspector client={session.client} /> : null}
            </SessionProviders>
          )}
        </PageTitleProvider>
      </AgentUrlProvider>
      <NetworkToast store={toasts} />
    </AppProviders>
  )
}

/** The page's `h1` for assistive tech: the TopBar title, else the document title. */
function PageHeading(): ReactNode {
  const title = usePageTitle()
  return (
    <h1 className="sr-only">{title ?? (typeof document === "undefined" ? "" : document.title)}</h1>
  )
}

/** What the app and the agent tell each other outside the surfaces: the path and the skin. */
function AgentBindings(props: { client: A2UIClient; location: LocationStore }): ReactNode {
  useNavigationActions(props.client, props.location)
  useServerNavigation(props.client, props.location)
  useServerSkin(props.client)
  return null
}
