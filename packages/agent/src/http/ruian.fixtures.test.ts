import { existsSync, readFileSync } from "node:fs"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createAgentApp } from "./app"
import { parseVdpXml } from "./ruian"
import { NO_AGENT } from "./testAgent"

// Raw VDP responses recorded once by apps/server/scripts/record-ruian.ts (D31). These tests run
// offline: the proxy gets a fetch that serves the recordings, and the global fetch throws.

const UPSTREAM = "https://upstream.test/vdp/ruian"

type RuianCase = { id: string; description: string; query: string; kod: number }

const fixtureUrl = (file: string): URL =>
  new URL(`../../test/fixtures/ruian/${file}`, import.meta.url)
const readFixture = (file: string): string => readFileSync(fixtureUrl(file), "utf8")

const cases = JSON.parse(readFixture("cases.json")) as RuianCase[]
const suggestBody = (c: RuianCase): string => readFixture(`${c.id}.suggest.json`)
const detailBody = (c: RuianCase): string => readFixture(`${c.id}.detail.xml`)

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function child(node: unknown, key: string): unknown {
  return isRecord(node) ? node[key] : undefined
}

/** The `AdresniMisto` record of a recorded detail XML. */
function recordOf(c: RuianCase): Record<string, unknown> {
  let node: unknown = parseVdpXml(detailBody(c))
  for (const key of ["VdpExportPrvku", "PrvkyAdresniMisto", "Zaznamy", "AdresniMisto"]) {
    node = child(node, key)
  }
  if (!isRecord(node)) throw new Error(`${c.id}: no AdresniMisto record`)
  return node
}

const EXPECTED: Record<string, unknown> = {
  street: {
    kod: 19153635,
    text: "Údolní 244/53, Stránice, 60200 Brno",
    line1: "Údolní 244/53",
    line2: "Stránice",
    line3: "60200 Brno",
    ulice: "Údolní",
    cisloDomovni: "244",
    cisloOrientacni: "53",
    castObce: "Stránice",
    obec: "Brno",
    psc: "60200",
    okres: "Brno-město",
  },
  "no-street": {
    kod: 79650945,
    text: "Jizerka 1, 46850 Kořenov",
    line1: "Jizerka 1",
    line2: "",
    line3: "46850 Kořenov",
    cisloDomovni: "1",
    castObce: "Jizerka",
    obec: "Kořenov",
    psc: "46850",
    okres: "Jablonec nad Nisou",
  },
  evidencni: {
    kod: 8715793,
    text: "Slupečná č.ev. 1, 38278 Lipno nad Vltavou",
    line1: "Slupečná č.ev. 1",
    line2: "",
    line3: "38278 Lipno nad Vltavou",
    cisloEvidencni: "1",
    castObce: "Slupečná",
    obec: "Lipno nad Vltavou",
    psc: "38278",
    okres: "Český Krumlov",
  },
  letter: {
    kod: 20644914,
    text: "Husova 906/5a, 78401 Litovel",
    line1: "Husova 906/5a",
    line2: "",
    line3: "78401 Litovel",
    ulice: "Husova",
    cisloDomovni: "906",
    cisloOrientacni: "5",
    cisloOrientacniPismeno: "a",
    castObce: "Litovel",
    obec: "Litovel",
    psc: "78401",
    okres: "Olomouc",
  },
  praha: {
    kod: 22282475,
    text: "Na Petřinách 276/10, Veleslavín, 16200 Praha 6",
    line1: "Na Petřinách 276/10",
    line2: "Veleslavín",
    line3: "16200 Praha 6",
    ulice: "Na Petřinách",
    cisloDomovni: "276",
    cisloOrientacni: "10",
    castObce: "Veleslavín",
    obec: "Praha",
    psc: "16200",
  },
  "same-part": {
    kod: 82983941,
    text: "č.p. 16, 46849 Kořenov",
    line1: "č.p. 16",
    line2: "",
    line3: "46849 Kořenov",
    cisloDomovni: "16",
    castObce: "Kořenov",
    obec: "Kořenov",
    psc: "46849",
    okres: "Jablonec nad Nisou",
  },
}

function serveRecordings(input: string | URL | Request): Response {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url
  for (const c of cases) {
    if (url === `${UPSTREAM}/adresnimista/fulltext?adresa=${encodeURIComponent(c.query)}`) {
      return new Response(suggestBody(c), { headers: { "content-type": "application/json" } })
    }
    if (url === `${UPSTREAM}/adresnimista?kodAd=${c.kod}&mediaType=xml`) {
      return new Response(detailBody(c), { headers: { "content-type": "application/xml" } })
    }
  }
  return new Response("not recorded", { status: 404 })
}

