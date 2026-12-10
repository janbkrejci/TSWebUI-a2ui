/// <reference types="vite/client" />
/**
 * One A2UI session of the page (architecture.md §3.10): an `A2UIClient` on the transport of an
 * `A2UIConnection`.
 * Capabilities travel with the session creation only (D27); `Accept-Language` follows the
 * client locale on every POST (D28). The validator covers the basic catalog plus the TSWebUI
 * catalog (`buildCatalog()`). It exists in a development build only (RD14): it is loaded with a
 * dynamic `import()` behind `import.meta.env.DEV`, so a production bundle carries no Ajv and no
 * catalog schemas, and its sessions run with `NO_VALIDATION` unless a validator is injected.
 */
import { getLocale } from "@tswebui/catalog/runtime/locale"
import { BASIC_CATALOG_ID, TSWEBUI_CATALOG_ID } from "@tswebui/protocol/constants"
import {
  A2UIClient,
  type ClientCatalog,
  type MessageValidator,
} from "@tswebui/renderer/core/client"
import type { RendererFunctions } from "@tswebui/renderer/core/rendererCalls"
import type { SseTransportError } from "@tswebui/renderer/core/transport/sse"
import { useEffect, useRef, useState } from "react"
import type { A2UIConnection, A2UITransport } from "./connection"

/** Catalogs the client announces: the basic catalog plus the TSWebUI catalog (D9, D22). */
export const CLIENT_CATALOGS: readonly ClientCatalog[] = [BASIC_CATALOG_ID, TSWEBUI_CATALOG_ID].map(
  (catalogId) => ({ catalogId })
)

/** The validator of sessions that do not validate: every message passes. */
export const NO_VALIDATION: MessageValidator = {
  validateServerMessage: () => ({ valid: true }),
}

let validatorLoad: Promise<MessageValidator> | undefined

/**
 * The page's catalog validator (Ajv), loaded and compiled once, on first use. It accepts the agent's
 * functions, which no catalog of the page lists. Call it only behind
 * a bare `import.meta.env.DEV` check, so that a production build drops the `import()` and Ajv.
 */
export function loadAppValidator(): Promise<MessageValidator> {
  validatorLoad ??= import("@tswebui/schemas/build/browser").then((module) =>
    module.createCatalogValidator(undefined, { openFunctions: true })
  )
  return validatorLoad
}

let warnedProductionValidate = false

export interface SessionOptions {
  /** How the session reaches its agent. */
  readonly connection: A2UIConnection
  /** Current client path below the base (D43); default "/". */
  readonly getPath?: () => string
  /** An injected validator; wins over `validate`. `createAppSession` defaults to `NO_VALIDATION`. */
  readonly validator?: MessageValidator
  /**
   * Validate every incoming message against the catalog with Ajv (`useAppSession` only); default
   * `import.meta.env.DEV`. Only a development build carries the validator.
   */
  readonly validate?: boolean
  /** The functions the agent may call (`callRendererFunction`); without it every call is refused. */
  readonly functions?: RendererFunctions
  /** Handshake, send and stream failures of the transport. */
  readonly onNetworkError?: (error: SseTransportError) => void
}

export interface AppSession {
  readonly client: A2UIClient
  readonly transport: A2UITransport
  /** Disposes the client and closes the transport. */
  dispose(): void
}

/**
 * Builds the transport and the client; nothing is sent until `client.init()`. Synchronous: it
 * validates with `options.validator` only, else not at all (`NO_VALIDATION`).
 */
export function createAppSession(options: SessionOptions): AppSession {
  let client: A2UIClient | undefined
  const transport = options.connection.createTransport({
    getCapabilities: () => {
      if (client === undefined) throw new Error("A2UI client is not created yet")
      return client.getCapabilities()
    },
    getLocale,
    getPath: options.getPath ?? (() => "/"),
    onReset: () => client?.store.reset(),
    onError: (error) => options.onNetworkError?.(error),
  })
  const created = new A2UIClient({
    session: transport,
    validator: options.validator ?? NO_VALIDATION,
    catalogs: CLIENT_CATALOGS,
    ...(options.functions === undefined ? {} : { functions: options.functions }),
  })
  client = created
  return {
    client: created,
    transport,
    dispose() {
      created.dispose()
      transport.close()
    },
  }
}

/**
 * The page's session, created in an effect. StrictMode's mount/cleanup/mount ends with one live
 * server session: `init()` (the handshake) is postponed to a microtask, so the throw-away
 * instance is disposed before it sends anything; a handshake still in flight at dispose is
 * deleted by the transport (`SseTransport.close`). Recreated only when the connection's `key`
 * changes; the other options are read from a ref at creation time. With `validate` (default
 * `import.meta.env.DEV`) and no injected validator, the catalog validator is loaded first and the
 * session is created once it is there; a load that fails leaves the session without validation.
 */
export function useAppSession(options: SessionOptions): AppSession | null {
  const [session, setSession] = useState<AppSession | null>(null)
  const latest = useRef(options)
  latest.current = options
  const { key } = options.connection

  // biome-ignore lint/correctness/useExhaustiveDependencies: the session follows the connection key only; the rest is read from the ref.
  useEffect(() => {
    let active = true
    let created: AppSession | undefined
    const start = (validator: MessageValidator): void => {
      if (!active) return
      const current = createAppSession({
        ...latest.current,
        validator,
        getPath: () => latest.current.getPath?.() ?? "/",
        onNetworkError: (error) => latest.current.onNetworkError?.(error),
      })
      created = current
      setSession(current)
      // StrictMode runs mount, cleanup and mount in one task: postponing init to a microtask means
      // the throw-away instance never sends its handshake (architecture §3.10 point 10).
      queueMicrotask(() => {
        if (!active) return
        void current.client.init().catch((error: unknown) => {
          console.error("[a2ui] init failed", error)
        })
      })
    }
    const { validator, validate } = latest.current
    if (validator !== undefined) {
      start(validator)
    } else if (validate ?? import.meta.env.DEV) {
      // The bare `import.meta.env.DEV` lets a production build drop the import() and Ajv (RD14).
      if (import.meta.env.DEV) {
        loadAppValidator().then(start, (error: unknown) => {
          console.error("[a2ui] validator failed to load", error)
          start(NO_VALIDATION)
        })
      } else {
        if (!warnedProductionValidate) {
          warnedProductionValidate = true
          console.warn("[a2ui] validate needs a development build; messages are not validated")
        }
        start(NO_VALIDATION)
      }
    } else {
      start(NO_VALIDATION)
    }
    return () => {
      active = false
      const current = created
      if (current === undefined) return
      current.dispose()
      setSession((value) => (value === current ? null : value))
    }
  }, [key])

  return session
}
