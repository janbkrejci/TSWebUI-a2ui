/**
 * Compares the look of every component example with another checkout, in light and dark mode: builds
 * the showcase of both, opens each example in both and compares the pixels. For changes that must not
 * change the look. Not part of `verify`.
 *
 *   mkdir /tmp/base && git archive main | tar -x -C /tmp/base
 *   (cd /tmp/base && corepack pnpm install --frozen-lockfile)
 *   bun packages/showcase/e2e/compare.ts /tmp/base [outDir]        (from the repo root)
 *
 * Prints the examples that differ and exits 1 when there are any; outDir (default: a temp directory)
 * gets `<name>-base.png`, `-new.png` and `-diff.png` of each.
 */
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type BrowserContext, chromium, type Page } from "@playwright/test"
import { type PreviewServer, preview } from "vite"
import { listComponentFolders } from "../../schemas/src/discover.node"

const ROOT = resolve(import.meta.dirname, "..")
const COMPONENTS = resolve(ROOT, "../schemas/src/components")
const CONTENT = '[data-a2ui-surface] *, [data-slot="window"], [data-sonner-toast]'

const baseCheckout = process.argv[2]
if (baseCheckout === undefined) {
  console.error("usage: bun packages/showcase/e2e/compare.ts <baseCheckout> [outDir]")
  process.exit(2)
}
const outDir = resolve(process.argv[3] ?? mkdtempSync(join(tmpdir(), "showcase-compare-")))
mkdirSync(outDir, { recursive: true })

const temporary: string[] = []
const servers: PreviewServer[] = []

/** Builds the showcase in `root` and serves it; returns its address. */
async function serve(root: string): Promise<string> {
  const site = mkdtempSync(join(tmpdir(), "showcase-compare-site-"))
  temporary.push(site)
  // Each checkout builds with its own Vite and configuration.
  const options = ["build", "--logLevel", "error", "--emptyOutDir", "--outDir", site]
  execFileSync(join(root, "node_modules/.bin/vite"), options, { cwd: root, stdio: "inherit" })
  const server = await preview({
    configFile: false,
    root,
    appType: "mpa",
    logLevel: "error",
    build: { outDir: site },
    preview: { port: 0, host: "127.0.0.1" },
  })
  servers.push(server)
  const address = server.httpServer.address()
  if (address === null || typeof address === "string") throw new Error("no preview port")
  return `http://127.0.0.1:${address.port}`
}

async function openPage(context: BrowserContext): Promise<Page> {
  await context.route(
    (url) => url.protocol.startsWith("http") && url.hostname !== "127.0.0.1",
    (route) => route.fulfill({ status: 200, body: "" })
  )
  const page = await context.newPage()
  // The timers run, only the date stands still.
  await page.clock.setFixedTime(new Date("2026-06-15T10:00:00Z"))
  return page
}

async function shoot(page: Page, url: string): Promise<Buffer> {
  await page.goto(url, { waitUntil: "networkidle" })
  await page.locator(CONTENT).first().waitFor({ state: "attached", timeout: 15_000 })
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  const options = { animations: "disabled", caret: "hide" } as const
  // Until two shots in a row are the same: lazy parts and transitions driven by scripts are done.
  let last = await page.screenshot(options)
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(150)
    const next = await page.screenshot(options)
    if (next.equals(last)) break
    last = next
  }
  return last
}

/** The number of different pixels, and a picture that marks them. */
async function difference(
  page: Page,
  a: Buffer,
  b: Buffer
): Promise<{ readonly pixels: number; readonly image: Buffer }> {
  const result = await page.evaluate(
    async (sources) => {
      const [first, second] = await Promise.all(
        sources.map(async (source) => {
          const image = new Image()
          image.src = `data:image/png;base64,${source}`
          await image.decode()
          const canvas = document.createElement("canvas")
          canvas.width = image.width
          canvas.height = image.height
          const context = canvas.getContext("2d")
          if (context === null) throw new Error("no canvas")
          context.drawImage(image, 0, 0)
          return { canvas, context, data: context.getImageData(0, 0, image.width, image.height) }
        })
      )
      if (first === undefined || second === undefined) throw new Error("no image")
      let pixels = 0
      const { data } = second.data
      for (let i = 0; i < data.length; i += 4) {
        const same = [0, 1, 2].every((c) => data[i + c] === first.data.data[i + c])
        if (!same) pixels += 1
        data.set(same ? [245, 245, 245, 255] : [255, 0, 0, 255], i)
      }
      second.context.putImageData(second.data, 0, 0)
      return { pixels, url: second.canvas.toDataURL("image/png") }
    },
    [a.toString("base64"), b.toString("base64")]
  )
  return { pixels: result.pixels, image: Buffer.from(result.url.split(",")[1] ?? "", "base64") }
}

const components = (await listComponentFolders(COMPONENTS))
  .filter((name) => !name.startsWith("_"))
  .sort()
const pages = components.flatMap((component) =>
  readdirSync(join(COMPONENTS, component, "examples"))
    .filter((file) => file.endsWith(".json"))
    .map((file) => ({ component, example: file.replace(/\.json$/, "") }))
)

let different = 0
let compared = 0
const browser = await chromium.launch({ channel: "chrome", headless: true })
try {
  const base = await serve(resolve(baseCheckout, "packages/showcase"))
  const current = await serve(ROOT)
  for (const theme of ["light", "dark"] as const) {
    const context = await browser.newContext({
      locale: "en-GB",
      timezoneId: "UTC",
      colorScheme: theme,
      reducedMotion: "reduce",
      viewport: { width: 1280, height: 900 },
    })
    const [before, after] = [await openPage(context), await openPage(context)]
    const compare = async (name: string, path: string): Promise<void> => {
      const a = await shoot(before, base + path)
      const b = await shoot(after, current + path)
      compared += 1
      if (a.equals(b)) return
      const { pixels, image } = await difference(after, a, b)
      if (pixels === 0) return
      different += 1
      console.log(`${name} ${theme} ${pixels}`)
      const file = join(outDir, `${name.replace(" ", "-")}-${theme}`)
      writeFileSync(`${file}-base.png`, a)
      writeFileSync(`${file}-new.png`, b)
      writeFileSync(`${file}-diff.png`, image)
    }
    await compare("overview", "/")
    for (const { component, example } of pages) {
      const query = new URLSearchParams({ component, example, theme, lang: "en" })
      await compare(`${component} ${example}`, `/example.html?${query}`)
    }
    await context.close()
  }
} finally {
  await browser.close()
  for (const server of servers) await server.close()
  for (const dir of temporary) rmSync(dir, { recursive: true, force: true })
}
console.log(`${compared} pages compared, ${different} differ; images: ${outDir}`)
process.exit(different === 0 ? 0 : 1)
