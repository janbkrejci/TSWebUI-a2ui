/**
 * Browser proof of the showcase (KD1): builds it, serves the static files without a fallback and
 * opens every component page and every example in cs and en. It also checks that a popup is not
 * clipped, the protocol inspector, and the examples of AppShell, Form, TopBar and Icon. Not part of
 * `verify`.
 *
 *   bun packages/showcase/e2e/showcase.ts [outDir]        (from the repo root)
 *
 * The system Chrome, a fresh context per language, no network: other hosts are answered here.
 * Exits 1 on a console error, a failed request or a render error, and names the page. Screenshots
 * go to outDir (default: a temp directory).
 */
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type Browser, chromium, type Locator, type Page } from "@playwright/test"
import { build, type PreviewServer, preview } from "vite"
import { listComponentFolders } from "../../schemas/src/discover.node"
import { ICON_NAMES } from "../../schemas/src/schema/common"

const ROOT = resolve(import.meta.dirname, "..")
const SCREENSHOTS = [
  "AppShell",
  "AsideLayout",
  "Button",
  "FilterChips",
  "Form",
  "Icon",
  "LineItems",
  "Modal",
  "Popover",
  "Sidebar",
  "Table",
  "Toaster",
  "Toolbar",
  "TopBar",
  "Window",
]
const LANGUAGES = [
  { lang: "cs", locale: "cs-CZ", overview: "Přehled" },
  { lang: "en", locale: "en-GB", overview: "Overview" },
] as const
interface Box {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

/** An example in the page; an application frame is in an iframe instead. */
const EXAMPLE = "[data-showcase-example]"
/** What an example shows: in its surface, or in a window or a toast, which load later. */
const CONTENT = '[data-a2ui-surface] *, [data-slot="window"]'
const TOAST = "[data-sonner-toast]"
const RENDER_ERROR = "[data-a2ui-render-error], [data-a2ui-unknown], [data-a2ui-cycle]"

const site = mkdtempSync(join(tmpdir(), "showcase-site-"))
const outDir = resolve(process.argv[2] ?? mkdtempSync(join(tmpdir(), "showcase-shots-")))
const names = (await listComponentFolders(resolve(ROOT, "../schemas/src/components")))
  .filter((name) => !name.startsWith("_"))
  .sort()

const problems: string[] = []
let where = ""
const problem = (text: string): void => {
  problems.push(`${where}: ${text}`)
  console.error(`FAIL  ${where}: ${text}`)
}
const check = (ok: boolean, text: string): void => {
  if (!ok) problem(text)
}

function watch(page: Page, base: string): void {
  page.on("console", (message) => {
    if (message.type() === "error") problem(`console: ${message.text()}`)
  })
  page.on("pageerror", (error) => problem(`page error: ${error.message}`))
  page.on("response", (response) => {
    if (response.status() >= 400) problem(`HTTP ${response.status()} ${response.url()}`)
  })
  page.on("requestfailed", (request) => {
    // A page left while it still loads aborts its requests.
    const reason = request.failure()?.errorText ?? ""
    if (request.url().startsWith(base) && reason !== "net::ERR_ABORTED") {
      problem(`request failed: ${reason} ${request.url()}`)
    }
  })
}

const activeItem = (page: Page): Promise<string | null> =>
  page.locator('[data-slot="sidebar-item"][aria-current="page"]').first().textContent()
const languageOf = (page: Page): Promise<string | null> => page.locator("html").getAttribute("lang")
const isDark = (page: Page): Promise<boolean> =>
  page.locator("html").evaluate((html) => html.classList.contains("dark"))

/** The tabs with the examples of the page; an example may have tabs of its own. */
const exampleTabs = (page: Page): Locator => page.getByRole("tablist").first().getByRole("tab")

/** Waits for the live example and checks that it rendered without an error. */
async function checkExample(page: Page): Promise<void> {
  await page.locator(`iframe, ${EXAMPLE}`).first().waitFor({ state: "attached", timeout: 15_000 })
  const framed = (await page.locator("iframe").count()) > 0
  const example = framed ? page.frameLocator("iframe").locator("body") : page.locator(EXAMPLE)
  const content = framed
    ? example.locator(CONTENT)
    : example.locator(CONTENT).or(page.locator(TOAST))
  await content.first().waitFor({ state: "attached", timeout: 15_000 })
  await page.waitForTimeout(250)
  check((await example.locator(RENDER_ERROR).count()) === 0, "render error in the example")
}

/** Opens an example; returns the page, or the frame's document of an application frame. */
async function openExample(page: Page, base: string, name: string, tab: number): Promise<Locator> {
  await page.goto(`${base}/${name}/`)
  await exampleTabs(page).nth(tab).click()
  await checkExample(page)
  const framed = (await page.locator("iframe").count()) > 0
  return framed ? page.frameLocator("iframe").locator("body") : page.locator(EXAMPLE)
}

async function boxOf(element: Locator): Promise<Box> {
  const box = await element.boundingBox()
  if (box === null) throw new Error(`not visible: ${element}`)
  return box
}

/** True when the whole element is in the viewport and nothing covers or clips its corners. */
const isWhole = (element: Locator): Promise<boolean> =>
  element.evaluate((node) => {
    const { left, right, top, bottom } = node.getBoundingClientRect()
    return [left + 8, right - 8].every((x) =>
      [top + 8, bottom - 8].every((y) => node.contains(document.elementFromPoint(x, y)))
    )
  })

async function checkCalendar(page: Page, base: string): Promise<void> {
  const example = await openExample(page, base, "DateTimeInput", 0)
  check((await page.locator("iframe").count()) === 0, "the example is in a frame")
  await example.getByRole("button").click()
  const calendar = page.locator('[data-slot="popover-content"]')
  await calendar.getByRole("grid").waitFor()
  await page.waitForTimeout(300)
  check(await isWhole(calendar), "the calendar is clipped")
}

async function pressInspectorKeys(page: Page): Promise<void> {
  for (const key of ["Control", "Shift", "Control", "Shift"]) await page.keyboard.press(key)
}

async function checkInspector(page: Page, base: string, lang: string): Promise<void> {
  const panel = page.getByTestId("protocol-inspector")
  const button = page.getByRole("button", { name: lang === "cs" ? "Inspektor" : "Inspector" })
  const shows = async (surface: string, data: string): Promise<void> => {
    await panel.locator('[data-filter="all"]').click()
    await panel.getByRole("log").getByText("createSurface").first().waitFor()
    await panel.locator('[data-filter="data"]').click()
    await panel.locator(`[data-surface="${surface}"]`).getByText(data).waitFor()
  }

  where = `${lang} inspector, example in the page`
  const field = await openExample(page, base, "TextField", 1)
  await button.click()
  await shows("textField", "Jana Nováková")
  await field.getByRole("textbox").first().fill("Petr")
  await shows("textField", "Petr")
  await page.keyboard.press("Escape")
  await panel.waitFor({ state: "detached" })
  await pressInspectorKeys(page)
  await panel.waitFor()

  where = `${lang} inspector, example in a frame`
  const shell = await openExample(page, base, "AppShell", 1)
  await button.click()
  await shows("app-shell", '"agentOpen": true')
  await page.screenshot({ path: join(outDir, `inspector-${lang}.png`) })
  await page.keyboard.press("Escape")
  await panel.waitFor({ state: "detached" })
  await shell.getByRole("switch").first().focus()
  await pressInspectorKeys(page)
  await panel.waitFor()
}

async function checkAppShell(page: Page, base: string): Promise<void> {
  const shell = await openExample(page, base, "AppShell", 1)
  const top = await boxOf(shell.getByRole("banner"))
  const side = await boxOf(shell.getByRole("navigation"))
  const main = await boxOf(shell.getByRole("main"))
  const heading = await boxOf(shell.getByRole("heading", { name: "Dashboard" }))
  check((await shell.locator('[data-slot="sidebar-item"]').count()) === 3, "Sidebar items")
  check(side.y >= top.y + top.height - 1, "the Sidebar is not below the TopBar")
  check(main.y >= top.y + top.height - 1, "the main panel is not below the TopBar")
  check(main.x >= side.x + side.width - 1, "the main panel is not right of the Sidebar")
  const panel = await boxOf(shell.getByRole("complementary").last())
  check(main.x + main.width <= panel.x + 1, "the side panel covers the main panel")
  const notice = await boxOf(shell.getByRole("dialog"))
  check(
    notice.x >= main.x && notice.x + notice.width <= panel.x,
    "the window leaves the main panel"
  )
  check(notice.y > heading.y + heading.height, "the window covers the heading")
}

async function checkForm(page: Page, base: string): Promise<void> {
  const form = await openExample(page, base, "Form", 1)
  const boxes: Box[] = []
  for (const name of ["Reset", "Cancel", "Save"]) {
    boxes.push(await boxOf(form.getByRole("button", { name, exact: true })))
  }
  const [left, middle, right] = boxes as [Box, Box, Box]
  check(left.x + left.width < middle.x && middle.x + middle.width < right.x, "button order")
  check(Math.abs(left.y - right.y) < 2 && Math.abs(middle.y - right.y) < 2, "buttons in one row")
}

async function checkTopBar(page: Page, base: string): Promise<void> {
  const bar = (await openExample(page, base, "TopBar", 1)).getByRole("banner")
  const search = bar.getByRole("searchbox", { name: "Search" })
  const input = await boxOf(search)
  const icon = await boxOf(search.locator("xpath=..").locator("svg"))
  const header = await boxOf(bar)
  check((await bar.locator("label").count()) === 0, "the search has a visible label")
  check(icon.x > input.x && icon.x + icon.width < input.x + 40, "the icon is not inside the input")
  const middle = (box: Box): number => box.y + box.height / 2
  check(Math.abs(middle(input) - middle(header)) <= 1, "the search is not centred in the bar")
  // The account menu holds the header, the items, language, theme and sign-out.
  const framed = (await page.locator("iframe").count()) > 0
  const body = framed ? page.frameLocator("iframe").locator("body") : page.locator("body")
  check(
    (await bar.locator('[data-slot="top-bar-locale-toggle"]').count()) === 0,
    "the language toggle stands beside the account menu"
  )
  const avatar = bar.locator('[data-slot="top-bar-account"]')
  check((await avatar.textContent())?.trim() === "JN", "the avatar does not show the initials")
  await avatar.click()
  const menu = body.locator('[data-slot="top-bar-account-menu"]')
  await menu.waitFor()
  const head = (await menu.locator('[data-slot="top-bar-account-header"]').textContent()) ?? ""
  check(head.includes("Jana Nováková") && head.includes("jana"), `account header "${head}"`)
  const radios = async (group: string): Promise<number> =>
    menu.locator(`[data-slot="${group}"] [role="menuitemradio"]`).count()
  check((await radios("top-bar-account-locale")) === 2, "the menu has no language choice")
  check((await radios("top-bar-account-theme")) === 3, "the menu has no theme choice")
  check(
    (await menu.locator('[role="menuitem"][data-item-id="signOut"]').count()) === 1,
    "the menu has no sign-out item"
  )
  await page.keyboard.press("Escape")
  await menu.waitFor({ state: "detached" })
}

async function checkIcons(page: Page, base: string): Promise<void> {
  await page.goto(`${base}/Icon/`)
  const button = (name: string): Locator => page.getByRole("button", { name, exact: true })
  await button(ICON_NAMES[0]).waitFor()
  for (const name of ICON_NAMES) check((await button(name).count()) === 1, `no icon ${name}`)
  await button("shoppingCart").hover()
  await page.getByRole("tooltip", { name: "shoppingCart" }).waitFor()
}

async function checkInlineCode(page: Page, base: string): Promise<void> {
  await page.goto(`${base}/Column/`)
  const code = page.locator(".prose p code").first()
  await code.waitFor()
  const before = await code.evaluate((node) => getComputedStyle(node, "::before").content)
  check((await code.textContent()) === "weight" && before === "none", `code after ${before}`)
}

async function checkDetails(page: Page, base: string, lang: string): Promise<void> {
  const details = {
    checkCalendar,
    checkAppShell,
    checkForm,
    checkTopBar,
    checkIcons,
    checkInlineCode,
  }
  for (const [name, run] of Object.entries(details)) {
    where = `${lang} ${name}`
    await run(page, base)
    await page.screenshot({ path: join(outDir, `${name}-${lang}.png`) })
  }
  await checkInspector(page, base, lang)
}

async function checkComponent(page: Page, base: string, name: string, lang: string): Promise<void> {
  where = `${lang} /${name}`
  await page.goto(`${base}/${name}/`)
  const tabs = exampleTabs(page)
  await tabs.first().waitFor({ timeout: 15_000 })
  const count = await tabs.count()
  check(count >= 2, `${count} examples instead of at least 2`)
  for (let index = 0; index < count; index++) {
    where = `${lang} /${name} example ${index + 1}`
    await tabs.nth(index).click()
    await checkExample(page)
    if (lang === "en" && index === 1 && SCREENSHOTS.includes(name)) {
      await page.screenshot({ path: join(outDir, `${name}.png`) })
    }
  }
  check((await page.locator(RENDER_ERROR).count()) === 0, "render error on the page")
  check((await activeItem(page)) === name, "the Sidebar does not show the page as active")
  check((await languageOf(page))?.startsWith(lang) === true, "the example changed the language")
}

/** Sidebar, Back, the theme and the language, on one page. */
async function checkFrame(page: Page, base: string, lang: string, overview: string): Promise<void> {
  where = `${lang} frame`
  await page.goto(`${base}/`)
  const item = (label: string) =>
    page.locator('[data-slot="sidebar-item"]').filter({ hasText: new RegExp(`^${label}$`) })
  await item(overview).waitFor()
  await item("TopBar").click()
  await checkExample(page)
  check(page.url() === `${base}/TopBar`, `the URL is ${page.url()}`)

  const frameHtml = page.frameLocator("iframe").locator("html")
  check(!(await isDark(page)), "the showcase does not start in light mode")
  await page.locator('[data-slot="top-bar-theme-toggle"]').click()
  await page.getByRole("menuitemradio", { name: /^(Tmavý|Dark)$/ }).click()
  await page.locator("html.dark").waitFor({ state: "attached" })
  await checkExample(page)
  const frameDark = await frameHtml.evaluate((html) => html.classList.contains("dark"))
  check(frameDark, "the example did not follow the theme")
  await page.screenshot({ path: join(outDir, `TopBar-theme-${lang}.png`) })

  const other = lang === "cs" ? "en" : "cs"
  await page.locator('[data-slot="top-bar-locale-toggle"]').click()
  await page.locator(`[role="menuitemradio"][lang="${other}"]`).click()
  await item(other === "cs" ? "Přehled" : "Overview").waitFor()
  await checkExample(page)
  check((await frameHtml.getAttribute("lang"))?.startsWith(other) === true, "example language")

  await page.goBack()
  check(page.url() === `${base}/`, `Back led to ${page.url()}`)
  await page.locator("iframe").waitFor({ state: "detached" })
}

let server: PreviewServer | undefined
let browser: Browser | undefined
try {
  const configFile = join(ROOT, "vite.config.ts")
  await build({ configFile, logLevel: "error", build: { outDir: site, emptyOutDir: true } })
  server = await preview({
    configFile,
    appType: "mpa",
    logLevel: "error",
    build: { outDir: site },
    preview: { port: 0, host: "127.0.0.1" },
  })
  const address = server.httpServer.address()
  if (address === null || typeof address === "string") throw new Error("no preview port")
  const base = `http://127.0.0.1:${address.port}`

  browser = await chromium.launch({ channel: "chrome", headless: true })
  for (const { lang, locale, overview } of LANGUAGES) {
    const context = await browser.newContext({ locale, viewport: { width: 1280, height: 900 } })
    await context.route(
      (url) => url.protocol.startsWith("http") && url.origin !== base,
      (route) => route.fulfill({ status: 200, body: "" })
    )
    const page = await context.newPage()
    watch(page, base)
    for (const name of names) await checkComponent(page, base, name, lang)
    await checkDetails(page, base, lang)
    await checkFrame(page, base, lang, overview)
    await context.close()
    console.log(`ok  ${lang}: ${names.length} pages opened`)
  }
} catch (error) {
  problem(error instanceof Error ? error.message : String(error))
} finally {
  await browser?.close()
  await server?.close()
  rmSync(site, { recursive: true, force: true })
}
console.log(`screenshots: ${outDir}`)
console.log(problems.length === 0 ? "showcase: ok" : `showcase: ${problems.length} problems`)
process.exit(problems.length === 0 ? 0 : 1)
