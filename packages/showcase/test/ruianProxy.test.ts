/** `/api/ruian` of the showcase's development server, over a fake RÚIAN service. */
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { createServer as createHttpServer } from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { createServer, type ViteDevServer } from "vite"
import { afterAll, beforeAll, expect, it, vi } from "vitest"

const DETAIL = readFileSync(
  resolve(import.meta.dirname, "../../agent/test/fixtures/ruian/praha.detail.xml"),
  "utf8"
)
const SUGGESTION = { kod: 22282475, nazev: "Na Petřinách 276/10, Veleslavín, Praha 6" }

let down = false
const upstream = createHttpServer((req, res) => {
  if (down) {
    res.writeHead(503).end()
  } else if (req.url?.startsWith("/adresnimista/fulltext?")) {
    res.end(JSON.stringify({ polozky: [SUGGESTION], existujiDalsiPolozky: false }))
  } else {
    res.end(DETAIL)
  }
})
const cacheDir = mkdtempSync(join(tmpdir(), "showcase-vite-"))
let vite: ViteDevServer
let base = ""

const portOf = (address: string | AddressInfo | null | undefined): number => {
  if (typeof address !== "object" || address === null) throw new Error("the server has no port")
  return address.port
}

beforeAll(async () => {
  await new Promise<void>((done) => upstream.listen(0, "127.0.0.1", done))
  vi.stubEnv("RUIAN_UPSTREAM_URL", `http://127.0.0.1:${portOf(upstream.address())}`)
  vite = await createServer({
    configFile: resolve(import.meta.dirname, "../vite.config.ts"),
    logLevel: "error",
    cacheDir,
    server: { port: 0, host: "127.0.0.1" },
  })
  await vite.listen()
  base = `http://127.0.0.1:${portOf(vite.httpServer?.address())}/api/ruian`
}, 60_000)

afterAll(async () => {
  vi.unstubAllEnvs()
  await vite?.close()
  await new Promise((done) => upstream.close(done))
  // Vite may still be writing into its cache as it closes (ENOTEMPTY); rmSync retries that.
  rmSync(cacheDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
})

it("answers with the addresses of the service", { timeout: 30_000 }, async () => {
  const found = await fetch(`${base}/suggest?q=${encodeURIComponent("Na Petřinách 276")}`)
  expect(found.status).toBe(200)
  expect(await found.json()).toEqual({
    items: [{ kod: SUGGESTION.kod, text: SUGGESTION.nazev }],
    more: false,
  })
  const address = await fetch(`${base}/address/22282475`)
  expect(await address.json()).toMatchObject({ line1: "Na Petřinách 276/10", obec: "Praha" })
})

it("answers 502 when the service is unavailable", { timeout: 30_000 }, async () => {
  down = true
  const answer = await fetch(`${base}/suggest?q=Ostrava`)
  expect(answer.status).toBe(502)
  expect(answer.headers.get("content-type")).toBe("application/problem+json")
})
