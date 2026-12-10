/**
 * A live example: its messages come from an agent in the page that answers every action with
 * nothing. `embedded`: the example is a part of the page; else it fills its own document.
 */
import { UploadServiceProvider } from "@tswebui/catalog/runtime/upload"
import type { A2UIAgent, AgentMessage } from "@tswebui/protocol/agent"
import {
  AppProviders,
  createAppRendererConfig,
  inProcessConnection,
  rendererFunctions,
  SessionProviders,
  useAppSession,
} from "@tswebui/react"
import type { A2UIClient } from "@tswebui/renderer/core/client"
import { ShellHost } from "@tswebui/renderer/react"
import type { ComponentExample } from "@tswebui/schemas/build/exampleSet"
import { type ReactNode, useEffect, useState } from "react"
import { localUploads } from "./exampleServices"

const config = createAppRendererConfig()
const functions = rendererFunctions(config)

export interface LiveExampleProps {
  readonly example: ComponentExample
  readonly embedded: boolean
  /** Called with the client of every new session; may return a cleanup. */
  readonly onClient: (client: A2UIClient) => void | (() => void)
}

export function LiveExample({ example, embedded, onClient }: LiveExampleProps): ReactNode {
  // The session follows the connection, so a new mount starts the example again.
  const [connection] = useState(() => {
    const agent: A2UIAgent = {
      start: () => example.messages as unknown as AgentMessage[],
      onAction: () => [],
    }
    return inProcessConnection(agent)
  })
  const session = useAppSession({ connection, functions, validate: false })
  const client = session?.client
  useEffect(() => (client === undefined ? undefined : onClient(client)), [client, onClient])

  return (
    <AppProviders config={config}>
      <UploadServiceProvider service={localUploads}>
        {session === null ? null : (
          <SessionProviders session={session}>
            <ShellHost embedded={embedded} />
          </SessionProviders>
        )}
      </UploadServiceProvider>
    </AppProviders>
  )
}