function setup() {
  const fetchMock = vi.fn<typeof fetch>(async (input) => serveRecordings(input))
  const app = createAgentApp({
    agent: NO_AGENT,
    ruian: { fetch: fetchMock, upstreamUrl: UPSTREAM },
  })
  return { app, fetchMock }
}

beforeEach(() => {
  vi.stubGlobal("fetch", () => {
    throw new Error("network access is not allowed in fixture tests")
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("recorded RÚIAN fixtures", () => {
  it("has the six cases, each with both recorded responses", () => {
    expect(cases.map((c) => c.id)).toEqual([
      "street",
      "no-street",
      "evidencni",
      "letter",
      "praha",
      "same-part",
    ])
    for (const c of cases) {
      expect(existsSync(fixtureUrl(`${c.id}.suggest.json`))).toBe(true)
      expect(existsSync(fixtureUrl(`${c.id}.detail.xml`))).toBe(true)
    }
  })

  it.each(cases)("suggest returns the recorded item for $id", async (c) => {
    const { app, fetchMock } = setup()
    const res = await app.request(`/api/ruian/suggest?q=${encodeURIComponent(c.query)}`)
    expect(res.status).toBe(200)
    const raw = JSON.parse(suggestBody(c)) as { polozky: { kod: number; nazev: string }[] }
    const nazev = raw.polozky.find((p) => p.kod === c.kod)?.nazev
    expect(nazev).toBeTypeOf("string")
    const body = (await res.json()) as { items: { kod: number; text: string }[] }
    expect(body.items).toContainEqual({ kod: c.kod, text: nazev?.trim() })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it.each(cases)("address maps the recorded detail for $id", async (c) => {
    const { app } = setup()
    const res = await app.request(`/api/ruian/address/${c.kod}`)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(EXPECTED[c.id])
  })

  it("serves nothing that was not recorded", async () => {
    const { app } = setup()
    const res = await app.request("/api/ruian/address/1")
    expect(res.status).toBe(502)
  })
})

describe("UNVERIFIED points of catalog.md C34, checked on the recordings", () => {
  const byId = (id: string): RuianCase => {
    const c = cases.find((x) => x.id === id)
    if (!c) throw new Error(`no case ${id}`)
    return c
  }

  it.each(cases)("$id has Kod, ObecNazev, a 5-digit Psc and TypCislaDomovniho 1|2", (c) => {
    const rec = recordOf(c)
    expect(rec.Kod).toBe(String(c.kod))
    expect(rec.ObecNazev).toBeTypeOf("string")
    expect(rec.Psc).toMatch(/^\d{5}$/)
    expect(["1", "2"]).toContain(rec.TypCislaDomovniho)
    expect(detailBody(c)).not.toContain("CisloEvidencni")
  })

  it("names the street, number and okres elements", () => {
    const rec = recordOf(byId("street"))
    for (const key of ["UliceNazev", "CisloDomovni", "CisloOrientacni", "CastObceNazev"]) {
      expect(rec).toHaveProperty(key)
    }
    expect(rec).toHaveProperty("OkresNazev")
  })

  it("names the orientation letter element", () => {
    expect(recordOf(byId("letter")).CisloOrientacniPismeno).toBe("a")
  })

  it("gives Prague an obvod and no okres", () => {
    const rec = recordOf(byId("praha"))
    expect(rec.ObvodPrahyNazev).toBe("Praha 6")
    expect(rec).not.toHaveProperty("OkresNazev")
  })

  it("marks č.ev. by TypCislaDomovniho 2 with the number in CisloDomovni", () => {
    const rec = recordOf(byId("evidencni"))
    expect(rec.TypCislaDomovniho).toBe("2")
    expect(rec.CisloDomovni).toBe("1")
  })

  it.each(cases)("$id fulltext body has the {polozky, existujiDalsiPolozky} shape", (c) => {
    const raw: unknown = JSON.parse(suggestBody(c))
    expect(isRecord(raw)).toBe(true)
    expect(typeof child(raw, "existujiDalsiPolozky")).toBe("boolean")
    const polozky = child(raw, "polozky")
    expect(Array.isArray(polozky)).toBe(true)
    for (const item of polozky as unknown[]) {
      expect(typeof child(item, "kod")).toBe("number")
      expect(typeof child(item, "nazev")).toBe("string")
    }
  })
})
