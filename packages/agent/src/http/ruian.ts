import {
  type Address,
  mapVdpAddress,
} from "@tswebui/schemas/components/AddressAutocomplete/address"
import { XMLParser } from "fast-xml-parser"
import { type Context, Hono } from "hono"
import type { ContentfulStatusCode } from "hono/utils/http-status"
import { type Problem, problem } from "../session"

/** Live VDP RÚIAN base URL (architecture §9.4, catalog.md C34). */
export const DEFAULT_RUIAN_UPSTREAM = "https://vdp.cuzk.gov.cz/vdp/ruian"
/** Upstream request timeout. */
export const RUIAN_TIMEOUT_MS = 5_000
/** Lifetime of a cached successful response. */
export const RUIAN_CACHE_TTL_MS = 60_000
/** Minimum length of a trimmed suggest query. */
export const RUIAN_MIN_QUERY = 3
/** Upper bound of cached entries per proxy instance. */
export const RUIAN_CACHE_MAX_ENTRIES = 500

export type RuianSuggestion = { kod: number; text: string }
export type RuianSuggestions = { items: RuianSuggestion[]; more: boolean }

export type RuianOptions = {
  /** Upstream base URL (default: env `RUIAN_UPSTREAM_URL`, else `DEFAULT_RUIAN_UPSTREAM`). */
  readonly upstreamUrl?: string
  /** fetch implementation (default: `globalThis.fetch`, read at call time). */
  readonly fetch?: typeof fetch
  /** Upstream timeout in ms (default `RUIAN_TIMEOUT_MS`). */
  readonly timeoutMs?: number
  /** Cache lifetime in ms (default `RUIAN_CACHE_TTL_MS`). */
  readonly cacheTtlMs?: number
  /** Clock for cache expiry (default `Date.now`). */
  readonly now?: () => number
  /** Told why the upstream failed, once per 502 answer (default: `console.warn`). */
  readonly onUpstreamError?: (message: string) => void
}

/**
 * Resolves the upstream base URL: the explicit value, else a non-blank `RUIAN_UPSTREAM_URL`
 * (used by e2e to point the server at a fixture upstream), else the live VDP. Trailing slashes
 * are stripped.
 */
