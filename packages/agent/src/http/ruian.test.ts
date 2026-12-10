import { mapVdpAddress } from "@tswebui/schemas/components/AddressAutocomplete/address"
import type { Hono } from "hono"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createAgentApp } from "./app"
import {
  DEFAULT_RUIAN_UPSTREAM,
  mapSuggestions,
  parseVdpXml,
  RUIAN_CACHE_TTL_MS,
  type RuianOptions,
  resolveRuianUpstream,
} from "./ruian"
import { NO_AGENT } from "./testAgent"

const UPSTREAM = "https://upstream.test/vdp/ruian"

const SUGGEST_JSON = {
  polozky: [
    { kod: 22282475, nazev: "Na Petřinách 276/10, Veleslavín, Praha 6" },
    { kod: "x", nazev: "bad code" },
    { kod: 0, nazev: "zero" },
    { kod: 5, nazev: "" },
    null,
  ],
  existujiDalsiPolozky: false,
}

const DETAIL_XML = `<?xml version="1.0" encoding="UTF-8"?>
<vf:VdpExportPrvku xmlns:vf="urn:cz:isvs:ruian:schemas:VymennyFormatTypy:v1" xmlns:ami="urn:cz:isvs:ruian:schemas:AdrMistoIntTypy:v1" xmlns:com="urn:cz:isvs:ruian:schemas:CommonTypy:v1">
  <vf:PrvkyAdresniMisto>
    <vf:Zaznamy>
      <vf:AdresniMisto>
        <ami:Kod>22282475</ami:Kod>
        <ami:TypCislaDomovniho>1</ami:TypCislaDomovniho>
        <ami:CisloDomovni>276</ami:CisloDomovni>
        <ami:CisloOrientacni>10</ami:CisloOrientacni>
        <ami:UliceNazev>Na Petřinách</ami:UliceNazev>
        <ami:CastObceNazev>Veleslavín</ami:CastObceNazev>
        <ami:ObecNazev>Praha</ami:ObecNazev>
        <ami:Psc>16200</ami:Psc>
        <ami:ObvodPrahyNazev>Praha 6</ami:ObvodPrahyNazev>
      </vf:AdresniMisto>
    </vf:Zaznamy>
  </vf:PrvkyAdresniMisto>
</vf:VdpExportPrvku>`

const EMPTY_XML = `<?xml version="1.0"?><vf:VdpExportPrvku xmlns:vf="urn:x"><vf:PrvkyAdresniMisto/></vf:VdpExportPrvku>`

type FetchMock = ReturnType<typeof vi.fn<typeof fetch>>

let clock = 1_000_000

function setup(extra: Partial<RuianOptions> = {}): { app: Hono; fetchMock: FetchMock } {
  const fetchMock = vi.fn<typeof fetch>()
  const app = createAgentApp({
    agent: NO_AGENT,
    ruian: { fetch: fetchMock, upstreamUrl: UPSTREAM, now: () => clock, ...extra },
  })
  return { app, fetchMock }
}

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })
const xml = (body: string, status = 200): Response =>
  new Response(body, { status, headers: { "content-type": "application/xml" } })

function calledUrl(mock: FetchMock, index = 0): string {
  return String(mock.mock.calls[index]?.[0])
}

function calledHeaders(mock: FetchMock, index = 0): Headers {
  return new Headers(mock.mock.calls[index]?.[1]?.headers)
}

async function expectProblem(res: Response, status: number): Promise<void> {
  expect(res.status).toBe(status)
  expect(res.headers.get("content-type")).toContain("application/problem+json")
  const body = (await res.json()) as { status: number; title: string }
  expect(body.status).toBe(status)
}

