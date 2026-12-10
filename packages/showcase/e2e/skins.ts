/**
 * Browser proof of the skins (KD4). Not part of `verify`.
 *
 *   bun packages/showcase/e2e/skins.ts [outDir]        (from the repo root)
 *
 * 1. The agent of an app without a TopBar switches the skin while a dialog and a list in it are open:
 *    everything changes, nothing closes, no typed text is lost and the page does not reload.
 * 2. The last skin is there before any script of the app runs, in light and dark.
 * 3. The showcase switches its skin, with a live example in the page and one in a frame, in cs and en.
 *    Its list names the skins in the language of the page.
 * 4. Surfaces (DD1): in the default look and every skin, light and dark, the page background
 *    (`canvas`) differs from a surface Card and from the TopBar.
 *
 * Exits 1 on a failed check or a console error. Screenshots go to outDir (default: a temp directory).
 */
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import {
  type Browser,
  type BrowserContext,
  chromium,
  type Locator,
  type Page,
} from "@playwright/test"
import { createServer, type ViteDevServer } from "vite"
import { skinName } from "../../schemas/src/skin/name"
import { DEFAULT_SKIN } from "../../schemas/src/skin/tokens"
import { hlinik } from "../../schemas/src/skins/hlinik"
import { tabule } from "../../schemas/src/skins/tabule"
import mlzina from "../src/skins/mlzina.json" with { type: "json" }
import ruda from "../src/skins/ruda.json" with { type: "json" }

const ROOT = resolve(import.meta.dirname, "..")
/** `mlzina` stays last: `checkPrepaint` expects it. */
const SKINS = [ruda, tabule, hlinik, mlzina]
const outDir = resolve(process.argv[2] ?? mkdtempSync(join(tmpdir(), "showcase-skins-")))

const problems: string[] = []
let where = ""
const problem = (text: string): void => {
  problems.push(text)
  console.error(`FAIL  ${where}: ${text}`)
}
const check = (ok: boolean, text: string): void => {
  if (!ok) problem(text)
}

async function open(context: BrowserContext, url: string): Promise<Page> {
  const page = await context.newPage()
  page.on("console", (message) => {
    if (["error", "warning"].includes(message.type())) problem(`console: ${message.text()}`)
  })
  page.on("pageerror", (error) => problem(`page error: ${error.message}`))
  await page.goto(url)
  return page
}

/** The computed look of an element, once its colour transition is over. */
async function lookOf(element: Locator): Promise<{ color: string; font: string; radius: string }> {
  await element.page().waitForTimeout(300)
  return element.evaluate((node) => {
    const style = getComputedStyle(node)
    return {
      color: `${style.backgroundColor} ${style.color}`,
      font: style.fontFamily,
      radius: style.borderTopLeftRadius,
    }
  })
}

const skinVariables = (page: Page): Promise<string[]> =>
  page.locator("html").evaluate((html) => [...html.style].filter((name) => name.startsWith("--")))

/** 1. */
async function checkOpenDialog(context: BrowserContext, base: string): Promise<void> {
  where = "open dialog"
  const page = await open(context, `${base}/e2e/skins.html`)
  const note = page.getByLabel("Note")
  const customer = page.getByLabel("Customer")
  await note.fill("a draft")
  await page.getByRole("button", { name: "Open" }).click()
  await customer.fill("half a name")
  await page.getByRole("combobox").click()
  const parts = {
    page: page.locator("body"),
    dialog: page.locator('[data-slot="modal-panel"]'),
    list: page.locator('[role="listbox"]'),
  }
  await parts.list.waitFor()
  await page.evaluate(() => Object.assign(window, { marker: true }))

  const seen = new Set<string>()
  for (const skin of [DEFAULT_SKIN, ...SKINS]) {
    const name = typeof skin === "string" ? skin : skin.id
    where = `open dialog, ${name}`
    await page.evaluate((json) => window.pushSkin(JSON.parse(json)), JSON.stringify(skin))
    for (const [part, element] of Object.entries(parts)) {
      const { color, font, radius } = await lookOf(element)
      for (const value of [color, font, ...(part === "page" ? [] : [radius])]) {
        check(!seen.has(`${part} ${value}`), `the ${part} keeps ${value}`)
        seen.add(`${part} ${value}`)
      }
    }
    check((await customer.inputValue()) === "half a name", "the text in the dialog is lost")
    check((await note.inputValue()) === "a draft", "the text on the page is lost")
    for (const mode of ["dark", "light"] as const) {
      await page.emulateMedia({ colorScheme: mode })
      await page.waitForTimeout(300)
      await page.screenshot({ path: join(outDir, `dialog-${name}-${mode}.png`) })
    }
  }
  check(await page.evaluate(() => "marker" in window), "the page was reloaded")
  await page.close()
}

