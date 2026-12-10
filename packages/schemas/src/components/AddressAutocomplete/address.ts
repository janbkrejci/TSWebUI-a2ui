/** RÚIAN address, catalog.md C34. Wire value of AddressAutocomplete. */
export type Address = {
  kod: number
  text: string
  line1: string
  line2: string
  line3: string
  ulice?: string
  cisloDomovni?: string
  cisloOrientacni?: string
  cisloOrientacniPismeno?: string
  cisloEvidencni?: string
  castObce?: string
  obec: string
  psc: string
  okres?: string
}

/** Structured parts the formatter needs (Address without the derived fields), plus the Prague district. */
export type AddressParts = Omit<Address, "kod" | "text" | "line1" | "line2" | "line3"> & {
  /** `ObvodPrahyNazev`, e.g. "Praha 6"; only present for Prague addresses. Not part of Address. */
  obvodPrahy?: string
}

/** The formatted lines of an address and their single-line join. */
export type AddressLines = Pick<Address, "line1" | "line2" | "line3" | "text">

const OPTIONAL_KEYS = [
  "ulice",
  "cisloDomovni",
  "cisloOrientacni",
  "cisloOrientacniPismeno",
  "cisloEvidencni",
  "castObce",
  "okres",
] as const

function clean(value: string | undefined): string {
  return value?.trim() ?? ""
}

/**
 * Formats address lines per Vyhláška 359/2011 Sb. §6 and Příloha č. 1 (port of RU
 * `displayAddressData`), including the orientation-number letter (B36) and the Prague district in
 * place of the obec name.
 *
 * - §6 odst. 4: the část obce is shown only when it differs from the obec.
 * - §6 odst. 3: without a street, the number follows the část obce name (`Dolní Adršpach 13`);
 *   `č.p. N` appears only when neither a street nor a část obce is shown. `č.ev.` is always written.
 * - Prague: the decree names the katastrální území on line 2; VDP has no such element, so
 *   `CastObceNazev` stands in for it (the Prague části obce match the k.ú. names).
 * - PSČ is written as 5 digits without a space (`16200 Praha 6`).
 */
export function formatAddressLines(parts: AddressParts): AddressLines {
  const ulice = clean(parts.ulice)
  const cisloDomovni = clean(parts.cisloDomovni)
  const cisloEvidencni = clean(parts.cisloEvidencni)
  const cisloOrientacni = clean(parts.cisloOrientacni)
  const pismeno = clean(parts.cisloOrientacniPismeno)
  const castObce = clean(parts.castObce)
  const obec = clean(parts.obec)
  const psc = clean(parts.psc)
  const obvodPrahy = clean(parts.obvodPrahy)

  const showPart = castObce !== "" && castObce !== obec
  const number = cisloEvidencni ? `č.ev. ${cisloEvidencni}` : cisloDomovni
  const suffix = cisloOrientacni ? `/${cisloOrientacni}${pismeno}` : ""

  let line1: string
  let line2 = ""
  if (ulice) {
    line1 = [ulice, number].filter(Boolean).join(" ") + suffix
    if (showPart) line2 = castObce
  } else if (showPart) {
    line1 = [castObce, number].filter(Boolean).join(" ") + suffix
  } else {
    const bare = cisloEvidencni ? number : cisloDomovni ? `č.p. ${cisloDomovni}` : ""
    line1 = bare + suffix
  }
  const line3 = [psc, obvodPrahy || obec].filter(Boolean).join(" ")
  const text = [line1, line2, line3].filter(Boolean).join(", ")
  return { line1, line2, line3, text }
}

/** Builds an Address from its code and parts; drops `obvodPrahy` and undefined keys. */
export function buildAddress(kod: number, parts: AddressParts): Address {
  const address: Address = { kod, obec: parts.obec, psc: parts.psc, ...formatAddressLines(parts) }
  for (const key of OPTIONAL_KEYS) {
    const value = parts[key]
    if (value !== undefined) address[key] = value
  }
  return address
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/** Depth-first search for the first `AdresniMisto` element, in document order. */
function findRecord(node: unknown): Record<string, unknown> | null {
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findRecord(item)
      if (found) return found
    }
    return null
  }
  if (!isRecord(node)) return null
  for (const [key, value] of Object.entries(node)) {
    if (key === "AdresniMisto") {
      if (isRecord(value)) return value
      if (Array.isArray(value)) {
        const first = value.find(isRecord)
        if (first) return first
      }
    }
    const found = findRecord(value)
    if (found) return found
  }
  return null
}

function readText(value: unknown): string | undefined {
  let text: string | undefined
  if (typeof value === "string") text = value.trim()
  else if (typeof value === "number") text = Number.isFinite(value) ? String(value) : undefined
  else if (typeof value === "bigint") text = String(value)
  else if (Array.isArray(value)) return readText(value[0])
  else if (isRecord(value) && "#text" in value) return readText(value["#text"])
  return text ? text : undefined
}

/**
 * Maps a parsed VDP detail XML (fast-xml-parser output, namespace prefixes removed) to an Address.
 * Reads only the direct children of the first `AdresniMisto` record (B37). Returns null when no
 * valid record is found.
 */
export function mapVdpAddress(xmlObject: unknown): Address | null {
  const rec = findRecord(xmlObject)
  if (!rec) return null
  const kod = Number(readText(rec.Kod))
  if (!Number.isSafeInteger(kod) || kod <= 0) return null
  const obec = readText(rec.ObecNazev)
  if (obec === undefined) return null

  // TypCislaDomovniho: 1 = číslo popisné, 2 = číslo evidenční; VDP has no CisloEvidencni element,
  // a č.ev. sits in CisloDomovni (verified against the recorded fixtures in
  // packages/agent/test/fixtures/ruian/).
  const evidencni = readText(rec.TypCislaDomovniho) === "2"
  const cisloDomovni = readText(rec.CisloDomovni)
  return buildAddress(kod, {
    ulice: readText(rec.UliceNazev),
    cisloDomovni: evidencni ? undefined : cisloDomovni,
    cisloOrientacni: readText(rec.CisloOrientacni),
    cisloOrientacniPismeno: readText(rec.CisloOrientacniPismeno),
    cisloEvidencni: evidencni ? cisloDomovni : undefined,
    castObce: readText(rec.CastObceNazev),
    obec,
    psc: readText(rec.Psc) ?? "",
    okres: readText(rec.OkresNazev),
    obvodPrahy: readText(rec.ObvodPrahyNazev),
  })
}
