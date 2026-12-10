import { describe, expect, it } from "vitest"
import { type AddressParts, buildAddress, formatAddressLines, mapVdpAddress } from "./address"

const petriny: AddressParts = {
  ulice: "Na Petřinách",
  cisloDomovni: "276",
  cisloOrientacni: "10",
  castObce: "Veleslavín",
  obec: "Praha",
  psc: "16200",
  obvodPrahy: "Praha 6",
}
const { obvodPrahy: _omit, ...petrinyNoObvod } = petriny

type Row = [string, AddressParts, string, string, string, string]

const rows: Row[] = [
  [
    "street + č.p. + č.o. (Praha s obvodem)",
    petriny,
    "Na Petřinách 276/10",
    "Veleslavín",
    "16200 Praha 6",
    "Na Petřinách 276/10, Veleslavín, 16200 Praha 6",
  ],
  [
    "street, no č.o.",
    { ulice: "Hlavní", cisloDomovni: "15", castObce: "Lhota", obec: "Lhota", psc: "25001" },
    "Hlavní 15",
    "",
    "25001 Lhota",
    "Hlavní 15, 25001 Lhota",
  ],
  [
    "no street, č.p.",
    { cisloDomovni: "12", castObce: "Kamenice", obec: "Kamenice", psc: "25168" },
    "č.p. 12",
    "",
    "25168 Kamenice",
    "č.p. 12, 25168 Kamenice",
  ],
  [
    "no street, č.ev.",
    { cisloEvidencni: "5", castObce: "Ostrov", obec: "Hradec", psc: "58301" },
    "Ostrov č.ev. 5",
    "",
    "58301 Hradec",
    "Ostrov č.ev. 5, 58301 Hradec",
  ],
  [
    "street + č.ev. + č.o.",
    {
      ulice: "Dlouhá",
      cisloEvidencni: "7",
      cisloOrientacni: "3",
      castObce: "Ostrov",
      obec: "Hradec",
      psc: "58301",
    },
    "Dlouhá č.ev. 7/3",
    "Ostrov",
    "58301 Hradec",
    "Dlouhá č.ev. 7/3, Ostrov, 58301 Hradec",
  ],
  [
    "orientation letter (B36)",
    {
      ulice: "Hlavní",
      cisloDomovni: "1500",
      cisloOrientacni: "12",
      cisloOrientacniPismeno: "a",
      castObce: "Lhota",
      obec: "Lhota",
      psc: "25001",
    },
    "Hlavní 1500/12a",
    "",
    "25001 Lhota",
    "Hlavní 1500/12a, 25001 Lhota",
  ],
  [
    "letter without č.o. is ignored",
    {
      cisloDomovni: "8",
      cisloOrientacniPismeno: "b",
      castObce: "Lhota",
      obec: "Lhota",
      psc: "25001",
    },
    "č.p. 8",
    "",
    "25001 Lhota",
    "č.p. 8, 25001 Lhota",
  ],
  [
    "Prague without obvod",
    petrinyNoObvod,
    "Na Petřinách 276/10",
    "Veleslavín",
    "16200 Praha",
    "Na Petřinách 276/10, Veleslavín, 16200 Praha",
  ],
  [
    "trims inputs",
    { ulice: "  Hlavní ", cisloDomovni: " 15 ", castObce: " ", obec: " Lhota ", psc: " 25001 " },
    "Hlavní 15",
    "",
    "25001 Lhota",
    "Hlavní 15, 25001 Lhota",
  ],
  ["missing parts", { obec: "Praha", psc: "" }, "", "", "Praha", "Praha"],
  [
    "no street, část ≠ obec, č.o.",
    { cisloDomovni: "5", cisloOrientacni: "2", castObce: "Lhota", obec: "Hradec", psc: "58301" },
    "Lhota 5/2",
    "",
    "58301 Hradec",
    "Lhota 5/2, 58301 Hradec",
  ],
  [
    "část obce equal to obec after trim",
    { ulice: "Hlavní", cisloDomovni: "3", castObce: " Lhota ", obec: "Lhota", psc: "25001" },
    "Hlavní 3",
    "",
    "25001 Lhota",
    "Hlavní 3, 25001 Lhota",
  ],
]

