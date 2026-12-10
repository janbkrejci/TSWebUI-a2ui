/**
 * Publishes the tarballs of `pnpm kit:pack` to an npm registry:
 * `pnpm kit:publish v<version> [--provenance]`, with KIT_REGISTRY_URL in the environment. The public
 * repository's `.github/workflows/release.yml` runs it on a version tag and publishes to npmjs.org
 * with provenance by trusted publishing: there is no token, npm signs in itself through the OIDC
 * identity of the workflow. KIT_REGISTRY_TOKEN is optional; with it the `.npmrc` signs in with the
 * token (the rehearsal, a registry on the computer). A version that is already in the registry is skipped,
 * never overwritten, so a run that failed half way can be run again.
 */
import { spawn } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { parseArgs } from "node:util"
import { KIT_PACKAGES, type KitPackage, ROOT } from "./build.ts"
import { KIT_DIR, KIT_VERSION, tarballOf } from "./pack.ts"

/** npm wants the registry path to end with a slash. */
const normalize = (registry: string): string => new URL(registry).href.replace(/\/*$/, "/")

/** The `.npmrc` line that sends the kit's scope to `registry`. */
export const scopeRegistry = (registry: string): string =>
  `@tswebui:registry=${normalize(registry)}`

/** An `.npmrc` that signs in to `registry`; npm reads the token from the environment. */
export const npmrcFor = (registry: string): string =>
  `${scopeRegistry(registry)}\n${normalize(registry).replace(/^https?:/, "")}:_authToken=\${KIT_REGISTRY_TOKEN}\n`

/** The `.npmrc` of a publish: with a token it signs in, without one npm signs in itself (OIDC). */
export const publishNpmrc = (registry: string, token: string | undefined): string =>
  token ? npmrcFor(registry) : `${scopeRegistry(registry)}\n`

/** Whether the changelog has the section of a released `version` (not only "Unreleased"). */
export const changelogHasVersion = (changelog: string, version: string): boolean =>
  changelog.includes(`\n## [${version}]`)

/** Runs a command to its end. Asynchronous: a local registry may live in this process. */
export function run(
  command: string,
  args: readonly string[],
  options: { readonly cwd: string; readonly env?: NodeJS.ProcessEnv }
): Promise<void> {
  return new Promise((done, fail) => {
    const child = spawn(command, args, { ...options, stdio: ["ignore", "pipe", "pipe"] })
    let output = ""
    for (const stream of [child.stdout, child.stderr]) {
      stream.on("data", (chunk) => {
        output += chunk
      })
    }
    child.on("error", fail)
    child.on("close", (code) => {
      if (code === 0) done()
      else fail(new Error(`${command} ${args.join(" ")} failed (${code})\n${output}`))
    })
  })
}

/** Whether the registry has this version. Only 404 means that the package is missing. */
async function isPublished(
  registry: string,
  token: string | undefined,
  name: KitPackage
): Promise<boolean> {
  const response = await fetch(`${registry}@tswebui%2f${name}`, {
    headers: token ? { authorization: `Bearer ${token}` } : {},
  })
  if (response.status === 404) return false
  if (!response.ok) throw new Error(`${name}: the registry answered ${response.status}`)
  const { versions } = (await response.json()) as { versions?: Record<string, unknown> }
  return Object.hasOwn(versions ?? {}, KIT_VERSION)
}

export interface PublishOptions {
  readonly registry: string
  /** The registry's token; without one npm signs in itself through OIDC (trusted publishing). */
  readonly token?: string | undefined
  readonly packages?: readonly KitPackage[]
  readonly kitDir?: string
  /**
   * Whether npm signs the packages with a provenance statement. The tarballs ask for it
   * (`publishConfig.provenance`), which only a CI run with an OIDC identity can give; a local
   * publish (the rehearsal) passes false, and the command-line flag wins over `publishConfig`.
   */
  readonly provenance?: boolean
}

/** Publishes the packages the registry does not have yet, dependencies first. */
export async function publishKit({
  registry: url,
  token,
  packages = KIT_PACKAGES,
  kitDir = KIT_DIR,
  provenance = false,
}: PublishOptions): Promise<{ published: KitPackage[]; skipped: KitPackage[] }> {
  const registry = normalize(url)
  const published: KitPackage[] = []
  const skipped: KitPackage[] = []
  const cwd = mkdtempSync(join(tmpdir(), "kit-publish-"))
  try {
    const npmrc = join(cwd, "npmrc")
    writeFileSync(npmrc, publishNpmrc(registry, token))
    const env: NodeJS.ProcessEnv = { ...process.env, NPM_CONFIG_USERCONFIG: npmrc }
    if (token) env.KIT_REGISTRY_TOKEN = token
    else delete env.KIT_REGISTRY_TOKEN
    for (const name of packages) {
      if (await isPublished(registry, token, name)) {
        skipped.push(name)
        console.log(`kit: skipped ${name} ${KIT_VERSION}, already published`)
        continue
      }
      await run(
        "npm",
        ["publish", tarballOf(name, kitDir), `--provenance=${provenance}`, "--loglevel=error"],
        { cwd, env }
      )
      published.push(name)
      console.log(`kit: published ${name} ${KIT_VERSION}`)
    }
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
  return { published, skipped }
}

/**
 * Checks a release tag: it is `<prefix><KIT_VERSION>` and `packages/CHANGELOG.md` has the section of
 * that version. Returns the version.
 */
export function checkReleaseTag(tag: string | undefined, prefix: string, root = ROOT): string {
  if (tag !== `${prefix}${KIT_VERSION}`) {
    throw new Error(
      `the tag is "${tag ?? ""}", but the packages have the tag ${prefix}${KIT_VERSION}`
    )
  }
  const changelog = readFileSync(join(root, "packages/CHANGELOG.md"), "utf8")
  if (!changelogHasVersion(changelog, KIT_VERSION)) {
    throw new Error(
      `packages/CHANGELOG.md has no section [${KIT_VERSION}]; rename Unreleased (release guide step 3)`
    )
  }
  return KIT_VERSION
}

async function main(): Promise<void> {
  const { KIT_REGISTRY_URL: registry, KIT_REGISTRY_TOKEN: token } = process.env
  const { values, positionals } = parseArgs({
    options: { provenance: { type: "boolean", default: false } },
    allowPositionals: true,
  })
  checkReleaseTag(positionals[0], "v")
  if (!registry) throw new Error("set KIT_REGISTRY_URL")
  await publishKit({ registry, token: token || undefined, provenance: values.provenance })
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error: unknown) => {
    console.error(`kit: ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
  })
}