/** 2. The page still has the last skin of 1. */
async function checkPrepaint(context: BrowserContext, base: string): Promise<void> {
  await context.route("**/skinsPage.tsx", (route) =>
    route.fulfill({ contentType: "text/javascript", body: "" })
  )
  for (const mode of ["light", "dark"] as const) {
    where = `before the app, ${mode}`
    const page = await open(context, `${base}/e2e/skins.html`)
    await page.evaluate((theme) => localStorage.setItem("tswebui-a2ui:theme", theme), mode)
    await page.reload()
    const primary = await page
      .locator("html")
      .evaluate((html) => html.style.getPropertyValue("--primary"))
    check(primary === mlzina[mode].primary, `--primary is "${primary}"`)
    await page.close()
  }
}

/** Switches the skins while the example of `name` holds a typed text. */
async function checkExampleSkins(page: Page, picker: Locator, name: string): Promise<void> {
  const whereBefore = where
  const example = name === "TopBar" ? page.frameLocator("iframe").locator("body") : null
  const input = (example ?? page.locator("[data-showcase-example]")).locator("input").first()
  await input.fill("a draft")
  const bodies = [page.locator("body"), ...(example === null ? [] : [example])]
  const initial = await Promise.all(bodies.map(lookOf))

  for (const skin of SKINS) {
    where = `${whereBefore}, ${name}, ${skin.id}`
    await picker.selectOption(skin.id)
    for (const body of bodies) {
      const { font } = await lookOf(body)
      check(font.includes(skin.fonts?.sans?.[0] ?? "?"), `the font is ${font}`)
    }
    check((await input.inputValue()) === "a draft", "the example lost its text")
  }
  where = `${whereBefore}, ${name}, default`
  await picker.selectOption("")
  check(
    JSON.stringify(await Promise.all(bodies.map(lookOf))) === JSON.stringify(initial),
    "the default look is not back"
  )
  check((await skinVariables(page)).length === 0, "variables of the skin are left")
  check((await input.inputValue()) === "a draft", "the example lost its text")
  where = whereBefore
}

/** The list names the skins in the language of the page and keeps the choice when it changes. */
async function checkNames(page: Page, lang: "cs" | "en"): Promise<void> {
  const picker = page.locator("select", { has: page.locator(`option[value="${tabule.id}"]`) })
  await picker.selectOption(tabule.id)
  for (const shown of [lang, lang === "cs" ? "en" : "cs"] as const) {
    if (shown !== lang) {
      await page.locator('[data-slot="top-bar-locale-toggle"]').click()
      await page.locator(`[role="menuitemradio"][lang="${shown}"]`).click()
    }
    await page.locator(`select[aria-label="${shown === "cs" ? "Vzhled" : "Skin"}"]`).waitFor()
    for (const skin of SKINS) {
      const name = await picker.locator(`option[value="${skin.id}"]`).textContent()
      check(name === skinName(skin, shown), `${skin.id} is named ${name} in ${shown}`)
    }
    check((await picker.inputValue()) === tabule.id, `${shown} lost the chosen skin`)
  }
}

