import { BASIC_CATALOG_ID, CAPABILITIES_KEY, TSWEBUI_CATALOG_ID } from "@tswebui/protocol/constants"
import type { AgentCapabilities } from "@tswebui/protocol/types"
import { stringifyCatalog } from "@tswebui/schemas/build/json"
import { type Context, Hono } from "hono"
import type { ContentfulStatusCode } from "hono/utils/http-status"
import {
  DEFAULT_SESSION_TTL_MS,
  languageFromAcceptLanguage,
  type Problem,
  parseCreateBody,
  parseMessagesBody,
  problem,
  SessionStore,
} from "../session"
import type { Scenario } from "../types"
import { OutgoingValidationError } from "../validateOutgoing"
import { loadCatalogArtifacts } from "./catalog"
import { type RuianOptions, ruianRoutes } from "./ruian"
import { DEFAULT_HEARTBEAT_MS, streamSession } from "./sse"
import { type UploadOptions, uploadRoutes } from "./uploads"

export interface HealthResponse {
  status: "ok"
  uptime: number
  sessions: number
}

/** `agent_capabilities.json` (1.0) of an agent server (architecture §3.11, VD4). */
export function serverCapabilities(): AgentCapabilities {
  return {
    [CAPABILITIES_KEY]: {
      supportedCatalogIds: [BASIC_CATALOG_ID, TSWEBUI_CATALOG_ID],
      acceptsInlineCatalogs: false,
    },
  }
}

export type AgentAppOptions = {
  /** The agent every session runs; a function is called per session creation (lazy loading). */
  readonly agent: Scenario | (() => Promise<Scenario>)
  /** Session store (default: a fresh one per app). */
  readonly sessions?: SessionStore
  /**
   * Idle TTL in ms of the sessions of the default store (default `DEFAULT_SESSION_TTL_MS`, env
   * `A2UI_SESSION_TTL_MS`). Ignored with `sessions`.
   */
  readonly sessionTtlMs?: number
  /** SSE heartbeat interval (default `DEFAULT_HEARTBEAT_MS`). */
  readonly heartbeatMs?: number
  /** Storage and limits for `/api/uploads` (default: env and `.data/uploads` in the working directory). */
  readonly uploads?: UploadOptions
  /** RÚIAN proxy upstream, fetch, timeout and cache (default: env `RUIAN_UPSTREAM_URL`, else live VDP). */
  readonly ruian?: RuianOptions
}

function sessionTtlFromEnv(value: string | undefined): number {
  const parsed = Number(value ?? DEFAULT_SESSION_TTL_MS)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_SESSION_TTL_MS
}

/** Idle session TTL of the default store; `A2UI_SESSION_TTL_MS` overrides the 5 min default. */
export const SESSION_TTL_FROM_ENV = sessionTtlFromEnv(process.env.A2UI_SESSION_TTL_MS)

function problemResponse(c: Context, body: Problem): Response {
  return c.body(JSON.stringify(body), body.status as ContentfulStatusCode, {
    "content-type": "application/problem+json",
  })
}

const unknownSession = (id: string): Problem =>
  problem(404, "Unknown session", `No session with id "${id}"`, "")

async function readJson(c: Context): Promise<{ ok: true; body: unknown } | { ok: false }> {
  try {
    return { ok: true, body: await c.req.json() }
  } catch {
    return { ok: false }
  }
}

const invalidJson = (): Problem => problem(400, "Bad Request", "Body is not valid JSON", "")

/**
 * The HTTP adapter of an agent (D39 L3, architecture §3.11): sessions over SSE + POST, the
 * capabilities and catalog endpoints, uploads and the RÚIAN proxy. `DELETE /a2ui/sessions/:id`
 * closes a session; idle sessions expire after the store's TTL (§3.10 point 10).
 */
export function createAgentApp(options: AgentAppOptions): Hono {
  const store =
    options.sessions ?? new SessionStore({ ttlMs: options.sessionTtlMs ?? SESSION_TTL_FROM_ENV })
  const { agent } = options
  const heartbeatMs = options.heartbeatMs ?? DEFAULT_HEARTBEAT_MS
  const app = new Hono()

  app.get("/health", (c) => {
    const body: HealthResponse = { status: "ok", uptime: process.uptime(), sessions: store.size }
    return c.json(body)
  })

  app.get("/a2ui/capabilities", (c) => c.json(serverCapabilities()))

  app.get("/catalogs/tswebui/v1/catalog.json", async (c) => {
    const { catalog } = await loadCatalogArtifacts()
    return c.body(stringifyCatalog(catalog), 200, {
      "content-type": "application/json; charset=utf-8",
    })
  })

  app.get("/catalogs/tswebui/v1/rules.txt", async (c) =>
    c.text((await loadCatalogArtifacts()).rules)
  )

  app.get("/catalogs/tswebui/v1/examples/index.json", async (c) =>
    c.json((await loadCatalogArtifacts()).examples)
  )

  app.post("/a2ui/sessions", async (c) => {
    const json = await readJson(c)
    if (!json.ok) return problemResponse(c, invalidJson())
    const parsed = parseCreateBody(json.body)
    if (!parsed.ok) return problemResponse(c, parsed.problem)
    const scenario = typeof agent === "function" ? await agent() : agent
    const { validator } = await loadCatalogArtifacts()
    const session = await store.create({
      scenario,
      path: parsed.path,
      capabilities: parsed.capabilities,
      locale: languageFromAcceptLanguage(c.req.header("accept-language")),
      validator,
    })
    return c.json({ sessionId: session.id }, 201)
  })

  app.get("/a2ui/sessions/:id/stream", (c) => {
    const id = c.req.param("id")
    const session = store.get(id)
    if (!session) return problemResponse(c, unknownSession(id))
    return streamSession(c, session, c.req.header("last-event-id") ?? null, heartbeatMs, () =>
      store.close(id)
    )
  })

  app.post("/a2ui/sessions/:id/messages", async (c) => {
    const id = c.req.param("id")
    const session = store.get(id)
    if (!session) return problemResponse(c, unknownSession(id))
    const json = await readJson(c)
    if (!json.ok) return problemResponse(c, invalidJson())
    const { validator } = await loadCatalogArtifacts()
    const parsed = parseMessagesBody(json.body, validator)
    if (!parsed.ok) return problemResponse(c, parsed.problem)
    const acceptLanguage = c.req.header("accept-language")
    if (acceptLanguage) session.locale = languageFromAcceptLanguage(acceptLanguage)
    const batch = await session.handleMessages(parsed.messages, parsed.dataModel)
    return c.json(batch, 200)
  })

  app.delete("/a2ui/sessions/:id", (c) => {
    const id = c.req.param("id")
    return store.close(id) ? c.body(null, 204) : problemResponse(c, unknownSession(id))
  })

  app.route("/api/uploads", uploadRoutes(options.uploads))
  app.route("/api/ruian", ruianRoutes(options.ruian))

  app.onError((error, c) => {
    console.error("[server] request failed", error)
    const detail =
      error instanceof OutgoingValidationError ? error.message : "Internal server error"
    return problemResponse(c, problem(500, "Internal Server Error", detail, ""))
  })

  return app
}
