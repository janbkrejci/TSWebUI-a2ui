/** The server side of the examples, answered in the page: file uploads and RÚIAN addresses. */
import type { UploadService } from "@tswebui/catalog/runtime/upload"

/** Keeps the file in the page: its URL is an object URL. */
export const localUploads: UploadService = {
  async upload(file, options) {
    options?.onProgress?.({ loaded: file.size, total: file.size, fraction: 1 })
    const url = URL.createObjectURL(file)
    return { id: url, name: file.name, size: file.size, type: file.type, url }
  },
}

const address = (kod: number, ulice: string, cislo: string, castObce: string, mesto: string) => {
  const [psc = "", ...obec] = mesto.split(" ")
  const line1 = `${ulice} ${cislo}`
  return {
    kod,
    text: `${line1}, ${castObce}, ${mesto}`,
    line1,
    line2: castObce,
    line3: mesto,
    ulice,
    cisloDomovni: cislo,
    castObce,
    obec: obec.join(" "),
    psc,
  }
}

const ADDRESSES = [
  address(1, "Dlouhá", "12", "Staré Město", "11000 Praha"),
  address(2, "Masarykova", "34", "Brno-město", "60200 Brno"),
  address(3, "Nádražní", "56", "Přívoz", "70200 Ostrava"),
  {
    ...address(22282475, "Na Petřinách", "276/10", "Veleslavín", "16200 Praha 6"),
    cisloDomovni: "276",
    cisloOrientacni: "10",
    obec: "Praha",
    okres: "Hlavní město Praha",
  },
]

/** Without case and diacritics, so "Dlouha" finds "Dlouhá". */
const plain = (text: string): string => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()

/** The sample addresses whose text has every word of the query. */
function suggestions(query: string): { kod: number; text: string }[] {
  const words = plain(query).split(/\s+/)
  return ADDRESSES.filter(({ text }) => words.every((word) => plain(text).includes(word))).map(
    ({ kod, text }) => ({ kod, text })
  )
}

/** The answer to a RÚIAN proxy URL from the sample addresses; undefined elsewhere. */
export function ruianAnswer(url: URL): unknown {
  const match = /\/api\/ruian\/(?:suggest|address\/(\d+))$/.exec(url.pathname)
  if (match === null) return undefined
  if (match[1] === undefined) return { items: suggestions(url.searchParams.get("q") ?? "") }
  return ADDRESSES.find(({ kod }) => kod === Number(match[1]))
}

/** Answers the RÚIAN requests of this document, which AddressAutocomplete sends with `fetch`. */
export function installRuian(): void {
  const fetchFromNetwork = window.fetch.bind(window)
  window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href)
    const answer = ruianAnswer(url)
    return answer === undefined ? fetchFromNetwork(input, init) : Response.json(answer)
  }
}
