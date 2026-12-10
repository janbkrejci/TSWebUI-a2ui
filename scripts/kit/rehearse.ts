/**
 * Rehearses a release (KD7): publishes the tarballs of `pnpm kit:pack` to a local registry, installs
 * both templates from it as a consumer would, builds them and opens them in a browser. Nothing
 * leaves this machine. Usage: `pnpm kit:build && pnpm kit:pack && pnpm kit:rehearse`.
 * The browser is the system Chrome, in CI the Chromium of Playwright.
 */
import assert from "node:assert/strict"
import { type ChildProcess, spawn } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { type AddressInfo, createServer } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type Browser, chromium } from "@playwright/test"
import { KIT_PACKAGES } from "./build.ts"
import { createApp, TEMPLATES } from "./create.ts"
import { npmrcFor, publishKit, run } from "./publish.ts"
import { type LocalRegistry, startRegistry } from "./registry.ts"

const dir = mkdtempSync(join(tmpdir(), "kit-rehearse-"))
const processes: ChildProcess[] = []
const clientOnly = join(dir, "client-only")
const server = join(dir, "client-server/server")
const web = join(dir, "client-server/web")

async function freePort(): Promise<number> {
  const probe = createServer()
  await new Promise<void>((done) => probe.listen(0, "127.0.0.1", done))
  const { port } = probe.address() as AddressInfo
  await new Promise((done) => probe.close(done))
  return port
}

/** Starts a server of an app and waits until it answers; returns its address. */
async function start(
  cwd: string,
  command: string,
  args: (port: string) => string[],
  env: NodeJS.ProcessEnv = {}
): Promise<string> {
  const port = String(await freePort())
  const child = spawn(command, args(port), {
    cwd,
    env: { ...process.env, PORT: port, ...env },
    stdio: ["ignore", "ignore", "inherit"],
  })
  processes.push(child)
  let failure: Error | undefined
  child.on("error", (error) => {
    failure = error
  })
  const url = `http://127.0.0.1:${port}`
  for (let attempt = 0; attempt < 150; attempt++) {
    if (failure) throw failure
    assert.equal(child.exitCode, null, `the server in ${cwd} exited`)
    const answered = await fetch(url).then(
      () => true,
      () => false
    )
    if (answered) return url
    await new Promise((done) => setTimeout(done, 200))
  }
  throw new Error(`the server in ${cwd} does not answer`)
}

const preview = (cwd: string, env?: NodeJS.ProcessEnv): Promise<string> =>
  start(
    cwd,
    join(cwd, "node_modules/.bin/vite"),
    (port) => ["preview", "--host", "127.0.0.1", "--port", port, "--strictPort"],
    env
  )

/** Installs an app from the local registry; every kit package must have come from there. */
async function install(cwd: string, registry: LocalRegistry): Promise<void> {
  const userconfig = join(dir, "npmrc")
  writeFileSync(userconfig, npmrcFor(registry.url))
  await run("npm", ["install", "--prefer-online", "--no-audit", "--no-fund", "--loglevel=error"], {
    cwd,
    env: { ...process.env, NPM_CONFIG_USERCONFIG: userconfig, KIT_REGISTRY_TOKEN: registry.token },
  })
  const lock = JSON.parse(readFileSync(join(cwd, "package-lock.json"), "utf8")) as {
    packages: Record<string, { resolved?: string }>
  }
  const kit = Object.entries(lock.packages).filter(([path]) => path.includes("@tswebui/"))
  assert.ok(kit.length > 0, `${cwd} installed no kit package`)
  for (const [path, { resolved }] of kit) {
    assert.ok(resolved?.startsWith(registry.url), `${path} came from ${resolved}`)
  }
}

/** The app of a template works: its start page, the list of customers, the styles. */
async function checkApp(browser: Browser, url: string): Promise<void> {
  const context = await browser.newContext({ locale: "cs-CZ" })
  const page = await context.newPage()
  const problems: string[] = []
  page.on("console", (message) => {
    const { url: source } = message.location()
    // The templates have no icon, and the browser asks for one.
    if (message.type() !== "error" || source.endsWith("/favicon.ico")) return
    problems.push(`${message.text()} ${source}`)
  })
  page.on("pageerror", (error) => problems.push(error.message))
  try {
    await page.goto(url)
    await page.getByText("Vítejte").waitFor()
    await page
      .locator('[data-slot="sidebar-item"]')
      .filter({ hasText: /^Zákazníci$/ })
      .click()
    await page.getByText("Alena Nováková").waitFor()
    const primary = await page.evaluate<string>(
      'getComputedStyle(document.documentElement).getPropertyValue("--primary")'
    )
    assert.notEqual(primary, "", "styles.css is not applied")
  } catch (error) {
    throw new Error(`${url}: ${[String(error), ...problems].join("\n")}`)
  }
  assert.deepEqual(problems, [], `errors in the console of ${url}`)
  await context.close()
}

let registry: LocalRegistry | undefined
let browser: Browser | undefined
try {
  registry = await startRegistry()
  const first = await publishKit({ registry: registry.url, token: registry.token })
  assert.deepEqual(first.published, KIT_PACKAGES)
  const second = await publishKit({ registry: registry.url, token: registry.token })
  assert.deepEqual(second.skipped, KIT_PACKAGES)

  for (const template of TEMPLATES) createApp(template, join(dir, template), registry.url)
  for (const app of [clientOnly, server, web]) await install(app, registry)
  assert.ok(!existsSync(join(server, "node_modules/react")), "the server installed React")
  console.log("kit: both templates installed from the local registry")

  for (const app of [clientOnly, web]) await run("npm", ["run", "build"], { cwd: app })
  await run("npm", ["run", "typecheck"], { cwd: server })

  browser = await chromium.launch(process.env.CI ? {} : { channel: "chrome" })
  await checkApp(browser, await preview(clientOnly))
  const agent = await start(server, process.execPath, () => ["--import", "tsx", "src/index.ts"])
  await checkApp(browser, await preview(web, { AGENT_URL: agent }))
  console.log("kit: both templates work in the browser")
} catch (error) {
  console.error(`kit: the rehearsal failed: ${error instanceof Error ? error.message : error}`)
  process.exitCode = 1
} finally {
  await browser?.close()
  for (const child of processes) child.kill()
  await registry?.close()
  rmSync(dir, { recursive: true, force: true })
}