// Examples from Vyhláška 359/2011 Sb., Příloha č. 1.
const decreeRows: Row[] = [
  [
    "decree: Studentská 1903/14a, Dejvice, Praha 6",
    {
      ulice: "Studentská",
      cisloDomovni: "1903",
      cisloOrientacni: "14",
      cisloOrientacniPismeno: "a",
      castObce: "Dejvice",
      obec: "Praha",
      psc: "16000",
      obvodPrahy: "Praha 6",
    },
    "Studentská 1903/14a",
    "Dejvice",
    "16000 Praha 6",
    "Studentská 1903/14a, Dejvice, 16000 Praha 6",
  ],
  [
    "decree: Koliště č.ev. 1, Brno-město",
    { ulice: "Koliště", cisloEvidencni: "1", castObce: "Brno-město", obec: "Brno", psc: "60200" },
    "Koliště č.ev. 1",
    "Brno-město",
    "60200 Brno",
    "Koliště č.ev. 1, Brno-město, 60200 Brno",
  ],
  [
    "decree: Lhenická 1120/1, České Budějovice 2",
    {
      ulice: "Lhenická",
      cisloDomovni: "1120",
      cisloOrientacni: "1",
      castObce: "České Budějovice 2",
      obec: "České Budějovice",
      psc: "37005",
    },
    "Lhenická 1120/1",
    "České Budějovice 2",
    "37005 České Budějovice",
    "Lhenická 1120/1, České Budějovice 2, 37005 České Budějovice",
  ],
  [
    "decree: Žamberecká 339, Vamberk (část = obec)",
    {
      ulice: "Žamberecká",
      cisloDomovni: "339",
      castObce: "Vamberk",
      obec: "Vamberk",
      psc: "51601",
    },
    "Žamberecká 339",
    "",
    "51601 Vamberk",
    "Žamberecká 339, 51601 Vamberk",
  ],
  [
    "decree: Dolní Adršpach 13 (no street)",
    { cisloDomovni: "13", castObce: "Dolní Adršpach", obec: "Adršpach", psc: "54957" },
    "Dolní Adršpach 13",
    "",
    "54957 Adršpach",
    "Dolní Adršpach 13, 54957 Adršpach",
  ],
  [
    "decree: č.p. 111, Praskačka (no street, část = obec)",
    { cisloDomovni: "111", castObce: "Praskačka", obec: "Praskačka", psc: "50333" },
    "č.p. 111",
    "",
    "50333 Praskačka",
    "č.p. 111, 50333 Praskačka",
  ],
]

describe("formatAddressLines", () => {
  it.each([...rows, ...decreeRows])("%s", (_name, parts, line1, line2, line3, text) => {
    expect(formatAddressLines(parts)).toEqual({ line1, line2, line3, text })
  })
})

describe("buildAddress", () => {
  it("builds the full Address without obvodPrahy or undefined keys", () => {
    const result = buildAddress(22282475, { ...petriny, okres: undefined })
    expect(result).toEqual({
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
    })
    expect("obvodPrahy" in result).toBe(false)
    expect("okres" in result).toBe(false)
    expect(Object.values(result).every((v) => v !== undefined)).toBe(true)
  })
})