/** 4. On the Card page's `surface` example: canvas, surface and topbar are three tones. */
async function checkSurfaces(page: Page, base: string, label: string): Promise<void> {
  await page.goto(`${base}/Card`)
  await page.getByRole("tab", { name: "Surface" }).click()
  const surface = page.locator('[data-showcase-example] [data-slot="card"][data-variant="surface"]')
  await surface.first().waitFor()
  await page.waitForTimeout(300)
  const bg = (selector: string): Promise<string> =>
    page
      .locator(selector)
      .first()
      .evaluate((node) => getComputedStyle(node).backgroundColor)
  const canvas = await bg('[data-slot="app-shell"]')
  const card = await bg('[data-showcase-example] [data-slot="card"][data-variant="surface"]')
  const topbar = await bg('[data-slot="top-bar"]')
  where = `surfaces ${label}`
  check(canvas !== card, `the canvas and a surface are both ${canvas}`)
  check(canvas !== topbar, `the canvas and the TopBar are both ${canvas}`)
  check(!/rgba\(0, 0, 0, 0\)|transparent/.test(card), `a surface Card is transparent: ${card}`)
  console.log(`surfaces ${label}: canvas ${canvas}, surface ${card}, topbar ${topbar}`)
  await page.screenshot({ path: join(outDir, `surfaces-${label.replace(" ", "-")}.png`) })
}

/** 3. */
async function checkShowcase(browser: Browser, base: string, lang: "cs" | "en"): Promise<void> {
  where = `showcase ${lang}`
  const context = await browser.newContext({
    locale: lang === "cs" ? "cs-CZ" : "en-GB",
    viewport: { width: 1280, height: 900 },
  })
  const page = await open(context, `${base}/TopBar`)
  const picker = page.getByRole("combobox", { name: lang === "cs" ? "Vzhled" : "Skin" })
  await page.getByRole("tab", { name: lang === "cs" ? "Úplná" : "Full" }).click()
  await checkExampleSkins(page, picker, "TopBar")
  await page.goto(`${base}/TextField`)
  await checkExampleSkins(page, picker, "TextField")

  for (const mode of lang === "en" ? (["light", "dark"] as const) : []) {
    await picker.selectOption("")
    await page.evaluate((theme) => localStorage.setItem("tswebui-a2ui:theme", theme), mode)
    await page.reload()
    await checkSurfaces(page, base, `default ${mode}`)
    await page.goto(`${base}/TextField`)
    await page.locator("[data-showcase-example] input").waitFor()
  }

  for (const skin of lang === "en" ? SKINS : []) {
    await picker.selectOption(skin.id)
    for (const mode of ["light", "dark"] as const) {
      where = `showcase ${skin.id} ${mode}`
      await page.evaluate((theme) => localStorage.setItem("tswebui-a2ui:theme", theme), mode)
      await page.reload()
      await page.locator("[data-showcase-example] input").waitFor()
      check((await picker.inputValue()) === skin.id, "the reload lost the skin")
      await page.screenshot({ path: join(outDir, `showcase-${skin.id}-${mode}.png`) })
      await page.goto(`${base}/Table`)
      await page.locator("[data-showcase-example] table").first().waitFor()
      await page.screenshot({ path: join(outDir, `showcase-${skin.id}-${mode}-table.png`) })
      await checkSurfaces(page, base, `${skin.id} ${mode}`)
      await page.goto(`${base}/TextField`)
      await page.locator("[data-showcase-example] input").waitFor()
    }
  }
  where = `showcase ${lang}, names`
  await checkNames(page, lang)
  await context.close()
}

let server: ViteDevServer | undefined
let browser: Browser | undefined
try {
  server = await createServer({
    configFile: join(ROOT, "vite.config.ts"),
    logLevel: "error",
    server: { port: 0, host: "127.0.0.1" },
  })
  await server.listen()
  const address = server.httpServer?.address()
  if (typeof address !== "object" || address === null) throw new Error("no server port")
  const base = `http://127.0.0.1:${address.port}`

  browser = await chromium.launch({ channel: "chrome", headless: true })
  const context = await browser.newContext({ locale: "en-GB", colorScheme: "light" })
  await checkOpenDialog(context, base)
  await checkPrepaint(context, base)
  await context.close()
  for (const lang of ["cs", "en"] as const) await checkShowcase(browser, base, lang)
} catch (error) {
  problem(error instanceof Error ? error.message : String(error))
} finally {
  await browser?.close()
  await server?.close()
}
console.log(`screenshots: ${outDir}`)
console.log(problems.length === 0 ? "skins: ok" : `skins: ${problems.length} problems`)
process.exit(problems.length === 0 ? 0 : 1)
