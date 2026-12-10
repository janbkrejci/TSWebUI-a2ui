/**
 * RÚIAN proxy client of AddressAutocomplete (catalog.md C34, architecture.md §9.4).
 *
 * The base URL comes from the component: its `ruianUrl` prop (default `/api/ruian`) resolved
 * against the agent server (decisions.md D43, `runtime/agentUrl.ts`). `fetchSuggestions` calls
 * `GET <base>/suggest?q=` and `fetchAddress` calls `GET <base>/address/<kod>`; both narrow the
 * JSON response and report failures as a typed result instead of throwing. The global `fetch` is
 * read at call time, so tests can stub it.
 */
import type { Address } from "@tswebui/schemas/components/AddressAutocomplete/address"

/** Default `ruianUrl` prop, relative to the agent server. */
export const DEFAULT_RUIAN_URL = "/api/ruian"

/** Trimmed `value` without trailing slashes; `DEFAULT_RUIAN_URL` when not a non-empty string. */
export function normalizeRuianUrl(value: unknown): string {
  if (typeof value === "string") {
    const trimmed = value.trim().replace(/\/+$/, "")
    if (trimmed !== "") return trimmed
  }
  return DEFAULT_RUIAN_URL
}

/** One suggestion of the proxy: the address point code and its one-line text. */
export type Suggestion = { kod: number; text: string }

export type RuianFailure = "notFound" | "unavailable" | "aborted"

export type RuianResult<T> = { ok: true; value: T } | { ok: false; reason: RuianFailure }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function isKod(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0
}

/** `{items: [{kod, text}]}` → valid suggestions; null when `items` is not an array. */
export function parseSuggestions(json: unknown): Suggestion[] | null {
  if (!isRecord(json) || !Array.isArray(json.items)) return null
  const out: Suggestion[] = []
  for (const item of json.items) {
    if (!isRecord(item)) continue
    const { kod, text } = item
    if (isKod(kod) && typeof text === "string" && text.trim() !== "") out.push({ kod, text })
  }
  return out
}

const REQUIRED_TEXT_KEYS = ["text", "line1", "line2", "line3", "obec", "psc"] as const
const OPTIONAL_TEXT_KEYS = [
  "ulice",
  "cisloDomovni",
  "cisloOrientacni",
  "cisloOrientacniPismeno",
  "cisloEvidencni",
  "castObce",
  "okres",
] as const

/** Narrows a JSON value to an Address (unknown keys and non-string optional keys dropped). */
export function parseAddress(json: unknown): Address | null {
  if (!isRecord(json) || !isKod(json.kod)) return null
  for (const key of REQUIRED_TEXT_KEYS) {
    if (typeof json[key] !== "string") return null
  }
  const address: Address = {
    kod: json.kod,
    text: json.text as string,
    line1: json.line1 as string,
    line2: json.line2 as string,
    line3: json.line3 as string,
    obec: json.obec as string,
    psc: json.psc as string,
  }
  for (const key of OPTIONAL_TEXT_KEYS) {
    const value = json[key]
    if (typeof value === "string") address[key] = value
  }
  return address
}

function isAbort(error: unknown, signal: AbortSignal): boolean {
  return signal.aborted || (error instanceof Error && error.name === "AbortError")
}

async function getJson<T>(
  url: string,
  signal: AbortSignal,
  parse: (json: unknown) => T | null
): Promise<RuianResult<T>> {
  try {
    const response = await fetch(url, { headers: { Accept: "application/json" }, signal })
    if (signal.aborted) return { ok: false, reason: "aborted" }
    if (response.status === 404) return { ok: false, reason: "notFound" }
    if (!response.ok) return { ok: false, reason: "unavailable" }
    const value = parse(await response.json())
    if (signal.aborted) return { ok: false, reason: "aborted" }
    return value === null ? { ok: false, reason: "unavailable" } : { ok: true, value }
  } catch (error) {
    return { ok: false, reason: isAbort(error, signal) ? "aborted" : "unavailable" }
  }
}

/** `GET <base>/suggest?q=`: 404 → notFound, other failures → unavailable, `[]` stays ok. */
export function fetchSuggestions(
  base: string,
  q: string,
  signal: AbortSignal
): Promise<RuianResult<Suggestion[]>> {
  return getJson(`${base}/suggest?q=${encodeURIComponent(q)}`, signal, parseSuggestions)
}

/** `GET <base>/address/<kod>`; a kod that is not a safe positive integer is refused (B35). */
export async function fetchAddress(
  base: string,
  kod: number,
  signal: AbortSignal
): Promise<RuianResult<Address>> {
  if (!isKod(kod)) return { ok: false, reason: "unavailable" }
  return getJson(`${base}/address/${kod}`, signal, parseAddress)
}