export function resolveRuianUpstream(
  env: Readonly<Record<string, string | undefined>>,
  explicit?: string
): string {
  const fromEnv = env.RUIAN_UPSTREAM_URL?.trim()
  const base = explicit ?? (fromEnv ? fromEnv : DEFAULT_RUIAN_UPSTREAM)
  return base.replace(/\/+$/, "")
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/**
 * Maps the VDP fulltext JSON `{polozky:[{kod,nazev}], existujiDalsiPolozky}` to suggestions.
 * Invalid items are dropped; returns null when the payload has no `polozky` array.
 */
export function mapSuggestions(json: unknown): RuianSuggestions | null {
  if (!isRecord(json) || !Array.isArray(json.polozky)) return null
  const items: RuianSuggestion[] = []
  for (const item of json.polozky) {
    if (!isRecord(item)) continue
    const { kod, nazev } = item
    if (typeof kod !== "number" || !Number.isSafeInteger(kod) || kod <= 0) continue
    if (typeof nazev !== "string" || nazev.trim() === "") continue
    items.push({ kod, text: nazev.trim() })
  }
  return { items, more: json.existujiDalsiPolozky === true }
}

class UpstreamError extends Error {}

const xmlParser = new XMLParser({
  removeNSPrefix: true,
  ignoreAttributes: true,
  parseTagValue: false,
  trimValues: true,
})

/** Parses VDP detail XML with namespace prefixes removed; values stay strings. */
export function parseVdpXml(xml: string): unknown {
  try {
    return xmlParser.parse(xml, true)
  } catch (error) {
    throw new UpstreamError(`RÚIAN upstream returned invalid XML: ${String(error)}`)
  }
}

type CacheValue = RuianSuggestions | Address

function problemResponse(c: Context, body: Problem): Response {
  return c.body(JSON.stringify(body), body.status as ContentfulStatusCode, {
    "content-type": "application/problem+json",
  })
}

const CODE_PATTERN = /^\d{1,15}$/

/** RÚIAN proxy routes (`/suggest`, `/address/:kod`), mounted at `/api/ruian`. */
export function ruianRoutes(options: RuianOptions = {}): Hono {
  const base = resolveRuianUpstream(process.env, options.upstreamUrl)
  const timeoutMs = options.timeoutMs ?? RUIAN_TIMEOUT_MS
  const ttl = options.cacheTtlMs ?? RUIAN_CACHE_TTL_MS
  const now = options.now ?? Date.now
  const onUpstreamError =
    options.onUpstreamError ?? ((message: string) => console.warn(`[ruian] ${message}`))
  const cache = new Map<string, { expires: number; value: CacheValue }>()

  const cacheGet = (key: string): CacheValue | undefined => {
    const entry = cache.get(key)
    if (!entry) return undefined
    if (now() < entry.expires) return entry.value
    cache.delete(key)
    return undefined
  }

  const cacheSet = (key: string, value: CacheValue): void => {
    cache.delete(key)
    cache.set(key, { expires: now() + ttl, value })
    if (cache.size <= RUIAN_CACHE_MAX_ENTRIES) return
    const t = now()
    for (const [k, entry] of cache) if (entry.expires <= t) cache.delete(k)
    for (const k of cache.keys()) {
      if (cache.size <= RUIAN_CACHE_MAX_ENTRIES) break
      cache.delete(k)
    }
  }

  async function upstream(url: string, accept: string): Promise<string> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const fetchImpl = options.fetch ?? globalThis.fetch
      const response = await fetchImpl(url, {
        headers: {
          Accept: accept,
          "Accept-Encoding": "identity",
          "User-Agent": "tswebui-a2ui",
        },
        signal: controller.signal,
      })
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined)
        throw new UpstreamError(`RÚIAN upstream returned ${response.status}`)
      }
      return await response.text()
    } catch (error) {
      if (error instanceof UpstreamError) throw error
      if (controller.signal.aborted) throw new UpstreamError("RÚIAN upstream timed out")
      throw new UpstreamError("RÚIAN upstream request failed")
    } finally {
      clearTimeout(timer)
    }
  }

  const badGateway = (c: Context, error: unknown): Response => {
    if (!(error instanceof UpstreamError)) throw error
    onUpstreamError(error.message)
    return problemResponse(c, problem(502, "Bad Gateway", error.message, c.req.path))
  }

  const app = new Hono()

  app.get("/suggest", async (c) => {
    const q = (c.req.query("q") ?? "").trim()
    if (q.length < RUIAN_MIN_QUERY) {
      return problemResponse(
        c,
        problem(
          400,
          "Bad Request",
          `Query must have at least ${RUIAN_MIN_QUERY} characters`,
          c.req.path
        )
      )
    }
    const key = `suggest:${q}`
    const cached = cacheGet(key)
    if (cached) return c.json(cached)
    try {
      const text = await upstream(
        `${base}/adresnimista/fulltext?adresa=${encodeURIComponent(q)}`,
        "application/json"
      )
      let json: unknown
      try {
        json = JSON.parse(text)
      } catch {
        throw new UpstreamError("RÚIAN upstream returned invalid JSON")
      }
      const result = mapSuggestions(json)
      if (!result) throw new UpstreamError("RÚIAN upstream returned an unexpected payload")
      cacheSet(key, result)
      return c.json(result)
    } catch (error) {
      return badGateway(c, error)
    }
  })

  app.get("/address/:kod", async (c) => {
    const raw = c.req.param("kod")
    const n = Number(raw)
    if (!CODE_PATTERN.test(raw) || !Number.isSafeInteger(n) || n <= 0) {
      return problemResponse(
        c,
        problem(400, "Bad Request", "Address code must be a positive integer", c.req.path)
      )
    }
    const kod = String(n)
    const key = `address:${kod}`
    const cached = cacheGet(key)
    if (cached) return c.json(cached)
    try {
      const xml = await upstream(
        `${base}/adresnimista?kodAd=${kod}&mediaType=xml`,
        "application/xml, text/xml"
      )
      const address = mapVdpAddress(parseVdpXml(xml))
      if (!address) {
        return problemResponse(c, problem(404, "Not Found", `Address ${kod} not found`, c.req.path))
      }
      cacheSet(key, address)
      return c.json(address)
    } catch (error) {
      return badGateway(c, error)
    }
  })

  return app
}