// Hand-written fast-xml-parser output (removeNSPrefix) derived from the RU proxy_server.js element
// names and architecture.md §9.4. The recorded live VDP responses live in
// packages/agent/test/fixtures/ruian/ and are tested by packages/agent/src/http/ruian.fixtures.test.ts.
const record = {
  Kod: 22282475,
  TypCislaDomovniho: 1,
  CisloDomovni: 276,
  CisloOrientacni: 10,
  CastObceKod: 400297,
  CastObceNazev: "Veleslavín",
  UliceKod: 461130,
  UliceNazev: "Na Petřinách",
  ObecKod: 554782,
  ObecNazev: "Praha",
  Psc: 16200,
  ObvodPrahyKod: 46,
  ObvodPrahyNazev: "Praha 6",
  MomcKod: 500186,
  MomcNazev: "Praha 6",
  VolebniOkrsekKod: 1,
  VolebniOkrsekCislo: 6001,
}

function wrap(adresniMisto: unknown): unknown {
  return {
    "?xml": { "@_version": "1.0", "@_encoding": "UTF-8" },
    VdpExportPrvku: {
      // A header Kod before the record: the duplicate-tag trap from B37.
      Hlavicka: { Kod: 999 },
      PrvkyAdresniMisto: { Zaznamy: { AdresniMisto: adresniMisto } },
    },
  }
}

const expected = {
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
}

describe("mapVdpAddress", () => {
  it("maps the fixture record", () => {
    expect(mapVdpAddress(wrap(record))).toEqual(expected)
  })

  it("maps TypCislaDomovniho 2 to č.ev.", () => {
    const { UliceNazev: _u, UliceKod: _k, ...rest } = record
    const result = mapVdpAddress(
      wrap({ ...rest, TypCislaDomovniho: 2, CisloDomovni: 5, CisloOrientacni: undefined })
    )
    expect(result?.cisloEvidencni).toBe("5")
    expect(result && "cisloDomovni" in result).toBe(false)
    // No street and Veleslavín ≠ Praha: the část obce precedes the number (decree §6 odst. 3).
    expect(result?.line1).toBe("Veleslavín č.ev. 5")
  })

  it("ignores a CisloEvidencni element (VDP has none)", () => {
    const result = mapVdpAddress(wrap({ ...record, CisloEvidencni: 44 }))
    expect(result && "cisloEvidencni" in result).toBe(false)
    expect(result?.line1).toBe("Na Petřinách 276/10")
  })

  it("maps the orientation letter and okres", () => {
    const result = mapVdpAddress(
      wrap({ ...record, CisloOrientacniPismeno: "a", OkresNazev: "Praha-východ" })
    )
    expect(result?.cisloOrientacniPismeno).toBe("a")
    expect(result?.okres).toBe("Praha-východ")
    expect(result?.line1).toBe("Na Petřinách 276/10a")
  })

  it("takes the first record when AdresniMisto is an array", () => {
    expect(mapVdpAddress(wrap([record, { ...record, Kod: 11111111 }]))?.kod).toBe(22282475)
  })

  it("reads values wrapped with attributes", () => {
    const result = mapVdpAddress(
      wrap({ ...record, UliceNazev: { "#text": "Hlavní", "@_lang": "cs" } })
    )
    expect(result?.ulice).toBe("Hlavní")
    expect(result?.line1).toBe("Hlavní 276/10")
  })

  it("ignores a nested child's Kod", () => {
    expect(mapVdpAddress(wrap({ Ulice: { Kod: 1 }, ...record }))).toEqual(expected)
  })

  it("takes the first value of a duplicated tag", () => {
    expect(mapVdpAddress(wrap({ ...record, Kod: [22282475, 999] }))?.kod).toBe(22282475)
  })

  const { Kod: _kod, ...noKod } = record
  const { ObecNazev: _obec, ...noObec } = record
  it.each([
    ["null", null],
    ["a string", "text"],
    ["an empty object", {}],
    ["a record without Kod", wrap(noKod)],
    ["a non-numeric Kod", wrap({ ...record, Kod: "abc" })],
    ["a zero Kod", wrap({ ...record, Kod: 0 })],
    ["a record without ObecNazev", wrap(noObec)],
  ])("returns null for %s", (_name, input) => {
    expect(mapVdpAddress(input)).toBeNull()
  })
})