beforeEach(() => {
  clock = 1_000_000
  vi.spyOn(console, "warn").mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe("GET /api/ruian/suggest", () => {
  it("maps upstream items and sends Accept-Encoding: identity", async () => {
    const { app, fetchMock } = setup()
    fetchMock.mockResolvedValueOnce(json(SUGGEST_JSON))
    const q = "Na Petřin"
    const res = await app.request(`/api/ruian/suggest?q=${encodeURIComponent(q)}`)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      items: [{ kod: 22282475, text: "Na Petřinách 276/10, Veleslavín, Praha 6" }],
      more: false,
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(calledUrl(fetchMock)).toBe(
      `${UPSTREAM}/adresnimista/fulltext?adresa=${encodeURIComponent(q)}`
    )
    expect(calledHeaders(fetchMock).get("accept-encoding")).toBe("identity")
    expect(calledHeaders(fetchMock).get("user-agent")).toBe("tswebui-a2ui")
    expect(res.headers.get("access-control-allow-origin")).toBeNull()
  })

  it("reports more results", async () => {
    const { app, fetchMock } = setup()
    fetchMock.mockResolvedValueOnce(json({ polozky: [], existujiDalsiPolozky: true }))
    const res = await app.request("/api/ruian/suggest?q=Praha")
    expect(await res.json()).toEqual({ items: [], more: true })
  })

  it.each(["/api/ruian/suggest?q=ab", "/api/ruian/suggest?q=%20%20ab%20", "/api/ruian/suggest"])(
    "rejects a short query %s with 400",
    async (url) => {
      const { app, fetchMock } = setup()
      await expectProblem(await app.request(url), 400)
      expect(fetchMock).not.toHaveBeenCalled()
    }
  )

  it("returns 502 on upstream error status, network error and invalid payload", async () => {
    const { app, fetchMock } = setup()
    fetchMock.mockResolvedValueOnce(json({}, 503))
    await expectProblem(await app.request("/api/ruian/suggest?q=Praha"), 502)
    fetchMock.mockRejectedValueOnce(new TypeError("network down"))
    await expectProblem(await app.request("/api/ruian/suggest?q=Praha"), 502)
    fetchMock.mockResolvedValueOnce(new Response("not json", { status: 200 }))
    await expectProblem(await app.request("/api/ruian/suggest?q=Praha"), 502)
    fetchMock.mockResolvedValueOnce(json({ unexpected: true }))
    await expectProblem(await app.request("/api/ruian/suggest?q=Praha"), 502)
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })

  it("tells onUpstreamError why the upstream failed instead of the console", async () => {
    const onUpstreamError = vi.fn()
    const { app, fetchMock } = setup({ onUpstreamError })
    fetchMock.mockResolvedValueOnce(json({}, 503))
    await expectProblem(await app.request("/api/ruian/suggest?q=Praha"), 502)
    expect(onUpstreamError.mock.calls).toEqual([["RÚIAN upstream returned 503"]])
    expect(console.warn).not.toHaveBeenCalled()
  })

  it("caches a successful response for the TTL", async () => {
    const { app, fetchMock } = setup()
    fetchMock.mockImplementation(async () => json(SUGGEST_JSON))
    const first = await (await app.request("/api/ruian/suggest?q=Praha")).json()
    const second = await (await app.request("/api/ruian/suggest?q=%20Praha%20")).json()
    expect(second).toEqual(first)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    clock += RUIAN_CACHE_TTL_MS + 1
    await app.request("/api/ruian/suggest?q=Praha")
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})

describe("GET /api/ruian/address/:kod", () => {
  it("maps the namespaced detail XML", async () => {
    const { app, fetchMock } = setup()
    fetchMock.mockResolvedValueOnce(xml(DETAIL_XML))
    const res = await app.request("/api/ruian/address/22282475")
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toEqual(mapVdpAddress(parseVdpXml(DETAIL_XML)))
    expect(body).toMatchObject({
      kod: 22282475,
      line1: "Na Petřinách 276/10",
      obec: "Praha",
      psc: "16200",
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const url = calledUrl(fetchMock)
    expect(url).toBe(`${UPSTREAM}/adresnimista?kodAd=22282475&mediaType=xml`)
    expect(url).not.toContain("kodAdAc")
    expect(calledHeaders(fetchMock).get("accept-encoding")).toBe("identity")
    expect(res.headers.get("access-control-allow-origin")).toBeNull()
  })

  it.each(["12a", "-5", "0", "1234567890123456", "1%2F2", "%20123", "1.5"])(
    "rejects code %s with 400",
    async (kod) => {
      const { app, fetchMock } = setup()
      await expectProblem(await app.request(`/api/ruian/address/${kod}`), 400)
      expect(fetchMock).not.toHaveBeenCalled()
    }
  )

  it("returns 404 without an AdresniMisto record and does not cache it", async () => {
    const { app, fetchMock } = setup()
    fetchMock.mockImplementation(async () => xml(EMPTY_XML))
    await expectProblem(await app.request("/api/ruian/address/123"), 404)
    await expectProblem(await app.request("/api/ruian/address/123"), 404)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it("returns 502 on invalid XML and upstream errors, without caching", async () => {
    const { app, fetchMock } = setup()
    fetchMock.mockResolvedValueOnce(xml("<a><b></a>"))
    await expectProblem(await app.request("/api/ruian/address/123"), 502)
    fetchMock.mockResolvedValueOnce(xml("", 500))
    await expectProblem(await app.request("/api/ruian/address/123"), 502)
    fetchMock.mockResolvedValueOnce(xml(DETAIL_XML))
    expect((await app.request("/api/ruian/address/123")).status).toBe(200)
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it("returns 502 when the upstream times out", async () => {
    const { app, fetchMock } = setup({ timeoutMs: 20 })
    fetchMock.mockImplementation(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError"))
          )
        })
    )
    const res = await app.request("/api/ruian/address/22282475")
    await expectProblem(res.clone(), 502)
    expect(((await res.json()) as { detail: string }).detail).toContain("timed out")
    await expectProblem(await app.request("/api/ruian/suggest?q=Praha"), 502)
  })

  it("caches a successful detail for the TTL", async () => {
    const { app, fetchMock } = setup()
    fetchMock.mockImplementation(async () => xml(DETAIL_XML))
    const first = await (await app.request("/api/ruian/address/22282475")).json()
    const second = await (await app.request("/api/ruian/address/022282475")).json()
    expect(second).toEqual(first)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    clock += RUIAN_CACHE_TTL_MS + 1
    await app.request("/api/ruian/address/22282475")
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})

describe("helpers", () => {
  it("resolveRuianUpstream prefers explicit, then env, then default", () => {
    expect(
      resolveRuianUpstream({ RUIAN_UPSTREAM_URL: "https://env.test" }, "https://x.test/")
    ).toBe("https://x.test")
    expect(resolveRuianUpstream({ RUIAN_UPSTREAM_URL: " https://env.test/r/ " })).toBe(
      "https://env.test/r"
    )
    expect(resolveRuianUpstream({ RUIAN_UPSTREAM_URL: "  " })).toBe(DEFAULT_RUIAN_UPSTREAM)
    expect(resolveRuianUpstream({})).toBe(DEFAULT_RUIAN_UPSTREAM)
  })

  it("mapSuggestions rejects payloads without polozky", () => {
    expect(mapSuggestions(null)).toBeNull()
    expect(mapSuggestions({ polozky: "x" })).toBeNull()
  })
})
