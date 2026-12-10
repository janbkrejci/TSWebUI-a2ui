import { afterEach, describe, expect, it, vi } from "vitest"
import {
  DEFAULT_RUIAN_URL,
  fetchAddress,
  fetchSuggestions,
  normalizeRuianUrl,
  parseAddress,
  parseSuggestions,
} from "./ruianClient"

const ADDRESS = {
  kod: 22282475,
  text: "Na Petřinách 276/10, Veleslavín, 16200 Praha 6",
  line1: "Na Petřinách 276/10",
  line2: "Veleslavín",
  line3: "16200 Praha 6",
  ulice: "Na Petřinách",
  obec: "Praha",
  psc: "16200",
}

const respond = (status: number, body: unknown) =>
  ({ ok: status >= 200 && status < 300, status, json: async () => body }) as Response

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("normalizeRuianUrl", () => {
  it.each([
    [undefined, DEFAULT_RUIAN_URL],
    ["  ", DEFAULT_RUIAN_URL],
    [5, DEFAULT_RUIAN_URL],
    ["/", DEFAULT_RUIAN_URL],
    [" https://x.test/ruian/ ", "https://x.test/ruian"],
    ["/proxy/ruian//", "/proxy/ruian"],
  ])("%j → %s", (value, expected) => {
    expect(normalizeRuianUrl(value)).toBe(expected)
  })
})

describe("parseSuggestions", () => {
  it("keeps items with a positive integer kod and a text", () => {
    expect(
      parseSuggestions({
        items: [
          { kod: 1, text: "A" },
          { kod: 0, text: "zero" },
          { kod: 1.5, text: "fraction" },
          { kod: "2", text: "string kod" },
          { kod: 3, text: "" },
          null,
          { kod: 4, text: "B", extra: true },
        ],
        more: false,
      })
    ).toEqual([
      { kod: 1, text: "A" },
      { kod: 4, text: "B" },
    ])
  })

  it.each([null, [], {}, { items: "x" }, "x"])("rejects %j", (json) => {
    expect(parseSuggestions(json)).toBeNull()
  })
})

describe("parseAddress", () => {
  it("copies the known keys only", () => {
    expect(parseAddress({ ...ADDRESS, okres: 5, evil: "<b>" })).toEqual(ADDRESS)
  })

  it.each([
    null,
    [],
    { ...ADDRESS, kod: -1 },
    { ...ADDRESS, kod: "22282475" },
    { ...ADDRESS, line3: undefined },
    { ...ADDRESS, psc: 16200 },
  ])("rejects a bad shape %#", (json) => {
    expect(parseAddress(json)).toBeNull()
  })
})

describe("fetchSuggestions and fetchAddress", () => {
  it("encodes the query and sends Accept: application/json", async () => {
    const fetchMock = vi.fn(async () => respond(200, { items: [{ kod: 1, text: "A" }] }))
    vi.stubGlobal("fetch", fetchMock)
    const result = await fetchSuggestions("/api/ruian", "Na P&q=1", new AbortController().signal)
    expect(result).toEqual({ ok: true, value: [{ kod: 1, text: "A" }] })
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/ruian/suggest?q=Na%20P%26q%3D1",
      expect.objectContaining({ headers: { Accept: "application/json" } })
    )
  })

  it.each([
    [404, {}, "notFound"],
    [500, {}, "unavailable"],
    [502, { error: "upstream" }, "unavailable"],
    [200, { nope: true }, "unavailable"],
  ])("status %i → %s", async (status, body, reason) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => respond(status, body))
    )
    expect(await fetchSuggestions("/r", "abc", new AbortController().signal)).toEqual({
      ok: false,
      reason,
    })
  })

  it("maps a network error to unavailable and an abort to aborted", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch")
      })
    )
    expect(await fetchSuggestions("/r", "abc", new AbortController().signal)).toEqual({
      ok: false,
      reason: "unavailable",
    })
    const controller = new AbortController()
    controller.abort()
    expect(await fetchSuggestions("/r", "abc", controller.signal)).toEqual({
      ok: false,
      reason: "aborted",
    })
  })

  it("fetchAddress narrows the detail and refuses a bad kod without fetching (B35)", async () => {
    const fetchMock = vi.fn(async () => respond(200, ADDRESS))
    vi.stubGlobal("fetch", fetchMock)
    expect(await fetchAddress("/r", 22282475, new AbortController().signal)).toEqual({
      ok: true,
      value: ADDRESS,
    })
    expect(fetchMock).toHaveBeenCalledWith("/r/address/22282475", expect.anything())
    fetchMock.mockClear()
    for (const kod of [0, -1, 1.5, Number.NaN, 2 ** 60]) {
      expect(await fetchAddress("/r", kod, new AbortController().signal)).toEqual({
        ok: false,
        reason: "unavailable",
      })
    }
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
